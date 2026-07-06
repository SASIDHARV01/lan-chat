import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import GoogleButton from '../components/GoogleButton';
import './Auth.css';

export default function Login({ onSwitchToRegister, onNeedVerify, onNeedPhone }) {
  const { login, loginWithGoogle } = useAuth();
  const [phone, setPhone]     = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]     = useState('');
  const [loading, setLoading]   = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!phone || !password) return setError('Phone and password are required');
    setLoading(true);
    try {
      await login(phone, password);
    } catch (err) {
      if (err.message === 'Email not verified') {
        onNeedVerify(null, '');
      } else {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleCredential(credential) {
    setError('');
    setGoogleLoading(true);
    try {
      const data = await loginWithGoogle(credential);
      if (data?.needsPhone) {
        onNeedPhone(data.tempToken, data.name, data.email);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setGoogleLoading(false);
    }
  }

  return (
    <motion.div
      className="auth-card"
      initial={{ opacity: 0, y: 16, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
    >
      <div className="auth-logo">
        <span className="logo-icon">⬡</span>
        <span className="logo-text">LAN Chat</span>
      </div>
      <h1 className="auth-title">Welcome back</h1>
      <p className="auth-sub">Sign in to chat with people on your WiFi</p>

      <div className="google-slot">
        <GoogleButton onCredential={handleGoogleCredential} text="signin_with" />
        {googleLoading && <div className="google-loading">Signing in…</div>}
      </div>

      <div className="divider"><span>or</span></div>

      <form onSubmit={handleSubmit} className="auth-form">
        {error && (
          <motion.div className="error-msg" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
            {error}
          </motion.div>
        )}

        <div className="field">
          <label>Phone Number</label>
          <input
            type="tel"
            placeholder="+91 98765 43210"
            value={phone}
            onChange={e => setPhone(e.target.value)}
            autoFocus
          />
        </div>

        <div className="field">
          <label>Password</label>
          <input
            type="password"
            placeholder="Your password"
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
        </div>

        <motion.button
          type="submit"
          className="btn-primary"
          disabled={loading}
          whileTap={{ scale: 0.97 }}
        >
          {loading ? 'Signing in…' : 'Sign In'}
        </motion.button>

        <p className="auth-switch">
          New here?{' '}
          <button type="button" className="link-btn" onClick={onSwitchToRegister}>
            Create account
          </button>
        </p>
      </form>

      <div className="lan-badge">
        📶 Only people on your current WiFi network can chat with you
      </div>
    </motion.div>
  );
}
