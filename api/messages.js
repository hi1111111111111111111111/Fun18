const { v4: uuidv4 } = require('uuid');
const { db, getRoomId } = require('./_db');
const { verifyToken } = require('./_auth');
const pusher = require('./_pusher');

const MSG_TTL_MS = 10 * 24 * 60 * 60 * 1000;

module.exports = async (req, res) => {
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const me = user.username;

  // WebRTC signalling
  if (req.method === 'POST' && req.body?._event) {
    const { _event, to, offer, answer, candidate, callType } = req.body;
    const eventMap = {
      'call_user': { event: 'incoming_call', data: { from: me, offer, callType } },
      'call_answer': { event: 'call_answered', data: { from: me, answer } },
      'call_ice': { event: 'call_ice', data: { from: me, candidate } },
      'call_end': { event: 'call_ended', data: { from: me } },
      'call_reject': { event: 'call_rejected', data: { from: me } },
    };
    const mapped = eventMap[_event];
    if (mapped && to) {
      await pusher.trigger('user-' + to, mapped.event, mapped.data);
      return res.json({ ok: true });
    }
  }

  // GET /api/messages?with=username
  if (req.method === 'GET') {
    const other = req.query.with;
    if (!other) return res.status(400).json({ error: 'Provide ?with=username' });
    const roomId = getRoomId(me, other);
    const cutoff = Date.now() - MSG_TTL_MS;
    return res.json((db.messages[roomId] || []).filter(m => m.timestamp > cutoff));
  }

  // POST - send message
  if (req.method === 'POST') {
    const { to, text } = req.body || {};
    if (!to || !text?.trim()) return res.status(400).json({ error: 'Missing to or text' });
    const roomId = getRoomId(me, to);
    const msg = { id: uuidv4(), from: me, to, text: text.trim(), timestamp: Date.now() };
    if (!db.messages[roomId]) db.messages[roomId] = [];
    db.messages[roomId].push(msg);
    await pusher.trigger('user-' + to, 'new_message', msg);
    return res.json({ ok: true, msg });
  }

  res.status(405).json({ error: 'Method not allowed' });
};
