const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const http = require('http');
const https = require('https');
const { readFileSync } = require('fs');
const { networkInterfaces } = require('os');
const { Server } = require('socket.io');
const cors = require('cors');

const connectDB = require('./db');
const authRoutes = require('./routes/auth');
const chatRoutes = require('./routes/chat');
const { verifyToken, jwtSecret } = require('./middleware/auth');
const { attachNetworkId, networkFor, originAllowed } = require('./middleware/network');
const socketHandler = require('./socket');
const Room = require('./models/Room');
const Conversation = require('./models/Conversation');
const User = require('./models/User');
const networkNameProvider = require('./utils/networkName');
const { hostedAccess } = require('./utils/hostedAccess');
const joinPage = require('./utils/joinPage');

function createServer() {
  const app = express();
  const hosted = hostedAccess();
  const getConnection = hosted ? hosted.connection : req => networkFor(req.socket);
  const { HTTPS_CERT_FILE, HTTPS_KEY_FILE } = process.env;
  if (Boolean(HTTPS_CERT_FILE) !== Boolean(HTTPS_KEY_FILE)) {
    throw new Error('Set both HTTPS_CERT_FILE and HTTPS_KEY_FILE to enable HTTPS');
  }
  const server = HTTPS_CERT_FILE ? https.createServer({
    cert: readFileSync(HTTPS_CERT_FILE),
    key: readFileSync(HTTPS_KEY_FILE)
  }, app) : http.createServer(app);
  const io = new Server(server, {
    maxHttpBufferSize: 24_000,
    cors: { origin: process.env.CLIENT_ORIGIN || false },
    allowRequest: (req, done) => done(null, Boolean(getConnection(req) && (hosted || originAllowed(req))))
  });
  if (hosted) {
    io.engine.use((req, res, next) => {
      if (!getConnection(req)) return next(new Error('Local gateway required'));
      next();
    });
  }

  app.locals.io = io;
  if (hosted) {
    app.use((req, res, next) => {
      const connection = getConnection(req);
      if (connection) {
        Object.assign(req, connection);
        return next();
      }
      if (req.method === 'GET' && req.path === '/healthz') return res.status(200).send('ok');
      if (req.method === 'GET' && req.path === '/') {
        return res.set('Referrer-Policy', 'no-referrer').type('html').send(joinPage(hosted.gateway));
      }
      return res.status(403).json({ error: 'Open LanChat through its local Wi-Fi gateway' });
    });
  } else {
    app.use(attachNetworkId);
  }
  app.use((req, res, next) => {
    if (!hosted && !originAllowed(req)) return res.status(403).json({ error: 'Origin not allowed' });
    next();
  });
  if (process.env.CLIENT_ORIGIN) app.use(cors({ origin: process.env.CLIENT_ORIGIN }));
  app.use(express.json({ limit: '24kb' }));

  app.use('/api/auth', authRoutes);
  app.use('/api/chat', verifyToken, chatRoutes);
  const getNetworkName = networkNameProvider();
  app.get('/api/ping', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      networkId: req.networkId,
      networkName: await getNetworkName(),
      signupMode: process.env.LAN_INVITE_CODE?.trim() ? 'invite' : 'email'
    });
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found' }));

  app.use(express.static(path.join(__dirname, '../client/build')));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (!err.status || err.status >= 500) console.error(err);
    res.status(err.status || 500).json({ error: err.status < 500 ? 'Invalid request' : 'Something went wrong. Try again.' });
  });
  socketHandler(io, getConnection);
  return server;
}

async function main() {
  jwtSecret();
  const invite = process.env.LAN_INVITE_CODE?.trim();
  if (process.env.LANCHAT_MODE === 'hosted') {
    if (!invite) throw new Error('Set a separate LAN_INVITE_CODE for the hosted workspace');
    if (!process.env.LANCHAT_HOSTED_DB_URI) throw new Error('Set LANCHAT_HOSTED_DB_URI to the hosted workspace database');
  }
  if (invite && invite.length < 24) throw new Error('LAN_INVITE_CODE must have at least 24 characters');
  const server = createServer();
  await connectDB();
  await Promise.all([Room.init(), Conversation.init(), User.init()]);
  const port = process.env.PORT || 3001;
  const host = process.env.HOST || '0.0.0.0';
  server.on('error', error => {
    console.error('LanChat could not listen:', error.message);
    process.exit(1);
  });
  const scheme = process.env.HTTPS_CERT_FILE ? 'https' : 'http';
  server.listen(Number(port), host, () => {
    console.log(`LanChat listening on ${scheme}://${host}:${port}`);
    if (host === '0.0.0.0') {
      for (const connection of Object.values(networkInterfaces()).flat()) {
        if (connection.family === 'IPv4' && !connection.internal) {
          console.log(`LAN access: ${scheme}://${connection.address}:${port}`);
        }
      }
    }
  });
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { createServer };
