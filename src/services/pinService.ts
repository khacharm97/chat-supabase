import { supabase } from '../lib/supabase';
import type { MessageWithSender, Message, Profile } from '../types';

export const pinService = {
  async pinMessage(chatId: string, messageId: string): Promise<void> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Not authenticated');

    const { error } = await supabase
      .from('pinned_messages')
      .insert({
        chat_id: chatId,
        message_id: messageId,
        pinned_by: user.id,
      });

    if (error) {
      if (error.message.includes('Maximum number of pinned messages')) {
        throw new Error(error.message);
      }
      throw error;
    }
  },

  async unpinMessage(chatId: string, messageId: string): Promise<void> {
    const { error } = await supabase
      .from('pinned_messages')
      .delete()
      .eq('chat_id', chatId)
      .eq('message_id', messageId);

    if (error) throw error;
  },

  async listPinned(chatId: string): Promise<MessageWithSender[]> {
    const { data: pinned, error: pinnedError } = await supabase
      .from('pinned_messages')
      .select(`
        message_id,
        pinned_at,
        messages!inner (
          id,
          chat_id,
          sender_id,
          type,
          content,
          created_at,
          profiles!messages_sender_id_fkey (
            id,
            email,
            created_at
          )
        )
      `)
      .eq('chat_id', chatId)
      .order('pinned_at', { ascending: false });

    if (pinnedError) throw pinnedError;

    return (pinned || []).map((p: any) => {
      const message = p.messages as Message & { profiles: Profile | null };
      return {
        ...message,
        sender: message.profiles,
      };
    });
  },

  async isPinned(chatId: string, messageId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('pinned_messages')
      .select('message_id')
      .eq('chat_id', chatId)
      .eq('message_id', messageId)
      .single();

    if (error && error.code !== 'PGRST116') { // PGRST116 = no rows returned
      throw error;
    }

    return !!data;
  },
};

