const bcrypt = require('bcryptjs');
const { hget, hset } = require('./_redis');
const { verifyToken, signToken } = require('./_auth');
const pusher = require('./_pusher');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const u = await hget('users', user.username);
  if (!u) return res.status(404).json({ error: 'User not found' });
  const { action } = req.query;
  const body = req.body || {};

  if (action === 'change-password') {
    const { currentPassword, newPassword } = body;
    if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Fill in all fields' });
    if (newPassword.length < 6) return res.status(400).json({ error: 'Password must be 6+ characters' });
    if (!await bcrypt.compare(currentPassword, u.passwordHash)) return res.status(401).json({ error: 'Current password is wrong' });
    u.passwordHash = await bcrypt.hash(newPassword, 10);
    await hset('users', u.username, u);
    return res.json({ ok: true });
  }

  if (action === 'change-username') {
    const { newUsername, password } = body;
    if (!newUsername || !password) return res.status(400).json({ error: 'Fill in all fields' });
    if (newUsername.length < 3) return res.status(400).json({ error: 'Username must be 3+ characters' });
    if (!await bcrypt.compare(password, u.passwordHash)) return res.status(401).json({ error: 'Wrong password' });
    const existing = await hget('users', newUsername.toLowerCase());
    if (existing && newUsername.toLowerCase() !== u.username) return res.status(409).json({ error: 'Username taken' });
    u.displayName = newUsername;
    await hset('users', u.username, u);
    const token = signToken({ id: u.id, username: u.username });
    return res.json({ ok: true, username: newUsername, token });
  }

  if (action === 'change-avatar') {
    const { avatar } = body;
    if (!avatar) return res.status(400).json({ error: 'No avatar' });
    const buf = Buffer.from(avatar.split(',')[1] || avatar, 'base64');
    if (buf.length > 300 * 1024) return res.status(400).json({ error: 'Image too large (max 300KB)' });
    u.avatar = avatar;
    await hset('users', u.username, u);
    const friends = await hget('friends', u.username) || [];
    for (const f of friends) {
      await pusher.trigger('user-' + f, 'avatar_updated', { username: u.username, avatar });
    }
    return res.json({ ok: true });
  }

  res.status(400).json({ error: 'Unknown action' });
};
