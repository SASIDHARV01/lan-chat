import React, { useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthContext';
import Login from './pages/Login';
import Register from './pages/Register';
import VerifyEmail from './pages/VerifyEmail';
import CompleteProfile from './pages/CompleteProfile';
import Chat from './pages/Chat';
import Icon from './components/Icon';
import { getServerURL } from './utils/serverURL';
import './pages/Auth.css';

const SERVER_URL = getServerURL();

function AppRoutes() {
  const { user, ready } = useAuth();

  if (!ready) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: 'var(--text-muted)' }}>
        Loading…
      </div>
    );
  }

  return user ? <Chat serverURL={SERVER_URL} /> : <Authentication />;
}

function Authentication() {
  const [screen, setScreen] = useState('login');
  const [pendingVerify, setPendingVerify] = useState({ userId: null, email: '' });
  const [pendingPhone, setPendingPhone] = useState({ tempToken: null, name: '', email: '' });

  const needPhone = (tempToken, name, email) => {
    setPendingPhone({ tempToken, name, email });
    setScreen('phone');
  };
  const needVerify = (userId, email) => {
    setPendingVerify({ userId, email });
    setScreen('verify');
  };

  return (
    <main className="auth-wrapper">
      <div className="auth-layout">
        <div className="auth-intro">
          <div className="auth-signal" aria-hidden="true"><Icon name="wifi" size={39} /></div>
          <h2>Chat on your local network</h2>
          <p>Join a room or message someone on the same LAN.</p>
        </div>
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
    </main>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider serverURL={SERVER_URL}>
        <AppRoutes />
      </AuthProvider>
    </MotionConfig>
  );
}
