const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  networkId: { type: String, required: true, index: true },
  scope: { type: String, enum: ['room', 'dm'], required: true },
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room' },
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation' },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  senderName: { type: String, required: true },
  senderAvatar: { type: String },
  content: { type: String, required: true },
  type: { type: String, default: 'text' },
  readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  createdAt: { type: Date, default: Date.now }
});

messageSchema.index({ roomId: 1, createdAt: 1 });
messageSchema.index({ conversationId: 1, createdAt: 1 });

module.exports = mongoose.model('Message', messageSchema);
