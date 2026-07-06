const express = require('express');
const router = express.Router();
const Room = require('../models/Room');
const Message = require('../models/Message');
const Conversation = require('../models/Conversation');
const User = require('../models/User');
const presence = require('../presence');

const DEFAULT_ROOMS = [
  { name: 'General', description: 'Everyone on this WiFi network', isDefault: true },
  { name: 'Random', description: 'Off-topic chatter', isDefault: true }
];

async function ensureDefaultRooms(networkId) {
  const count = await Room.countDocuments({ networkId });
  if (count === 0) {
    await Room.insertMany(DEFAULT_ROOMS.map(r => ({ ...r, networkId })));
  }
}

// ── GET /api/chat/rooms ─────────────────────────────────────────────────
router.get('/rooms', async (req, res) => {
  await ensureDefaultRooms(req.networkId);
  const rooms = await Room.find({ networkId: req.networkId }).sort({ isDefault: -1, createdAt: 1 });
  res.json({ rooms });
});

// ── POST /api/chat/rooms ────────────────────────────────────────────────
router.post('/rooms', async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ error: 'Room name is required' });

    const existing = await Room.findOne({ networkId: req.networkId, name: new RegExp(`^${name.trim()}$`, 'i') });
    if (existing) return res.status(409).json({ error: 'A room with this name already exists' });

    const room = await Room.create({
      name: name.trim(),
      description: description || '',
      networkId: req.networkId,
      createdBy: req.user.id
    });
    res.status(201).json({ room });
  } catch (err) {
    res.status(500).json({ error: 'Could not create room' });
  }
});

// ── GET /api/chat/rooms/:roomId/messages ────────────────────────────────
router.get('/rooms/:roomId/messages', async (req, res) => {
  const { roomId } = req.params;
  const limit = parseInt(req.query.limit) || 50;

  const room = await Room.findOne({ _id: roomId, networkId: req.networkId });
  if (!room) return res.status(404).json({ error: 'Room not found on this network' });

  const messages = await Message.find({ roomId, networkId: req.networkId, scope: 'room' })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.json({ messages: messages.reverse() });
});

// ── GET /api/chat/network-users ─────────────────────────────────────────
// Only people CURRENTLY online on the same WiFi network are visible —
// that's the whole point of a same-network chat app.
router.get('/network-users', (req, res) => {
  const users = presence.usersOnNetwork(req.networkId, req.user.id);
  res.json({ users });
});

// ── GET /api/chat/conversations ─────────────────────────────────────────
router.get('/conversations', async (req, res) => {
  const conversations = await Conversation.find({
    networkId: req.networkId,
    participantIds: req.user.id
  }).sort({ lastMessageAt: -1 }).lean();

  const otherIds = conversations.map(c => c.participantIds.find(id => id.toString() !== req.user.id));
  const others = await User.find({ _id: { $in: otherIds } }).lean();
  const otherById = Object.fromEntries(others.map(u => [u._id.toString(), u]));

  const result = conversations.map(c => {
    const otherId = c.participantIds.find(id => id.toString() !== req.user.id)?.toString();
    const other = otherById[otherId];
    return {
      id: c._id,
      lastMessageAt: c.lastMessageAt,
      lastMessagePreview: c.lastMessagePreview,
      online: presence.isUserOnline(req.networkId, otherId),
      user: other ? { id: other._id, name: other.name, avatar: other.avatar, avatarColor: other.avatarColor } : null
    };
  });

  res.json({ conversations: result });
});

// ── POST /api/chat/conversations ────────────────────────────────────────
// Start (or fetch existing) DM with another user on the same network.
router.post('/conversations', async (req, res) => {
  const { userId } = req.body;
  if (!userId) return res.status(400).json({ error: 'userId is required' });
  if (userId === req.user.id) return res.status(400).json({ error: "Can't start a chat with yourself" });

  if (!presence.isUserOnline(req.networkId, userId)) {
    return res.status(403).json({ error: 'That user is not currently on your WiFi network' });
  }

  let conversation = await Conversation.findOne({
    networkId: req.networkId,
    participantIds: { $all: [req.user.id, userId], $size: 2 }
  });
  if (!conversation) {
    conversation = await Conversation.create({
      networkId: req.networkId,
      participantIds: [req.user.id, userId]
    });
  }

  const other = await User.findById(userId).lean();
  res.status(201).json({
    conversation: {
      id: conversation._id,
      user: other ? { id: other._id, name: other.name, avatar: other.avatar, avatarColor: other.avatarColor } : null
    }
  });
});

// ── GET /api/chat/conversations/:id/messages ────────────────────────────
router.get('/conversations/:id/messages', async (req, res) => {
  const { id } = req.params;
  const limit = parseInt(req.query.limit) || 50;

  const conversation = await Conversation.findOne({ _id: id, networkId: req.networkId, participantIds: req.user.id });
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });

  const messages = await Message.find({ conversationId: id, networkId: req.networkId, scope: 'dm' })
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.json({ messages: messages.reverse() });
});

module.exports = router;
