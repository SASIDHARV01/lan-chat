/**
 * ── Network identity ─────────────────────────────────────────────────────
 *
 * The old version of this app only worked if you personally ran the
 * Node server on a laptop connected to the office/home WiFi — every
 * device's private IP (192.168.x.x etc.) was checked against the
 * subnet, and non-LAN requests were rejected outright.
 *
 * Now that the app is backed by a cloud database, the server itself can
 * run anywhere (your laptop, Render, Railway, a VPS...). Devices no
 * longer reach it over the local subnet — they reach it over the
 * internet. So "only chat with people on the same WiFi" can no longer
 * mean "same private IP range". Instead we identify a WiFi network by
 * the ONE public IP address its router shares with the internet:
 * every device connected to the same router (phone, laptop, etc.) is
 * NATed behind that same public IP, so they all present the same
 * address to our server. That address becomes the `networkId` that
 * rooms, messages, and presence are scoped to.
 *
 * If the server happens to be accessed over a real private IP (e.g.
 * you're testing everything on one machine's LAN, no cloud involved),
 * we fall back to grouping by subnet (first 3 octets) so local dev
 * still works exactly like the previous version.
 */

function cleanIP(ip) {
  if (!ip) return '0.0.0.0';
  return ip.replace(/^::ffff:/, '').replace(/^::1$/, '127.0.0.1');
}

function isPrivateIP(addr) {
  if (addr === '127.0.0.1' || addr === 'localhost') return true;
  const parts = addr.split('.').map(Number);
  if (parts.length !== 4 || parts.some(Number.isNaN)) return false;
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * Returns a stable identifier for "the WiFi network this request came from".
 */
function getNetworkId(rawIp) {
  const ip = cleanIP(rawIp);

  if (isPrivateIP(ip)) {
    // Same physical LAN in dev/self-hosted mode -> group by subnet.
    const parts = ip.split('.');
    if (parts.length === 4) return `lan-${parts[0]}.${parts[1]}.${parts[2]}`;
    return 'lan-local';
  }

  // Public IP = the router's WAN address = a stand-in for "this WiFi network".
  return `net-${ip}`;
}

function attachNetworkId(req, res, next) {
  const ip = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress;
  req.networkId = getNetworkId(ip);
  req.clientIP = cleanIP(ip);
  next();
}

module.exports = { attachNetworkId, getNetworkId, cleanIP, isPrivateIP };
