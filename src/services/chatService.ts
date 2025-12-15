import { supabase } from '../lib/supabase';
import type { Chat, ChatWithParticipants, Profile } from '../types';

export const chatService = {
  async createOrGetDirectChat(otherUserEmail: string): Promise<string> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Not authenticated');

    const { data: otherProfile, error: profileError } = await supabase
      .from('public_profiles')
      .select('id')
      .eq('email', otherUserEmail)
      .single();

    if (profileError || !otherProfile) {
      throw new Error(`User with email ${otherUserEmail} not found`);
    }

    const { data, error } = await supabase.rpc('create_or_get_direct_chat', {
      user_a_id: user.id,
      user_b_id: otherProfile.id,
    });

    if (error) throw error;
    return data as string;
  },

  async listMyChats(): Promise<ChatWithParticipants[]> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Not authenticated');

    const { data: participants, error: participantsError } = await supabase
      .from('chat_participants')
      .select(`
        chat_id,
        pinned_at,
        chats (
          id,
          created_at,
          created_by,
          last_message_at,
          last_message_preview,
          is_direct
        )
      `)
      .eq('user_id', user.id)
      .order('pinned_at', { ascending: false, nullsFirst: false })
      .order('last_message_at', { 
        foreignTable: 'chats',
        ascending: false,
        nullsFirst: true 
      });

    if (participantsError) throw participantsError;

    const chatIds = participants?.map(p => p.chat_id) || [];

    if (chatIds.length === 0) return [];

    const { data: allParticipants, error: allParticipantsError } = await supabase
      .from('chat_participants')
      .select(`
        chat_id,
        user_id,
        role,
        joined_at,
        pinned_at,
        profiles!inner (
          id,
          email,
          created_at
        )
      `)
      .in('chat_id', chatIds);

    if (allParticipantsError) throw allParticipantsError;

    const chatsMap = new Map<string, ChatWithParticipants>();

    participants?.forEach((p: any) => {
      const chat = Array.isArray(p.chats) ? p.chats[0] : (p.chats as Chat | null);
      if (!chat) return;

      chatsMap.set(chat.id, {
        ...chat,
        participants: [],
        other_user: undefined,
      });
    });

    allParticipants?.forEach((p: any) => {
      const profile: Profile | null = Array.isArray(p.profiles) 
        ? (p.profiles[0] as Profile) 
        : (p.profiles as Profile | null);
      const chat = chatsMap.get(p.chat_id);
      if (chat && profile) {
        chat.participants.push({
          chat_id: p.chat_id,
          user_id: p.user_id,
          role: p.role,
          joined_at: p.joined_at,
          pinned_at: p.pinned_at,
          profile: profile,
        });
      }
    });

    const result = Array.from(chatsMap.values()).map(chat => {
      if (chat.is_direct && chat.participants.length === 2) {
        const otherUser = chat.participants.find(p => p.user_id !== user.id);
        if (otherUser) {
          chat.other_user = otherUser.profile;
        }
      }
      return chat;
    });

    return result.sort((a, b) => {
      const aPinned = a.participants.find(p => p.user_id === user.id)?.pinned_at;
      const bPinned = b.participants.find(p => p.user_id === user.id)?.pinned_at;
      
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      if (aPinned && bPinned) {
        return new Date(bPinned).getTime() - new Date(aPinned).getTime();
      }
      
      const aTime = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
      const bTime = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
      return bTime - aTime;
    });
  },

  async getChat(chatId: string): Promise<ChatWithParticipants | null> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Not authenticated');

    const { data: chat, error: chatError } = await supabase
      .from('chats')
      .select('*')
      .eq('id', chatId)
      .single();

    if (chatError || !chat) return null;

    const { data: participants, error: participantsError } = await supabase
      .from('chat_participants')
      .select(`
        chat_id,
        user_id,
        role,
        joined_at,
        pinned_at,
        profiles!inner (
          id,
          email,
          created_at
        )
      `)
      .eq('chat_id', chatId);

    if (participantsError) throw participantsError;

    const result: ChatWithParticipants = {
      ...chat,
      participants: participants?.map((p: any) => {
        const profile = Array.isArray(p.profiles) ? p.profiles[0] : (p.profiles as Profile);
        return {
          chat_id: p.chat_id,
          user_id: p.user_id,
          role: p.role,
          joined_at: p.joined_at,
          pinned_at: p.pinned_at,
          profile: profile,
        };
      }) || [],
    };

    if (result.is_direct && result.participants.length === 2) {
      const otherUser = result.participants.find(p => p.user_id !== user.id);
      if (otherUser) {
        result.other_user = otherUser.profile;
      }
    }

    return result;
  },
};

