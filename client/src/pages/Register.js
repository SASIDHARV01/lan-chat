import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import GoogleButton from '../components/GoogleButton';
import './Auth.css';

export default function Register({ onSwitchToLogin, onNeedVerify, onNeedPhone }) {
  const { register, loginWithGoogle } = useAuth();
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '', confirm: '' });
  const [error, setError]   = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    if (!form.name || !form.phone || !form.email || !form.password) {
      return setError('All fields are required');
    }
    if (form.password !== form.confirm) {
      return setError('Passwords do not match');
    }
    if (form.password.length < 6) {
      return setError('Password must be at least 6 characters');
    }

    setLoading(true);
    try {
      const data = await register(form.phone, form.email, form.name, form.password);
      onNeedVerify(data.userId, form.email);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleCredential(credential) {
    setError('');
    setGoogleLoading(true);
    try {
      const data = await loginWithGoogle(credential);
      if (data?.needsPhone) onNeedPhone(data.tempToken, data.name, data.email);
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
      <h1 className="auth-title">Create account</h1>
      <p className="auth-sub">You'll only ever chat with people on your WiFi</p>

      <div className="google-slot">
        <GoogleButton onCredential={handleGoogleCredential} text="signup_with" />
        {googleLoading && <div className="google-loading">Setting up your account…</div>}
      </div>

      <div className="divider"><span>or</span></div>

      <form onSubmit={handleSubmit} className="auth-form">
        {error && (
          <motion.div className="error-msg" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
            {error}
          </motion.div>
        )}

        <div className="field">
          <label>Full Name</label>
          <input type="text" placeholder="Sasidhar" value={form.name} onChange={set('name')} autoFocus />
        </div>

        <div className="field">
          <label>Phone Number</label>
          <input type="tel" placeholder="+91 98765 43210" value={form.phone} onChange={set('phone')} />
        </div>

        <div className="field">
          <label>Email (for verification)</label>
          <input type="email" placeholder="you@example.com" value={form.email} onChange={set('email')} />
        </div>

        <div className="field">
          <label>Password</label>
          <input type="password" placeholder="At least 6 characters" value={form.password} onChange={set('password')} />
        </div>

        <div className="field">
          <label>Confirm Password</label>
          <input type="password" placeholder="Repeat password" value={form.confirm} onChange={set('confirm')} />
        </div>

        <motion.button type="submit" className="btn-primary" disabled={loading} whileTap={{ scale: 0.97 }}>
          {loading ? 'Creating account…' : 'Create Account'}
        </motion.button>

        <p className="auth-switch">
          Already have an account?{' '}
          <button type="button" className="link-btn" onClick={onSwitchToLogin}>Sign in</button>
        </p>
      </form>
    </motion.div>
  );
}
