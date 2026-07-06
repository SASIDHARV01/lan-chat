const mongoose = require('mongoose');

// Rooms are scoped to a `networkId` (derived from the WiFi/router the
// creator was on). Two people on different WiFi networks never see
// each other's rooms, even though they share the same cloud database.
const roomSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  networkId: { type: String, required: true, index: true },
  isDefault: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now }
});

roomSchema.index({ networkId: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = mongoose.model('Room', roomSchema);
