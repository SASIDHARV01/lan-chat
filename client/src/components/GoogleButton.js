import React, { useEffect, useRef } from 'react';

const CLIENT_ID = process.env.REACT_APP_GOOGLE_CLIENT_ID;
const host = window.location.hostname;
export const googleAvailable = Boolean(CLIENT_ID && (
  host === 'localhost' || host === '127.0.0.1' ||
  (window.location.protocol === 'https:' && host.includes('.') && !host.endsWith('.local') && !/^[\d.]+$/.test(host))
));

/**
 * Renders Google's official "Sign in with Google" button and calls
 * onCredential(idToken) once the person picks an account.
 */
export default function GoogleButton({ onCredential, text = 'continue_with' }) {
  const divRef = useRef(null);
  const credentialCallback = useRef(onCredential);
  credentialCallback.current = onCredential;

  useEffect(() => {
    if (!googleAvailable) return;

    function render() {
      if (!window.google?.accounts?.id || !divRef.current) return;
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: (response) => credentialCallback.current(response.credential)
      });
      window.google.accounts.id.renderButton(divRef.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        width: Math.min(320, divRef.current.clientWidth || 255),
        text
      });
    }

    const script = document.querySelector('script[data-google-identity]');
    if (window.google?.accounts?.id) render();
    else script?.addEventListener('load', render);
    return () => script?.removeEventListener('load', render);
  }, [text]);

  if (!googleAvailable) return null;

  return <div ref={divRef} className="google-btn-wrap" />;
}
