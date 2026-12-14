/* CampusRide: announcements from the transport office, stored in Upstash Redis.

   GET  /api/announcements                 -> 200 { shared: true, items: [...] }   (expired ones are left out)
   POST /api/announcements { add: {...} }  -> 200 { ok: true, item }   posts a new announcement
   POST /api/announcements { remove: id }  -> 200 { ok: true }         takes one down
   POST requests need the header  x-admin-key: <ADMIN_PASSWORD>.
   -> 501 { shared: false } when no database is connected (the app then keeps announcements in the browser).

   An item: { id, title, text, routes: ['04', ...] (empty = everyone), level: 'info' | 'important', at, until (ms or null), by } */

const crypto = require('crypto');
const { hasDb, getJSON, setJSON, denyUnlessAdmin, body: readBody } = require('./_store');
const KEY = 'campusride:announcements';
const MAX = 60;

const active = (list, now = Date.now()) => (Array.isArray(list) ? list : []).filter(a => !a.until || a.until > now);

function clean(a) {
  if (!a || typeof a !== 'object') return 'Bad announcement.';
  const title = typeof a.title === 'string' ? a.title.trim() : '';
  const text = typeof a.text === 'string' ? a.text.trim() : '';
  if (!text || text.length > 600) return 'Write a message of up to 600 characters.';
  if (title.length > 80) return 'Keep the title under 80 characters.';
  const routes = Array.isArray(a.routes) ? [...new Set(a.routes)] : [];
  if (routes.length > 40 || !routes.every(r => typeof r === 'string' && /^\d{2,3}$/.test(r))) return 'Pick valid routes.';
  const level = a.level === 'important' ? 'important' : 'info';
  const now = Date.now();
  const until = a.until == null ? null : Number(a.until);
  if (until !== null && !(until > now && until < now + 120 * 86_400_000)) return 'Pick an end date within the next 4 months.';
  return { id: crypto.randomUUID(), title, text, routes, level, at: now, until, by: 'Transport Office' };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!hasDb()) return res.status(501).json({ shared: false, error: 'No database connected yet.' });

  if (req.method === 'GET') {
    try { return res.status(200).json({ shared: true, items: active(await getJSON(KEY)) }); }
    catch (e) { console.error('announcements read failed', e); return res.status(502).json({ shared: true, error: 'Could not read announcements.' }); }
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'Use GET or POST.' }); }
  if (denyUnlessAdmin(req, res)) return;

  const body = readBody(req);
  try {
    const list = active(await getJSON(KEY));
    if (body.remove) {
      await setJSON(KEY, list.filter(a => a.id !== body.remove));
      return res.status(200).json({ ok: true });
    }
    const item = clean(body.add);
    if (typeof item === 'string') return res.status(400).json({ error: item });
    await setJSON(KEY, [item, ...list].slice(0, MAX));
    return res.status(200).json({ ok: true, item });
  } catch (e) {
    console.error('announcements write failed', e);
    return res.status(502).json({ error: 'Could not save the announcement.' });
  }
};
