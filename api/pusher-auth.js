const { verifyToken } = require('./_auth');
const pusher = require('./_pusher');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const { socket_id, channel_name } = req.body;
  // Only allow users to subscribe to their own channel
  if (channel_name !== 'user-' + user.username) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const auth = pusher.authorizeChannel(socket_id, channel_name);
  res.json(auth);
};
