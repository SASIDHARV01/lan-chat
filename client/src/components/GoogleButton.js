import React, { useEffect, useRef } from 'react';

const CLIENT_ID = process.env.REACT_APP_GOOGLE_CLIENT_ID;

/**
 * Renders Google's official "Sign in with Google" button and calls
 * onCredential(idToken) once the person picks an account.
 */
export default function GoogleButton({ onCredential, text = 'continue_with' }) {
  const divRef = useRef(null);

  useEffect(() => {
    if (!CLIENT_ID) return;

    function render() {
      if (!window.google?.accounts?.id || !divRef.current) return;
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: (response) => onCredential(response.credential)
      });
      window.google.accounts.id.renderButton(divRef.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        width: 320,
        text
      });
    }

    if (window.google?.accounts?.id) {
      render();
    } else {
      const interval = setInterval(() => {
        if (window.google?.accounts?.id) {
          clearInterval(interval);
          render();
        }
      }, 150);
      return () => clearInterval(interval);
    }
  }, [onCredential, text]);

  if (!CLIENT_ID) {
    return (
      <div className="google-btn-missing">
        Google Sign-In isn't configured yet — set REACT_APP_GOOGLE_CLIENT_ID.
      </div>
    );
  }

  return <div ref={divRef} className="google-btn-wrap" />;
}
