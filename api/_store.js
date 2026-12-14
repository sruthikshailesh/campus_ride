/* Shared helpers for the CampusRide API (files starting with _ are not deployed as endpoints on Vercel).
   Upstash Redis over REST, plus the admin password check used by every write. */

const crypto = require('crypto');
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const hasDb = () => !!(URL_ && TOKEN);

async function redis(cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(cmd) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) throw new Error(data.error || `Redis HTTP ${r.status}`);
  return data.result;
}
async function getJSON(key) { const raw = await redis(['GET', key]); return raw ? JSON.parse(raw) : null; }
const setJSON = (key, v) => redis(['SET', key, JSON.stringify(v)]);
const del = key => redis(['DEL', key]);

function sameSecret(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
// Failed password attempts per IP, per instance (best effort).
const fails = new Map();
/* Returns null when the request carries the admin password, otherwise sends the error and returns true. */
function denyUnlessAdmin(req, res) {
  if (!process.env.ADMIN_PASSWORD) { res.status(503).json({ error: 'Set ADMIN_PASSWORD in Vercel to allow changes.' }); return true; }
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const now = Date.now(), list = (fails.get(ip) || []).filter(t => now - t < 15 * 60_000);
  fails.set(ip, list);
  if (list.length >= 10) { res.status(429).json({ error: 'Too many wrong passwords. Try again in 15 minutes.' }); return true; }
  if (!sameSecret(req.headers['x-admin-key'] || '', process.env.ADMIN_PASSWORD)) { list.push(now); res.status(401).json({ error: 'Wrong admin password.' }); return true; }
  return null;
}
function body(req) {
  if (typeof req.body !== 'string') return req.body || {};
  try { return JSON.parse(req.body); } catch { return {}; }
}

module.exports = { hasDb, getJSON, setJSON, del, denyUnlessAdmin, body };
