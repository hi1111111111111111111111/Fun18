const { v4: uuidv4 } = require('uuid');
const { hget, hset, rpush } = require('./_redis');
const { verifyToken } = require('./_auth');
const pusher = require('./_pusher');

function getRoomId(a, b) { return [a, b].sort().join('::'); }

module.exports = async (req, res) => {
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const me = user.username;
  const fileId = req.query.fileId;

  if (req.method === 'GET' && fileId) {
    const f = await hget('files', fileId);
    if (!f) return res.status(404).json({ error: 'File not found' });
    const buf = Buffer.from(f.data, 'base64');
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', 'attachment; filename="' + f.name + '"');
    return res.send(buf);
  }

  if (req.method === 'POST') {
    const { name, data, mimeType, roomId, groupId } = req.body || {};
    if (!name || !data) return res.status(400).json({ error: 'No file data' });
    const buf = Buffer.from(data, 'base64');
    if (buf.length > 10 * 1024 * 1024) return res.status(400).json({ error: 'File too large (max 10MB)' });
    const targetRoom = groupId || roomId;
    if (!targetRoom) return res.status(400).json({ error: 'No room specified' });
    const fId = uuidv4();
    await hset('files', fId, { id: fId, name, size: buf.length, mimeType: mimeType || 'application/octet-stream', from: me, roomId: targetRoom, data, timestamp: Date.now() });
    const msg = { id: uuidv4(), from: me, text: '', fileId: fId, fileName: name, fileSize: buf.length, fileMime: mimeType, timestamp: Date.now() };
    if (groupId) {
      const g = await hget('groups', groupId);
      if (!g || !g.members.includes(me)) return res.status(403).json({ error: 'Not a member' });
      msg.groupId = groupId;
      await rpush('msgs:' + groupId, msg);
      for (const m of g.members.filter(m => m !== me)) await pusher.trigger('user-' + m, 'new_group_message', msg);
    } else {
      const to = roomId.split('::').find(u => u !== me);
      msg.to = to;
      await rpush('msgs:' + roomId, msg);
      await pusher.trigger('user-' + to, 'new_message', msg);
    }
    return res.json({ ok: true, fileId: fId, msg });
  }

  res.status(405).json({ error: 'Method not allowed' });
};
