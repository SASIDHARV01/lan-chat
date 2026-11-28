const { isObjectIdOrHexString } = require('mongoose');
const Room = require('./models/Room');
const Message = require('./models/Message');
const Conversation = require('./models/Conversation');
const User = require('./models/User');
const presence = require('./presence');
const { resolveSession } = require('./middleware/auth');
const { networkFor } = require('./middleware/network');

const roomChannel = id => `room:${id}`;
const userChannel = (network, id) => `user:${network}:${id}`;

function deviceName(agent = '') {
  if (/iPhone/i.test(agent)) return 'iPhone';
  if (/iPad/i.test(agent)) return 'iPad';
  if (/Android/i.test(agent)) return 'Android';
  if (/Windows/i.test(agent)) return 'Windows PC';
  if (/Macintosh/i.test(agent)) return 'Mac';
  if (/Linux/i.test(agent)) return 'Linux device';
  return 'Connected device';
}

module.exports = function socketHandler(io) {
  io.use(async (socket, next) => {
    const peer = networkFor(socket.request.socket);
    if (!peer) return next(new Error('NETWORK_REQUIRED'));
    socket.networkId = peer.networkId;
    socket.deviceAddress = peer.deviceAddress;

    try {
      const account = await resolveSession(socket.handshake.auth?.token);
      if (!account) return next(new Error('INVALID_TOKEN'));
      socket.user = account;
      next();
    } catch {
      next(new Error('SESSION_UNAVAILABLE'));
    }
  });

  io.on('connection', socket => {
    const { user, networkId, deviceAddress } = socket;
    const { id: userId, name } = user;
    const network = `network:${networkId}`;
    const avatar = Array.from(name)[0].toUpperCase();
    const label = deviceName(socket.handshake.headers['user-agent']);
    let roomId = null;
    let conversation = null;
    let selection = 0;

    function updatePresence() {
      presence.setOnline(socket.id, {
        userId, name, avatar, avatarColor: '#6366f1', networkId, roomId, deviceAddress, deviceName: label
      });
    }

    function publishRoom(id) {
      if (id) io.to(roomChannel(id)).emit('online_users', { roomId: id, users: presence.usersInRoom(networkId, id) });
    }

    function recordLastSeen() {
      User.findByIdAndUpdate(userId, { lastSeen: new Date() }).catch(() => {});
    }

    function respond(event, handler) {
      socket.on(event, async (data, acknowledge) => {
        const reply = typeof acknowledge === 'function'
          ? acknowledge
          : result => { if (result.error) socket.emit('error', { message: result.error }); };
        if (!data || typeof data !== 'object' || Array.isArray(data)) return reply({ error: 'Invalid chat request' });
        try {
          reply(await handler(data));
        } catch (error) {
          console.error(`LanChat ${event}:`, error.message);
          reply({ error: 'Something went wrong. Try again.' });
        }
      });
    }

    function switchThread(nextRoom, nextConversation) {
      const previous = roomId;
      if (previous && previous !== nextRoom) socket.leave(roomChannel(previous));
      if (nextRoom && previous !== nextRoom) socket.join(roomChannel(nextRoom));
      roomId = nextRoom;
      conversation = nextConversation;
      updatePresence();
      if (previous !== nextRoom) publishRoom(previous);
      publishRoom(nextRoom);
    }

    function directChannel(thread) {
      return io.to(thread.participantIds.map(id => userChannel(networkId, id)));
    }

    socket.join(network);
    socket.join(userChannel(networkId, userId));
    updatePresence();
    recordLastSeen();
    socket.to(network).emit('network_presence_changed');

    respond('join_room', async ({ roomId: id }) => {
      const request = ++selection;
      if (!isObjectIdOrHexString(id)) return { error: 'Room not found' };
      const room = await Room.findOne({ _id: id, networkId });
      if (request !== selection || !socket.connected) return { error: 'Room selection changed' };
      if (!room) return { error: 'Room not found' };
      switchThread(id, null);
      return { ok: true };
    });

    respond('join_conversation', async ({ conversationId }) => {
      const request = ++selection;
      if (!isObjectIdOrHexString(conversationId)) return { error: 'Conversation not found' };
      const thread = await Conversation.findOne({ _id: conversationId, networkId, participantIds: userId });
      if (request !== selection || !socket.connected) return { error: 'Conversation selection changed' };
      if (!thread) return { error: 'Conversation not found' };
      switchThread(null, thread);
      return { ok: true };
    });

    function contentFor(value) {
      return typeof value === 'string' && value.length <= 4000 ? value.trim() : '';
    }

    respond('send_message', async ({ roomId: id, content: value }) => {
      const content = contentFor(value);
      if (!content) return { error: 'Enter a message of up to 4,000 characters' };
      if (!roomId || roomId !== id) return { error: 'Join this room before sending a message' };

      const message = await Message.create({
        networkId, scope: 'room', roomId: id, senderId: userId, senderName: name, senderAvatar: avatar, content
      });
      io.to(roomChannel(id)).emit('new_message', message);
      return { ok: true, message };
    });

    respond('send_dm', async ({ conversationId, content: value }) => {
      const content = contentFor(value);
      if (!content) return { error: 'Enter a message of up to 4,000 characters' };
      const thread = conversation;
      if (!thread || thread.id !== conversationId) return { error: 'Open this conversation before sending' };

      const otherId = thread.participantIds.find(id => id.toString() !== userId);
      if (!presence.isUserOnline(networkId, otherId?.toString())) return { error: 'This person is offline. Your draft was kept.' };
      if (!await User.exists(User.activeAccountFilter({ _id: otherId }))) {
        return { error: 'This account is unavailable. Your draft was kept.' };
      }

      const message = await Message.create({
        networkId, scope: 'dm', conversationId, senderId: userId, senderName: name, senderAvatar: avatar, content
      });
      directChannel(thread).emit('new_dm', message);
      try {
        await Conversation.updateOne(
          { _id: conversationId, lastMessageAt: { $lte: message.createdAt } },
          { lastMessageAt: message.createdAt, lastMessagePreview: content.slice(0, 80) }
        );
      } catch (error) {
        console.error('LanChat could not update conversation preview:', error.message);
      }
      directChannel(thread).emit('conversation_updated');
      return { ok: true, message };
    });

    for (const [event, outbound] of [['typing_start', 'user_typing'], ['typing_stop', 'user_stopped_typing']]) {
      socket.on(event, data => {
        if (roomId && data?.roomId === roomId) {
          socket.to(roomChannel(roomId)).emit(outbound, { userId, name, roomId });
        } else if (conversation && data?.conversationId === conversation.id) {
          directChannel(conversation).except(userChannel(networkId, userId)).emit(outbound, { userId, name, conversationId: conversation.id });
        }
      });
    }

    socket.on('disconnect', () => {
      presence.removeSocket(socket.id);
      publishRoom(roomId);
      io.to(network).emit('network_presence_changed');
      recordLastSeen();
    });
  });
};
