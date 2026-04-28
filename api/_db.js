// Vercel serverless functions share memory within the same instance
// Data is stored in module-level variables (persists between warm calls)
// For true persistence across cold starts, a DB would be needed
// but for this use case warm instances handle most traffic

const { v4: uuidv4 } = require('uuid');

if (!global._vaultmsg) {
  global._vaultmsg = {
    users: {},        // key -> user
    friends: {},      // username -> [usernames]
    requests: {},     // username -> { in: [], out: [] }
    messages: {},     // roomId -> [msgs]
    groups: {},       // groupId -> group
    files: {},        // fileId -> file
    loginHistory: {}, // username -> [entries]
    onlineUsers: {},  // username -> { lastSeen, pusherChannel }
  };
}

const db = global._vaultmsg;

function getRoomId(a, b) { return [a, b].sort().join('::'); }

function genCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'VAULT-';
  for (let i = 0; i < 4; i++) code += c[Math.floor(Math.random() * c.length)];
  return code;
}

function getFriends(u) { return db.friends[u] || []; }
function areFriends(a, b) { return (db.friends[a] || []).includes(b); }
function getReqs(u) {
  if (!db.requests[u]) db.requests[u] = { in: [], out: [] };
  return db.requests[u];
}

module.exports = { db, getRoomId, genCode, getFriends, areFriends, getReqs, uuidv4 };
