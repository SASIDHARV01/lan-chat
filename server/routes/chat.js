const express = require('express');
const router = express.Router();
const { isObjectIdOrHexString } = require('mongoose');
const run = handler => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);
const Room = require('../models/Room');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const User = require('../models/User');
const presence = require('../presence');

const DEFAULT_ROOMS = [
  { name: 'General', description: 'Everyone on this WiFi network', isDefault: true },
  { name: 'Random', description: 'Off-topic chatter', isDefault: true }
];

const roomCollation = { locale: 'en', strength: 2 };

async function ensureDefaultRooms(networkId) {
  await Promise.all(DEFAULT_ROOMS.map(async room => {
    try {
      await Room.updateOne(
        { networkId, name: room.name },
        { $setOnInsert: { ...room, networkId } },
        { upsert: true, collation: roomCollation }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
    }
  }));
}

function historyLimit(value) {
  return Math.min(100, Math.max(1, Number.parseInt(value, 10) || 50));
}

// ── GET /api/chat/rooms ─────────────────────────────────────────────────
router.get('/rooms', run(async (req, res) => {
  await ensureDefaultRooms(req.networkId);
  const rooms = await Room.find({ networkId: req.networkId }).sort({ isDefault: -1, createdAt: 1, name: 1 });
  res.json({ rooms });
}));

// ── POST /api/chat/rooms ────────────────────────────────────────────────
router.post('/rooms', run(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = req.body?.description ?? '';
  if (!name || name.length > 48 || typeof description !== 'string' || description.length > 240) {
    return res.status(400).json({ error: 'Enter a room name of 1–48 characters and a description of up to 240 characters' });
  }

  const existing = await Room.findOne({ networkId: req.networkId, name }).collation(roomCollation);
  if (existing) return res.status(409).json({ error: 'A room with this name already exists' });

  try {
    const room = await Room.create({ name, description, networkId: req.networkId, createdBy: req.user.id });
    req.app.locals.io.to(`network:${req.networkId}`).emit('rooms_updated');
    res.status(201).json({ room });
  } catch (error) {
    if (error.code !== 11000) throw error;
    res.status(409).json({ error: 'A room with this name already exists' });
  }
}));

// ── GET /api/chat/rooms/:roomId/messages ────────────────────────────────
router.get('/rooms/:roomId/messages', run(async (req, res) => {
  const { roomId } = req.params;
  const limit = historyLimit(req.query.limit);

  if (!isObjectIdOrHexString(roomId)) return res.status(404).json({ error: 'Room not found' });
  const room = await Room.findOne({ _id: roomId, networkId: req.networkId });
  if (!room) return res.status(404).json({ error: 'Room not found on this network' });

  const messages = await Message.find({ roomId, networkId: req.networkId, scope: 'room' })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.json({ messages: messages.reverse() });
}));

// ── GET /api/chat/network-users ─────────────────────────────────────────
// Only people CURRENTLY online on the same WiFi network are visible —
// that's the whole point of a same-network chat app.
router.get('/network-users', (req, res) => {
  const users = presence.usersOnNetwork(req.networkId, req.user.id);
  const devices = presence.devicesOnNetwork(req.networkId, req.deviceAddress);
  res.json({ users, devices });
});

function chatUser(account) {
  return account ? { id: account._id, name: account.name, avatar: account.avatar, avatarColor: account.avatarColor } : null;
}

// ── GET /api/chat/conversations ─────────────────────────────────────────
router.get('/conversations', run(async (req, res) => {
  const conversations = await Conversation.find({
    networkId: req.networkId,
    participantIds: req.user.id
  }).sort({ lastMessageAt: -1 }).lean();

  const otherIds = conversations.map(c => c.participantIds.find(id => id.toString() !== req.user.id)?.toString());
  const others = await User.find(User.activeAccountFilter({ _id: { $in: otherIds.filter(Boolean) } }))
    .select('name avatar avatarColor').lean();
  const otherById = Object.fromEntries(others.map(u => [u._id.toString(), u]));

  const result = conversations.map((c, index) => {
    const otherId = otherIds[index];
    const other = otherById[otherId];
    return {
      id: c._id,
      lastMessageAt: c.lastMessageAt,
      lastMessagePreview: c.lastMessagePreview,
      otherUserId: otherId,
      online: Boolean(other && presence.isUserOnline(req.networkId, otherId)),
      user: chatUser(other)
    };
  });

  res.json({ conversations: result });
}));

// ── POST /api/chat/conversations ────────────────────────────────────────
// Start (or fetch existing) DM with another user on the same network.
router.post('/conversations', run(async (req, res) => {
  const userId = typeof req.body?.userId === 'string' ? req.body.userId.toLowerCase() : '';
  if (!isObjectIdOrHexString(userId)) return res.status(400).json({ error: 'userId is required' });
  if (userId === req.user.id) return res.status(400).json({ error: "Can't start a chat with yourself" });

  if (!presence.isUserOnline(req.networkId, userId)) {
    return res.status(403).json({ error: 'That user is not currently on your WiFi network' });
  }

  const other = await User.findOne(User.activeAccountFilter({ _id: userId })).select('name avatar avatarColor').lean();
  if (!other) return res.status(404).json({ error: 'This account is unavailable' });

  let conversation = await Conversation.findOne({
    networkId: req.networkId,
    participantIds: { $all: [req.user.id, userId], $size: 2 }
  });
  if (!conversation) {
    const participantIds = [req.user.id, userId].sort();
    const key = { networkId: req.networkId, participantKey: participantIds.join(':') };
    try {
      conversation = await Conversation.findOneAndUpdate(
        key, { $setOnInsert: { participantIds } }, { upsert: true, new: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      conversation = await Conversation.findOne(key);
    }
  }

  res.status(201).json({
    conversation: {
      id: conversation._id,
      otherUserId: userId,
      user: chatUser(other)
    }
  });
}));

// ── GET /api/chat/conversations/:id/messages ────────────────────────────
router.get('/conversations/:id/messages', run(async (req, res) => {
  const { id } = req.params;
  const limit = historyLimit(req.query.limit);
  if (!isObjectIdOrHexString(id)) return res.status(404).json({ error: 'Conversation not found' });

  const conversation = await Conversation.findOne({ _id: id, networkId: req.networkId, participantIds: req.user.id });
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });

  const messages = await Message.find({ conversationId: id, networkId: req.networkId, scope: 'dm' })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.json({ messages: messages.reverse() });
}));

module.exports = router;
