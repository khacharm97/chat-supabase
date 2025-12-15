import { useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { Button } from './ui/button';
import { MessageSquare, LogOut } from 'lucide-react';

export default function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    navigate('/auth');
  };

  const isChatsPage = location.pathname === '/chats' || location.pathname.startsWith('/chats/');

  return (
    <nav className="border-b bg-white shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16">
          <div className="flex items-center gap-4">
            <button
              onClick={() => navigate('/chats')}
              className="flex items-center gap-2 text-xl font-semibold text-gray-900 hover:text-blue-600 transition-colors"
            >
              <MessageSquare className="h-6 w-6" />
              <span>Chat App</span>
            </button>
            {isChatsPage && (
              <Button
                variant="ghost"
                onClick={() => navigate('/chats')}
                className="text-gray-700 hover:text-blue-600"
              >
                Chats
              </Button>
            )}
          </div>
          <Button
            variant="destructive"
            size="sm"
            onClick={handleSignOut}
            className="flex items-center gap-2"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </Button>
        </div>
      </div>
    </nav>
  );
}

