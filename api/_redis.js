// Upstash Redis REST client - no npm package needed, uses fetch
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(command, ...args) {
  const r = await fetch(`${REDIS_URL}/${command}/${args.map(a => encodeURIComponent(typeof a === 'object' ? JSON.stringify(a) : a)).join('/')}`, {
    headers: { Authorization: `Bearer ${REDIS_TOKEN}` }
  });
  const d = await r.json();
  return d.result;
}

// Simple get/set/delete wrappers storing JSON
async function get(key) {
  const val = await redis('get', key);
  if (!val) return null;
  try { return JSON.parse(val); } catch { return val; }
}

async function set(key, value) {
  return redis('set', key, JSON.stringify(value));
}

async function del(key) {
  return redis('del', key);
}

// Hash operations for collections (e.g. users, groups)
async function hget(hash, field) {
  const val = await redis('hget', hash, field);
  if (!val) return null;
  try { return JSON.parse(val); } catch { return val; }
}

async function hset(hash, field, value) {
  return redis('hset', hash, field, JSON.stringify(value));
}

async function hdel(hash, field) {
  return redis('hdel', hash, field);
}

async function hgetall(hash) {
  const result = await redis('hgetall', hash);
  if (!result) return {};
  // Upstash returns flat array [key, val, key, val, ...]
  const obj = {};
  if (Array.isArray(result)) {
    for (let i = 0; i < result.length; i += 2) {
      try { obj[result[i]] = JSON.parse(result[i+1]); } catch { obj[result[i]] = result[i+1]; }
    }
  } else if (typeof result === 'object') {
    for (const [k, v] of Object.entries(result)) {
      try { obj[k] = JSON.parse(v); } catch { obj[k] = v; }
    }
  }
  return obj;
}

// List operations for messages
async function rpush(key, value) {
  return redis('rpush', key, JSON.stringify(value));
}

async function lrange(key, start, end) {
  const result = await redis('lrange', key, start, end);
  if (!result) return [];
  return result.map(v => { try { return JSON.parse(v); } catch { return v; } });
}

async function llen(key) {
  return (await redis('llen', key)) || 0;
}

// Online users (short TTL)
async function setOnline(username) {
  return redis('setex', `online:${username}`, 300, '1'); // 5 min TTL
}
async function setOffline(username) {
  return redis('del', `online:${username}`);
}
async function isOnline(username) {
  return !!(await redis('get', `online:${username}`));
}

module.exports = { get, set, del, hget, hset, hdel, hgetall, rpush, lrange, llen, setOnline, setOffline, isOnline };
