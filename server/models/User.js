const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  phone: { type: String, unique: true, sparse: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true },
  password: { type: String }, // absent for Google-only accounts
  googleId: { type: String, unique: true, sparse: true },
  emailVerified: { type: Boolean, default: false },
  lanApproved: { type: Boolean, default: false },
  avatar: { type: String },
  avatarColor: { type: String, default: '#6366f1' },
  createdAt: { type: Date, default: Date.now },
  lastSeen: { type: Date, default: Date.now }
});

userSchema.statics.activeAccountFilter = function (query) {
  return { ...query, $or: [{ emailVerified: true }, { lanApproved: true }] };
};

module.exports = mongoose.model('User', userSchema);
