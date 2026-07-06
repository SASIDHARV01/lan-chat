/**
 * Discovers the LAN Chat server on the local network.
 * If the app is served from the LAN server itself, uses the same host.
 * Falls back to localhost for development.
 */
export function getServerURL() {
  const { hostname, port } = window.location;

  // If we're running on a non-localhost host, the server is likely the same machine
  // (i.e., the React app was built and served statically by the Node server)
  if (hostname !== 'localhost' && hostname !== '127.0.0.1') {
    return `http://${hostname}:3001`;
  }

  // Dev mode: check if REACT_APP_SERVER_URL is set
  if (process.env.REACT_APP_SERVER_URL) {
    return process.env.REACT_APP_SERVER_URL;
  }

  // Default dev fallback
  return 'http://localhost:3001';
}
