const { db, getFriends } = require('./_db');
const { verifyAdmin, signAdmin } = require('./_auth');
const pusher = require('./_pusher');

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

module.exports = async (req, res) => {
  const action = req.query.action;

  // Admin login
  if (action === 'login') {
    if (req.method !== 'POST') return res.status(405).end();
    if ((req.body || {}).password !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Wrong password' });
    return res.json({ token: signAdmin() });
  }

  const admin = verifyAdmin(req);
  if (!admin) return res.status(401).json({ error: 'Not authenticated' });

  // Stats
  if (action === 'stats') {
    const all = Object.values(db.users);
    return res.json({
      totalUsers: all.filter(u => u.approved).length,
      pendingCount: all.filter(u => !u.approved && !u.banned).length,
      onlineUsers: Object.keys(db.onlineUsers).length,
      bannedCount: all.filter(u => u.banned).length,
      totalMessages: Object.values(db.messages).reduce((a, b) => a + b.length, 0),
      totalGroups: Object.keys(db.groups).length
    });
  }

  // Users list
  if (action === 'users') {
    return res.json(Object.values(db.users).filter(u => u.approved || u.banned).map(u => ({
      id: u.id, username: u.displayName || u.username, friendCode: u.friendCode,
      approved: u.approved, banned: u.banned, online: !!db.onlineUsers[u.username],
      joinedAt: u.joinedAt, friendCount: getFriends(u.username).length,
      messageCount: Object.values(db.messages).reduce((a, msgs) => a + msgs.filter(m => m.from === u.username).length, 0),
      loginHistory: db.loginHistory[u.username] || []
    })));
  }

  // Pending users
  if (action === 'pending') {
    return res.json(Object.values(db.users).filter(u => !u.approved && !u.banned)
      .map(u => ({ id: u.id, username: u.displayName || u.username, joinedAt: u.joinedAt })));
  }

  // Groups
  if (action === 'groups') {
    return res.json(Object.values(db.groups).map(g => ({
      id: g.id, name: g.name, createdBy: g.createdBy, createdAt: g.createdAt,
      members: g.members, messageCount: (db.messages[g.id] || []).length
    })));
  }

  // DM logs
  if (action === 'logs-dm') {
    const { a, b } = req.query;
    if (!a || !b) return res.status(400).json({ error: 'Provide ?a=user1&b=user2' });
    const roomId = [a, b].sort().join('::');
    return res.json(db.messages[roomId] || []);
  }

  // Group logs
  if (action === 'logs-group') {
    const { groupId } = req.query;
    if (!db.groups[groupId]) return res.status(404).json({ error: 'Group not found' });
    return res.json(db.messages[groupId] || []);
  }

  if (req.method !== 'POST') return res.status(405).end();
  const body = req.body || {};

  if (action === 'approve') {
    const u = db.users[(body.username || '').toLowerCase()];
    if (!u) return res.status(404).json({ error: 'User not found' });
    u.approved = true;
    return res.json({ ok: true });
  }

  if (action === 'reject') {
    const key = (body.username || '').toLowerCase();
    if (!db.users[key]) return res.status(404).json({ error: 'User not found' });
    delete db.users[key];
    return res.json({ ok: true });
  }

  if (action === 'ban') {
    const u = db.users[(body.username || '').toLowerCase()];
    if (!u) return res.status(404).json({ error: 'User not found' });
    u.banned = true;
    await pusher.trigger('user-' + u.username, 'banned', {});
    return res.json({ ok: true });
  }

  if (action === 'unban') {
    const u = db.users[(body.username || '').toLowerCase()];
    if (!u) return res.status(404).json({ error: 'User not found' });
    u.banned = false;
    return res.json({ ok: true });
  }

  if (action === 'delete') {
    const key = (body.username || '').toLowerCase();
    const u = db.users[key];
    if (!u) return res.status(404).json({ error: 'User not found' });
    await pusher.trigger('user-' + u.username, 'banned', {});
    getFriends(u.username).forEach(f => { db.friends[f] = (db.friends[f] || []).filter(x => x !== u.username); });
    delete db.friends[u.username];
    delete db.requests[u.username];
    delete db.loginHistory[u.username];
    Object.values(db.groups).forEach(g => { g.members = g.members.filter(m => m !== u.username); });
    delete db.users[key];
    return res.json({ ok: true });
  }

  if (action === 'broadcast') {
    const msg = (body.message || '').trim();
    if (!msg) return res.status(400).json({ error: 'No message' });
    await pusher.trigger('global', 'announcement', { text: msg, timestamp: Date.now() });
    return res.json({ ok: true, sent: Object.keys(db.onlineUsers).length });
  }

  res.status(400).json({ error: 'Unknown action' });
};
