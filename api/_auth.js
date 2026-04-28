const jwt = require('jsonwebtoken');
const JWT_SECRET = process.env.JWT_SECRET || 'vaultmsg-dev-secret';

function verifyToken(req) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return null;
  try { return jwt.verify(token, JWT_SECRET); }
  catch { return null; }
}

function verifyAdmin(req) {
  const user = verifyToken(req);
  return user?.isAdmin ? user : null;
}

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

function signAdmin() {
  return jwt.sign({ isAdmin: true }, JWT_SECRET, { expiresIn: '8h' });
}

module.exports = { verifyToken, verifyAdmin, signToken, signAdmin, JWT_SECRET };
