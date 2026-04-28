const { v4: uuidv4 } = require('uuid');
const { db, areFriends } = require('./_db');
const { verifyToken } = require('./_auth');
const pusher = require('./_pusher');

const MSG_TTL_MS = 10 * 24 * 60 * 60 * 1000;

module.exports = async (req, res) => {
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const me = user.username;
  const groupId = req.query.groupId;
  const action = req.query.action;

  // GET - list my groups or get messages
  if (req.method === 'GET') {
    if (groupId && action === 'messages') {
      const g = db.groups[groupId];
      if (!g) return res.status(404).json({ error: 'Group not found' });
      if (!g.members.includes(me)) return res.status(403).json({ error: 'Not a member' });
      const cutoff = Date.now() - MSG_TTL_MS;
      return res.json((db.messages[groupId] || []).filter(m => m.timestamp > cutoff));
    }
    return res.json(Object.values(db.groups).filter(g => g.members.includes(me))
      .map(g => ({ id: g.id, name: g.name, createdBy: g.createdBy, members: g.members })));
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const body = req.body || {};

  // Create group
  if (!groupId) {
    const { name, members } = body;
    if (!name || name.trim().length < 2) return res.status(400).json({ error: 'Group name must be 2+ characters' });
    const allMembers = [...new Set([me, ...(members || [])])];
    for (const m of members || []) {
      if (!areFriends(me, m)) return res.status(400).json({ error: m + ' is not your friend' });
    }
    const gId = 'grp_' + uuidv4();
    db.groups[gId] = { id: gId, name: name.trim(), createdBy: me, createdAt: Date.now(), members: allMembers };
    db.messages[gId] = [];
    for (const m of allMembers) {
      if (m !== me) await pusher.trigger('user-' + m, 'group_added', { groupId: gId, name: name.trim(), createdBy: me, members: allMembers });
    }
    return res.json({ groupId: gId, name: name.trim(), members: allMembers });
  }

  const g = db.groups[groupId];
  if (!g) return res.status(404).json({ error: 'Group not found' });

  // Send group message
  if (action === 'message') {
    if (!g.members.includes(me)) return res.status(403).json({ error: 'Not a member' });
    const { text } = body;
    if (!text?.trim()) return res.status(400).json({ error: 'No text' });
    const msg = { id: uuidv4(), from: me, groupId, text: text.trim(), timestamp: Date.now() };
    if (!db.messages[groupId]) db.messages[groupId] = [];
    db.messages[groupId].push(msg);
    for (const m of g.members.filter(m => m !== me)) {
      await pusher.trigger('user-' + m, 'new_group_message', msg);
    }
    return res.json({ ok: true, msg });
  }

  // Rename group
  if (action === 'rename') {
    if (g.createdBy !== me) return res.status(403).json({ error: 'Only creator can rename' });
    const name = (body.name || '').trim();
    if (name.length < 2) return res.status(400).json({ error: 'Name too short' });
    g.name = name;
    for (const m of g.members) await pusher.trigger('user-' + m, 'group_updated', { groupId, name, action: 'renamed', members: g.members });
    return res.json({ ok: true, name });
  }

  // Add members
  if (action === 'add') {
    if (g.createdBy !== me) return res.status(403).json({ error: 'Only creator can add members' });
    const added = [];
    for (const m of body.members || []) {
      if (g.members.includes(m)) continue;
      if (!areFriends(me, m)) return res.status(400).json({ error: m + ' is not your friend' });
      g.members.push(m); added.push(m);
    }
    for (const m of g.members) await pusher.trigger('user-' + m, 'group_updated', { groupId, name: g.name, action: 'members_added', added, members: g.members });
    return res.json({ ok: true, added, members: g.members });
  }

  // Kick member
  if (action === 'kick') {
    if (g.createdBy !== me) return res.status(403).json({ error: 'Only creator can kick' });
    const { username } = body;
    if (username === me) return res.status(400).json({ error: "Can't kick yourself" });
    g.members = g.members.filter(m => m !== username);
    await pusher.trigger('user-' + username, 'group_kicked', { groupId, name: g.name });
    for (const m of g.members) await pusher.trigger('user-' + m, 'group_updated', { groupId, name: g.name, action: 'member_kicked', kicked: username, members: g.members });
    return res.json({ ok: true, members: g.members });
  }

  res.status(400).json({ error: 'Unknown action' });
};
