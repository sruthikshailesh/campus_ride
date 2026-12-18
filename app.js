{
/* ============ setup ============ */
const D = window.CR_DATA, AI = window.CampusAI;
const { toMin, fmt } = AI.helpers;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (n, cls = 'i') => `<svg class="${cls}"><use href="#i-${n}"/></svg>`;
const byId = id => D.routes.find(r => r.id === id);

// Routes edited by the admin are kept in this browser (localStorage) until a real database is added.
const ROUTES_KEY = 'campusride.routes.v1';
const DEFAULT_ROUTES = structuredClone(D.routes);
try {
  const saved = JSON.parse(localStorage.getItem(ROUTES_KEY) || 'null');
  if (Array.isArray(saved) && saved.length && saved.every(r => r && r.id && Array.isArray(r.stops) && r.stops.length >= 2)) D.routes.splice(0, D.routes.length, ...saved);
} catch { /* storage blocked or corrupt: keep the built-in routes */ }
const ensureLive = (live = D.live) => D.routes.forEach(r => {
  live[r.id] ??= { departed: false, delay: 0, pos: 0 };
  if (live[r.id].pos >= r.stops.length) live[r.id].pos = 0;
});
ensureLive();

// Shared routes for every student: /api/routes on Vercel (Upstash Redis). Off when no database is connected.
const shared = { on: false, key: '', staffKey: '' };
async function adminCall(body, key = shared.key, url = '/api/routes') {
  let r;
  try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-key': key }, body: JSON.stringify(body) }); }
  catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Save failed (HTTP ${r.status}).`);
  return data;
}
async function loadShared() {
  if (!/^https?:$/.test(location.protocol)) return;
  try {
    const r = await fetch('/api/routes', { cache: 'no-store' });
    if (!r.ok) return;
    const data = await r.json();
    if (!data.shared) return;
    shared.on = true;
    loadSharedAnn(); loadLive();
    const list = Array.isArray(data.routes) && data.routes.length ? data.routes : structuredClone(DEFAULT_ROUTES);
    if (JSON.stringify(list) === JSON.stringify(D.routes)) return;
    D.routes.splice(0, D.routes.length, ...list);
    if (adm.sel !== 'new') adm.draft = null;
    routesChanged();
  } catch { /* offline or no function: keep what we have */ }
}

// Live delays and departures for everyone (api/live.js). Without a database each device keeps its own.
let liveSig = '';
function applyLive(data) {
  if (!data || !data.shared) return;
  const sig = JSON.stringify([data.live, data.reports]);
  if (sig === liveSig) return;
  liveSig = sig;
  const fresh = {};
  D.routes.forEach(r => { fresh[r.id] = { departed: false, delay: 0, pos: 0, reason: '', near: '', ...(data.live[r.id] || {}) }; });
  state.live = fresh; ensureLive(state.live); Object.keys(state.live).forEach(sync);
  state.reports = (data.reports || []).map(r => ({ ...r }));
  if (current?.id === 'app' || current?.id === 'landing') renderAll();
}
async function loadLive() {
  try { const r = await fetch('/api/live', { cache: 'no-store' }); if (r.ok) applyLive(await r.json()); } catch { }
}
async function liveCall(body, staff = false) {
  let r;
  try { r = await fetch('/api/live', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(staff ? { 'x-staff-key': shared.staffKey } : {}) }, body: JSON.stringify(body) }); }
  catch { throw new Error('Could not reach the server. Check your connection and try again.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Update failed (HTTP ${r.status}).`);
  return data;
}
const byLabel = () => state.user.staff ? `${state.user.name} · ${state.user.role}` : state.user.guest ? 'A student (guest)' : 'A student';
// keep every open dashboard in step with other riders
setInterval(() => { if (shared.on && current?.id === 'app' && document.visibilityState === 'visible') loadLive(); }, 20000);
document.addEventListener('visibilitychange', () => { if (shared.on && document.visibilityState === 'visible') loadLive(); });
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = {
  live: structuredClone(D.live),
  reports: D.reports.map(r => ({ ...r, at: Date.now() - r.minutesAgo * 60000 })),
  user: { name: 'Student', route: '', guest: true, staff: false, role: '' },
  filter: 'all', q: '', open: {}, run: {},
  alertHidden: false, chatOpen: false, greeted: false,
  ann: [], annView: 'mine'
};

const reasons = [['Traffic', 'car'], ['Breakdown', 'wrench'], ['Rain', 'rain'], ['Route Change', 'split']];
const delays = [[5, '5 mins'], [10, '10 mins'], [15, '15+ mins']];

/* ============ helpers ============ */
// status is derived: a delay wins, otherwise departed/on time. Only staff can change `departed`.
const sync = id => { const l = state.live[id]; l.status = l.delay > 0 ? 'delayed' : l.departed ? 'departed' : 'ontime'; };
Object.keys(state.live).forEach(sync);
const isStaff = () => state.user.staff;
const isAdmin = () => !!state.user.admin;
const countWord = n => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'][n] || String(n);
const statusText = id => { const l = state.live[id]; return l.status === 'delayed' ? `Delayed ${l.delay} min` : l.status === 'departed' ? 'Departed' : 'On Time'; };
const pill = id => `<span class="pill ${state.live[id].status}">${statusText(id)}</span>`;
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min${m > 1 ? 's' : ''} ago` : `${Math.floor(m / 60)} hr${m >= 120 ? 's' : ''} ago`; };
const arrive = r => toMin(r.morning) + r.stops.at(-1)[1];
const via = r => r.stops.slice(1, -1).map(s => s[0]);
const uniqStops = () => new Set(D.routes.flatMap(r => r.stops.slice(0, -1).map(s => s[0]))).size;

function timeline(r, run = 'm', compact = false) {
  const l = state.live[r.id];
  const total = r.stops.at(-1)[1];
  if (run === 'm') {
    const pos = l.pos;
    return r.stops.map(([s, off], i) => {
      const base = toMin(r.morning) + off;
      const cls = i < pos ? 'done' : i === pos ? 'here' : '';
      const t = l.status === 'delayed' && i > pos ? `<s>${fmt(base)}</s><b>${fmt(base + l.delay)}</b>` : fmt(base);
      const now = i === pos && !compact ? `<span class="busnow">${!l.departed ? 'Bus waiting here, not departed yet' : `Bus is here${l.delay ? `, ${l.delay} min behind` : ''}`}</span>` : '';
      return `<li class="${cls}"><i></i><span class="s">${esc(s)}${now}</span><span class="t">${t}</span></li>`;
    }).join('');
  }
  const dep = toMin(r.evening[+run]);
  return [...r.stops].reverse().map(([s, off]) => `<li><i></i><span class="s">${esc(s)}</span><span class="t">${fmt(dep + total - off)}</span></li>`).join('');
}

/* ============ view switching ============ */
let current = null;
function show(id) {
  const next = $('#' + id);
  if (current === next) return;
  const prev = current;
  current = next;
  const reveal = () => {
    next.classList.add('show');
    requestAnimationFrame(() => requestAnimationFrame(() => next.classList.add('on')));
    window.scrollTo(0, 0);
  };
  if (prev) {
    prev.classList.remove('on');
    setTimeout(() => { prev.classList.remove('show'); reveal(); }, reduce ? 0 : 380);
  } else reveal();
  if (id === 'loading') runLoader();
  if (id === 'app') enterApp();
}

document.addEventListener('click', e => {
  const go = e.target.closest('[data-go]');
  if (go) {
    const v = go.dataset.go;
    if (v === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
    else show(v);
  }
  const sc = e.target.closest('[data-scroll]');
  if (sc) { e.preventDefault(); $(sc.getAttribute('href')).scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); }
});

/* ============ landing ============ */
function renderLanding() {
  $('#heroTl').innerHTML = timeline(byId('04'), 'm', true);
  $('#routePreview').innerHTML = D.routes.map(r => `
    <div class="rp">
      <div class="rp-top"><span class="badge">${r.id}</span>${pill(r.id)}</div>
      <div class="mline">${(() => { const l = state.live[r.id], n = r.stops.length; return `<b style="width:${(l.pos / (n - 1) * 100).toFixed(1)}%"></b>` + r.stops.map((_, i) => `<i class="${i < l.pos ? 'p' : i === l.pos ? 'h' : ''}"></i>`).join(''); })()}</div>
      <div><h4>${esc(r.origin)} → Rathinam</h4><small>via ${esc(via(r).slice(0, 3).join(', '))}</small></div>
      <div class="times"><div>Morning<b>${fmt(toMin(r.morning))}</b></div><div>Evening<b>${r.evening.map(t => fmt(toMin(t))).join(' · ')}</b></div></div>
    </div>`).join('');
  $('.hero .meta div:nth-child(2) strong').textContent = uniqStops();
  $('#liveCount').textContent = `${D.routes.length} routes to Rathinam Technical Campus`;
  if ($('#legend')) $('#legend').innerHTML = D.routes.map(r => `<li><i style="background:${mapInfo(r).c}"></i><b>${r.id}</b> ${esc(r.name)}<span>${pill(r.id)}</span></li>`).join('');
}
addEventListener('scroll', () => $('#nav').classList.toggle('scrolled', scrollY > 8), { passive: true });

/* frosted pull-up footer: tap or drag the handle; it rises by itself at the bottom of the page */
{
  const sheet = $('#sheet'), grab = $('#grab');
  let y0 = null, base = 0, moved = false, manual = false;
  const space = $('.foot-space');
  const setUp = up => { sheet.classList.toggle('up', up); grab.setAttribute('aria-expanded', up); space.style.height = up ? sheet.offsetHeight + 24 + 'px' : ''; };
  const closedOffset = () => sheet.offsetHeight - 64;
  grab.addEventListener('pointerdown', e => { y0 = e.clientY; moved = false; base = sheet.classList.contains('up') ? 0 : closedOffset(); sheet.classList.add('drag'); grab.setPointerCapture(e.pointerId); });
  grab.addEventListener('pointermove', e => {
    if (y0 === null) return;
    const dy = e.clientY - y0; if (Math.abs(dy) > 4) moved = true;
    if (moved) sheet.style.transform = `translate(-50%, ${Math.min(closedOffset(), Math.max(0, base + dy))}px)`;
  });
  const end = e => {
    if (y0 === null) return;
    const dy = e.clientY - y0; y0 = null;
    sheet.classList.remove('drag'); sheet.style.transform = '';
    manual = true;
    setUp(moved ? base + dy < closedOffset() / 2 : !sheet.classList.contains('up'));
  };
  grab.addEventListener('pointerup', end);
  grab.addEventListener('pointercancel', end);
  grab.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); manual = true; setUp(!sheet.classList.contains('up')); } });
  grab.addEventListener('click', e => e.preventDefault());
  addEventListener('scroll', () => {
    if (current?.id !== 'landing') return;
    const max = document.documentElement.scrollHeight - innerHeight;
    if (scrollY >= max - 40 && !manual && !sheet.classList.contains('up')) { setUp(true); scrollTo(0, document.documentElement.scrollHeight); return; }
    if (scrollY < max - sheet.offsetHeight - 120) { manual = false; if (sheet.classList.contains('up')) setUp(false); }
  }, { passive: true });
  sheet.addEventListener('click', e => { if (e.target.closest('[data-scroll],[data-go]')) setUp(false); });
}

/* ============ live route map (sign-in + landing) ============ */
const MAP = {
  campus: [330, 455],
  colors: { '01': '#1F5FD1', '02': '#14213D', '03': '#5B86E5', '04': '#A8742F', '05': '#2E7D5B', '06': '#6C7A96' },
  // waypoints in a 600x520 schematic of Coimbatore; every route ends at Rathinam (Eachanari)
  pts: {
    '01': [[70, 170], [140, 190], [210, 215], [255, 285], [300, 300], [305, 355], [315, 395], [330, 455]],
    '02': [[205, 60], [250, 120], [330, 175], [300, 255], [300, 300], [305, 355], [315, 395], [330, 455]],
    '03': [[120, 85], [175, 150], [215, 222], [258, 292], [300, 300], [305, 355], [315, 395], [330, 455]],
    '04': [[560, 190], [500, 300], [450, 360], [400, 420], [370, 470], [330, 455]],
    '05': [[300, 300], [305, 355], [315, 395], [330, 455]],
    '06': [[345, 165], [330, 230], [305, 262], [300, 300], [305, 355], [315, 395], [330, 455]]
  },
  off: { '01': -7.5, '02': -4.5, '03': -1.5, '05': 1.5, '06': 4.5, '04': 0 }
};
function smooth(p) {
  let d = `M${p[0][0]} ${p[0][1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
    const c1 = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6], c2 = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    d += ` C${c1[0].toFixed(1)} ${c1[1].toFixed(1)} ${c2[0].toFixed(1)} ${c2[1].toFixed(1)} ${c[0]} ${c[1]}`;
  }
  return d;
}
// Routes added by the admin have no hand-drawn path, so give them a simple line into campus.
const EXTRA_COLORS = ['#B0466B', '#3A8FA3', '#7A5BC7', '#C26A2E', '#4F7D2E', '#8A5A44'];
function mapInfo(r) {
  if (MAP.pts[r.id]) return { pts: MAP.pts[r.id], c: MAP.colors[r.id], o: MAP.off[r.id] ?? 0 };
  const k = D.routes.filter(x => !MAP.pts[x.id]).indexOf(r), a = Math.PI * (0.9 + 0.35 * (k % 6)), R = 250 - (k % 2) * 40;
  const [cx, cy] = MAP.campus, sx = Math.round(Math.min(570, Math.max(40, 330 + Math.cos(a) * R))), sy = Math.round(Math.min(420, Math.max(50, 300 + Math.sin(a) * R * .9)));
  return { pts: [[sx, sy], [Math.round((sx + 300) / 2), Math.round((sy + 300) / 2)], [300, 300], [305, 355], [315, 395], [cx, cy]], c: EXTRA_COLORS[k % EXTRA_COLORS.length], o: 0 };
}
function routeMap(id, { labels = true } = {}) {
  const [cx, cy] = MAP.campus;
  const lines = D.routes.map((r, k) => {
    const mi = mapInfo(r), o = mi.o, p = mi.pts.map(([x, y], i, arr) => i === arr.length - 1 ? [x, y] : [x + o, y + o * .4]);
    const d = smooth(p), c = mi.c, dur = (r.stops.at(-1)[1] / 6).toFixed(1);
    return { r, d, c, dur, k, o: p[0] };
  });
  return `<svg class="rmap" viewBox="0 20 600 510" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <g class="grid">${Array.from({ length: 13 }, (_, i) => `<path d="M${i * 50} 0V520"/>`).join('')}${Array.from({ length: 11 }, (_, i) => `<path d="M0 ${i * 50}H600"/>`).join('')}</g>
    <path class="river" d="M-10 330 C 120 320 200 350 260 330 S 420 300 620 320"/>
    ${lines.map(l => `<path class="under" d="${l.d}"/>`).join('')}
    ${lines.map(l => `<path id="${id}-r${l.r.id}" class="line" pathLength="1" style="--c:${l.c};--d:${(l.k * .18).toFixed(2)}s" d="${l.d}"/>`).join('')}
    ${lines.map(l => `<g class="org"><circle cx="${l.o[0]}" cy="${l.o[1]}" r="6" fill="var(--card)" stroke="${l.c}" stroke-width="3"/>${labels ? `<text x="${l.o[0] + (['04', '03'].includes(l.r.id) ? -10 : 10)}" y="${l.o[1] - 10}" text-anchor="${['04', '03'].includes(l.r.id) ? 'end' : 'start'}">${esc(l.r.name)}</text>` : ''}</g>`).join('')}
    ${lines.map(l => `<g class="mk" style="--c:${l.c}"><circle r="11" class="halo"/><circle r="5.5" class="dot"/><animateMotion dur="${l.dur}s" begin="${(1.6 + l.k * .25).toFixed(2)}s" repeatCount="indefinite" calcMode="spline" keyTimes="0;1" keySplines=".4 0 .6 1"><mpath href="#${id}-r${l.r.id}"/></animateMotion></g>`).join('')}
    <g class="campus" transform="translate(${cx} ${cy})">
      <circle r="26" class="pulse"/><circle r="15" fill="#14213D"/><path d="M-6 3V-3L0-7L6-3V3Z" fill="#fff"/>
      <text y="44" text-anchor="middle" class="cl">Rathinam Technical Campus</text>
      <text y="60" text-anchor="middle" class="cs">Eachanari, Pollachi Main Road</text>
    </g>
  </svg>`;
}
/* departure board (sign-in + landing): split-flap rows that flip between morning and evening runs */
let boardRun = 'm';
const pad = (t, n) => String(t).slice(0, n).padEnd(n, ' ');
function boardRows() {
  return D.routes.map(r => {
    const l = state.live[r.id];
    const m = boardRun === 'm';
    const t = m ? fmt(toMin(r.morning) + (l.delay || 0)) : fmt(toMin(r.evening[0]));
    const st = m ? (l.status === 'delayed' ? `LATE ${l.delay}M` : l.departed ? 'DEPARTED' : 'ON TIME') : 'BOARDING';
    return { id: r.id, to: (m ? r.name + ' → Campus' : 'Campus → ' + r.name).toUpperCase(), t: t.replace(' ', '').toUpperCase(), st, cls: m ? l.status : 'ontime' };
  });
}
const flapCells = (txt, n) => [...pad(txt, n)].map(c => `<b>${c === ' ' ? '&nbsp;' : esc(c)}</b>`).join('');
function boardHTML() {
  return `<div class="board" aria-label="Departures board">
    <div class="board-h"><span><svg class="i"><use href="#i-logo"/></svg>Departures</span><em data-bclock></em></div>
    <div class="board-sub" data-bsub></div>
    <ol class="board-rows">${boardRows().map(r => `<li data-brow="${r.id}" class="${r.cls}"><span class="b-id">${r.id}</span><span class="b-to flap">${flapCells(r.to, 22)}</span><span class="b-t flap">${flapCells(r.t, 7)}</span><span class="b-st flap">${flapCells(r.st, 9)}</span></li>`).join('')}</ol>
  </div>`;
}
function flipTo(el, txt, n, delay) {
  [...pad(txt, n)].forEach((c, i) => {
    const b = el.children[i]; if (!b || b.textContent === c || (c === ' ' && b.innerHTML === '&nbsp;')) return;
    if (reduce) { b.textContent = c; return; }
    setTimeout(() => { b.classList.remove('f'); void b.offsetWidth; b.classList.add('f'); setTimeout(() => { b.innerHTML = c === ' ' ? '&nbsp;' : esc(c); }, 140); }, delay + i * 28);
  });
}
function updateBoard() {
  const rows = boardRows();
  $$('.board').forEach(bd => {
    bd.querySelector('[data-bsub]').textContent = boardRun === 'm' ? 'Morning runs to Rathinam Technical Campus' : 'Evening runs from campus';
    rows.forEach((r, k) => {
      const li = bd.querySelector(`[data-brow="${r.id}"]`); if (!li) return;
      li.className = r.cls;
      flipTo(li.querySelector('.b-to'), r.to, 22, k * 120);
      flipTo(li.querySelector('.b-t'), r.t, 7, k * 120 + 200);
      flipTo(li.querySelector('.b-st'), r.st, 9, k * 120 + 300);
    });
  });
}
function drawMaps() {
  $$('[data-map]').forEach(el => { el.innerHTML = boardHTML(); });
  updateBoard();
}
setInterval(() => { $$('[data-bclock]').forEach(c => c.textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })); }, 1000);
setInterval(() => { if (current?.id === 'app' || document.hidden || !$$('.board').length) return; boardRun = boardRun === 'm' ? 'e' : 'm'; updateBoard(); }, 6000);
drawMaps();



/* ============ sign in ============ */
const fillRouteSelect = () => { $('#myRoute').innerHTML = '<option value="">No preference</option>' + D.routes.map(r => `<option value="${r.id}">Route ${r.id} · ${esc(r.name)}</option>`).join(''); };
fillRouteSelect();
$('#eye').addEventListener('click', () => {
  const pw = $('#pw'), show = pw.type === 'password';
  pw.type = show ? 'text' : 'password';
  $('#eye').innerHTML = icon(show ? 'eyeoff' : 'eye');
  $('#eye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
});
function fieldErr(f, e, msg) { $(f).classList.toggle('bad', !!msg); $(e).textContent = msg || ''; }
$('#signForm').addEventListener('submit', e => {
  e.preventDefault();
  const id = $('#uid').value.trim(), pw = $('#pw').value;
  const okId = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id) || /^[a-z0-9]{5,12}$/i.test(id);
  fieldErr('#fId', '#eId', !id ? 'Enter your college email or roll number.' : !okId ? 'That doesn\'t look like an email or roll number.' : '');
  fieldErr('#fPw', '#ePw', pw.length < 4 ? 'Password must be at least 4 characters.' : '');
  if (!id || !okId || pw.length < 4) { const f = $('#signForm'); f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake'); return; }
  const raw = id.includes('@') ? id.split('@')[0].split(/[._]/)[0] : id.toUpperCase();
  const st = D.staff.find(x => x.id === id.toUpperCase());
  const user = st ? { name: st.name, route: $('#myRoute').value, guest: false, staff: true, admin: !!st.admin, role: st.role }
    : { name: id.includes('@') ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw, route: $('#myRoute').value, guest: false, staff: false, role: 'Student' };
  if (user.staff && shared.on) {
    // With the shared database on, staff and admin passwords are checked by the server (set in Vercel).
    const btn = $('#signForm button[type=submit]'); btn.disabled = true;
    shared.staffKey = pw;
    const check = user.admin ? adminCall({ check: true }, pw) : liveCall({ action: 'check' }, true);
    check.then(() => { if (user.admin) shared.key = pw; state.user = user; show('loading'); })
      .catch(err => { shared.staffKey = ''; fieldErr('#fPw', '#ePw', err.message.replace('admin password', user.admin ? 'admin password' : 'staff password')); })
      .finally(() => { btn.disabled = false; });
    return;
  }
  state.user = user;
  show('loading');
});
$('#guest').addEventListener('click', () => { state.user = { name: 'Student', route: $('#myRoute').value, guest: true, staff: false, role: 'Guest' }; show('loading'); });
const demoSignIn = id => { $('#uid').value = id; $('#pw').value = 'demo'; fieldErr('#fId', '#eId'); fieldErr('#fPw', '#ePw'); $('#signForm').requestSubmit(); };
$('#staffDemo').addEventListener('click', () => {
  if (!shared.on) return demoSignIn('TRANSPORT01');
  $('#uid').value = 'TRANSPORT01'; $('#pw').value = ''; fieldErr('#fId', '#eId');
  fieldErr('#fPw', '#ePw', 'Enter the staff password set by the transport office.'); $('#pw').focus();
});
$('#adminDemo').addEventListener('click', () => {
  if (!shared.on) return demoSignIn('ADMIN01');
  $('#uid').value = 'ADMIN01'; $('#pw').value = ''; fieldErr('#fId', '#eId');
  fieldErr('#fPw', '#ePw', 'Enter the admin password you set in Vercel.'); $('#pw').focus();
});

/* ============ loader ============ */
const stopsX = [70, 180, 290, 400, 510];
$('#ldStops').innerHTML = stopsX.map(x => `<circle class="stop" cx="${x}" cy="92" r="6"/>`).join('');
function runLoader() {
  const dur = 2800, msgs = ['Loading campus bus schedules...', 'Syncing student delay reports...', 'Preparing your dashboard...'];
  const bus = $('#ldBus'), body = $('#ldBody'), trail = $('#ldTrail'), bar = $('#ldBar'), txt = $('#ldText'), dots = $$('#ldStops .stop');
  dots.forEach(d => d.classList.remove('lit'));
  let step = 0, t0 = null;
  txt.textContent = msgs[0]; txt.style.opacity = 1;
  const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  const frame = ts => {
    t0 ??= ts;
    const p = Math.min((ts - t0) / dur, 1), x = 20 + ease(p) * 510;
    const sway = Math.sin(ts / 140) * 0.9 * (1 - Math.abs(p - .5) * 1.2);  // gentle suspension, calmer at start/end
    bus.setAttribute('transform', `translate(${x} 88)`);
    body.setAttribute('transform', `translate(0 ${sway.toFixed(2)}) rotate(${(sway * .35).toFixed(2)})`);
    trail.setAttribute('x2', Math.max(20, x - 40));
    dots.forEach((d, i) => d.classList.toggle('lit', x >= stopsX[i]));
    bar.style.width = (p * 100) + '%';
    const s = Math.min(2, Math.floor(p * 3));
    if (s !== step) {
      step = s; txt.style.opacity = 0;
      setTimeout(() => { txt.textContent = msgs[s]; txt.style.opacity = 1; }, 300);
    }
    if (p < 1) requestAnimationFrame(frame);
    else setTimeout(() => show('app'), 250);
  };
  requestAnimationFrame(frame);
}

/* ============ dashboard ============ */
function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
function enterApp() {
  const u = state.user, mine = byId(u.route);
  $('#greet').textContent = `${greeting()}, ${u.name}`;
  $('#today').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) +
    (mine ? ` · Your Route ${mine.id} leaves ${mine.origin} at ${fmt(toMin(mine.morning))}` : '');
  $('#avatar').textContent = u.name.charAt(0).toUpperCase();
  $('#meName').textContent = u.name;
  $('#meRoute').textContent = u.staff ? u.role : u.guest ? 'Guest · Demo mode' : mine ? `Route ${mine.id} · ${mine.name}` : 'Signed in';
  $('#roleTag').hidden = !u.staff;
  $('#roleTag').textContent = u.admin ? 'Admin' : 'Transport staff';
  $('#navAdmin').hidden = !u.admin;
  state.annView = u.route && !u.admin ? 'mine' : 'all'; annDraft = null;
  if (mine) state.open.listOverview = mine.id;
  loadShared(); if (shared.on) loadLive();
  panel('overview');
  renderAll();
}

function renderAll() {
  renderStats(); renderLists(); renderTable(); renderFeeds(); renderAlert(); renderLanding();
  $('#allRoutesSub').textContent = `${countWord(D.routes.length)} route${D.routes.length === 1 ? '' : 's'} serving the campus, morning and evening.`;
  if (isAdmin()) renderAdmin();
  renderNews();
  $('#navDelays').textContent = D.routes.filter(r => state.live[r.id].status === 'delayed').length;
}

function nextDeparture() {
  const now = new Date(), nm = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const deps = D.routes.flatMap(r => [[r, r.morning, 'from ' + r.origin], ...r.evening.map(t => [r, t, 'from campus'])])
    .map(([r, t, w]) => ({ r, t: toMin(t), w })).sort((a, b) => a.t - b.t);
  const up = deps.find(d => d.t > nm);
  const d = up || deps[0];
  const secs = Math.round(((up ? d.t : d.t + 1440) - nm) * 60);
  return { d, secs };
}
const hms = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + 'h ' : '') + String(m).padStart(2, '0') + 'm ' + String(x).padStart(2, '0') + 's'; };

function renderStats() {
  const st = D.routes.map(r => state.live[r.id].status);
  const { d, secs } = nextDeparture();
  const cards = [
    ['a', 'bus', 'Active routes', D.routes.length, `${uniqStops()} pickup stops`],
    ['b', 'check', 'Buses on time', st.filter(s => s !== 'delayed').length, `${D.routes.filter(r => state.live[r.id].departed).length} of ${D.routes.length} departed`],
    ['c', 'bell', 'Active delays', st.filter(s => s === 'delayed').length, 'From student reports'],
    ['d', 'clock', 'Next departure', `<span id="cd">${hms(secs)}</span>`, `Route ${d.r.id} · ${fmt(d.t)} ${d.w}`]
  ];
  $('#stats').innerHTML = cards.map(([c, i, l, v, e]) => `<div class="stat"><div class="ic ${c}">${icon(i)}</div><div><small>${l}</small><strong>${v}</strong><em>${esc(e)}</em></div></div>`).join('');
}
setInterval(() => { const el = $('#cd'); if (!el) return; const { secs } = nextDeparture(); if (secs > 86390 || secs < 1) renderStats(); else el.textContent = hms(secs); }, 1000);

/* ----- route lists ----- */
function matches(r, q) {
  if (!q) return true;
  q = q.toLowerCase().replace(/^route\s*/, '');
  return r.id.includes(q.padStart(q.length === 1 ? 2 : q.length, '0')) || [r.name, r.origin, r.bus, ...(r.aliases || []), ...r.stops.map(s => s[0])].some(s => s.toLowerCase().includes(q));
}
function filtered() {
  let list = D.routes.filter(r => matches(r, state.q) && (state.filter === 'all' || (state.filter === 'delayed') === (state.live[r.id].status === 'delayed')));
  const mine = state.user.route;
  if (mine) list.sort((a, b) => (b.id === mine) - (a.id === mine));
  return list;
}
function card(r, list) {
  const open = state.open[list] === r.id, run = state.run[r.id] || 'm', l = state.live[r.id];
  const runs = [['m', 'Morning'], ...r.evening.map((t, i) => [String(i), fmt(toMin(t))])];
  return `<article class="rc${open ? ' open' : ''}${r.id === state.user.route ? ' mine' : ''}" data-id="${r.id}">
    <button class="rc-b" aria-expanded="${open}">
      <span class="badge">${r.id}</span>
      <div><h3>${esc(r.origin)} ${icon('right')} Rathinam</h3>
        <p class="via">via ${esc(via(r).join(' · '))}</p>
        <div class="tm"><span>Morning<b>${fmt(toMin(r.morning))}</b></span><span>Evening<b>${r.evening.map(t => fmt(toMin(t))).join(', ')}</b></span></div>
        <div class="now ${l.status}"><span class="track"><span style="width:${(l.pos / (r.stops.length - 1) * 100).toFixed(0)}%"></span></span>${l.departed ? `Near ${esc(r.stops[l.pos][0])}` : `Waiting at ${esc(r.origin)}`}</div></div>
      <div class="rt">${pill(r.id)}<svg class="i chev"><use href="#i-down"/></svg></div>
    </button>
    <div class="rc-x"><div><div class="rc-in">
      <div class="bar"><div class="tabs" role="tablist">${runs.map(([k, n]) => `<button data-run="${k}" class="${run === k ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="meta"><span>${esc(r.bus)}</span><span>Driver ${esc(r.driver)}</span><span>${r.seats} seats</span></div></div>
      ${l.status === 'delayed' && run === 'm' ? `<p class="note"><b>${l.delay} min delay</b>${l.reason ? ` · ${esc(l.reason)}` : ''}${l.near ? ` near ${esc(l.near)}` : ''}. Later stop times are adjusted.</p>` : ''}
      ${activeAnn().filter(a => a.routes.includes(r.id)).map(a => `<p class="rc-ann ${a.level}">${icon('mega')}<span>${a.title ? `<b>${esc(a.title)}</b> ` : ''}${esc(a.text)}</span></p>`).join('')}
      <ul class="tl">${timeline(r, run)}</ul>
      ${isStaff() ? `<div class="staff">
        <p><b>${icon('lock')}Staff controls</b><span>Only transport staff can update departure status.</span></p>
        <div class="staff-row">
          <button class="btn ${l.departed ? 'sec' : 'pri'}" data-act="depart">${icon(l.departed ? 'left' : 'bus')}${l.departed ? 'Undo departed' : 'Mark departed'}</button>
          <label class="atstop">Bus is at <select class="sel" data-act-sel="pos">${r.stops.map((s, i) => `<option value="${i}"${i === l.pos ? ' selected' : ''}>${esc(s[0])}</option>`).join('')}</select></label>
          ${l.delay ? `<button class="btn ghost" data-act="clear">${icon('check')}Clear delay</button>` : ''}
        </div></div>` : `<p class="locked">${icon('lock')}Departure status is updated by transport staff. You can report delays.</p>`}
      <div class="acts">
        <button class="btn sec" data-act="report">${icon('flag')}Report a delay</button>
        <button class="btn sec" data-act="ask">${icon('spark')}Ask AI about this route</button>
      </div>
    </div></div></div>
  </article>`;
}
function renderLists() {
  const list = filtered();
  const counts = { all: D.routes.filter(r => matches(r, state.q)).length };
  ['ontime', 'delayed'].forEach(s => counts[s] = D.routes.filter(r => matches(r, state.q) && (s === 'delayed') === (state.live[r.id].status === 'delayed')).length);
  $$('[data-tabs]').forEach(t => t.innerHTML = [['all', 'All'], ['ontime', 'On Time'], ['delayed', 'Delayed']]
    .map(([k, n]) => `<button data-f="${k}" class="${state.filter === k ? 'on' : ''}">${n}<span>${counts[k]}</span></button>`).join(''));
  const empty = `<div class="empty">No routes match "${esc(state.q)}"${state.filter !== 'all' ? ' in this filter' : ''}. Try a stop like Kurichi or a route number.</div>`;
  ['listOverview', 'listAll'].forEach(id => $('#' + id).innerHTML = list.length ? list.map(r => card(r, id)).join('') : empty);
  $$('[data-q]').forEach(i => { if (i !== document.activeElement) i.value = state.q; });
}
document.addEventListener('click', e => {
  const f = e.target.closest('[data-f]');
  if (f) { state.filter = f.dataset.f; renderLists(); return; }
  const rc = e.target.closest('.rc'); if (!rc) return;
  const list = rc.parentElement.id, id = rc.dataset.id;
  const runB = e.target.closest('[data-run]');
  if (runB) { state.run[id] = runB.dataset.run; renderLists(); return; }
  const act = e.target.closest('[data-act]');
  if (act) {
    const a = act.dataset.act;
    if (a === 'report') { panel('report'); $$('[data-report]').forEach(f => setForm(f, { route: id })); }
    if (a === 'ask') { openChat(); send(`Tell me about route ${id}`); }
    if (!isStaff() && (a === 'clear' || a === 'depart')) return;
    const l = state.live[id], r = byId(id);
    if (shared.on && (a === 'clear' || a === 'depart')) {
      act.disabled = true;
      const action = a === 'clear' ? 'clear' : l.departed ? 'undo' : 'depart';
      liveCall({ action, route: id, stop: r.stops[l.pos][0], by: byLabel() }, true)
        .then(d => { applyLive(d); toast(action === 'clear' ? `Route ${id} delay cleared for everyone.` : action === 'depart' ? `Route ${id} marked departed for everyone.` : `Route ${id} set back to not departed.`); })
        .catch(err => { act.disabled = false; toast(err.message); });
      return;
    }
    if (a === 'clear') { Object.assign(l, { delay: 0, reason: '', near: '' }); sync(id); logStatus(id, 'Delay cleared'); toast(`Route ${id} delay cleared.`); renderAll(); }
    if (a === 'depart') {
      l.departed = !l.departed;
      if (!l.departed) Object.assign(l, { pos: 0 }); 
      sync(id); logStatus(id, l.departed ? `Departed from ${r.stops[l.pos][0]}` : 'Departure undone, bus waiting at start');
      toast(l.departed ? `Route ${id} marked departed.` : `Route ${id} set back to not departed.`); renderAll();
    }
    return;
  }
  if (e.target.closest('.rc-b')) { state.open[list] = state.open[list] === id ? null : id; renderLists(); }
});
document.addEventListener('input', e => { if (e.target.matches('[data-q]')) { state.q = e.target.value.trim(); renderLists(); } });
document.addEventListener('change', e => {
  if (!e.target.matches('[data-act-sel=pos]') || !isStaff()) return;
  const id = e.target.closest('.rc').dataset.id, l = state.live[id], r = byId(id);
  if (shared.on) {
    const pos = +e.target.value; e.target.disabled = true;
    liveCall({ action: 'pos', route: id, pos, stop: r.stops[pos][0], by: byLabel() }, true)
      .then(d => { applyLive(d); toast(`Route ${id} location updated for everyone.`); })
      .catch(err => { e.target.disabled = false; e.target.value = l.pos; toast(err.message); });
    return;
  }
  l.pos = +e.target.value;
  if (l.pos > 0 && !l.departed) l.departed = true;
  sync(id); logStatus(id, `Bus at ${r.stops[l.pos][0]}`); toast(`Route ${id} location updated.`); renderAll();
});
function logStatus(id, text) { state.reports.unshift({ route: id, kind: 'status', text, at: Date.now(), by: state.user.name + ' · ' + state.user.role, fresh: true }); }

function renderTable() {
  $('#ttBody').innerHTML = D.routes.map(r => `<tr data-row="${r.id}"><td><span class="badge">${r.id}</span></td><td>${esc(r.origin)}</td><td>${fmt(toMin(r.morning))}</td><td>${fmt(arrive(r) + state.live[r.id].delay)}</td><td>${r.evening.map(t => fmt(toMin(t))).join(', ')}</td><td>${pill(r.id)}</td></tr>`).join('');
}
$('#ttBody').addEventListener('click', e => { const tr = e.target.closest('tr'); if (!tr) return; state.open.listAll = tr.dataset.row; renderLists(); $(`#listAll [data-id="${tr.dataset.row}"]`).scrollIntoView({ behavior: 'smooth', block: 'center' }); });

/* ----- panels & sidebar ----- */
function panel(name) {
  $$('.panel').forEach(p => p.classList.toggle('on', p.id === 'p-' + name));
  $$('#sideNav [data-panel]').forEach(b => b.classList.toggle('on', b.dataset.panel === name));
  closeSide();
  window.scrollTo({ top: 0 });
}
$('#sideNav').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.hasAttribute('data-chat')) { closeSide(); openChat(); } else panel(b.dataset.panel);
});
const closeSide = () => { $('#side').classList.remove('open'); $('#scrim').classList.remove('open'); };
$('#menuBtn').addEventListener('click', () => { $('#side').classList.add('open'); $('#scrim').classList.add('open'); });
$('#scrim').addEventListener('click', closeSide);
$('#signOut').addEventListener('click', () => { closeChat(); adm.draft = null; adm.armed = ''; shared.key = ''; shared.staffKey = ''; annDraft = null; annArmed = ''; state.q = ''; state.open = {}; state.run = {}; state.filter = 'all'; state.greeted = false; chatHistory.length = 0; $('#msgs').innerHTML = ''; $('#chips').innerHTML = ''; $('#gSearch').value = ''; $('#signForm').reset(); show('landing'); });

/* ----- global search ----- */
let hits = [], act = 0;
function searchHits(q) {
  q = q.toLowerCase().trim(); if (!q) return [];
  const rs = D.routes.filter(r => matches(r, q) && (r.id.includes(q.replace(/^route\s*/, '').padStart(2, '0')) || [r.name, ...(r.aliases || [])].some(n => n.toLowerCase().includes(q))))
    .map(r => ({ type: 'route', r, label: `Route ${r.id} · ${r.name}`, sub: statusText(r.id) }));
  const stops = [...new Set(D.routes.flatMap(r => r.stops.map(s => s[0])))].filter(s => s.toLowerCase().includes(q))
    .map(s => { const n = D.routes.filter(r => r.stops.some(x => x[0] === s)); return { type: 'stop', s, label: s, sub: `Routes ${n.map(r => r.id).join(', ')}`, r: n[0] }; });
  return [...rs, ...stops].slice(0, 8);
}
function drawHits() {
  const box = $('#gRes'), q = $('#gSearch').value;
  box.classList.toggle('open', !!q.trim());
  box.innerHTML = hits.length ? hits.map((h, i) => `<button data-h="${i}" class="${i === act ? 'act' : ''}">${icon(h.type === 'route' ? 'route' : 'pin')}${esc(h.label)}<small>${esc(h.sub)}</small></button>`).join('')
    : `<div class="none">No stop or route matches "${esc(q)}"</div>`;
}
function pick(h) {
  state.q = h.type === 'route' ? h.r.name : h.s; state.filter = 'all';
  state.open.listAll = h.r.id;
  $('#gSearch').value = ''; $('#gRes').classList.remove('open');
  panel('routes'); renderLists();
}
$('#gSearch').addEventListener('input', e => { hits = searchHits(e.target.value); act = 0; drawHits(); });
$('#gSearch').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { act = Math.min(act + 1, hits.length - 1); drawHits(); e.preventDefault(); }
  if (e.key === 'ArrowUp') { act = Math.max(act - 1, 0); drawHits(); e.preventDefault(); }
  if (e.key === 'Enter' && hits[act]) pick(hits[act]);
  if (e.key === 'Escape') { e.target.value = ''; $('#gRes').classList.remove('open'); }
});
$('#gRes').addEventListener('click', e => { const b = e.target.closest('[data-h]'); if (b) pick(hits[+b.dataset.h]); });
document.addEventListener('click', e => { if (!e.target.closest('.top .search')) $('#gRes').classList.remove('open'); });

/* ----- alert banner ----- */
function renderAlert() {
  const latest = state.reports.find(r => r.kind !== 'status' && !r.cleared && state.live[r.route].status === 'delayed');
  const el = $('#alert');
  if (!latest || state.alertHidden) { el.style.display = 'none'; return; }
  el.style.display = '';
  const l = state.live[latest.route];
  $('#alertText').innerHTML = `<b>Notice:</b> Route ${latest.route} (${esc(byId(latest.route).name)}) is running ${l.delay}${latest.plus ? '+' : ''} mins late due to ${esc(latest.reason.toLowerCase())}${latest.near ? ` near ${esc(latest.near)}` : ''} <small>· reported ${ago(latest.at)}</small>`;
}
$('#alertX').addEventListener('click', () => { const a = $('#alert'); a.style.opacity = 0; setTimeout(() => { state.alertHidden = true; a.style.opacity = ''; renderAlert(); }, 250); });

/* ----- report form (rendered into each [data-report]) ----- */
function formHTML() {
  return `<div class="box-h"><div><h2>Report a delay</h2><p>Help students waiting further down the line.</p></div></div>
  <form novalidate>
    <div class="fld"><label>Route</label><select class="sel" name="route"><option value="">Select route</option>${D.routes.map(r => `<option value="${r.id}">Route ${r.id} · ${esc(r.name)}</option>`).join('')}</select></div>
    <div class="fld"><label>Near which stop <span class="opt">(optional)</span></label><select class="sel" name="near"><option value="">Pick a route first</option></select></div>
    <div class="fld"><label>Estimated delay</label><div class="seg" data-k="delay">${delays.map(([v, n]) => `<button type="button" data-v="${v}">${n}</button>`).join('')}</div></div>
    <div class="fld"><label>Reason</label><div class="seg" data-k="reason">${reasons.map(([v, i]) => `<button type="button" data-v="${v}">${icon(i)}${v}</button>`).join('')}</div></div>
    <span class="err" data-err></span>
    <button class="btn pri block lg" style="margin-top:8px">${icon('flag')}Submit report</button>
    <p class="hint">Reports update the route status for everyone right away.</p>
  </form>`;
}
function setForm(box, v) {
  const f = box.querySelector('form');
  if (v.route !== undefined) {
    f.route.value = v.route;
    const r = byId(v.route);
    f.near.innerHTML = r ? `<option value="">Not sure</option>` + r.stops.slice(0, -1).map(s => `<option>${esc(s[0])}</option>`).join('') : `<option value="">Pick a route first</option>`;
  }
}
$$('[data-report]').forEach(box => {
  box.innerHTML = formHTML();
  const f = box.querySelector('form'), sel = { delay: null, reason: null };
  f.route.addEventListener('change', () => setForm(box, { route: f.route.value }));
  box.querySelectorAll('.seg').forEach(seg => seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    sel[seg.dataset.k] = b.dataset.v;
    seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  }));
  f.addEventListener('submit', e => {
    e.preventDefault();
    const err = box.querySelector('[data-err]');
    const miss = !f.route.value ? 'Select a route.' : !sel.delay ? 'Choose how late the bus is.' : !sel.reason ? 'Pick a reason.' : '';
    err.textContent = miss;
    if (miss) return;
    const id = f.route.value, delay = +sel.delay, near = f.near.value;
    const l = state.live[id];
    const done = () => {
      state.alertHidden = false;
      renderAll();
      const a = $('#alert'); a.classList.remove('flash'); void a.offsetWidth; a.classList.add('flash');
      toast(`Thanks! Route ${id} is now marked ${delay}${delay === 15 ? '+' : ''} min late for everyone.`);
      f.reset(); sel.delay = sel.reason = null; box.querySelectorAll('.seg button').forEach(b => b.classList.remove('on')); setForm(box, { route: '' });
    };
    if (shared.on) {
      const btn = f.querySelector('button.pri'); btn.disabled = true;
      liveCall({ action: 'report', route: id, delay, reason: sel.reason, near, by: byLabel() })
        .then(d => { applyLive(d); done(); })
        .catch(x => { err.textContent = x.message; })
        .finally(() => { btn.disabled = false; });
      return;
    }
    Object.assign(l, { delay, reason: sel.reason, near: near || l.near || '' }); sync(id);
    state.reports.unshift({ route: id, delay, plus: delay === 15, reason: sel.reason, near, at: Date.now(), by: state.user.guest ? 'You (guest)' : 'You', fresh: true });
    state.alertHidden = false;
    renderAll();
    const a = $('#alert'); a.classList.remove('flash'); void a.offsetWidth; a.classList.add('flash');
    toast(`Thanks! Route ${id} is now marked ${delay}${delay === 15 ? '+' : ''} min late for everyone.`);
    f.reset(); sel.delay = sel.reason = null; box.querySelectorAll('.seg button').forEach(b => b.classList.remove('on')); setForm(box, { route: '' });
  });
});

function renderFeeds() {
  const html = state.reports.slice(0, 6).map(r => `<li class="${r.fresh ? 'new' : ''}${r.cleared ? ' cl' : ''}"><span class="badge">${r.route}</span>
    <p>${r.kind === 'status' ? `<b>${esc(r.text)}</b> <span class="tag">Staff update</span>` : `<b>${r.delay}${r.plus ? '+' : ''} min late</b> · ${esc(r.reason)}${r.near ? ` near ${esc(r.near)}` : ''}`}<small>${esc(r.by || 'Student')} · ${ago(r.at)}${r.cleared ? ' · resolved' : ''}</small></p></li>`).join('');
  $$('[data-feed]').forEach(f => f.innerHTML = html);
  state.reports.forEach(r => r.fresh = false);
}
setInterval(() => { if (current?.id === 'app') { renderFeeds(); renderAlert(); } }, 30000);

/* ----- toast ----- */
let tt;
function toast(msg) { $('#toastText').textContent = msg; $('#toast').classList.add('on'); clearTimeout(tt); tt = setTimeout(() => $('#toast').classList.remove('on'), 3600); }

/* ============ AI chat ============ */
const starters = ['Which bus stops at Selvapuram?', 'Any delays right now?', 'Last evening bus timing?'];
const chatHistory = [];
const chatContext = () => ({ routes: D.routes, live: state.live, reports: state.reports, announcements: activeAnn(), campus: D.CAMPUS, userRoute: state.user.route, now: new Date(), history: chatHistory.slice(-10) });
const wide = () => matchMedia('(min-width:1500px)').matches;
function aiLabel() {
  const live = AI.status() === 'gemini';
  const n = `knows all ${D.routes.length} routes`;
  $('#aiMode').textContent = live ? `Powered by Gemini · ${n}` : `Offline mode · ${n}`;
  $('#aiDisc').textContent = live ? 'AI answers can be wrong. Confirm with the transport office.' : 'Offline answers from the sample route data.';
}
function openChat() {
  state.chatOpen = true;
  aiLabel();
  $('#chat').classList.add('open'); $('#fab').classList.add('hide');
  $('#shell').classList.toggle('docked', wide());
  if (!state.greeted) {
    state.greeted = true;
    addMsg('bot', `Hi ${state.user.name}! I'm Campus Bus AI. Ask me which bus stops where, today's timings, or about live delays.`);
    $('#chips').innerHTML = starters.map(s => `<button type="button">${esc(s)}</button>`).join('');
  }
  setTimeout(() => $('#chatIn').focus(), 300);
}
function closeChat() { state.chatOpen = false; $('#chat').classList.remove('open'); $('#shell').classList.remove('docked'); $('#fab').classList.remove('hide'); }
$('#fab').addEventListener('click', openChat);
$('#chatX').addEventListener('click', closeChat);
addEventListener('keydown', e => { if (e.key === 'Escape' && state.chatOpen && !wide()) closeChat(); });

const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
function addMsg(who, text) {
  const m = document.createElement('div');
  m.className = 'm ' + who;
  m.innerHTML = md(text) + `<time>${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>`;
  $('#msgs').append(m); $('#msgs').scrollTop = 1e6;
}
let busy = false;
async function send(text) {
  text = text.trim(); if (!text || busy) return;
  busy = true; $('#chatForm button').disabled = true;
  addMsg('me', text);
  $('#chips').innerHTML = '';
  const t = document.createElement('div');
  t.className = 'm bot typing'; t.setAttribute('aria-label', 'Assistant is typing'); t.innerHTML = '<span></span><span></span><span></span>';
  $('#msgs').append(t); $('#msgs').scrollTop = 1e6;
  const reply = await AI.ask(text, chatContext());
  chatHistory.push({ role: 'user', text }, { role: 'model', text: reply });
  aiLabel();
  t.remove(); addMsg('bot', reply);
  busy = false; $('#chatForm button').disabled = false;
  $('#chips').innerHTML = starters.filter(s => s !== text).slice(0, 3).map(s => `<button type="button">${esc(s)}</button>`).join('');
}
$('#chatForm').addEventListener('submit', e => { e.preventDefault(); const v = $('#chatIn').value; $('#chatIn').value = ''; send(v); });
$('#chips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) send(b.textContent); });
addEventListener('resize', () => { if (state.chatOpen) $('#shell').classList.toggle('docked', wide()); });

/* ============ admin: manage routes and stops ============ */
const adm = { sel: null, draft: null, err: '', armed: '', busy: false };
const isTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const nextRouteId = () => String(Math.max(0, ...D.routes.map(r => parseInt(r.id, 10) || 0)) + 1).padStart(2, '0');
// Save a new route list: to the shared database when it is on, otherwise to this browser.
async function commitRoutes(next, done, body = { routes: next }) {
  adm.busy = true; renderAdmin();
  try {
    if (shared.on) await adminCall(body);
    else try { if (body.reset) localStorage.removeItem(ROUTES_KEY); else localStorage.setItem(ROUTES_KEY, JSON.stringify(next)); } catch { }
  } catch (err) {
    adm.busy = false; adm.err = err.message; renderAdmin(); return false;
  }
  adm.busy = false;
  D.routes.splice(0, D.routes.length, ...next);
  done();
  routesChanged();
  return true;
}
function routesChanged() {
  ensureLive(state.live); Object.keys(state.live).forEach(sync);
  state.ann.forEach(a => { a.routes = a.routes.filter(id => byId(id)); });
  if (state.user.route && !byId(state.user.route)) state.user.route = '';
  state.reports = state.reports.filter(r => byId(r.route));
  fillRouteSelect();
  $$('[data-report]').forEach(box => {
    const f = box.querySelector('form'), v = f.route.value;
    f.route.innerHTML = '<option value="">Select route</option>' + D.routes.map(r => `<option value="${r.id}">Route ${r.id} · ${esc(r.name)}</option>`).join('');
    setForm(box, { route: byId(v) ? v : '' });
  });
  drawMaps();
  renderAll();
}
function pickRoute(id) {
  adm.sel = id; adm.err = ''; adm.armed = '';
  adm.draft = id === 'new'
    ? { id: nextRouteId(), name: '', origin: '', bus: '', driver: '', seats: 50, morning: '07:00', evening: ['16:30'], stops: [['', 0], [D.CAMPUS, 45]] }
    : structuredClone(byId(id));
  renderAdmin();
}
function renderAdmin() {
  if (!adm.draft || (adm.sel !== 'new' && !byId(adm.sel))) { adm.sel = D.routes[0]?.id || 'new'; return pickRoute(adm.sel); }
  $('#admRoutes').innerHTML = D.routes.map(r => `<li><button type="button" data-pick="${r.id}" class="${r.id === adm.sel ? 'on' : ''}"><span class="badge">${r.id}</span><span><b>${esc(r.name)}</b><small>${r.stops.length - 1} pickup stop${r.stops.length === 2 ? '' : 's'}</small></span></button></li>`).join('')
    + (adm.sel === 'new' ? `<li><button type="button" class="on"><span class="badge">${adm.draft.id}</span><span><b>New route</b><small>Not saved yet</small></span></button></li>` : '');
  const d = adm.draft, last = d.stops.length - 1;
  $('#admForm').innerHTML = `
    <div class="box-h"><div><h2>${adm.sel === 'new' ? 'Add a new route' : `Edit Route ${d.id}`}</h2><p>The last stop is always ${esc(D.CAMPUS)}. Minutes are counted from the first stop in the morning.</p></div></div>
    <div class="adm-grid">
      <div class="fld"><label>Route name</label><input class="tx" data-f="name" value="${esc(d.name)}" placeholder="e.g. Pollachi" maxlength="40"></div>
      <div class="fld"><label>Bus number</label><input class="tx" data-f="bus" value="${esc(d.bus)}" placeholder="TN 38 X 0000" maxlength="20"></div>
      <div class="fld"><label>Driver</label><input class="tx" data-f="driver" value="${esc(d.driver)}" placeholder="Driver name" maxlength="40"></div>
      <div class="fld"><label>Seats</label><input class="tx" data-f="seats" type="number" min="1" max="120" value="${esc(d.seats)}"></div>
      <div class="fld"><label>Morning departure</label><input class="tx" data-f="morning" type="time" value="${esc(d.morning)}"></div>
      <div class="fld"><label>Evening departures from campus</label><input class="tx" data-f="evening" value="${esc(d.evening.join(', '))}" placeholder="16:30, 17:30"></div>
    </div>
    <div class="adm-stops-h"><h3>Stops</h3><span>${d.stops.length - 1} pickup + campus</span></div>
    <ol class="adm-stops">${d.stops.map(([n, m], i) => `
      <li class="${i === last ? 'campus' : ''}">
        <span class="no">${i + 1}</span>
        ${i === last ? `<span class="nm">${esc(D.CAMPUS)}</span>` : `<input class="tx" data-stop="${i}" data-k="0" value="${esc(n)}" placeholder="${i === 0 ? 'First stop (route origin)' : 'Stop name'}" maxlength="50" aria-label="Stop ${i + 1} name">`}
        <label class="mins"><input class="tx" type="number" min="0" max="300" data-stop="${i}" data-k="1" value="${m}" ${i === 0 ? 'disabled' : ''} aria-label="Minutes from start"><span>min</span></label>
        <span class="ops">${i === last ? '' : `
          <button type="button" class="ic-btn" data-op="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">${icon('up')}</button>
          <button type="button" class="ic-btn" data-op="down" data-i="${i}" ${i >= last - 1 ? 'disabled' : ''} aria-label="Move down">${icon('down')}</button>
          <button type="button" class="ic-btn del" data-op="rm" data-i="${i}" ${last === 1 ? 'disabled' : ''} aria-label="Remove stop">${icon('trash')}</button>`}</span>
      </li>`).join('')}
    </ol>
    <button type="button" class="btn sec" data-op="add">${icon('plus')}Add stop before campus</button>
    <p class="err adm-err" role="alert">${esc(adm.err)}</p>
    <div class="adm-acts">
      <button class="btn pri" type="submit">${icon('check')}${adm.sel === 'new' ? 'Add route' : 'Save changes'}</button>
      ${adm.sel === 'new' ? `<button type="button" class="btn ghost" data-op="cancel">Cancel</button>`
        : `<button type="button" class="btn ghost danger" data-op="delete">${icon('trash')}${adm.armed === 'delete' ? 'Click again to delete' : 'Delete route'}</button>`}
    </div>
    <p class="hint">${shared.on ? 'Changes are saved for every student as soon as you save.' : 'Changes are saved in this browser only. Connect the shared database in Vercel so every student sees them.'}</p>`;
  $$('#admForm button').forEach(b => { if (adm.busy) b.disabled = true; });
  $('#admNew').disabled = $('#admReset').disabled = adm.busy;
  $('#admReset').textContent = adm.armed === 'reset' ? 'Click again to reset' : 'Reset to original routes';
}
function validate(d) {
  if (!d.name.trim()) return 'Give the route a name.';
  const pick = d.stops.slice(0, -1);
  if (pick.some(s => !s[0].trim())) return 'Every stop needs a name.';
  const names = pick.map(s => s[0].trim().toLowerCase());
  if (new Set(names).size !== names.length) return 'Two stops have the same name.';
  if (names.includes(D.CAMPUS.toLowerCase())) return 'The campus is added as the last stop automatically.';
  for (let i = 1; i < d.stops.length; i++) if (!(Number.isFinite(d.stops[i][1]) && d.stops[i][1] > d.stops[i - 1][1])) return `Stop ${i + 1} must come later than stop ${i} (minutes must keep increasing).`;
  if (!isTime(d.morning)) return 'Morning departure must be a time like 07:00.';
  if (!d.evening.length || !d.evening.every(isTime)) return 'Evening departures must be times like 16:30, 17:30.';
  if (!(d.seats >= 1 && d.seats <= 120)) return 'Seats must be between 1 and 120.';
  return '';
}
$('#admRoutes').addEventListener('click', e => { const b = e.target.closest('[data-pick]'); if (b) pickRoute(b.dataset.pick); });
$('#admNew').addEventListener('click', () => pickRoute('new'));
$('#admReset').addEventListener('click', () => {
  if (adm.armed !== 'reset') { adm.armed = 'reset'; return renderAdmin(); }
  adm.armed = '';
  commitRoutes(structuredClone(DEFAULT_ROUTES), () => { adm.draft = null; toast('Routes reset to the original six.'); }, { reset: true });
});
$('#admForm').addEventListener('input', e => {
  const t = e.target, d = adm.draft;
  if (adm.err) { adm.err = ''; $('#admForm .adm-err').textContent = ''; }
  if (t.dataset.f) {
    const k = t.dataset.f;
    d[k] = k === 'seats' ? parseInt(t.value, 10) : k === 'evening' ? t.value.split(/[,\s]+/).filter(Boolean) : t.value;
  } else if (t.dataset.stop) {
    const i = +t.dataset.stop;
    d.stops[i][+t.dataset.k] = t.dataset.k === '1' ? parseInt(t.value, 10) : t.value;
  }
});
$('#admForm').addEventListener('click', e => {
  const b = e.target.closest('[data-op]'); if (!b) return;
  const d = adm.draft, op = b.dataset.op, i = +b.dataset.i, last = d.stops.length - 1;
  if (op !== 'delete') adm.armed = '';
  if (op === 'add') {
    const prev = d.stops[last - 1][1], camp = d.stops[last][1];
    const m = camp - prev > 1 ? Math.round((prev + camp) / 2) : prev + 1;
    d.stops.splice(last, 0, ['', m]);
    if (camp <= m) d.stops[last + 1][1] = m + 5;
    renderAdmin();
    $(`#admForm [data-stop="${last}"][data-k="0"]`)?.focus();
    return;
  }
  if (op === 'rm') d.stops.splice(i, 1);
  // Moving swaps names only, so the minutes column stays in order.
  if (op === 'up' || op === 'down') { const j = op === 'up' ? i - 1 : i + 1; [d.stops[i][0], d.stops[j][0]] = [d.stops[j][0], d.stops[i][0]]; }
  if (op === 'rm' || op === 'up' || op === 'down') d.stops[0][1] = 0;
  if (op === 'cancel') return pickRoute(D.routes[0]?.id || 'new');
  if (op === 'delete') {
    if (adm.armed !== 'delete') { adm.armed = 'delete'; return renderAdmin(); }
    if (D.routes.length === 1) { adm.err = 'Keep at least one route.'; adm.armed = ''; return renderAdmin(); }
    const id = adm.sel; adm.armed = '';
    commitRoutes(D.routes.filter(r => r.id !== id), () => { adm.draft = null; toast(`Route ${id} deleted.`); });
    return;
  }
  renderAdmin();
});
$('#admForm').addEventListener('submit', e => {
  e.preventDefault();
  const d = structuredClone(adm.draft);
  d.name = d.name.trim(); d.bus = d.bus.trim() || 'Not assigned'; d.driver = d.driver.trim() || 'Not assigned';
  d.stops = d.stops.map(([n, m], i) => [i === d.stops.length - 1 ? D.CAMPUS : n.trim(), m]);
  d.evening = [...new Set(d.evening)].sort();
  adm.err = validate(d); adm.armed = '';
  if (adm.err) return renderAdmin();
  d.origin = d.stops[0][0];
  const isNew = adm.sel === 'new';
  const next = isNew ? [...D.routes, d] : D.routes.map(r => r.id === d.id ? { ...r, ...d } : r);
  commitRoutes(next, () => {
    adm.sel = d.id; adm.draft = structuredClone(byId(d.id));
    toast(isNew ? `Route ${d.id} ${d.name} added.` : `Route ${d.id} saved.`);
  });
});

/* ============ announcements ============ */
// Kept in the shared database when it is connected, otherwise in this browser.
const ANN_KEY = 'campusride.announcements.v1';
const H = 3600000, DAY = 86400000;
state.ann = D.announcements.map(({ hoursAgo, daysLeft, ...a }) => ({ ...a, at: Date.now() - hoursAgo * H, until: daysLeft ? Date.now() + daysLeft * DAY : null, by: 'Transport Office' }));
try { const saved = JSON.parse(localStorage.getItem(ANN_KEY) || 'null'); if (Array.isArray(saved)) state.ann = saved; } catch { }
const saveAnnLocal = () => { try { localStorage.setItem(ANN_KEY, JSON.stringify(state.ann)); } catch { } };
const activeAnn = () => state.ann.filter(a => !a.until || a.until > Date.now())
  .sort((a, b) => (b.level === 'important') - (a.level === 'important') || b.at - a.at);
const forMe = a => !a.routes.length || !state.user.route || a.routes.includes(state.user.route);
const audience = a => a.routes.length ? a.routes.map(id => `<span class="aud">Route ${id}${byId(id) ? ' · ' + esc(byId(id).name) : ''}</span>`).join('') : '<span class="aud all">Everyone</span>';
const leftText = t => { const d = t - Date.now(); return d < H ? 'ends within the hour' : d < DAY ? `ends in ${Math.round(d / H)} hr` : `ends in ${Math.round(d / DAY)} day${Math.round(d / DAY) > 1 ? 's' : ''}`; };
let annDraft = null, annArmed = '', annBusy = false, annErr = '';
const newDraft = () => ({ title: '', text: '', routes: [], level: 'info', days: '3' });

async function loadSharedAnn() {
  try {
    const r = await fetch('/api/announcements', { cache: 'no-store' });
    if (!r.ok) return;
    const data = await r.json();
    if (!data.shared || !Array.isArray(data.items)) return;
    if (JSON.stringify(data.items) === JSON.stringify(state.ann)) return;
    state.ann = data.items;
    renderNews(); renderLists();
  } catch { }
}

function annItem(a) {
  return `<li class="ann ${a.level}">
    <span class="ann-ic">${icon(a.level === 'important' ? 'bell' : 'mega')}</span>
    <div>
      <div class="ann-top">${a.level === 'important' ? '<span class="imp">Important</span>' : ''}${audience(a)}</div>
      ${a.title ? `<h4>${esc(a.title)}</h4>` : ''}
      <p>${esc(a.text)}</p>
      <small>${esc(a.by || 'Transport Office')} · ${ago(a.at)}${a.until ? ' · ' + leftText(a.until) : ''}</small>
    </div>
    ${isAdmin() ? `<button type="button" class="btn ghost danger sm" data-ann-rm="${a.id}" ${annBusy ? 'disabled' : ''}>${icon('trash')}${annArmed === a.id ? 'Click again' : 'Remove'}</button>` : ''}
  </li>`;
}

function renderNews() {
  const all = activeAnn(), mine = all.filter(forMe), hasRoute = !!state.user.route;
  const view = hasRoute ? state.annView : 'all';
  const list = view === 'mine' ? mine : all;
  $('#navNews').textContent = mine.length; $('#navNews').hidden = !mine.length;
  $('#annTabs').innerHTML = hasRoute ? [['mine', 'For you', mine.length], ['all', 'All', all.length]].map(([k, n, c]) => `<button type="button" data-annv="${k}" class="${view === k ? 'on' : ''}">${n}<span>${c}</span></button>`).join('') : '';
  $('#annTabs').hidden = !hasRoute;
  $('#annSub').textContent = hasRoute && view === 'mine' ? `For everyone and for Route ${state.user.route}.` : 'Notices from the transport office for everyone or for specific routes.';
  $('#annList').innerHTML = list.length ? list.map(annItem).join('') : `<li class="ann-empty">${icon('mega')}No announcements right now.</li>`;
  // overview strip: the newest notices that matter to this student
  $('#annStrip').innerHTML = mine.slice(0, 2).map(a => `<button type="button" class="ann-mini ${a.level}" data-go-news>${icon(a.level === 'important' ? 'bell' : 'mega')}<span><b>${a.title ? esc(a.title) : a.level === 'important' ? 'Important notice' : 'Announcement'}</b>${esc(a.text)}</span><em>${a.routes.length ? 'Route ' + a.routes.join(', ') : 'Everyone'}</em></button>`).join('')
    + (mine.length > 2 ? `<button type="button" class="ann-more" data-go-news>+${mine.length - 2} more</button>` : '');
  renderAnnForm();
}

function renderAnnForm() {
  const f = $('#annForm');
  f.hidden = !isAdmin();
  if (!isAdmin()) return;
  const d = annDraft ??= newDraft();
  f.innerHTML = `
    <div class="box-h"><div><h2>Post an announcement</h2><p>${shared.on ? 'Everyone it is meant for will see it as soon as you post.' : 'Saved in this browser only until the shared database is connected.'}</p></div></div>
    <div class="fld"><label for="annTitle">Title <span class="opt">(optional)</span></label><input class="tx" id="annTitle" data-a="title" maxlength="80" value="${esc(d.title)}" placeholder="e.g. No buses on Friday"></div>
    <div class="fld"><label for="annText">Message</label><textarea class="tx" id="annText" data-a="text" maxlength="600" rows="3" placeholder="What should students know?">${esc(d.text)}</textarea><small class="count">${d.text.length}/600</small></div>
    <div class="fld"><label>Send to</label><div class="seg" id="annTo">
      <button type="button" data-to="" class="${d.routes.length ? '' : 'on'}">${icon('users')}Everyone</button>
      ${D.routes.map(r => `<button type="button" data-to="${r.id}" class="${d.routes.includes(r.id) ? 'on' : ''}">Route ${r.id} · ${esc(r.name)}</button>`).join('')}
    </div></div>
    <div class="ann-row">
      <div class="fld"><label>Type</label><div class="seg" id="annLvl">
        <button type="button" data-lvl="info" class="${d.level === 'info' ? 'on' : ''}">${icon('mega')}Info</button>
        <button type="button" data-lvl="important" class="${d.level === 'important' ? 'on' : ''}">${icon('bell')}Important</button></div></div>
      <div class="fld"><label for="annDays">Show until</label><select class="sel" id="annDays" data-a="days">
        ${[['1', '1 day'], ['3', '3 days'], ['7', '1 week'], ['30', '1 month'], ['0', 'I remove it']].map(([v, n]) => `<option value="${v}"${d.days === v ? ' selected' : ''}>${n}</option>`).join('')}
      </select></div>
    </div>
    <p class="err" role="alert">${esc(annErr)}</p>
    <button class="btn pri" type="submit" ${annBusy ? 'disabled' : ''}>${icon('send')}${annBusy ? 'Posting…' : `Post to ${d.routes.length ? (d.routes.length === 1 ? 'Route ' + d.routes[0] : d.routes.length + ' routes') : 'everyone'}`}</button>`;
}

$('#annForm').addEventListener('input', e => {
  const k = e.target.dataset.a; if (!k) return;
  annDraft[k] = e.target.value;
  if (k === 'text') $('#annForm .count').textContent = `${annDraft.text.length}/600`;
  if (annErr) { annErr = ''; $('#annForm .err').textContent = ''; }
});
$('#annForm').addEventListener('change', e => { if (e.target.dataset.a === 'days') annDraft.days = e.target.value; });
$('#annForm').addEventListener('click', e => {
  const to = e.target.closest('[data-to]'), lvl = e.target.closest('[data-lvl]');
  if (to) {
    const id = to.dataset.to, d = annDraft;
    d.routes = !id ? [] : d.routes.includes(id) ? d.routes.filter(x => x !== id) : [...d.routes, id].sort();
    renderAnnForm();
  }
  if (lvl) { annDraft.level = lvl.dataset.lvl; renderAnnForm(); }
});
$('#annForm').addEventListener('submit', async e => {
  e.preventDefault();
  const d = annDraft, text = d.text.trim(), title = d.title.trim();
  if (!text) { annErr = 'Write a message first.'; return renderAnnForm(); }
  const add = { title, text, routes: d.routes, level: d.level, until: +d.days ? Date.now() + +d.days * DAY : null };
  annBusy = true; renderAnnForm();
  try {
    let item;
    if (shared.on) item = (await adminCall({ add }, shared.key, '/api/announcements')).item;
    else { item = { id: 'l' + Date.now().toString(36), ...add, at: Date.now(), by: 'Transport Office' }; }
    state.ann = [item, ...state.ann.filter(a => a.id !== item.id)];
    if (!shared.on) saveAnnLocal();
    annDraft = null; annErr = '';
    toast(add.routes.length ? `Announcement posted to Route ${add.routes.join(', ')}.` : 'Announcement posted to everyone.');
  } catch (err) { annErr = err.message; }
  annBusy = false;
  renderNews(); renderLists();
});
$('#annList').addEventListener('click', async e => {
  const b = e.target.closest('[data-ann-rm]'); if (!b || !isAdmin()) return;
  const id = b.dataset.annRm;
  if (annArmed !== id) { annArmed = id; return renderNews(); }
  annArmed = ''; annBusy = true; renderNews();
  try {
    if (shared.on) await adminCall({ remove: id }, shared.key, '/api/announcements');
    state.ann = state.ann.filter(a => a.id !== id);
    if (!shared.on) saveAnnLocal();
    toast('Announcement removed.');
  } catch (err) { toast(err.message); }
  annBusy = false; renderNews(); renderLists();
});
$('#annTabs').addEventListener('click', e => { const b = e.target.closest('[data-annv]'); if (b) { state.annView = b.dataset.annv; renderNews(); } });
document.addEventListener('click', e => { if (e.target.closest('[data-go-news]')) panel('news'); });

/* ============ start ============ */
renderLanding();
show('landing');
loadShared();
}
