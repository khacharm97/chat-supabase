import { supabase } from '../lib/supabase';
import { SIGNED_URL_EXPIRY } from '../lib/constants';
import type { Message, MessagePayload, MessageContent, MessageWithSender, Profile } from '../types';

export const messageService = {
  async listMessages(
    chatId: string,
    limit: number = 50,
    cursor?: string
  ): Promise<{ messages: MessageWithSender[]; hasMore: boolean; nextCursor?: string }> {
    let query = supabase
      .from('messages')
      .select(`
        *,
        profiles!messages_sender_id_fkey (
          id,
          email,
          created_at
        )
      `)
      .eq('chat_id', chatId)
      .order('created_at', { ascending: false })
      .limit(limit + 1);

    if (cursor) {
      query = query.lt('created_at', cursor);
    }

    const { data, error } = await query;

    if (error) throw error;

    const allData = data || [];
    const hasMore = allData.length > limit;
    const messages = allData.slice(0, limit);

    const mappedMessages = messages.map((msg: Message & { profiles: Profile | null }) => ({
      ...msg,
      sender: msg.profiles,
    })).reverse();

    const nextCursor = hasMore && mappedMessages.length > 0 
      ? mappedMessages[0]?.created_at 
      : undefined;

    return {
      messages: mappedMessages,
      hasMore,
      nextCursor,
    };
  },

  async sendMessage(params: {
    chatId: string;
    text?: string;
    file?: File;
  }): Promise<Message> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Not authenticated');
    const { chatId, text, file } = params;
    let content: MessageContent = {};
    let type: 'text' | 'photo' | 'mixed' = 'text';
    if (file) {
      const photoData = await this.uploadPhoto(chatId, file);
      content.photo = photoData;
      type = text ? 'mixed' : 'photo';
    }
    if (text) {
      content.text = text;
    }
    const { data: message, error } = await supabase
      .from('messages')
      .insert({
        chat_id: chatId,
        sender_id: user.id,
        type,
        content,
      })
      .select()
      .single();

    if (error) {
      if (import.meta.env.DEV) {
        console.error('❌ Error inserting message:', error);
        console.error('Error details:', {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
        });
      }
      throw error;
    }
    return message;
  },

  async uploadPhoto(chatId: string, file: File): Promise<MessageContent['photo']> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Not authenticated');

    const fileExt = file.name.split('.').pop();
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
    const filePath = `chat/${chatId}/${fileName}`;

    const { error: uploadError } = await supabase.storage
      .from('chat-photos')
      .upload(filePath, file, {
        cacheControl: '3600',
        upsert: false,
      });

    if (uploadError) {
      if (import.meta.env.DEV) {
        console.error('❌ Error uploading photo to storage:', uploadError);
      }
      throw uploadError;
    }

    const dimensions = await this.getImageDimensions(file);

    return {
      bucket: 'chat-photos',
      path: filePath,
      mime: file.type,
      width: dimensions.width,
      height: dimensions.height,
    };
  },
  async getImageDimensions(file: File): Promise<{ width: number; height: number }> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        resolve({ width: img.width, height: img.height });
      };
      
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Failed to load image'));
      };
      
      img.src = objectUrl;
    });
  },
  async getSignedUrl(path: string, expiresIn: number = SIGNED_URL_EXPIRY): Promise<string> {
    const { data, error } = await supabase.storage
      .from('chat-photos')
      .createSignedUrl(path, expiresIn);

    if (error) throw error;
    return data.signedUrl;
  },
  async getPhotoUrl(photo: MessageContent['photo']): Promise<string> {
    if (!photo) return '';
    
    if (photo.path) {
      return await this.getSignedUrl(photo.path);
    }
    if (photo.publicUrl && photo.publicUrl.startsWith('http')) {
      return photo.publicUrl;
    }
    
    return '';
  },

  transformToPayload(message: MessageWithSender): MessagePayload {
    const content: MessageContent = {
      text: message.content.text || undefined,
    };
    
    if (message.content.photo) {
      content.photo = {
        bucket: message.content.photo.bucket,
        path: message.content.photo.path,
        mime: message.content.photo.mime,
        width: message.content.photo.width,
        height: message.content.photo.height,
      };
    }
    
    return {
      chat_id: message.chat_id,
      message_id: message.id,
      type: message.type,
      sender: message.sender ? {
        id: message.sender.id,
        email: message.sender.email,
      } : {
        id: message.sender_id || '',
        email: 'Unknown',
      },
      content,
      created_at: message.created_at,
    };
  },
};

