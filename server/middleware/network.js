const { networkInterfaces } = require('os');
const { BlockList, isIPv4 } = require('net');

function cleanIP(ip = '') {
  return ip.replace(/^::ffff:/, '').replace(/^::1$/, '127.0.0.1');
}

function lanInterfaces() {
  return Object.entries(networkInterfaces()).flatMap(([name, entries]) => entries
    .filter(entry => entry.family === 'IPv4' && !entry.internal && entry.cidr)
    .map(entry => ({ name, address: entry.address, prefix: Number(entry.cidr.split('/')[1]) })));
}

function networkFor(connection) {
  const peer = cleanIP(connection.remoteAddress);
  if (!isIPv4(peer)) return null;

  const interfaces = lanInterfaces();
  const loopback = peer.startsWith('127.');
  const local = cleanIP(connection.localAddress);
  let iface = interfaces.find(entry => entry.address === local);

  if (loopback && !iface) {
    const configured = process.env.LAN_INTERFACE;
    iface = configured
      ? interfaces.find(entry => entry.name === configured)
      : interfaces.length === 1 ? interfaces[0] : undefined;
  }

  if (!loopback) {
    if (!iface) return null;
    const subnet = new BlockList();
    subnet.addSubnet(iface.address, iface.prefix);
    if (!subnet.check(peer)) return null;
  }

  const address = iface?.address || '127.0.0.1';
  return {
    networkId: process.env.LAN_NETWORK_ID || 'lan-' + address.split('.').slice(0, 3).join('.'),
    deviceAddress: loopback ? address : peer
  };
}

function networkIdFor(connection) {
  return networkFor(connection)?.networkId || null;
}

function attachNetworkId(req, res, next) {
  const network = networkFor(req.socket);
  if (!network) return res.status(403).json({ error: 'Connect from the LAN hosting this chat' });
  req.networkId = network.networkId;
  req.deviceAddress = network.deviceAddress;
  next();
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin || origin === process.env.CLIENT_ORIGIN) return true;
  const protocol = req.socket.encrypted ? 'https' : 'http';
  return origin === `${protocol}://${req.headers.host}`;
}

module.exports = { attachNetworkId, networkFor, networkIdFor, originAllowed };
