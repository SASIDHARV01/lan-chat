import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import Icon from '../components/Icon';
import './Auth.css';

export default function VerifyEmail({ userId, email }) {
  const { verifyEmail, resendOtp } = useAuth();
  const [otp, setOtp]     = useState(['', '', '', '', '', '']);
  const [error, setError]   = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const inputs = useRef([]);

  useEffect(() => {
    if (resendCooldown > 0) {
      const t = setTimeout(() => setResendCooldown(c => c - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [resendCooldown]);

  function handleOtpChange(i, val) {
    const clean = val.replace(/\D/g, '').slice(-1);
    const next = [...otp];
    next[i] = clean;
    setOtp(next);
    if (clean && i < 5) inputs.current[i + 1]?.focus();
  }

  function handleKeyDown(i, e) {
    if (e.key === 'Backspace' && !otp[i] && i > 0) {
      inputs.current[i - 1]?.focus();
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const code = otp.join('');
    if (code.length < 6) return setError('Enter all 6 digits');
    setError('');
    setLoading(true);
    try {
      await verifyEmail(userId, code);
    } catch (err) {
      setError(err.message);
      setOtp(['', '', '', '', '', '']);
      inputs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  }

  async function handleResend() {
    setError('');
    try {
      await resendOtp(userId);
      setSuccess('New code sent to your email!');
      setResendCooldown(60);
      setTimeout(() => setSuccess(''), 4000);
    } catch (err) {
      setError(err.message);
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

      <div className="verify-icon">✉️</div>
      <h1 className="auth-title">Check your email</h1>
      <p className="auth-sub">
        We sent a 6-digit code to<br />
        <strong style={{ color: 'var(--accent)' }}>{email}</strong>
      </p>

      <form onSubmit={handleSubmit} className="auth-form">
        {error   && <motion.div className="error-msg" role="alert" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }}>{error}</motion.div>}
        {success && <motion.div className="success-msg" role="status" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>{success}</motion.div>}

        <div className="otp-grid">
          {otp.map((digit, i) => (
            <input
              key={i}
              ref={el => inputs.current[i] = el}
              type="text"
              inputMode="numeric"
              aria-label={`Verification code digit ${i + 1}`}
              maxLength={1}
              value={digit}
              onChange={e => handleOtpChange(i, e.target.value)}
              onKeyDown={e => handleKeyDown(i, e)}
              onFocus={e => e.target.select()}
              className="otp-box"
              autoFocus={i === 0}
            />
          ))}
        </div>

        <motion.button type="submit" className="btn-primary" disabled={loading} whileTap={{ scale: 0.97 }}>
          {loading ? 'Verifying…' : 'Verify Email'}
        </motion.button>

        <p className="auth-switch">
          Didn't receive the code?{' '}
          <button
            type="button"
            className="link-btn"
            onClick={handleResend}
            disabled={resendCooldown > 0}
          >
            {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
          </button>
        </p>
      </form>
    </motion.div>
  );
}
