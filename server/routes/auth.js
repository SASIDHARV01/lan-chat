const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { createHash, randomInt, randomUUID, timingSafeEqual } = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Otp = require('../models/Otp');
const { generateToken, verifyToken, jwtSecret } = require('../middleware/auth');
const { sendEmail, otpEmailHTML } = require('../utils/email');
const { verifyGoogleToken } = require('../utils/googleAuth');

function generateOTP() {
  return randomInt(100000, 1000000).toString();
}

function publicUser(u) {
  return {
    id: u._id,
    name: u.name,
    email: u.email?.endsWith('@lanchat.invalid') ? undefined : u.email,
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

function sessionFor(user) {
  return {
    token: generateToken({ id: user._id.toString(), name: user.name }),
    user: publicUser(user)
  };
}

function validInvite(value, expected) {
  if (typeof value !== 'string' || value.length > 256) return false;
  const digest = input => createHash('sha256').update(input).digest();
  return timingSafeEqual(digest(value.trim()), digest(expected));
}

router.post('/register', async (req, res) => {
  try {
    const { phone, email, name, password, inviteCode } = req.body || {};
    const invite = process.env.LAN_INVITE_CODE?.trim();
    if ([phone, name, password].some(value => typeof value !== 'string' || !value.trim())) {
      return res.status(400).json({ error: 'Name, phone number, and password are required' });
    }
    if (!/^\+?[\d\s-]{10,15}$/.test(phone)) return res.status(400).json({ error: 'Invalid phone number format' });
    if (password.length < 6 || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Use a password of at least 6 characters and at most 72 bytes' });
    }
    if (invite && !validInvite(inviteCode, invite)) {
      return res.status(403).json({ error: 'Enter the invite code from your host' });
    }

    const cleanPhone = phone.replace(/\s/g, '');
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!invite && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Enter a valid email address' });
    }

    let user = await User.findOne({ phone: cleanPhone });
    if (user) {
      const pending = !user.emailVerified && !user.lanApproved && user.password;
      const samePassword = pending && await bcrypt.compare(password, user.password);
      if (!samePassword || (!invite && user.email !== cleanEmail)) {
        return res.status(409).json({ error: 'This phone number is registered. Sign in to continue.' });
      }
      if (invite) {
        user.lanApproved = true;
        await user.save();
      }
    } else {
      if (!invite && await User.findOne({ email: cleanEmail })) {
        return res.status(409).json({ error: 'Email already registered' });
      }

      user = await User.create({
        phone: cleanPhone,
        email: invite ? `lan-${randomUUID()}@lanchat.invalid` : cleanEmail,
        name: name.trim(),
        password: await bcrypt.hash(password, 10),
        avatar: Array.from(name.trim())[0].toUpperCase(),
        lanApproved: Boolean(invite)
      });
    }

    if (invite) return res.status(201).json(sessionFor(user));

    try {
      await issueOtp(user);
    } catch (error) {
      console.error('LanChat signup email delivery failed:', error.message);
      return res.status(502).json({
        error: 'Your account was saved, but the verification email could not be sent. Contact the host, then sign in to request another code.'
      });
    }
    res.status(201).json({ userId: user._id });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ error: 'This phone number or email is registered. Sign in to continue.' });
    console.error('Register error:', error.message);
    res.status(500).json({ error: 'Could not create the account. Try again.' });
  }
});

// ── POST /api/auth/verify-email ────────────────────────────────────────
router.post('/verify-email', async (req, res) => {
  try {
    const { userId, otp } = req.body;
    if (!userId || !otp) return res.status(400).json({ error: 'userId and otp are required' });

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.emailVerified || user.lanApproved) return res.status(400).json({ error: 'This account is already active' });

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
  if (process.env.LAN_INVITE_CODE?.trim()) {
    return res.status(409).json({ error: 'This LanChat host uses invite signup. Go to Create account to finish setup.' });
  }
  try {
    const { userId } = req.body;
    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.emailVerified || user.lanApproved) return res.status(400).json({ error: 'This account is already active' });

    await issueOtp(user);
    res.json({ message: 'New code sent to your email!' });
  } catch (err) {
    console.error('Resend error:', err.message);
    res.status(502).json({ error: 'The verification email could not be sent. Contact the host and try again.' });
  }
});

// ── POST /api/auth/login ───────────────────────────────────────────────
router.post('/login', async (req, res) => {
  try {
    const { phone, password } = req.body;
    if (typeof phone !== 'string' || typeof password !== 'string' || !phone || !password) return res.status(400).json({ error: 'phone and password are required' });

    const user = await User.findOne({ phone: phone.replace(/\s/g, '') });
    if (!user || !user.password) {
      return res.status(401).json({ error: 'No account found with this phone number' });
    }
    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ error: 'Incorrect password' });

    if (!user.emailVerified && !user.lanApproved) {
      if (process.env.LAN_INVITE_CODE?.trim()) {
        return res.status(403).json({ error: 'Finish setup through Create account with your existing phone number, password, and the host’s invite code.' });
      }
      return res.status(403).json({ error: 'Email not verified', userId: user._id, email: user.email, requiresVerification: true });
    }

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
          jwtSecret(),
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
      jwtSecret(),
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
      decoded = jwt.verify(tempToken, jwtSecret());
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
router.get('/me', verifyToken, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

module.exports = router;
