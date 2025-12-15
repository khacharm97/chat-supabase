import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { chatService } from '../services/chatService';
import type { ChatWithParticipants } from '../types';

export default function ChatListPage() {
  const navigate = useNavigate();
  const [chats, setChats] = useState<ChatWithParticipants[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [otherUserEmail, setOtherUserEmail] = useState('');
  const [creatingChat, setCreatingChat] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      setCurrentUserId(user?.id || null);
    });

    loadChats();
    const channel = supabase
      .channel('chats_changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chats',
        },
        () => {
          loadChats();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chat_participants',
        },
        () => {
          loadChats();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const loadChats = async () => {
    try {
      setLoading(true);
      const data = await chatService.listMyChats();
      setChats(data);
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to load chats';
      setError(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otherUserEmail.trim()) return;

    try {
      setCreatingChat(true);
      const chatId = await chatService.createOrGetDirectChat(otherUserEmail.trim());
      setOtherUserEmail('');
      navigate(`/chats/${chatId}`);
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to create chat';
      setError(errorMessage);
    } finally {
      setCreatingChat(false);
    }
  };

  if (loading) {
    return (
      <div className="p-5 text-center">
        Loading chats...
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto p-5">
      <h1 className="mb-6">Chats</h1>

      {error && (
        <div className="p-3 bg-red-100 text-red-700 rounded mb-4">
          {error}
        </div>
      )}

      <form onSubmit={handleCreateChat} className="mb-6">
        <div className="flex gap-2">
          <input
            type="email"
            value={otherUserEmail}
            onChange={(e) => setOtherUserEmail(e.target.value)}
            placeholder="Enter user email to start chat"
            className="flex-1"
          />
          <button
            type="submit"
            disabled={creatingChat}
            className="bg-blue-600 text-white"
          >
            {creatingChat ? 'Creating...' : 'New Chat'}
          </button>
        </div>
      </form>

      <div className="flex flex-col gap-2">
        {chats.length === 0 ? (
          <div className="text-center py-10 text-gray-600">
            No chats yet. Start a new chat above!
          </div>
        ) : (
          chats.map((chat) => {
            const displayName = chat.is_direct && chat.other_user
              ? chat.other_user.email
              : `Chat ${chat.id.slice(0, 8)}`;
            const isPinned = chat.participants.some(
              p => p.user_id === currentUserId && p.pinned_at
            );

            return (
              <div
                key={chat.id}
                onClick={() => navigate(`/chats/${chat.id}`)}
                className={`p-4 bg-white rounded-lg cursor-pointer flex items-center gap-3 hover:bg-gray-50 transition-colors ${
                  isPinned ? 'border-2 border-blue-600' : 'border border-gray-300'
                }`}
              >
                <ChevronRight className="h-5 w-5 text-gray-400 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <strong className="truncate">{displayName}</strong>
                    {isPinned && <span className="text-xs text-blue-600 flex-shrink-0">📌</span>}
                  </div>
                  {chat.last_message_preview && (
                    <div className="text-sm text-gray-600 truncate">
                      {chat.last_message_preview}
                    </div>
                  )}
                  {chat.last_message_at && (
                    <div className="text-xs text-gray-500 mt-1">
                      {new Date(chat.last_message_at).toLocaleString()}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

