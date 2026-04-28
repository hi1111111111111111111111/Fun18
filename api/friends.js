const { db, getFriends, areFriends, getReqs } = require('./_db');
const { verifyToken } = require('./_auth');
const pusher = require('./_pusher');

module.exports = async (req, res) => {
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const me = user.username;

  // GET /api/friends - list friends
  if (req.method === 'GET' && !req.query.action) {
    const friends = getFriends(me).map(name => {
      const u = db.users[name.toLowerCase()];
      return u ? { id: u.id, username: u.displayName || u.username, online: !!db.onlineUsers[u.username], avatar: u.avatar || null } : null;
    }).filter(Boolean);
    return res.json(friends);
  }

  // GET /api/friends?action=pending
  if (req.method === 'GET' && req.query.action === 'pending') {
    return res.json((getReqs(me).in || []).map(u => ({ username: u })));
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { action, code, username: targetUsername } = req.body || {};

  // Send friend request
  if (action === 'request') {
    const target = Object.values(db.users).find(u => u.friendCode === code?.trim().toUpperCase());
    if (!target) return res.status(404).json({ error: 'Friend code not found' });
    if (target.username === me) return res.status(400).json({ error: "That's your own code!" });
    if (!target.approved || target.banned) return res.status(404).json({ error: 'User not found' });
    if (areFriends(me, target.username)) return res.status(409).json({ error: 'Already friends!' });
    const myReqs = getReqs(me);
    if (myReqs.out.includes(target.username)) return res.status(409).json({ error: 'Request already sent!' });
    myReqs.out.push(target.username);
    getReqs(target.username).in.push(me);
    await pusher.trigger('user-' + target.username, 'friend_request', { from: me });
    return res.json({ ok: true, to: target.username });
  }

  // Accept friend request
  if (action === 'accept') {
    const myReqs = getReqs(me);
    if (!myReqs.in.includes(targetUsername)) return res.status(400).json({ error: 'No pending request' });
    myReqs.in = myReqs.in.filter(u => u !== targetUsername);
    getReqs(targetUsername).out = getReqs(targetUsername).out.filter(u => u !== me);
    if (!db.friends[me]) db.friends[me] = [];
    if (!db.friends[targetUsername]) db.friends[targetUsername] = [];
    if (!db.friends[me].includes(targetUsername)) db.friends[me].push(targetUsername);
    if (!db.friends[targetUsername].includes(me)) db.friends[targetUsername].push(me);
    await pusher.trigger('user-' + targetUsername, 'friend_accepted', { by: me, online: !!db.onlineUsers[me] });
    return res.json({ ok: true, username: targetUsername, online: !!db.onlineUsers[targetUsername] });
  }

  // Decline friend request
  if (action === 'decline') {
    getReqs(me).in = getReqs(me).in.filter(u => u !== targetUsername);
    getReqs(targetUsername).out = (getReqs(targetUsername).out || []).filter(u => u !== me);
    return res.json({ ok: true });
  }

  res.status(400).json({ error: 'Unknown action' });
};
