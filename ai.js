/* CampusRide AI responder.
   The UI only calls CampusAI.ask(message, context) and awaits a string (light markdown: **bold**, line breaks).
   Swap providers with CampusAI.configure({ provider: 'gemini', ... }) once a backend is ready.

   context = { routes, live, reports, campus, userRoute, now }  (built in app.js -> chatContext()) */
window.CampusAI = (() => {
  const config = {
    provider: 'mock',
    // For Gemini: call your own backend proxy so the API key never ships to the browser.
    endpoint: '/api/chat',          // your server route that forwards to Gemini
    model: 'gemini-flash-latest',   // set to the current Gemini model name on your backend
    minDelay: 650, maxDelay: 1400   // mock typing time
  };

  /* ---------- shared helpers ---------- */
  const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const fmt = mins => {
    mins = ((mins % 1440) + 1440) % 1440;
    const h = Math.floor(mins / 60), m = mins % 60;
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };
  const norm = s => s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const label = r => `Route ${r.id} (${r.name})`;

  function stopTime(r, i, run, ctx) {
    const delay = ctx.live[r.id]?.delay || 0;
    if (run === 'morning') return toMin(r.morning) + r.stops[i][1] + delay;
    const total = r.stops[r.stops.length - 1][1];
    return toMin(r.evening[run === 'last' ? r.evening.length - 1 : 0]) + (total - r.stops[i][1]);
  }

  function findRoute(q, ctx) {
    const m = q.match(/\b(?:route|bus|no|number)\s*0?([1-6])\b/) || q.match(/\b0([1-6])\b/);
    if (m) return ctx.routes.find(r => r.id === '0' + m[1]);
    return ctx.routes.find(r => [r.name, ...(r.aliases || [])].some(n => q.includes(norm(n))));
  }

  function findStop(q, ctx) {
    const names = [...new Set(ctx.routes.flatMap(r => r.stops.map(s => s[0])))];
    // longest match first, also allow the first word of multi-word stops ("hope", "lawley")
    const hit = names.sort((a, b) => b.length - a.length).find(n => q.includes(norm(n).replace(/ bus stand| jn| \(.*\)/g, '').trim()));
    if (hit) return hit;
    return names.find(n => { const w = norm(n).split(' ')[0]; return w.length > 4 && q.includes(w); });
  }

  /* ---------- mock provider ---------- */
  function mockReply(message, ctx) {
    const q = norm(message);
    const now = ctx.now.getHours() * 60 + ctx.now.getMinutes();
    const delayed = ctx.routes.filter(r => ctx.live[r.id].status === 'delayed');
    const mine = ctx.routes.find(r => r.id === ctx.userRoute);

    if (/^(hi|hello|hey|vanakkam|good (morning|afternoon|evening))\b/.test(q))
      return `Hi! I'm the Campus Bus AI for Rathinam Technical Campus. I can tell you **which bus stops where**, **today's timings**, and **live delays** reported by students. Try "Which bus stops at Kurichi?"`;

    if (/delay|late|running behind|on time|status/.test(q) && !findStop(q, ctx)) {
      if (!delayed.length) return `Good news: **all 6 routes are on time** right now. No delay reports in the last hour.`;
      const lines = delayed.map(r => {
        const l = ctx.live[r.id];
        return `• **${label(r)}**: about ${l.delay} mins late${l.reason ? ` (${l.reason.toLowerCase()}` + (l.near ? ` near ${l.near})` : ')') : ''}`;
      });
      return `There ${delayed.length === 1 ? 'is 1 active delay' : `are ${delayed.length} active delays`} right now:\n${lines.join('\n')}\n\nAll other routes are running on schedule.`;
    }

    if (/last|evening|return|go home|leave campus/.test(q)) {
      const r = findRoute(q, ctx) || mine;
      if (r) {
        const ev = r.evening.map(t => fmt(toMin(t))).join(' and ');
        return `**${label(r)}** leaves ${ctx.campus} at ${ev}. The last bus (${fmt(toMin(r.evening.at(-1)))}) reaches ${r.origin} around **${fmt(stopTime(r, 0, 'last', ctx))}**.`;
      }
      const latest = [...ctx.routes].sort((a, b) => toMin(b.evening.at(-1)) - toMin(a.evening.at(-1)));
      return `Last evening departures from ${ctx.campus}:\n${latest.map(r => `• ${label(r)}: **${fmt(toMin(r.evening.at(-1)))}**`).join('\n')}\n\nThe Tiruppur bus leaves earliest, so plan ahead if you're heading there.`;
    }

    const stop = findStop(q, ctx);
    if (stop && stop !== ctx.campus) {
      const hits = ctx.routes.map(r => ({ r, i: r.stops.findIndex(s => s[0] === stop) })).filter(h => h.i >= 0);
      const lines = hits.map(({ r, i }) => {
        const l = ctx.live[r.id];
        return `• **${label(r)}**: morning pickup ${fmt(stopTime(r, i, 'morning', ctx))}${l.status === 'delayed' ? ` (incl. ${l.delay} min delay)` : ''}, evening drop ${fmt(stopTime(r, i, 'first', ctx))}`;
      });
      return `${hits.length === 1 ? '1 bus stops' : `${hits.length} buses stop`} at **${stop}**:\n${lines.join('\n')}`;
    }

    const r = findRoute(q, ctx);
    if (r) {
      const l = ctx.live[r.id];
      const st = l.status === 'delayed' ? `running **${l.delay} mins late** near ${r.stops[l.pos][0]}` : l.status === 'departed' ? `**departed** and now near ${r.stops[l.pos][0]}` : `**on time**, waiting to depart from ${r.origin}`;
      return `**${label(r)}** (${r.bus}) runs ${r.origin} → ${ctx.campus}, ${st}.\nMorning: departs ${fmt(toMin(r.morning))}, reaches campus ${fmt(stopTime(r, r.stops.length - 1, 'morning', ctx))}.\nEvening: ${r.evening.map(t => fmt(toMin(t))).join(', ')} from campus.\nStops: ${r.stops.map(s => s[0]).join(' → ')}.`;
    }

    if (/next|soon|upcoming|when/.test(q)) {
      const deps = ctx.routes.flatMap(r => [r.morning, ...r.evening].map(t => ({ r, t: toMin(t) }))).filter(d => d.t > now).sort((a, b) => a.t - b.t);
      if (!deps.length) return `No more departures today. The first bus tomorrow is **Route 04 (Tiruppur) at 6:30 AM**.`;
      const d = deps[0];
      return `The next departure is **${label(d.r)} at ${fmt(d.t)}**, in about ${d.t - now >= 60 ? `${Math.floor((d.t - now) / 60)} hr ${(d.t - now) % 60} min` : `${d.t - now} mins`}.`;
    }

    if (/morning|first bus|pick ?up|timing|time/.test(q)) {
      return `Morning departures:\n${ctx.routes.map(r => `• ${label(r)}: ${fmt(toMin(r.morning))} from ${r.origin}`).join('\n')}\n\nAsk about a stop for its exact pickup time.`;
    }

    if (/report|breakdown|rain|traffic/.test(q))
      return `To report a delay, open **Report Delay** in the sidebar, pick the route, how late it is and why. Your report updates the route's status for everyone instantly.`;

    return `I can help with bus stops, timings and delays for our 6 routes (Vadavalli, Kavundampalayam, Idaiyarpalayam, Tiruppur, Ukkadam, Gandhipuram). Try:\n• "Which bus stops at Sundarapuram?"\n• "Is route 04 late?"\n• "Last bus to Ukkadam?"`;
  }

  /* ---------- Gemini provider (stub, wire to your backend) ---------- */
  async function geminiReply(message, ctx) {
    const system = `You are Campus Bus AI for a college in Coimbatore. Answer briefly using only this live data: ` +
      JSON.stringify({ routes: ctx.routes, live: ctx.live, reports: ctx.reports, now: ctx.now.toString() });
    const res = await fetch(config.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: config.model, system, message })
    });
    if (!res.ok) throw new Error('AI service unavailable');
    const data = await res.json();
    return data.text; // have the backend return { text }
  }

  const providers = { mock: mockReply, gemini: geminiReply };

  async function ask(message, ctx) {
    if (config.provider === 'mock') {
      await new Promise(r => setTimeout(r, config.minDelay + Math.random() * (config.maxDelay - config.minDelay)));
    }
    try { return await providers[config.provider](message, ctx); }
    catch (e) { return `Sorry, I couldn't reach the assistant just now. Please try again.`; }
  }

  return { ask, configure: o => Object.assign(config, o), helpers: { toMin, fmt } };
})();
