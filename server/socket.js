const jwt = require('jsonwebtoken');
const Room = require('./models/Room');
const Message = require('./models/Message');
const Conversation = require('./models/Conversation');
const User = require('./models/User');
const presence = require('./presence');
const { getNetworkId } = require('./middleware/network');

const JWT_SECRET = process.env.JWT_SECRET || 'lan-chat-secret-change-in-production';

function dmRoomName(networkId, conversationId) {
  return `dm:${networkId}:${conversationId}`;
}

module.exports = function socketHandler(io) {
  io.use((socket, next) => {
    const rawIp = socket.handshake.headers['x-forwarded-for']?.split(',')[0].trim()
      || socket.handshake.address;
    socket.networkId = getNetworkId(rawIp);

    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('AUTH_REQUIRED'));

    try {
      socket.user = jwt.verify(token, JWT_SECRET);
      next();
    } catch {
      next(new Error('INVALID_TOKEN'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    const networkId = socket.networkId;
    console.log(`✅ ${user.name} connected on network ${networkId}`);

    User.findByIdAndUpdate(user.id, { lastSeen: new Date() }).catch(() => {});

    presence.setOnline(socket.id, {
      userId: user.id,
      name: user.name,
      avatar: user.name[0].toUpperCase(),
      avatarColor: '#6366f1',
      networkId,
      roomId: null
    });

    // Tell everyone else on this network that this user showed up
    socket.to(`network:${networkId}`).emit('network_user_online', {
      userId: user.id, name: user.name
    });
    socket.join(`network:${networkId}`);

    // ── Join a room ────────────────────────────────────────────────────
    socket.on('join_room', async ({ roomId }) => {
      try {
        const room = await Room.findOne({ _id: roomId, networkId });
        if (!room) return socket.emit('error', { message: 'Room not found on your network' });

        const prev = presence.onlineBySocket.get(socket.id);
        if (prev?.roomId) {
          socket.leave(`room:${prev.roomId}`);
          io.to(`room:${prev.roomId}`).emit('user_left', { userId: user.id, name: user.name });
          broadcastRoomPresence(io, networkId, prev.roomId);
        }

        socket.join(`room:${roomId}`);
        presence.setOnline(socket.id, { ...presence.onlineBySocket.get(socket.id), roomId });

        socket.emit('joined_room', { roomId, room });
        io.to(`room:${roomId}`).emit('user_joined', { userId: user.id, name: user.name });
        broadcastRoomPresence(io, networkId, roomId);
      } catch (err) {
        socket.emit('error', { message: 'Could not join room' });
      }
    });

    // ── Room message ───────────────────────────────────────────────────
    socket.on('send_message', async ({ roomId, content }) => {
      if (!content?.trim()) return;
      const current = presence.onlineBySocket.get(socket.id);
      if (current?.roomId !== roomId) return socket.emit('error', { message: 'Not in this room' });

      try {
        const message = await Message.create({
          networkId,
          scope: 'room',
          roomId,
          senderId: user.id,
          senderName: user.name,
          senderAvatar: user.name[0].toUpperCase(),
          content: content.trim()
        });
        io.to(`room:${roomId}`).emit('new_message', message);
      } catch (err) {
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    // ── DM: join a conversation thread ─────────────────────────────────
    socket.on('join_conversation', async ({ conversationId }) => {
      const convo = await Conversation.findOne({ _id: conversationId, networkId, participantIds: user.id });
      if (!convo) return socket.emit('error', { message: 'Conversation not found on your network' });
      socket.join(dmRoomName(networkId, conversationId));
      socket.emit('joined_conversation', { conversationId });
    });

    // ── DM: send message ───────────────────────────────────────────────
    socket.on('send_dm', async ({ conversationId, content }) => {
      if (!content?.trim()) return;
      try {
        const convo = await Conversation.findOne({ _id: conversationId, networkId, participantIds: user.id });
        if (!convo) return socket.emit('error', { message: 'Conversation not found on your network' });

        const otherId = convo.participantIds.find(id => id.toString() !== user.id);
        if (!presence.isUserOnline(networkId, otherId?.toString())) {
          return socket.emit('error', { message: 'That user just left the network — message not sent' });
        }

        const message = await Message.create({
          networkId,
          scope: 'dm',
          conversationId,
          senderId: user.id,
          senderName: user.name,
          senderAvatar: user.name[0].toUpperCase(),
          content: content.trim()
        });

        convo.lastMessageAt = new Date();
        convo.lastMessagePreview = content.trim().slice(0, 80);
        await convo.save();

        io.to(dmRoomName(networkId, conversationId)).emit('new_dm', message);
      } catch (err) {
        socket.emit('error', { message: 'Failed to send message' });
      }
    });

    // ── Typing indicators (rooms + DMs) ────────────────────────────────
    socket.on('typing_start', ({ roomId, conversationId }) => {
      const target = roomId ? `room:${roomId}` : dmRoomName(networkId, conversationId);
      socket.to(target).emit('user_typing', { userId: user.id, name: user.name, conversationId });
    });
    socket.on('typing_stop', ({ roomId, conversationId }) => {
      const target = roomId ? `room:${roomId}` : dmRoomName(networkId, conversationId);
      socket.to(target).emit('user_stopped_typing', { userId: user.id, conversationId });
    });

    // ── Disconnect ──────────────────────────────────────────────────────
    socket.on('disconnect', () => {
      const info = presence.onlineBySocket.get(socket.id);
      if (info?.roomId) {
        io.to(`room:${info.roomId}`).emit('user_left', { userId: user.id, name: user.name });
        broadcastRoomPresence(io, networkId, info.roomId);
      }
      presence.removeSocket(socket.id);

      // Only announce "offline" if the user has no other sockets on this network
      if (!presence.isUserOnline(networkId, user.id)) {
        socket.to(`network:${networkId}`).emit('network_user_offline', { userId: user.id });
      }

      User.findByIdAndUpdate(user.id, { lastSeen: new Date() }).catch(() => {});
      console.log(`❌ ${user.name} disconnected`);
    });
  });
};

function broadcastRoomPresence(io, networkId, roomId) {
  io.to(`room:${roomId}`).emit('online_users', { users: presence.usersInRoom(networkId, roomId) });
}
