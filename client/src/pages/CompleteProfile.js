import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import Icon from '../components/Icon';
import './Auth.css';

export default function CompleteProfile({ tempToken, name, email }) {
  const { completeGoogleProfile } = useAuth();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!phone) return setError('Phone number is required');
    setLoading(true);
    try {
      await completeGoogleProfile(tempToken, phone);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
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
      <div className="verify-icon">📱</div>
      <h1 className="auth-title">One last step</h1>
      <p className="auth-sub">
        Hi <strong style={{ color: 'var(--accent)' }}>{name}</strong>! Add a phone number
        to finish setting up <strong style={{ color: 'var(--accent)' }}>{email}</strong>.
      </p>

      <form onSubmit={handleSubmit} className="auth-form">
        {error && (
          <motion.div className="error-msg" role="alert" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>
            {error}
          </motion.div>
        )}

        <div className="field">
          <label htmlFor="profile-phone">Phone number</label>
          <input
            id="profile-phone" type="tel" autoComplete="tel"
            placeholder="+91 98765 43210"
            value={phone}
            onChange={e => setPhone(e.target.value)}
            autoFocus
          />
        </div>

        <motion.button type="submit" className="btn-primary" disabled={loading} whileTap={{ scale: 0.97 }}>
          {loading ? 'Finishing up…' : 'Finish Setting Up'}
        </motion.button>
      </form>
    </motion.div>
  );
}
