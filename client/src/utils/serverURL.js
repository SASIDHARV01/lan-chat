export function getServerURL() {
  const sameOrigin = window.location.origin;
  if (process.env.NODE_ENV === 'development') {
    return process.env.REACT_APP_SERVER_URL || sameOrigin;
  }
  return sameOrigin;
}
