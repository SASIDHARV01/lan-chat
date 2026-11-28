import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const AuthContext = createContext(null);

export function AuthProvider({ children, serverURL }) {
  const [user, setUser]   = useState(null);
  const [token, setToken] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const savedToken = localStorage.getItem('lanchat_token');
    const savedUser  = localStorage.getItem('lanchat_user');
    if (savedToken && savedUser) {
      try {
        const parsedUser = JSON.parse(savedUser);
        if (parsedUser?.id && parsedUser?.name) {
          setToken(savedToken);
          setUser(parsedUser);
        }
      } catch {
        localStorage.removeItem('lanchat_token');
        localStorage.removeItem('lanchat_user');
      }
    }
    setReady(true);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('lanchat_token');
    localStorage.removeItem('lanchat_user');
  }, []);

  const apiFetch = useCallback(async (path, options = {}) => {
    const res = await fetch(`${serverURL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers
      }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && token) logout();
      throw Object.assign(new Error(data.error || 'Request failed'), { data });
    }
    return data;
  }, [serverURL, token, logout]);

  function persistSession(data) {
    setToken(data.token);
    setUser(data.user);
    localStorage.setItem('lanchat_token', data.token);
    localStorage.setItem('lanchat_user', JSON.stringify(data.user));
  }

  async function login(phone, password) {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ phone, password })
    });
    persistSession(data);
    return data;
  }

  async function register(phone, email, name, password, inviteCode) {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ phone, email, name, password, inviteCode })
    });
    if (data.token) persistSession(data);
    return data;
  }

  async function verifyEmail(userId, otp) {
    const data = await apiFetch('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ userId, otp })
    });
    persistSession(data);
    return data;
  }

  async function resendOtp(userId) {
    return apiFetch('/api/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify({ userId })
    });
  }

  // Called with the Google credential (ID token) from the Sign in with Google button
  async function loginWithGoogle(credential) {
    const data = await apiFetch('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential })
    });
    if (data.needsPhone) return data; // caller shows CompleteProfile screen
    persistSession(data);
    return data;
  }

  async function completeGoogleProfile(tempToken, phone) {
    const data = await apiFetch('/api/auth/google/complete', {
      method: 'POST',
      body: JSON.stringify({ tempToken, phone })
    });
    persistSession(data);
    return data;
  }

  return (
    <AuthContext.Provider value={{
      user, token, ready,
      login, register, verifyEmail, resendOtp,
      loginWithGoogle, completeGoogleProfile,
      logout, apiFetch
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() { return useContext(AuthContext); }
