const mongoose = require('mongoose');

// A DM thread between exactly two users, scoped to the network they
// were both on when the conversation was created.
const conversationSchema = new mongoose.Schema({
  networkId: { type: String, required: true, index: true },
  participantKey: String,
  participantIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
  lastMessageAt: { type: Date, default: Date.now },
  lastMessagePreview: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

conversationSchema.index({ networkId: 1, participantIds: 1 });

conversationSchema.index({ networkId: 1, participantKey: 1 }, {
  unique: true, partialFilterExpression: { participantKey: { $exists: true } }
});

module.exports = mongoose.model('Conversation', conversationSchema);
