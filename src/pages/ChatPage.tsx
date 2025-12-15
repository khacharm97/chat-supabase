import { useEffect, useState, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { IoIosSend } from 'react-icons/io';
import { IoMdAttach } from 'react-icons/io';
import { AiOutlineLoading } from 'react-icons/ai';
import { supabase } from '../lib/supabase';
import { messageService } from '../services/messageService';
import { pinService } from '../services/pinService';
import { chatService } from '../services/chatService';
import ChatImage from '../components/ChatImage';
import { FILE_UPLOAD, MESSAGES } from '../lib/constants';
import type { MessageWithSender, ChatWithParticipants } from '../types';

const getInitials = (email: string): string => {
  if (!email) return '??';
  const parts = email.split('@')[0];
  if (parts.length >= 2) {
    return parts.substring(0, 2).toUpperCase();
  }
  return parts.substring(0, 1).toUpperCase() + (parts.substring(1, 2)?.toUpperCase() || parts.substring(0, 1).toUpperCase());
};

const getAvatarColor = (email: string): string => {
  if (!email) return '#6c757d';
  
  const colors = [
    '#007bff', '#28a745', '#dc3545', '#ffc107', '#17a2b8',
    '#6f42c1', '#e83e8c', '#fd7e14', '#20c997', '#6610f2',
    '#0d6efd', '#198754', '#dc2626', '#f59e0b', '#06b6d4',
  ];
  
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = email.charCodeAt(i) + ((hash << 5) - hash);
  }
  
  return colors[Math.abs(hash) % colors.length];
};

export default function ChatPage() {
  const { chatId } = useParams<{ chatId: string }>();
  const navigate = useNavigate();
  const [chat, setChat] = useState<ChatWithParticipants | null>(null);
  const [messages, setMessages] = useState<MessageWithSender[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<MessageWithSender[]>([]);
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPinned, setShowPinned] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesTopRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const scrollLoadTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!chatId) return;

    supabase.auth.getUser().then(({ data: { user } }) => {
      setCurrentUserId(user?.id || null);
    });

    loadChat();
    loadPinnedMessages();

    const messagesChannel = supabase
      .channel(`chat:${chatId}:messages`, {
        config: {
          broadcast: { self: true },
        },
      })
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `chat_id=eq.${chatId}`,
        },
        async (payload) => {
          const messageId = payload.new.id as string;
          
          const { data: newMessage, error: fetchError } = await supabase
            .from('messages')
            .select(`
              *,
              profiles!messages_sender_id_fkey (
                id,
                email,
                created_at
              )
            `)
            .eq('id', messageId)
            .single();

          if (fetchError) {
            if (import.meta.env.DEV) {
              console.error('Error fetching new message:', fetchError);
            }
            return;
          }

          if (newMessage) {
            setMessages((prev) => {
              const exists = prev.some(m => m.id === messageId);
              if (exists) {
                return prev.map(m => 
                  m.id === messageId 
                    ? { ...newMessage, sender: newMessage.profiles }
                    : m
                );
              }
              return [...prev, {
                ...newMessage,
                sender: newMessage.profiles,
              }];
            });
          }
        }
      )
      .subscribe();

    const pinnedChannel = supabase
      .channel(`chat:${chatId}:pinned`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'pinned_messages',
          filter: `chat_id=eq.${chatId}`,
        },
        () => {
          loadPinnedMessages();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(messagesChannel);
      supabase.removeChannel(pinnedChannel);
      if (scrollLoadTimeoutRef.current) {
        clearTimeout(scrollLoadTimeoutRef.current);
      }
    };
  }, [chatId]);

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const loadChat = async () => {
    if (!chatId) return;
    try {
      const data = await chatService.getChat(chatId);
      setChat(data);
      loadMessages();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const loadMessages = async (reset: boolean = true) => {
    if (!chatId) return;
    try {
      if (reset) {
        setLoading(true);
        setHasMoreMessages(true);
        setNextCursor(undefined);
      } else {
        setLoadingMore(true);
      }

      const result = await messageService.listMessages(chatId, MESSAGES.DEFAULT_LIMIT, reset ? undefined : nextCursor);
      
      if (reset) {
        setMessages(result.messages);
        setTimeout(() => scrollToBottom(), 100);
      } else {
        const container = messagesContainerRef.current;
        const previousScrollHeight = container?.scrollHeight || 0;
        const previousScrollTop = container?.scrollTop || 0;
        
        setMessages((prev) => [...result.messages, ...prev]);
        
        requestAnimationFrame(() => {
          if (container) {
            const newScrollHeight = container.scrollHeight;
            const scrollDifference = newScrollHeight - previousScrollHeight;
            container.scrollTop = previousScrollTop + scrollDifference;
          }
        });
      }
      
      setHasMoreMessages(result.hasMore);
      setNextCursor(result.nextCursor);
      
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to load messages';
      setError(errorMessage);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  const loadMoreMessages = async () => {
    if (!hasMoreMessages || loadingMore || !nextCursor) return;
    await loadMessages(false);
  };

  const loadPinnedMessages = async () => {
    if (!chatId) return;
    try {
      const data = await pinService.listPinned(chatId);
      setPinnedMessages(data);
    } catch (err: unknown) {
      if (import.meta.env.DEV) {
        console.error('Error loading pinned messages:', err);
      }
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatId || (!text.trim() && !file)) return;

    try {
      setSending(true);
      setError(null);
      
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const tempId = `temp-${Date.now()}`;
      const optimisticMessage: MessageWithSender = {
        id: tempId,
        chat_id: chatId,
        sender_id: user.id,
        type: file ? (text.trim() ? 'mixed' : 'photo') : 'text',
        content: {
          text: text.trim() || undefined,
          photo: file ? {
            bucket: 'chat-photos',
            path: `chat/${chatId}/${tempId}`,
            mime: file.type,
            width: 0,
            height: 0,
            publicUrl: URL.createObjectURL(file),
          } : undefined,
        },
        created_at: new Date().toISOString(),
        sender: {
          id: user.id,
          email: user.email || '',
          created_at: new Date().toISOString(),
        },
        uploading: !!file,
      };

      setMessages((prev) => [...prev, optimisticMessage]);
      scrollToBottom();

      const sentMessage = await messageService.sendMessage({
        chatId,
        text: text.trim() || undefined,
        file: file || undefined,
      });

      const { data: realMessage } = await supabase
        .from('messages')
        .select(`
          *,
          profiles!messages_sender_id_fkey (
            id,
            email,
            created_at
          )
        `)
        .eq('id', sentMessage.id)
        .single();

      const optimisticMsg = messages.find((msg) => msg.id === tempId);
      if (optimisticMsg?.content.photo?.publicUrl?.startsWith('blob:')) {
        URL.revokeObjectURL(optimisticMsg.content.photo.publicUrl);
      }

      if (realMessage) {
        setMessages((prev) => {
          // Remove optimistic message and add real one, avoiding duplicates
          const filtered = prev.filter((msg) => msg.id !== tempId);
          const exists = filtered.some((msg) => msg.id === realMessage.id);
          if (!exists) {
            return [...filtered, { ...realMessage, sender: realMessage.profiles }];
          }
          return filtered.map((msg) =>
            msg.id === realMessage.id ? { ...realMessage, sender: realMessage.profiles } : msg
          );
        });
      } else {
        await loadMessages();
      }

      setText('');
      setFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to send message';
      setError(errorMessage);
      
      // Clean up optimistic messages and their blob URLs
      setMessages((prev) => {
        const filtered = prev.filter((msg) => {
          if (msg.id.startsWith('temp-')) {
            // Clean up blob URL before removing
            if (msg.content.photo?.publicUrl?.startsWith('blob:')) {
              URL.revokeObjectURL(msg.content.photo.publicUrl);
            }
            return false;
          }
          return true;
        });
        return filtered;
      });
      
      await loadMessages();
    } finally {
      setSending(false);
    }
  };

  const handlePin = async (messageId: string) => {
    if (!chatId) return;
    try {
      await pinService.pinMessage(chatId, messageId);
      await loadPinnedMessages();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleUnpin = async (messageId: string) => {
    if (!chatId) return;
    try {
      await pinService.unpinMessage(chatId, messageId);
      await loadPinnedMessages();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const isPinned = (messageId: string) => {
    return pinnedMessages.some((pm) => pm.id === messageId);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) {
      setFile(null);
      return;
    }

    // Validate file type
    if (!FILE_UPLOAD.ALLOWED_TYPES.includes(selectedFile.type as typeof FILE_UPLOAD.ALLOWED_TYPES[number])) {
      setError(`Only image files are allowed (${FILE_UPLOAD.ALLOWED_EXTENSIONS.join(', ')})`);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    // Validate file size
    if (selectedFile.size > FILE_UPLOAD.MAX_SIZE) {
      setError(`File size must be less than ${FILE_UPLOAD.MAX_SIZE / (1024 * 1024)}MB`);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    setFile(selectedFile);
    setError(null);
  };

  // Cleanup blob URLs when component unmounts or messages change
  useEffect(() => {
    return () => {
      messages.forEach((msg) => {
        if (msg.content.photo?.publicUrl && msg.content.photo.publicUrl.startsWith('blob:')) {
          URL.revokeObjectURL(msg.content.photo.publicUrl);
        }
      });
    };
  }, [messages]);

  if (loading) {
    return (
      <div className="p-5 text-center">
        Loading chat...
      </div>
    );
  }

  if (!chat) {
    return (
      <div className="p-5">
        <div className="mb-4">
          <button onClick={() => navigate('/chats')} className="bg-gray-600 text-white">
            ← Back
          </button>
        </div>
        <div>Chat not found</div>
      </div>
    );
  }
  const displayName = chat.is_direct && chat.other_user
    ? chat.other_user.email
    : `Chat ${chat.id.slice(0, 8)}`;

  return (
    <div className="max-w-4xl mx-auto p-5 flex flex-col" style={{ height: 'calc(100vh - 4rem)' }}>
      <div className="mb-4">
        <div className="flex justify-between items-center">
          <div className="flex items-center gap-3">
            {chat.is_direct && chat.other_user && (
              <div
                className="w-12 h-12 rounded-full text-white flex items-center justify-center text-lg font-bold"
                style={{ backgroundColor: getAvatarColor(chat.other_user.email) }}
                title={chat.other_user.email}
              >
                {getInitials(chat.other_user.email)}
              </div>
            )}
            <h1 className="m-0">{displayName}</h1>
          </div>
          <button
            onClick={() => setShowPinned(!showPinned)}
            className={`${showPinned ? 'bg-blue-600' : 'bg-gray-600'} text-white`}
            aria-label={showPinned ? 'Hide pinned messages' : 'Show pinned messages'}
            title={showPinned ? 'Hide pinned messages' : 'Show pinned messages'}
          >
            {showPinned ? 'Hide' : 'Show'} Pinned ({pinnedMessages.length})
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-100 text-red-700 rounded mb-4">
          {error}
        </div>
      )}

      {showPinned && (
        <div className="mb-4 p-4 bg-yellow-100 rounded-lg max-h-[200px] overflow-y-auto">
          <h3 className="mb-3">📌 Pinned Messages</h3>
          {pinnedMessages.length === 0 ? (
            <div className="text-gray-600">No pinned messages</div>
          ) : (
            <div className="flex flex-col gap-2">
              {pinnedMessages.map((msg) => (
                <div key={msg.id} className="p-2 bg-white rounded">
                  <div className="text-xs text-gray-600 mb-1">
                    {msg.sender?.email || 'Unknown'} • {new Date(msg.created_at).toLocaleString()}
                  </div>
                  <div>{msg.content.text || (msg.type === 'photo' ? '📷 Photo' : '📷 Photo + Text')}</div>
                  {msg.content.photo && (
                    <div className="relative">
                      {msg.uploading && (
                        <div className="absolute inset-0 bg-black/50 rounded flex items-center justify-center z-10">
                          <div className="flex flex-col items-center gap-2">
                            <AiOutlineLoading className="animate-spin text-white text-lg" />
                            <span className="text-xs text-white">Uploading...</span>
                          </div>
                        </div>
                      )}
                      <ChatImage
                        photo={msg.content.photo}
                        className="max-w-[200px] max-h-[200px] mt-2 rounded"
                        alt={`Photo message from ${msg.sender?.email || 'user'}`}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div 
        ref={messagesContainerRef}
        className="flex-1 overflow-y-auto p-4 bg-gray-50 rounded-lg mb-4"
        onScroll={(e) => {
          const target = e.target as HTMLDivElement;
          // Load more when scrolled near the top (within 200px)
          if (target.scrollTop < 200 && hasMoreMessages && !loadingMore && nextCursor) {
            // Debounce to prevent multiple rapid calls
            if (scrollLoadTimeoutRef.current) {
              clearTimeout(scrollLoadTimeoutRef.current);
            }
            scrollLoadTimeoutRef.current = setTimeout(() => {
              loadMoreMessages();
            }, 100);
          }
        }}
      >
        {loadingMore && (
          <div className="text-center py-2 mb-2">
            <AiOutlineLoading className="animate-spin inline-block text-gray-500" />
            <span className="ml-2 text-sm text-gray-500">Loading older messages...</span>
          </div>
        )}
        {messages.length === 0 ? (
          <div className="text-center text-gray-600 py-10">
            No messages yet. Start the conversation!
          </div>
        ) : (
          <>
            <div ref={messagesTopRef} />
            {messages.map((msg) => {
              const isMyMessage = msg.sender_id === currentUserId;
              
              return (
              <div
                key={msg.id}
                className={`mb-4 flex items-end ${isMyMessage ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[70%] p-3 rounded-xl flex flex-col gap-2 relative ${
                    isMyMessage 
                      ? 'bg-blue-600 text-white rounded-tr-sm' 
                      : 'bg-white text-black rounded-tl-sm'
                  }`}
                >
                  {msg.content.text && (
                    <div className="break-words">{msg.content.text}</div>
                  )}
                  {msg.content.photo && (
                    <div className="relative">
                      {msg.uploading && (
                        <div className="absolute inset-0 bg-black/50 rounded-lg flex items-center justify-center z-10">
                          <div className="flex flex-col items-center gap-2">
                            <AiOutlineLoading className="animate-spin text-white text-xl" />
                            <span className="text-xs text-white">Uploading...</span>
                          </div>
                        </div>
                      )}
                      <ChatImage
                        photo={msg.content.photo}
                        className="max-w-[250px] max-h-[250px] rounded-lg"
                        alt={`Photo message from ${msg.sender?.email || 'user'}`}
                      />
                    </div>
                  )}
                  <div className={`text-[10px] self-end mt-1 ${
                    isMyMessage ? 'text-white/70' : 'text-gray-500'
                  }`}>
                    {new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </div>
                  <button
                    onClick={() => isPinned(msg.id) ? handleUnpin(msg.id) : handlePin(msg.id)}
                    className={`absolute top-1 right-1 border-none rounded px-1.5 py-0.5 text-[10px] cursor-pointer opacity-70 hover:opacity-100 ${
                      isMyMessage ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-800'
                    }`}
                    title={isPinned(msg.id) ? 'Unpin message' : 'Pin message'}
                    aria-label={isPinned(msg.id) ? 'Unpin message' : 'Pin message'}
                  >
                    {isPinned(msg.id) ? '📌' : '📍'}
                  </button>
                </div>
              </div>
              );
            })}
          </>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSend} className="flex flex-col gap-2">
        {file && (
          <div className="p-2 bg-gray-200 rounded flex justify-between items-center">
            <span className="text-sm">📎 {file.name}</span>
            <button
              type="button"
              onClick={() => {
                setFile(null);
                if (fileInputRef.current) fileInputRef.current.value = '';
              }}
              className="bg-red-600 text-white px-2 py-1 text-xs"
            >
              Remove
            </button>
          </div>
        )}
        <div className="flex gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept={FILE_UPLOAD.ALLOWED_TYPES.join(',')}
            onChange={handleFileSelect}
            className="hidden"
            aria-label="Attach image"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="bg-gray-600 text-white w-11 h-11 rounded-full flex items-center justify-center border-none cursor-pointer text-xl"
            title="Attach image"
            aria-label="Attach image"
          >
            <IoMdAttach />
          </button>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Type a message..."
            rows={2}
            className="flex-1 resize-none"
          />
          <button
            type="submit"
            disabled={sending || (!text.trim() && !file)}
            className={`bg-blue-600 text-white w-11 h-11 rounded-full flex items-center justify-center border-none text-xl ${
              sending || (!text.trim() && !file) 
                ? 'cursor-not-allowed opacity-60' 
                : 'cursor-pointer'
            }`}
            title={sending ? 'Sending...' : 'Send message'}
          >
            {sending ? (
              <AiOutlineLoading 
                className="text-xl animate-spin" 
              />
            ) : (
              <IoIosSend />
            )}
          </button>
        </div>
      </form>
    </div>
  );
}

