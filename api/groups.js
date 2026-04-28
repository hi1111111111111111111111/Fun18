const { v4: uuidv4 } = require('uuid');
const { hget, hset, hgetall, rpush, lrange } = require('./_redis');
const { verifyToken } = require('./_auth');
const pusher = require('./_pusher');

const MSG_TTL_MS = 10 * 24 * 60 * 60 * 1000;

module.exports = async (req, res) => {
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const me = user.username;
  const groupId = req.query.groupId;
  const action = req.query.action;

  if (req.method === 'GET') {
    if (groupId && action === 'messages') {
      const g = await hget('groups', groupId);
      if (!g) return res.status(404).json({ error: 'Group not found' });
      if (!g.members.includes(me)) return res.status(403).json({ error: 'Not a member' });
      const cutoff = Date.now() - MSG_TTL_MS;
      const msgs = await lrange('msgs:' + groupId, 0, -1);
      return res.json(msgs.filter(m => m.timestamp > cutoff));
    }
    const allGroups = await hgetall('groups');
    const myGroups = Object.values(allGroups).filter(g => g.members.includes(me))
      .map(g => ({ id: g.id, name: g.name, createdBy: g.createdBy, members: g.members }));
    return res.json(myGroups);
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = req.body || {};

  // Create group
  if (!groupId) {
    const { name, members } = body;
    if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Group name must be 2+ characters' });
    const allMembers = [...new Set([me, ...(members || [])])];
    const myFriends = await hget('friends', me) || [];
    for (const m of members || []) {
      if (!myFriends.includes(m)) return res.status(400).json({ error: m + ' is not your friend' });
    }
    const gId = 'grp_' + uuidv4();
    const group = { id: gId, name: name.trim(), createdBy: me, createdAt: Date.now(), members: allMembers };
    await hset('groups', gId, group);
    for (const m of allMembers) {
      if (m !== me) await pusher.trigger('user-' + m, 'group_added', { groupId: gId, name: name.trim(), createdBy: me, members: allMembers });
    }
    return res.json({ groupId: gId, name: name.trim(), members: allMembers });
  }

  const g = await hget('groups', groupId);
  if (!g) return res.status(404).json({ error: 'Group not found' });

  if (action === 'message') {
    if (!g.members.includes(me)) return res.status(403).json({ error: 'Not a member' });
    const { text } = body;
    if (!text?.trim()) return res.status(400).json({ error: 'No text' });
    const msg = { id: uuidv4(), from: me, groupId, text: text.trim(), timestamp: Date.now() };
    await rpush('msgs:' + groupId, msg);
    for (const m of g.members.filter(m => m !== me)) {
      await pusher.trigger('user-' + m, 'new_group_message', msg);
    }
    return res.json({ ok: true, msg });
  }

  if (action === 'rename') {
    if (g.createdBy !== me) return res.status(403).json({ error: 'Only creator can rename' });
    const name = (body.name || '').trim();
    if (name.length < 2) return res.status(400).json({ error: 'Name too short' });
    g.name = name;
    await hset('groups', groupId, g);
    for (const m of g.members) await pusher.trigger('user-' + m, 'group_updated', { groupId, name, action: 'renamed', members: g.members });
    return res.json({ ok: true, name });
  }

  if (action === 'add') {
    if (g.createdBy !== me) return res.status(403).json({ error: 'Only creator can add members' });
    const myFriends = await hget('friends', me) || [];
    const added = [];
    for (const m of body.members || []) {
      if (g.members.includes(m)) continue;
      if (!myFriends.includes(m)) return res.status(400).json({ error: m + ' is not your friend' });
      g.members.push(m); added.push(m);
    }
    await hset('groups', groupId, g);
    for (const m of g.members) await pusher.trigger('user-' + m, 'group_updated', { groupId, name: g.name, action: 'members_added', added, members: g.members });
    return res.json({ ok: true, added, members: g.members });
  }

  if (action === 'kick') {
    if (g.createdBy !== me) return res.status(403).json({ error: 'Only creator can kick' });
    const { username } = body;
    if (username === me) return res.status(400).json({ error: "Can't kick yourself" });
    g.members = g.members.filter(m => m !== username);
    await hset('groups', groupId, g);
    await pusher.trigger('user-' + username, 'group_kicked', { groupId, name: g.name });
    for (const m of g.members) await pusher.trigger('user-' + m, 'group_updated', { groupId, name: g.name, action: 'member_kicked', kicked: username, members: g.members });
    return res.json({ ok: true, members: g.members });
  }

  res.status(400).json({ error: 'Unknown action' });
};
