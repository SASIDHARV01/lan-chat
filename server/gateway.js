const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const http = require('node:http');
const https = require('node:https');
const { createHmac } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { networkFor } = require('./middleware/network');
const { parseOrigin, gatewayKey } = require('./utils/hostedAccess');

function createGateway({ local, cloud, key, tls, upstreamRequest = https.request }) {
  function upstream(req, upgrade = false) {
    const device = networkFor(req.socket);
    if (!device || req.headers.host !== local.host) return null;
    if (req.headers.origin && req.headers.origin !== local.origin) return null;
    if (req.headers['sec-fetch-site'] === 'cross-site' && !['GET', 'HEAD'].includes(req.method)) return null;
    if (typeof req.url !== 'string' || !req.url.startsWith('/') || req.url.startsWith('//')) return null;
    if (upgrade && !req.url.startsWith('/socket.io/')) return null;

    const headers = {};
    for (const field of ['accept', 'authorization', 'content-type', 'content-length', 'if-modified-since', 'if-none-match', 'user-agent']) {
      if (req.headers[field] !== undefined) headers[field] = req.headers[field];
    }
    if (upgrade) {
      headers.connection = 'Upgrade';
      headers.upgrade = 'websocket';
      for (const field of ['sec-websocket-key', 'sec-websocket-version', 'sec-websocket-protocol', 'sec-websocket-extensions']) {
        if (req.headers[field] !== undefined) headers[field] = req.headers[field];
      }
    }
    headers['x-lanchat-gateway'] = key;
    headers['x-lanchat-device'] = createHmac('sha256', key).update(device.deviceAddress).digest('hex');
    return upstreamRequest(cloud, { method: req.method, path: req.url, headers });
  }

  function respond(req, res) {
    const request = upstream(req);
    if (!request) return res.writeHead(403).end('Connect from the local LanChat network and use its configured address.');
    request.setTimeout(60000, () => request.destroy());
    request.on('response', reply => {
      const headers = { ...reply.headers };
      delete headers.connection;
      delete headers['transfer-encoding'];
      delete headers['keep-alive'];
      res.writeHead(reply.statusCode, headers);
      reply.on('error', () => res.destroy());
      reply.pipe(res);
    });
    request.on('error', () => {
      if (res.headersSent) return res.destroy();
      res.writeHead(502).end('The hosted LanChat service is unavailable.');
    });
    res.on('close', () => request.destroy());
    req.pipe(request);
  }

  const server = tls ? https.createServer(tls, respond) : http.createServer(respond);
  server.on('upgrade', (req, socket, head) => {
    const request = upstream(req, true);
    if (!request) return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    const unavailable = () => socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
    request.setTimeout(15000, () => request.destroy());
    request.on('error', unavailable);
    request.on('response', reply => {
      reply.resume();
      unavailable();
    });
    request.on('upgrade', (reply, remote, initial) => {
      remote.setTimeout(0);
      const lines = [];
      for (let i = 0; i < reply.rawHeaders.length; i += 2) lines.push(`${reply.rawHeaders[i]}: ${reply.rawHeaders[i + 1]}`);
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`);
      if (initial.length) socket.write(initial);
      if (head.length) remote.write(head);
      remote.on('error', () => socket.destroy());
      socket.on('close', () => remote.destroy());
      remote.on('close', () => socket.destroy());
      socket.pipe(remote).pipe(socket);
    });
    socket.on('error', () => request.destroy());
    socket.on('close', () => request.destroy());
    request.end();
  });
  return server;
}

function main() {
  const local = parseOrigin(process.env.LANCHAT_LOCAL_URL, 'LANCHAT_LOCAL_URL', ['http:', 'https:']);
  const cloud = parseOrigin(process.env.LANCHAT_CLOUD_URL, 'LANCHAT_CLOUD_URL', ['https:']);
  const key = gatewayKey();
  const tls = local.protocol === 'https:' ? {
    cert: readFileSync(process.env.HTTPS_CERT_FILE), key: readFileSync(process.env.HTTPS_KEY_FILE)
  } : undefined;
  const server = createGateway({ local, cloud, key, tls });
  server.listen(Number(local.port) || (tls ? 443 : 80), '0.0.0.0', () => console.log(`LanChat gateway: ${local.origin}`));
}

if (require.main === module) {
  try { main(); } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { createGateway };
