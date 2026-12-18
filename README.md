# CampusRide: Campus Bus Assistant (frontend)

A static, dependency-free frontend. Open `index.html` in a browser, or serve the folder (`npx serve .`).

## Flow
Landing → Sign In (or Guest/Demo) → animated bus loader (~2.8 s) → Dashboard.

## Files
| File | What it holds |
|---|---|
| `index.html` | All screens' markup and the inline SVG icon sprite |
| `styles.css` | Design tokens (navy `#0F1B2D` text, blue `#1F5FD1` accent, cool white `#F6F8FB`), layout, animations, light and dark |
| `data.js` | Mock data: the 6 Coimbatore routes (Vadavalli, Kavundampalayam, Idaiyarpalayam, Tiruppur, Ukkadam, Gandhipuram), stops with minute offsets, starting live status, seed delay reports |
| `ai.js` | `CampusAI`, the swappable AI responder (mock now, Gemini stub ready) |
| `app.js` | View switching, sign-in validation, loader animation, dashboard, filters/search, delay reporting, chat UI |

## Roles
- Students and guests can view routes and report delays.
- Only transport staff can mark a bus departed, undo it, set the stop the bus is at, or clear a delay. Demo staff IDs: `TRANSPORT01`, `DRIVER04` (any 4+ character password), or the "Sign in as Transport Staff (Demo)" button. Staff accounts are listed in `data.js` (`staff`). In production, enforce this on the server.
- Admins can also add, edit, reorder and delete stops and routes from **Manage Routes** in the sidebar (ID `ADMIN01`).
  With the shared database connected (below), the password is checked by the server against `ADMIN_PASSWORD`,
  and saved routes reach every student. Without it, the demo admin works with any password and changes stay
  in that browser only.

## Announcements
Admins post notices from **Announcements** in the sidebar, either to everyone or to one or more routes, as Info
or Important, for 1 day up to 1 month (or until removed). Students see notices for everyone plus their usual
route at the top of Overview, under **Announcements** (For you / All), inside the route card, and the AI can
answer questions about them. Stored by `api/announcements.js` in the same Redis database; without it they stay
in the browser.

## Shared routes and announcements (Upstash Redis on Vercel)
`api/live.js` stores today's delays, departures and reports (reset daily), `api/routes.js` stores the route list and `api/announcements.js` the announcements in Redis (helpers in `api/_store.js`). Anyone can read it; saving needs the admin password.
1. In the Vercel project, open **Storage** (or the Marketplace), add **Upstash for Redis**, and connect it to this
   project. It adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` for you.
2. In **Settings → Environment Variables**, add `ADMIN_PASSWORD` (admins) and `STAFF_PASSWORD` (transport staff; optional, admins can always use theirs) (a long password only transport admins know).
3. Redeploy. The Manage Routes page then says "Changes are saved for every student".

## AI assistant (Gemini)
The chat calls `CampusAI.ask()` in `ai.js`. In the default `auto` mode it sends the question, the last 10 chat
messages and a snapshot of the live route data to `POST /api/chat`. `api/chat.js` is a Vercel serverless
function that adds the system prompt and calls the Gemini API with a server-side key. If `/api/chat` isn't
available (opening `index.html` directly, or a static host), the app quietly falls back to the built-in offline
answers, and the chat header shows "Offline mode".

### Deploy on Vercel
1. Get a free API key at [Google AI Studio](https://aistudio.google.com/apikey). Never commit it.
2. On [vercel.com](https://vercel.com), choose **Add New → Project**, import this GitHub repo, keep the
   framework preset as **Other** with no build command, and deploy.
3. In **Project → Settings → Environment Variables**, add `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`,
   default `gemini-3.8-flash`; `GEMINI_FALLBACK_MODELS`, default `gemini-3.6-flash,gemini-3.5-flash-lite`,
   used when the main model is busy). Redeploy.
4. Open the site, sign in, open **Ask Campus Bus AI**. The header should say "Powered by Gemini".

Run locally with the function: `npm i -g vercel`, copy `.env.example` to `.env.local` with your key, then `vercel dev`.

The function limits each visitor to 20 questions a minute per server instance, caps message sizes, and tells
the model to answer only from the route data and only about campus transport.

## Replacing mock data
Swap `window.CR_DATA` in `data.js` for a fetch from your API with the same shape: `routes[]`, `live{routeId: {status, delay, pos, reason, near}}`, `reports[]`.
