const { hget, hset, hgetall, isOnline } = require('./_redis');
const { verifyToken } = require('./_auth');
const pusher = require('./_pusher');

module.exports = async (req, res) => {
  const user = verifyToken(req);
  if (!user) return res.status(401).json({ error: 'Not authenticated' });
  const me = user.username;

  if (req.method === 'GET') {
    if (req.query.action === 'pending') {
      const reqs = await hget('requests', me) || { in: [], out: [] };
      return res.json((reqs.in || []).map(u => ({ username: u })));
    }
    const friendList = await hget('friends', me) || [];
    const allUsers = await hgetall('users');
    const friends = await Promise.all(friendList.map(async name => {
      const u = allUsers[name.toLowerCase()];
      return u ? { id: u.id, username: u.displayName || u.username, online: await isOnline(u.username), avatar: u.avatar || null } : null;
    }));
    return res.json(friends.filter(Boolean));
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { action, code, username: targetUsername } = req.body || {};

  if (action === 'request') {
    const allUsers = await hgetall('users');
    const target = Object.values(allUsers).find(u => u.friendCode === code?.trim().toUpperCase());
    if (!target) return res.status(404).json({ error: 'Friend code not found' });
    if (target.username === me) return res.status(400).json({ error: "That's your own code!" });
    if (!target.approved || target.banned) return res.status(404).json({ error: 'User not found' });
    const myFriends = await hget('friends', me) || [];
    if (myFriends.includes(target.username)) return res.status(409).json({ error: 'Already friends!' });
    const myReqs = await hget('requests', me) || { in: [], out: [] };
    if (myReqs.out.includes(target.username)) return res.status(409).json({ error: 'Request already sent!' });
    myReqs.out.push(target.username);
    await hset('requests', me, myReqs);
    const theirReqs = await hget('requests', target.username) || { in: [], out: [] };
    theirReqs.in.push(me);
    await hset('requests', target.username, theirReqs);
    await pusher.trigger('user-' + target.username, 'friend_request', { from: me });
    return res.json({ ok: true, to: target.username });
  }

  if (action === 'accept') {
    const myReqs = await hget('requests', me) || { in: [], out: [] };
    if (!myReqs.in.includes(targetUsername)) return res.status(400).json({ error: 'No pending request' });
    myReqs.in = myReqs.in.filter(u => u !== targetUsername);
    await hset('requests', me, myReqs);
    const theirReqs = await hget('requests', targetUsername) || { in: [], out: [] };
    theirReqs.out = theirReqs.out.filter(u => u !== me);
    await hset('requests', targetUsername, theirReqs);
    const myFriends = await hget('friends', me) || [];
    if (!myFriends.includes(targetUsername)) myFriends.push(targetUsername);
    await hset('friends', me, myFriends);
    const theirFriends = await hget('friends', targetUsername) || [];
    if (!theirFriends.includes(me)) theirFriends.push(me);
    await hset('friends', targetUsername, theirFriends);
    const online = await isOnline(targetUsername);
    await pusher.trigger('user-' + targetUsername, 'friend_accepted', { by: me, online: await isOnline(me) });
    return res.json({ ok: true, username: targetUsername, online });
  }

  if (action === 'decline') {
    const myReqs = await hget('requests', me) || { in: [], out: [] };
    myReqs.in = myReqs.in.filter(u => u !== targetUsername);
    await hset('requests', me, myReqs);
    const theirReqs = await hget('requests', targetUsername) || { in: [], out: [] };
    theirReqs.out = theirReqs.out.filter(u => u !== me);
    await hset('requests', targetUsername, theirReqs);
    return res.json({ ok: true });
  }

  res.status(400).json({ error: 'Unknown action' });
};
