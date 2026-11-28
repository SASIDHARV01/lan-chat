const jwt = require('jsonwebtoken');
const { isObjectIdOrHexString } = require('mongoose');
const User = require('../models/User');

function jwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret === 'lan-chat-secret-change-in-production') {
    throw new Error('Set JWT_SECRET in server/.env before starting LanChat');
  }
  return secret;
}

async function resolveSession(token) {
  let claims;
  try {
    claims = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'] });
  } catch {
    return null;
  }
  if (!claims || claims.purpose || !isObjectIdOrHexString(claims.id)) return null;

  const account = await User.findOne(User.activeAccountFilter({ _id: claims.id }))
    .select('name email phone avatar avatarColor').lean();
  return account ? { ...account, id: account._id.toString() } : null;
}

async function verifyToken(req, res, next) {
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Access token required' });

  try {
    const user = await resolveSession(token);
    if (!user) return res.status(401).json({ error: 'Your session has ended. Sign in again.' });
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function generateToken(payload) {
  return jwt.sign(payload, jwtSecret(), { expiresIn: '30d' });
}

module.exports = { verifyToken, resolveSession, generateToken, jwtSecret };
