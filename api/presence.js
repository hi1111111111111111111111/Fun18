const { db, getFriends } = require('./_db');
const { verifyToken } = require('./_auth');
const pusher = require('./_pusher');

module.exports = async (req, res) => {
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const me = user.username;

  if (req.method === 'POST') {
    const { online } = req.body || {};
    if (online) {
      db.onlineUsers[me] = { lastSeen: Date.now() };
    } else {
      delete db.onlineUsers[me];
    }
    // Notify friends
    for (const f of getFriends(me)) {
      await pusher.trigger('user-' + f, 'user_status', { username: me, online: !!online });
    }
    return res.json({ ok: true });
  }

  res.status(405).json({ error: 'Method not allowed' });
};
