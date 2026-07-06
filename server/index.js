require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const connectDB = require('./db');
const authRoutes = require('./routes/auth');
const chatRoutes = require('./routes/chat');
const { verifyToken } = require('./middleware/auth');
const { attachNetworkId } = require('./middleware/network');
const socketHandler = require('./socket');

async function main() {
  await connectDB();

  const app = express();
  const server = http.createServer(app);

  const io = new Server(server, {
    cors: { origin: '*', methods: ['GET', 'POST'] }
  });

  app.set('trust proxy', true);
  app.use(cors());
  app.use(express.json());
  app.use(attachNetworkId);

  app.use('/api/auth', authRoutes);
  app.use('/api/chat', verifyToken, chatRoutes);

  app.get('/api/ping', (req, res) => {
    res.json({ ok: true, message: 'LAN Chat server is running', networkId: req.networkId, yourIP: req.clientIP });
  });

  socketHandler(io);

  const PORT = process.env.PORT || 3001;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🌐 LAN Chat server running on port ${PORT}`);
    console.log(`   Local:  http://localhost:${PORT}`);
    console.log(`   People on the same WiFi as this server will be grouped into one chat network automatically.\n`);
  });
}

main();
