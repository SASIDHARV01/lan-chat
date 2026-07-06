const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Otp = require('../models/Otp');
const { generateToken, verifyToken } = require('../middleware/auth');
const { sendEmail, otpEmailHTML } = require('../utils/email');
const { verifyGoogleToken } = require('../utils/googleAuth');

const JWT_SECRET = process.env.JWT_SECRET || 'lan-chat-secret-change-in-production';

function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function publicUser(u) {
  return {
    id: u._id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    avatar: u.avatar,
    avatarColor: u.avatarColor
  };
}

async function issueOtp(user) {
  const otp = generateOTP();
  await Otp.deleteMany({ userId: user._id });
  await Otp.create({
    userId: user._id,
    email: user.email,
    otp,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000)
  });
  await sendEmail({
    to: user.email,
    subject: 'Verify your LAN Chat account',
    html: otpEmailHTML({ name: user.name, otp })
  });
}

// ── POST /api/auth/register ────────────────────────────────────────────
router.post('/register', async (req, res) => {
  try {
    const { phone, email, name, password } = req.body;
    if (!phone || !email || !name || !password) {
      return res.status(400).json({ error: 'phone, email, name, and password are required' });
    }
    if (!/^\+?[\d\s\-]{10,15}$/.test(phone)) {
      return res.status(400).json({ error: 'Invalid phone number format' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Invalid email address' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const cleanPhone = phone.replace(/\s/g, '');
    const cleanEmail = email.toLowerCase();

    if (await User.findOne({ phone: cleanPhone })) {
      return res.status(409).json({ error: 'Phone number already registered' });
    }
    if (await User.findOne({ email: cleanEmail })) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({
      phone: cleanPhone,
      email: cleanEmail,
      name: name.trim(),
      password: hashedPassword,
      avatar: name.trim()[0].toUpperCase(),
      emailVerified: false
    });

    await issueOtp(user);

    res.status(201).json({
      message: 'Account created! Check your email for the verification code.',
      userId: user._id
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: err.message || 'Server error during registration' });
  }
});

// ── POST /api/auth/verify-email ────────────────────────────────────────
router.post('/verify-email', async (req, res) => {
  try {
    const { userId, otp } = req.body;
    if (!userId || !otp) return res.status(400).json({ error: 'userId and otp are required' });

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.emailVerified) return res.status(400).json({ error: 'Email already verified' });

    const otpEntry = await Otp.findOne({ userId, used: false }).sort({ createdAt: -1 });
    if (!otpEntry) return res.status(400).json({ error: 'No pending verification found. Request a new code.' });
    if (Date.now() > new Date(otpEntry.expiresAt).getTime()) {
      return res.status(400).json({ error: 'Code expired. Please request a new one.' });
    }
    if (otpEntry.otp !== otp.toString()) {
      return res.status(400).json({ error: 'Invalid code. Please try again.' });
    }

    otpEntry.used = true;
    await otpEntry.save();
    user.emailVerified = true;
    await user.save();

    const token = generateToken({ id: user._id.toString(), email: user.email, name: user.name });
    res.json({ message: 'Email verified! Welcome to LAN Chat.', token, user: publicUser(user) });
  } catch (err) {
    console.error('Verify error:', err);
    res.status(500).json({ error: 'Server error during verification' });
  }
});

// ── POST /api/auth/resend-otp ──────────────────────────────────────────
router.post('/resend-otp', async (req, res) => {
  try {
    const { userId } = req.body;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.emailVerified) return res.status(400).json({ error: 'Email already verified' });

    await issueOtp(user);
    res.json({ message: 'New code sent to your email!' });
  } catch (err) {
    console.error('Resend error:', err);
    res.status(500).json({ error: err.message || 'Failed to resend code' });
  }
});

// ── POST /api/auth/login ───────────────────────────────────────────────
router.post('/login', async (req, res) => {
  try {
    const { phone, password } = req.body;
    if (!phone || !password) return res.status(400).json({ error: 'phone and password are required' });

    const user = await User.findOne({ phone: phone.replace(/\s/g, '') });
    if (!user || !user.password) {
      return res.status(401).json({ error: 'No account found with this phone number' });
    }
    if (!user.emailVerified) {
      return res.status(403).json({ error: 'Email not verified', userId: user._id, requiresVerification: true });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ error: 'Incorrect password' });

    user.lastSeen = new Date();
    await user.save();

    const token = generateToken({ id: user._id.toString(), email: user.email, name: user.name });
    res.json({ message: 'Logged in!', token, user: publicUser(user) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Server error during login' });
  }
});

// ── POST /api/auth/google ──────────────────────────────────────────────
// Step 1 of Google sign-in: verify the credential from the Google button.
// If we already have a full account (with phone) for this Google user,
// log them straight in. Otherwise ask the frontend to collect a phone
// number and finish via /api/auth/google/complete.
router.post('/google', async (req, res) => {
  try {
    const { credential } = req.body;
    if (!credential) return res.status(400).json({ error: 'Missing Google credential' });

    const g = await verifyGoogleToken(credential);
    if (!g.emailVerified) return res.status(400).json({ error: 'Google account email is not verified' });

    let user = await User.findOne({ googleId: g.googleId });
    if (!user) user = await User.findOne({ email: g.email.toLowerCase() });

    if (user) {
      if (!user.googleId) {
        user.googleId = g.googleId;
        user.emailVerified = true;
        await user.save();
      }
      if (!user.phone) {
        const tempToken = jwt.sign(
          { purpose: 'complete-profile', googleId: g.googleId, email: g.email, name: g.name },
          JWT_SECRET,
          { expiresIn: '15m' }
        );
        return res.json({ needsPhone: true, tempToken, name: g.name, email: g.email });
      }
      user.lastSeen = new Date();
      await user.save();
      const token = generateToken({ id: user._id.toString(), email: user.email, name: user.name });
      return res.json({ message: 'Logged in with Google!', token, user: publicUser(user) });
    }

    // Brand new Google user — still need a phone number before we finish.
    const tempToken = jwt.sign(
      { purpose: 'complete-profile', googleId: g.googleId, email: g.email, name: g.name },
      JWT_SECRET,
      { expiresIn: '15m' }
    );
    res.json({ needsPhone: true, tempToken, name: g.name, email: g.email });
  } catch (err) {
    console.error('Google auth error:', err);
    res.status(401).json({ error: 'Google sign-in failed. Please try again.' });
  }
});

// ── POST /api/auth/google/complete ─────────────────────────────────────
// Step 2 of Google sign-in: attach the phone number and create/finish account.
router.post('/google/complete', async (req, res) => {
  try {
    const { tempToken, phone } = req.body;
    if (!tempToken || !phone) return res.status(400).json({ error: 'tempToken and phone are required' });
    if (!/^\+?[\d\s\-]{10,15}$/.test(phone)) {
      return res.status(400).json({ error: 'Invalid phone number format' });
    }

    let decoded;
    try {
      decoded = jwt.verify(tempToken, JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'Session expired, please sign in with Google again' });
    }
    if (decoded.purpose !== 'complete-profile') return res.status(400).json({ error: 'Invalid token' });

    const cleanPhone = phone.replace(/\s/g, '');
    const phoneTaken = await User.findOne({ phone: cleanPhone });
    if (phoneTaken) return res.status(409).json({ error: 'Phone number already registered' });

    let user = await User.findOne({ googleId: decoded.googleId });
    if (!user) user = await User.findOne({ email: decoded.email.toLowerCase() });

    if (user) {
      user.phone = cleanPhone;
      user.googleId = decoded.googleId;
      user.emailVerified = true;
      await user.save();
    } else {
      user = await User.create({
        phone: cleanPhone,
        email: decoded.email.toLowerCase(),
        name: decoded.name,
        googleId: decoded.googleId,
        avatar: decoded.name[0].toUpperCase(),
        emailVerified: true
      });
    }

    const token = generateToken({ id: user._id.toString(), email: user.email, name: user.name });
    res.json({ message: 'Account ready!', token, user: publicUser(user) });
  } catch (err) {
    console.error('Google complete error:', err);
    res.status(500).json({ error: 'Server error finishing sign-up' });
  }
});

// ── GET /api/auth/me ────────────────────────────────────────────────────
router.get('/me', verifyToken, async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json({ user: publicUser(user) });
});

module.exports = router;
