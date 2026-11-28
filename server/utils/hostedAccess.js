const { createHash, timingSafeEqual } = require('node:crypto');

function parseOrigin(value, name, protocols) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute URL`);
  }
  if (!protocols.includes(url.protocol) || url.href !== url.origin + '/') {
    throw new Error(`${name} must contain the scheme, hostname, and optional port only`);
  }
  return url;
}

function gatewayKey() {
  const value = process.env.LANCHAT_GATEWAY_KEY;
  if (!value || value.length < 32) throw new Error('Set LANCHAT_GATEWAY_KEY to a random secret of at least 32 characters');
  return value;
}

function hostedAccess() {
  if (process.env.LANCHAT_MODE !== 'hosted') return null;
  const key = digest(gatewayKey());
  const gateway = parseOrigin(process.env.LANCHAT_LOCAL_URL, 'LANCHAT_LOCAL_URL', ['https:', 'http:']);
  const workspaceId = 'hosted-lan';
  return {
    gateway,
    connection(req) {
      const claim = req.headers['x-lanchat-gateway'];
      const device = req.headers['x-lanchat-device'];
      if (typeof claim !== 'string' || typeof device !== 'string' || !/^[a-f0-9]{64}$/.test(device)) return null;
      if (!timingSafeEqual(key, digest(claim))) return null;
      return { networkId: workspaceId, deviceAddress: device };
    }
  };
}

function digest(value) {
  return createHash('sha256').update(value).digest();
}

module.exports = { hostedAccess, parseOrigin, gatewayKey };
