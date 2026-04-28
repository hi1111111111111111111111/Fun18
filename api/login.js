const bcrypt = require('bcryptjs');
const { hget, hset } = require('./_redis');
const { signToken } = require('./_auth');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const { username, password } = req.body || {};
    if (!username || !password) return res.status(400).json({ error: 'Fill in all fields' });
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
    const user = await hget('users', username.toLowerCase());
    if (!user) return res.status(401).json({ error: 'Wrong username or password' });
    if (user.banned) return res.status(403).json({ error: 'Your account has been banned.' });
    if (!user.approved) return res.status(403).json({ error: 'Your account is pending approval.' });
    const ok = await bcrypt.compare(password, user.passwordHash);
    // Save login history
    const history = await hget('loginHistory', user.username) || [];
    history.unshift({ time: Date.now(), ip, success: ok });
    await hset('loginHistory', user.username, history.slice(0, 20));
    if (!ok) return res.status(401).json({ error: 'Wrong username or password' });
    const token = signToken({ id: user.id, username: user.username });
    res.json({ token, username: user.displayName || user.username, friendCode: user.friendCode });
  } catch(e) {
    console.error('Login error:', e);
    res.status(500).json({ error: 'Server error, please try again' });
  }
};
