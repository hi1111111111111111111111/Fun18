const { hget, hset, hdel, hgetall, isOnline, lrange } = require('./_redis');
const { verifyAdmin, signAdmin } = require('./_auth');
const pusher = require('./_pusher');

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

function getRoomId(a, b) { return [a, b].sort().join('::'); }

module.exports = async (req, res) => {
  const action = req.query.action;

  if (action === 'login') {
    if (req.method !== 'POST') return res.status(405).end();
    if ((req.body || {}).password !== ADMIN_PASSWORD) return res.status(401).json({ error: 'Wrong password' });
    return res.json({ token: signAdmin() });
  }

  const admin = verifyAdmin(req);
  if (!admin) return res.status(401).json({ error: 'Not authenticated' });

  if (action === 'stats') {
    const allUsers = await hgetall('users');
    const all = Object.values(allUsers);
    const allGroups = await hgetall('groups');
    return res.json({
      totalUsers: all.filter(u => u.approved).length,
      pendingCount: all.filter(u => !u.approved && !u.banned).length,
      onlineUsers: all.filter(async u => await isOnline(u.username)).length,
      bannedCount: all.filter(u => u.banned).length,
      totalMessages: 0,
      totalGroups: Object.keys(allGroups).length
    });
  }

  if (action === 'users') {
    const allUsers = await hgetall('users');
    const list = await Promise.all(Object.values(allUsers).filter(u => u.approved || u.banned).map(async u => {
      const history = await hget('loginHistory', u.username) || [];
      const friends = await hget('friends', u.username) || [];
      return {
        id: u.id, username: u.displayName || u.username, friendCode: u.friendCode,
        approved: u.approved, banned: u.banned, online: await isOnline(u.username),
        joinedAt: u.joinedAt, friendCount: friends.length, messageCount: 0,
        loginHistory: history
      };
    }));
    return res.json(list);
  }

  if (action === 'pending') {
    const allUsers = await hgetall('users');
    return res.json(Object.values(allUsers).filter(u => !u.approved && !u.banned)
      .map(u => ({ id: u.id, username: u.displayName || u.username, joinedAt: u.joinedAt })));
  }

  if (action === 'groups') {
    const allGroups = await hgetall('groups');
    return res.json(Object.values(allGroups).map(g => ({
      id: g.id, name: g.name, createdBy: g.createdBy, createdAt: g.createdAt,
      members: g.members, messageCount: 0
    })));
  }

  if (action === 'logs-dm') {
    const { a, b } = req.query;
    if (!a || !b) return res.status(400).json({ error: 'Provide ?a=user1&b=user2' });
    const msgs = await lrange('msgs:' + getRoomId(a, b), 0, -1);
    return res.json(msgs);
  }

  if (action === 'logs-group') {
    const { groupId } = req.query;
    const g = await hget('groups', groupId);
    if (!g) return res.status(404).json({ error: 'Group not found' });
    const msgs = await lrange('msgs:' + groupId, 0, -1);
    return res.json(msgs);
  }

  if (req.method !== 'POST') return res.status(405).end();
  const body = req.body || {};

  if (action === 'approve') {
    const u = await hget('users', (body.username || '').toLowerCase());
    if (!u) return res.status(404).json({ error: 'User not found' });
    u.approved = true;
    await hset('users', u.username, u);
    return res.json({ ok: true });
  }

  if (action === 'reject') {
    const key = (body.username || '').toLowerCase();
    await hdel('users', key);
    return res.json({ ok: true });
  }

  if (action === 'ban') {
    const u = await hget('users', (body.username || '').toLowerCase());
    if (!u) return res.status(404).json({ error: 'User not found' });
    u.banned = true;
    await hset('users', u.username, u);
    await pusher.trigger('user-' + u.username, 'banned', {});
    return res.json({ ok: true });
  }

  if (action === 'unban') {
    const u = await hget('users', (body.username || '').toLowerCase());
    if (!u) return res.status(404).json({ error: 'User not found' });
    u.banned = false;
    await hset('users', u.username, u);
    return res.json({ ok: true });
  }

  if (action === 'delete') {
    const key = (body.username || '').toLowerCase();
    const u = await hget('users', key);
    if (!u) return res.status(404).json({ error: 'User not found' });
    await pusher.trigger('user-' + u.username, 'banned', {});
    await hdel('users', key);
    return res.json({ ok: true });
  }

  if (action === 'broadcast') {
    const msg = (body.message || '').trim();
    if (!msg) return res.status(400).json({ error: 'No message' });
    await pusher.trigger('global', 'announcement', { text: msg, timestamp: Date.now() });
    return res.json({ ok: true });
  }

  res.status(400).json({ error: 'Unknown action' });
};
