export interface Profile {
  id: string;
  email: string;
  created_at: string;
}

export interface Chat {
  id: string;
  created_at: string;
  created_by: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  is_direct: boolean;
}

export interface ChatParticipant {
  chat_id: string;
  user_id: string;
  role: string;
  joined_at: string;
  pinned_at: string | null;
}

export interface Message {
  id: string;
  chat_id: string;
  sender_id: string | null;
  type: 'text' | 'photo' | 'mixed';
  content: MessageContent;
  created_at: string;
}

export interface MessageContent {
  text?: string;
  photo?: {
    bucket: string;
    path: string;
    mime?: string;
    width?: number;
    height?: number;
    publicUrl?: string;
  };
}

export interface PinnedMessage {
  chat_id: string;
  message_id: string;
  pinned_by: string | null;
  pinned_at: string;
}

export interface ChatSettings {
  chat_id: string;
  max_pins: number;
  created_at: string;
  updated_at: string;
}

export interface MessagePayload {
  chat_id: string;
  message_id: string;
  type: 'text' | 'photo' | 'mixed';
  sender: {
    id: string;
    email: string;
  };
  content: MessageContent;
  created_at: string;
}

export interface ChatWithParticipants extends Chat {
  participants: (ChatParticipant & { profile: Profile })[];
  other_user?: Profile;
}

export interface MessageWithSender extends Message {
  sender: Profile | null;
  uploading?: boolean;
}

