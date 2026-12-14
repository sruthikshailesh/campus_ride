/* CampusRide: shared route list, stored in Upstash Redis (added from the Vercel Marketplace).

   GET  /api/routes                       -> 200 { shared: true, routes: [...] | null }   (null = use built-in routes)
   POST /api/routes  { check: true }      -> 200 { ok: true }    verifies the admin password only
   POST /api/routes  { routes: [...] }    -> 200 { ok: true }    saves routes for everyone
   POST /api/routes  { reset: true }      -> 200 { ok: true }    goes back to the built-in routes
   POST requests need the header  x-admin-key: <ADMIN_PASSWORD>.
   -> 501 { shared: false } when no database is connected yet (the app then keeps changes in the browser).

   Env: KV_REST_API_URL, KV_REST_API_TOKEN (set by the Upstash integration), ADMIN_PASSWORD (you choose). */

const { hasDb, getJSON, setJSON, del, denyUnlessAdmin, body: readBody } = require('./_store');
const KEY = 'campusride:routes';

const str = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const time = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
function validRoutes(routes) {
  if (!Array.isArray(routes) || routes.length < 1 || routes.length > 40) return 'Send between 1 and 40 routes.';
  const ids = new Set();
  for (const r of routes) {
    if (!r || typeof r !== 'object') return 'Bad route.';
    if (!/^\d{2,3}$/.test(r.id) || ids.has(r.id)) return 'Route ids must be unique numbers like 07.';
    ids.add(r.id);
    if (!str(r.name, 40) || !str(r.origin, 60) || !str(r.bus, 30) || !str(r.driver, 60)) return `Route ${r.id}: missing name, bus or driver.`;
    if (!Number.isInteger(r.seats) || r.seats < 1 || r.seats > 120) return `Route ${r.id}: seats must be 1 to 120.`;
    if (!time(r.morning) || !Array.isArray(r.evening) || !r.evening.length || r.evening.length > 6 || !r.evening.every(time)) return `Route ${r.id}: check the timings.`;
    if (!Array.isArray(r.stops) || r.stops.length < 2 || r.stops.length > 60) return `Route ${r.id}: needs 2 to 60 stops.`;
    for (let i = 0; i < r.stops.length; i++) {
      const s = r.stops[i];
      if (!Array.isArray(s) || s.length !== 2 || !str(s[0], 60) || !Number.isInteger(s[1]) || s[1] < 0 || s[1] > 600) return `Route ${r.id}: bad stop ${i + 1}.`;
      if (i > 0 && s[1] <= r.stops[i - 1][1]) return `Route ${r.id}: stop times must keep increasing.`;
    }
    if (r.aliases !== undefined && (!Array.isArray(r.aliases) || r.aliases.length > 10 || !r.aliases.every(a => str(a, 40)))) return `Route ${r.id}: bad aliases.`;
  }
  return '';
}
// Keep only known fields so nothing unexpected gets stored.
const pick = r => ({ id: r.id, name: r.name.trim(), origin: r.origin.trim(), bus: r.bus.trim(), driver: r.driver.trim(), seats: r.seats, morning: r.morning, evening: r.evening, stops: r.stops.map(([n, m]) => [n.trim(), m]), ...(r.aliases ? { aliases: r.aliases } : {}) });

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!hasDb()) return res.status(501).json({ shared: false, error: 'No database connected yet.' });

  if (req.method === 'GET') {
    try { return res.status(200).json({ shared: true, routes: await getJSON(KEY) }); }
    catch (e) { console.error('routes read failed', e); return res.status(502).json({ shared: true, error: 'Could not read routes.' }); }
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).json({ error: 'Use GET or POST.' }); }
  if (denyUnlessAdmin(req, res)) return;

  const body = readBody(req);
  try {
    if (body.check) return res.status(200).json({ ok: true });
    if (body.reset) { await del(KEY); return res.status(200).json({ ok: true }); }
    const err = validRoutes(body.routes);
    if (err) return res.status(400).json({ error: err });
    const clean = body.routes.map(pick);
    if (JSON.stringify(clean).length > 200_000) return res.status(413).json({ error: 'Route data is too large.' });
    await setJSON(KEY, clean);
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error('routes write failed', e);
    return res.status(502).json({ error: 'Could not save routes.' });
  }
};
