/* CampusRide: today's live bus state, shared by every rider (Upstash Redis).

   GET  /api/live                       -> 200 { shared: true, day, live: {routeId: {...}} | {}, reports: [...] }
   POST /api/live { action: 'report', route, delay, reason, near?, by? }      anyone (rate limited)
   POST /api/live { action: 'depart' | 'undo' | 'clear', route, by? }         staff
   POST /api/live { action: 'pos', route, pos, stop, by? }                    staff
   POST /api/live { action: 'check' }                                         staff: verifies the password only
   Staff requests need the header  x-staff-key: <STAFF_PASSWORD or ADMIN_PASSWORD>.
   Every POST answers with the new state, like GET.
   The state starts fresh each day (India time), so yesterday's delays never carry over. */

const crypto = require('crypto');
const { hasDb, getJSON, setJSON, body: readBody } = require('./_store');
const KEY = 'campusride:live';
const REASONS = ['Traffic', 'Breakdown', 'Rain', 'Route Change'];
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const routeOk = id => typeof id === 'string' && /^\d{2,3}$/.test(id);

function same(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest(), y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
function isStaff(req) {
  const k = req.headers['x-staff-key'] || '';
  if (!k) return false;
  return [process.env.STAFF_PASSWORD, process.env.ADMIN_PASSWORD].some(p => p && same(k, p));
}

// Best-effort limits per server instance.
const hits = new Map(), fails = new Map();
function limited(map, ip, max, windowMs) {
  const now = Date.now(), l = (map.get(ip) || []).filter(t => now - t < windowMs);
  map.set(ip, l);
  if (l.length >= max) return true;
  l.push(now); return false;
}

async function load() {
  const s = await getJSON(KEY);
  if (!s || s.day !== today()) return { day: today(), live: {}, reports: [] };
  return s;
}
const out = s => ({ shared: true, day: s.day, live: s.live, reports: s.reports });

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!hasDb()) return res.status(501).json({ shared: false, error: 'No database connected yet.' });

  try {
    if (req.method === 'GET') return res.status(200).json(out(await load()));
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'Use GET or POST.' }); }

    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
    const b = readBody(req), action = b.action;
    const staffAction = ['check', 'depart', 'undo', 'clear', 'pos'].includes(action);

    if (staffAction) {
      if (!process.env.STAFF_PASSWORD && !process.env.ADMIN_PASSWORD) return res.status(503).json({ error: 'Set STAFF_PASSWORD (or ADMIN_PASSWORD) in Vercel to allow staff updates.' });
      if ((fails.get(ip) || []).filter(t => Date.now() - t < 15 * 60_000).length >= 10) return res.status(429).json({ error: 'Too many wrong passwords. Try again in 15 minutes.' });
      if (!isStaff(req)) { limited(fails, ip, 99, 15 * 60_000); return res.status(401).json({ error: 'Wrong staff password.' }); }
      if (action === 'check') return res.status(200).json({ ok: true });
    } else if (action === 'report') {
      if (limited(hits, ip, 6, 10 * 60_000)) return res.status(429).json({ error: 'You have sent a lot of reports. Please wait a few minutes.' });
    } else {
      return res.status(400).json({ error: 'Unknown action.' });
    }

    if (!routeOk(b.route)) return res.status(400).json({ error: 'Pick a route.' });
    const s = await load();
    const l = s.live[b.route] ||= { departed: false, delay: 0, pos: 0, reason: '', near: '' };
    const by = str(b.by, 60) || (staffAction ? 'Transport staff' : 'Student');
    const log = r => { s.reports.unshift({ route: b.route, at: Date.now(), by, ...r }); s.reports = s.reports.slice(0, 40); };

    if (action === 'report') {
      const delay = [5, 10, 15].includes(+b.delay) ? +b.delay : 0;
      const reason = REASONS.includes(b.reason) ? b.reason : '';
      if (!delay || !reason) return res.status(400).json({ error: 'Choose how late the bus is and why.' });
      const near = str(b.near, 60);
      Object.assign(l, { delay, reason, near: near || l.near || '' });
      log({ delay, plus: delay === 15, reason, near });
    }
    if (action === 'depart') { l.departed = true; log({ kind: 'status', text: `Departed from ${str(b.stop, 60) || 'the first stop'}` }); }
    if (action === 'undo') { Object.assign(l, { departed: false, pos: 0 }); log({ kind: 'status', text: 'Departure undone, bus waiting at start' }); }
    if (action === 'clear') {
      Object.assign(l, { delay: 0, reason: '', near: '' });
      s.reports.forEach(r => { if (r.route === b.route && r.kind !== 'status') r.cleared = true; });
      log({ kind: 'status', text: 'Delay cleared' });
    }
    if (action === 'pos') {
      const pos = Number.isInteger(b.pos) && b.pos >= 0 && b.pos < 60 ? b.pos : null;
      if (pos === null) return res.status(400).json({ error: 'Pick a stop.' });
      l.pos = pos; if (pos > 0) l.departed = true;
      log({ kind: 'status', text: `Bus at ${str(b.stop, 60) || 'stop ' + (pos + 1)}` });
    }

    await setJSON(KEY, s);
    return res.status(200).json(out(s));
  } catch (e) {
    console.error('live failed', e);
    return res.status(502).json({ error: 'Could not reach the live data. Try again.' });
  }
};
