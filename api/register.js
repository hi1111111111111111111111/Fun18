const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { db, genCode } = require('./_db');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'Fill in all fields' });
    if (username.length < 3) return res.status(400).json({ error: 'Username must be 3+ characters' });
    if (password.length < 6) return res.status(400).json({ error: 'Password must be 6+ characters' });
    if (!/^[a-zA-Z0-9_]+$/.test(username)) return res.status(400).json({ error: 'Letters, numbers and underscores only' });
    const key = username.toLowerCase();
    if (db.users[key]) return res.status(409).json({ error: 'Username already taken' });
    const hash = await bcrypt.hash(password, 10);
    const usedCodes = new Set(Object.values(db.users).map(u => u.friendCode));
    let code;
    do { code = genCode(); } while (usedCodes.has(code));
    db.users[key] = {
      id: uuidv4(), username: key, displayName: username,
      passwordHash: hash, friendCode: code,
      approved: false, banned: false, joinedAt: Date.now(), avatar: null
    };
    res.json({ pending: true });
  } catch(e) {
    console.error('Register error:', e);
    res.status(500).json({ error: 'Server error, please try again' });
  }
};
