const { hget, setOnline, setOffline } = require('./_redis');
const { verifyToken } = require('./_auth');
const pusher = require('./_pusher');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const me = user.username;
  const { online } = req.body || {};
  if (online) { await setOnline(me); } else { await setOffline(me); }
  const friends = await hget('friends', me) || [];
  for (const f of friends) {
    await pusher.trigger('user-' + f, 'user_status', { username: me, online: !!online });
  }
  res.json({ ok: true });
};
