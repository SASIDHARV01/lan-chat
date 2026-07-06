import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthContext';
import Login from './pages/Login';
import Register from './pages/Register';
import VerifyEmail from './pages/VerifyEmail';
import CompleteProfile from './pages/CompleteProfile';
import Chat from './pages/Chat';
import { getServerURL } from './utils/serverURL';
import './pages/Auth.css';

const SERVER_URL = getServerURL();

function AppRoutes() {
  const { user, ready } = useAuth();
  const [screen, setScreen] = useState('login'); // login | register | verify | phone
  const [pendingVerify, setPendingVerify] = useState({ userId: null, email: '' });
  const [pendingPhone, setPendingPhone] = useState({ tempToken: null, name: '', email: '' });

  if (!ready) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: 'var(--text-muted)' }}>
        Loading…
      </div>
    );
  }

  if (user) {
    return (
      <AnimatePresence mode="wait">
        <motion.div
          key="chat"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4 }}
          style={{ height: '100vh' }}
        >
          <Chat serverURL={SERVER_URL} />
        </motion.div>
      </AnimatePresence>
    );
  }

  const needPhone = (tempToken, name, email) => {
    setPendingPhone({ tempToken, name, email });
    setScreen('phone');
  };
  const needVerify = (userId, email) => {
    setPendingVerify({ userId, email });
    setScreen('verify');
  };

  return (
    <div className="auth-wrapper">
      <AnimatePresence mode="wait">
        {screen === 'phone' && (
          <CompleteProfile key="phone" {...pendingPhone} />
        )}
        {screen === 'verify' && (
          <VerifyEmail key="verify" userId={pendingVerify.userId} email={pendingVerify.email} />
        )}
        {screen === 'register' && (
          <Register
            key="register"
            onSwitchToLogin={() => setScreen('login')}
            onNeedVerify={needVerify}
            onNeedPhone={needPhone}
          />
        )}
        {screen === 'login' && (
          <Login
            key="login"
            onSwitchToRegister={() => setScreen('register')}
            onNeedVerify={needVerify}
            onNeedPhone={needPhone}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider serverURL={SERVER_URL}>
      <AppRoutes />
    </AuthProvider>
  );
}
