-- ============================================
-- Chat System Database Schema
-- ============================================
-- Complete database schema for the chat application
-- Run this entire file in Supabase SQL Editor to set up the database
--
-- Prerequisites:
-- 1. Create a Supabase project
-- 2. Create Storage bucket: "chat-photos" (Private, RLS enabled)
-- 3. Run this entire schema.sql file
--
-- This schema includes:
-- - All tables (profiles, chats, messages, etc.)
-- - All functions and triggers
-- - All RLS policies (including storage policies)
-- - Realtime replication setup
-- ============================================

-- Enable UUID extension (pgcrypto provides gen_random_uuid())
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================
-- Tables
-- ============================================

-- Profiles table (extends auth.users)
CREATE TABLE IF NOT EXISTS profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email text NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL
);

-- Chats table
CREATE TABLE IF NOT EXISTS chats (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at timestamptz DEFAULT now() NOT NULL,
    created_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
    last_message_at timestamptz,
    last_message_preview text,
    is_direct boolean DEFAULT true NOT NULL
);

CREATE INDEX idx_chats_created_by ON chats(created_by);
CREATE INDEX idx_chats_last_message_at ON chats(last_message_at DESC);

-- Chat participants table
CREATE TABLE IF NOT EXISTS chat_participants (
    chat_id uuid REFERENCES chats(id) ON DELETE CASCADE,
    user_id uuid REFERENCES profiles(id) ON DELETE CASCADE,
    role text DEFAULT 'member' NOT NULL,
    joined_at timestamptz DEFAULT now() NOT NULL,
    pinned_at timestamptz,
    PRIMARY KEY (chat_id, user_id)
);

CREATE INDEX idx_chat_participants_user_pinned ON chat_participants(user_id, pinned_at DESC NULLS LAST);
CREATE INDEX idx_chat_participants_chat ON chat_participants(chat_id);

-- Messages table
CREATE TABLE IF NOT EXISTS messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    chat_id uuid REFERENCES chats(id) ON DELETE CASCADE NOT NULL,
    sender_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
    type text NOT NULL CHECK (type IN ('text', 'photo', 'mixed')),
    content jsonb NOT NULL,
    created_at timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX idx_messages_chat_created ON messages(chat_id, created_at ASC);
CREATE INDEX idx_messages_sender ON messages(sender_id);

-- Pinned messages table
CREATE TABLE IF NOT EXISTS pinned_messages (
    chat_id uuid REFERENCES chats(id) ON DELETE CASCADE,
    message_id uuid REFERENCES messages(id) ON DELETE CASCADE,
    pinned_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
    pinned_at timestamptz DEFAULT now() NOT NULL,
    PRIMARY KEY (chat_id, message_id)
);

CREATE INDEX idx_pinned_messages_chat ON pinned_messages(chat_id, pinned_at DESC);

-- Chat settings table
CREATE TABLE IF NOT EXISTS chat_settings (
    chat_id uuid PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
    max_pins int NOT NULL DEFAULT 3,
    created_at timestamptz DEFAULT now() NOT NULL,
    updated_at timestamptz DEFAULT now() NOT NULL
);

-- ============================================
-- Functions
-- ============================================

-- Function to check and enforce max pins limit
CREATE OR REPLACE FUNCTION check_max_pins()
RETURNS TRIGGER AS $$
DECLARE
    current_pin_count int;
    max_pins_allowed int;
BEGIN
    -- Get the max_pins setting for this chat (default to 3 if not set)
    SELECT COALESCE(max_pins, 3) INTO max_pins_allowed
    FROM chat_settings
    WHERE chat_id = NEW.chat_id;
    
    -- Count current pins for this chat
    SELECT COUNT(*) INTO current_pin_count
    FROM pinned_messages
    WHERE chat_id = NEW.chat_id;
    
    -- If we're updating an existing pin, don't count it twice
    IF TG_OP = 'UPDATE' AND OLD.chat_id = NEW.chat_id AND OLD.message_id = NEW.message_id THEN
        -- This is an update to the same pin, so current count is fine
        NULL;
    ELSIF current_pin_count >= max_pins_allowed THEN
        RAISE EXCEPTION 'Maximum number of pinned messages (%) exceeded for this chat', max_pins_allowed;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to enforce max pins
CREATE TRIGGER trigger_check_max_pins
    BEFORE INSERT OR UPDATE ON pinned_messages
    FOR EACH ROW
    EXECUTE FUNCTION check_max_pins();

-- Function to create or get direct chat between two users
CREATE OR REPLACE FUNCTION create_or_get_direct_chat(user_a_id uuid, user_b_id uuid)
RETURNS uuid AS $$
DECLARE
    existing_chat_id uuid;
    new_chat_id uuid;
BEGIN
    -- Check if a direct chat already exists between these two users
    SELECT c.id INTO existing_chat_id
    FROM chats c
    INNER JOIN chat_participants cp1 ON c.id = cp1.chat_id
    INNER JOIN chat_participants cp2 ON c.id = cp2.chat_id
    WHERE c.is_direct = true
      AND cp1.user_id = user_a_id
      AND cp2.user_id = user_b_id
      AND (SELECT COUNT(*) FROM chat_participants WHERE chat_id = c.id) = 2
    LIMIT 1;
    
    -- If chat exists, return it
    IF existing_chat_id IS NOT NULL THEN
        RETURN existing_chat_id;
    END IF;
    
    -- Create new chat
    INSERT INTO chats (created_by, is_direct)
    VALUES (user_a_id, true)
    RETURNING id INTO new_chat_id;
    
    -- Add both participants
    INSERT INTO chat_participants (chat_id, user_id, role)
    VALUES
        (new_chat_id, user_a_id, 'member'),
        (new_chat_id, user_b_id, 'member');
    
    -- Create default chat settings
    INSERT INTO chat_settings (chat_id, max_pins)
    VALUES (new_chat_id, 3);
    
    RETURN new_chat_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to update chat last_message_at and last_message_preview
CREATE OR REPLACE FUNCTION update_chat_last_message()
RETURNS TRIGGER AS $$
DECLARE
    preview_text text;
BEGIN
    -- Extract text preview from content JSONB
    preview_text := NEW.content->>'text';
    
    -- If no text, use a placeholder
    IF preview_text IS NULL OR preview_text = '' THEN
        IF NEW.type = 'photo' THEN
            preview_text := '📷 Photo';
        ELSIF NEW.type = 'mixed' THEN
            preview_text := '📷 Photo + Text';
        ELSE
            preview_text := 'Message';
        END IF;
    END IF;
    
    -- Update chat metadata
    UPDATE chats
    SET 
        last_message_at = NEW.created_at,
        last_message_preview = preview_text
    WHERE id = NEW.chat_id;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger to update chat metadata on new message
CREATE TRIGGER trigger_update_chat_last_message
    AFTER INSERT ON messages
    FOR EACH ROW
    EXECUTE FUNCTION update_chat_last_message();

-- ============================================
-- Enable Realtime Replication
-- ============================================
-- Enable replication for messages table (required for real-time subscriptions)
ALTER PUBLICATION supabase_realtime ADD TABLE messages;

-- Enable replication for pinned_messages table
ALTER PUBLICATION supabase_realtime ADD TABLE pinned_messages;

-- ============================================
-- Views
-- ============================================

-- Public profiles view (exposes only safe fields for message sender info)
CREATE OR REPLACE VIEW public_profiles AS
SELECT id, email, created_at
FROM profiles;

-- Grant select access on the view to authenticated users
GRANT SELECT ON public_profiles TO authenticated;

-- ============================================
-- Row Level Security (RLS) Policies
-- ============================================

-- Enable RLS on all tables
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE pinned_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_settings ENABLE ROW LEVEL SECURITY;

-- Profiles policies (strict: users can only SELECT and UPDATE their own row)
CREATE POLICY "Users can read their own profile"
    ON profiles FOR SELECT
    USING (auth.uid() = id);

-- Allow reading profiles when joined through chat_participants (for chat functionality)
-- This is safe because chat_participants RLS already ensures user can only see their chats
CREATE POLICY "Users can read profiles of chat participants"
    ON profiles FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM chat_participants
            WHERE chat_participants.user_id = profiles.id
            AND EXISTS (
                SELECT 1 FROM chat_participants cp2
                WHERE cp2.chat_id = chat_participants.chat_id
                AND cp2.user_id = auth.uid()
            )
        )
    );

-- Allow reading profiles of message senders in chats the user participates in
-- This ensures message sender info is accessible when viewing messages
CREATE POLICY "Users can read profiles of message senders"
    ON profiles FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM messages
            WHERE messages.sender_id = profiles.id
            AND EXISTS (
                SELECT 1 FROM chat_participants
                WHERE chat_participants.chat_id = messages.chat_id
                AND chat_participants.user_id = auth.uid()
            )
        )
    );

CREATE POLICY "Users can update their own profile"
    ON profiles FOR UPDATE
    USING (auth.uid() = id);

-- Chats policies
CREATE POLICY "Users can read chats they participate in"
    ON chats FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM chat_participants
            WHERE chat_id = chats.id
            AND user_id = auth.uid()
        )
    );

CREATE POLICY "Users can create chats"
    ON chats FOR INSERT
    WITH CHECK (auth.uid() = created_by);

-- Helper function to check if user is participant (bypasses RLS to avoid recursion)
CREATE OR REPLACE FUNCTION is_chat_participant(check_chat_id uuid, check_user_id uuid)
RETURNS boolean AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM chat_participants
        WHERE chat_id = check_chat_id
        AND user_id = check_user_id
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER STABLE;

-- Chat participants policies
CREATE POLICY "Users can read participants of their chats"
    ON chat_participants FOR SELECT
    USING (is_chat_participant(chat_id, auth.uid()));

CREATE POLICY "Users can insert themselves as participants"
    ON chat_participants FOR INSERT
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own participant record"
    ON chat_participants FOR UPDATE
    USING (auth.uid() = user_id);

-- Messages policies
CREATE POLICY "Users can read messages from their chats"
    ON messages FOR SELECT
    USING (is_chat_participant(messages.chat_id, auth.uid()));

CREATE POLICY "Users can insert messages to their chats"
    ON messages FOR INSERT
    WITH CHECK (
        auth.uid() = sender_id
        AND is_chat_participant(messages.chat_id, auth.uid())
    );

-- Pinned messages policies
CREATE POLICY "Users can read pinned messages from their chats"
    ON pinned_messages FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM chat_participants
            WHERE chat_id = pinned_messages.chat_id
            AND user_id = auth.uid()
        )
    );

CREATE POLICY "Users can pin messages in their chats"
    ON pinned_messages FOR INSERT
    WITH CHECK (
        auth.uid() = pinned_by
        AND EXISTS (
            SELECT 1 FROM chat_participants
            WHERE chat_id = pinned_messages.chat_id
            AND user_id = auth.uid()
        )
    );

CREATE POLICY "Users can unpin messages in their chats"
    ON pinned_messages FOR DELETE
    USING (
        EXISTS (
            SELECT 1 FROM chat_participants
            WHERE chat_id = pinned_messages.chat_id
            AND user_id = auth.uid()
        )
    );

-- Chat settings policies
CREATE POLICY "Users can read settings of their chats"
    ON chat_settings FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM chat_participants
            WHERE chat_id = chat_settings.chat_id
            AND user_id = auth.uid()
        )
    );

CREATE POLICY "Users can update settings of their chats"
    ON chat_settings FOR UPDATE
    USING (
        EXISTS (
            SELECT 1 FROM chat_participants
            WHERE chat_id = chat_settings.chat_id
            AND user_id = auth.uid()
        )
    );

-- ============================================
-- Initial Data / Helpers
-- ============================================

-- Function to automatically create profile on user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, email)
    VALUES (NEW.id, NEW.email);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger to create profile on user signup
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_user();

-- ============================================
-- Storage Bucket Policies
-- ============================================
-- Note: Create the 'chat-photos' bucket in Supabase Dashboard first:
-- 1. Go to Storage
-- 2. Create bucket: chat-photos
-- 3. Set it to Private (not public)
-- 4. Enable RLS

-- Policy: Allow authenticated users to upload photos to chats they participate in
-- Path format: chat/{chat_id}/{filename}
CREATE POLICY "Users can upload photos to their chats"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'chat-photos'
  AND name LIKE 'chat/%'
  AND EXISTS (
    SELECT 1 FROM chat_participants
    WHERE chat_participants.chat_id::text = (string_to_array(name, '/'))[2]
    AND chat_participants.user_id = auth.uid()
  )
);

-- Policy: Allow authenticated users to read photos from chats they participate in
-- Path format: chat/{chat_id}/{filename}
CREATE POLICY "Users can read photos from their chats"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'chat-photos'
  AND name LIKE 'chat/%'
  AND EXISTS (
    SELECT 1 FROM chat_participants
    WHERE chat_participants.chat_id::text = (string_to_array(name, '/'))[2]
    AND chat_participants.user_id = auth.uid()
  )
);

-- Policy: Allow users to delete photos from their chats
-- Path format: chat/{chat_id}/{filename}
CREATE POLICY "Users can delete photos from their chats"
ON storage.objects FOR DELETE
TO authenticated
USING (
  bucket_id = 'chat-photos'
  AND name LIKE 'chat/%'
  AND EXISTS (
    SELECT 1 FROM chat_participants
    WHERE chat_participants.chat_id::text = (string_to_array(name, '/'))[2]
    AND chat_participants.user_id = auth.uid()
  )
);

