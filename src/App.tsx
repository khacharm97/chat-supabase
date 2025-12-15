import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { User } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import { ErrorBoundary } from './components/ErrorBoundary';
import Navbar from './components/Navbar';
import AuthPage from './pages/AuthPage';
import ChatListPage from './pages/ChatListPage';
import ChatPage from './pages/ChatPage';

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center items-center h-screen">
        Loading...
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <BrowserRouter>
        {user && <Navbar />}
        <Routes>
          <Route
            path="/auth"
            element={user ? <Navigate to="/chats" replace /> : <AuthPage />}
          />
          <Route
            path="/chats"
            element={user ? <ChatListPage /> : <Navigate to="/auth" replace />}
          />
          <Route
            path="/chats/:chatId"
            element={user ? <ChatPage /> : <Navigate to="/auth" replace />}
          />
          <Route path="/" element={<Navigate to={user ? "/chats" : "/auth"} replace />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;

