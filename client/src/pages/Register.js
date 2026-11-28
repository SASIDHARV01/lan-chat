import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import GoogleButton, { googleAvailable } from '../components/GoogleButton';
import Icon from '../components/Icon';
import './Auth.css';

export default function Register({ onSwitchToLogin, onNeedVerify, onNeedPhone }) {
  const { register, loginWithGoogle, apiFetch } = useAuth();
  const [form, setForm] = useState({ name: '', phone: '', email: '', password: '', confirm: '', inviteCode: '' });
  const [error, setError]   = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  const [signupMode, setSignupMode] = useState(null);
  const [configAttempt, setConfigAttempt] = useState(0);
  const inviteSignup = signupMode === 'invite';

  useEffect(() => {
    const controller = new AbortController();
    apiFetch('/api/ping', { signal: controller.signal })
      .then(data => setSignupMode(data.signupMode || 'email'))
      .catch(() => {
        if (!controller.signal.aborted) setSignupMode('unavailable');
      });
    return () => controller.abort();
  }, [apiFetch, configAttempt]);

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');

    if (signupMode !== 'email' && signupMode !== 'invite') return;
    if (!form.name || !form.phone || !form.password || (inviteSignup ? !form.inviteCode : !form.email)) {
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
      const data = await register(form.phone, form.email, form.name, form.password, form.inviteCode);
      if (!data.token) onNeedVerify(data.userId, form.email);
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
      exit={{ opacity: 0, y: -5 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
    >
      <div className="auth-logo">
        <span className="brand-mark"><Icon name="wifi" size={22} /></span>
        <span className="logo-text">LanChat</span>
      </div>
      <h1 className="auth-title">Create account</h1>
      <p className="auth-sub">{inviteSignup ? 'Use the invite code from your LanChat host.' : 'Create a profile for your local chat.'}</p>

      {googleAvailable && <>
        <div className="google-slot">
          <GoogleButton onCredential={handleGoogleCredential} text="signup_with" />
          {googleLoading && <div className="google-loading">Setting up your account…</div>}
        </div>

        <div className="divider"><span>or</span></div>
      </>}

      <form onSubmit={handleSubmit} className="auth-form">
        {error && (
          <motion.div className="error-msg" role="alert" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
            {error}
          </motion.div>
        )}

        <div className="field">
          <label htmlFor="registration-name">Full Name</label>
          <input id="registration-name" autoComplete="name" type="text" placeholder="Sasidhar" value={form.name} onChange={set('name')} autoFocus />
        </div>

        <div className="field">
          <label htmlFor="registration-phone">Phone Number</label>
          <input id="registration-phone" autoComplete="tel" type="tel" placeholder="+91 98765 43210" value={form.phone} onChange={set('phone')} />
        </div>

        {signupMode === 'email' && <div className="field">
          <label htmlFor="registration-email">Email (for verification)</label>
          <input id="registration-email" autoComplete="email" type="email" placeholder="you@example.com" value={form.email} onChange={set('email')} />
        </div>}
        {inviteSignup && <div className="field">
          <label htmlFor="registration-invite">Invite code</label>
          <input id="registration-invite" autoComplete="off" type="password" value={form.inviteCode} onChange={set('inviteCode')} required />
        </div>}

        <div className="field">
          <label htmlFor="registration-password">Password</label>
          <input id="registration-password" autoComplete="new-password" type="password" placeholder="At least 6 characters" value={form.password} onChange={set('password')} />
        </div>

        <div className="field">
          <label htmlFor="registration-confirm">Confirm Password</label>
          <input id="registration-confirm" autoComplete="new-password" type="password" placeholder="Repeat password" value={form.confirm} onChange={set('confirm')} />
        </div>

        {signupMode === 'unavailable' && <div className="error-msg" role="alert">
          Could not check signup settings.{' '}<button type="button" className="link-btn" onClick={() => { setSignupMode(null); setConfigAttempt(value => value + 1); }}>Retry</button>
        </div>}
        <motion.button type="submit" className="btn-primary" disabled={loading || !signupMode || signupMode === 'unavailable'} whileTap={{ scale: 0.97 }}>
          {!signupMode ? 'Checking signup…' : loading ? 'Creating account…' : 'Create account'}
        </motion.button>

        <p className="auth-switch">
          Already have an account?{' '}
          <button type="button" className="link-btn" onClick={onSwitchToLogin}>Sign in</button>
        </p>
      </form>
    </motion.div>
  );
}
