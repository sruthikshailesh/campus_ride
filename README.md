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

## Plugging in Gemini
The UI only calls `CampusAI.ask(message, context)` and expects a string back (`**bold**` and line breaks are rendered).

1. Add a backend route (for example `POST /api/chat`) that takes `{ model, system, message }`, calls the Gemini API with your server-side key, and returns `{ text }`. Never put the API key in the browser.
2. In the browser, call:
   ```js
   CampusAI.configure({ provider: 'gemini', endpoint: '/api/chat', model: '<current Gemini model>' });
   ```
`geminiReply()` in `ai.js` already builds a system prompt containing the live route data, reports and current time.

## Replacing mock data
Swap `window.CR_DATA` in `data.js` for a fetch from your API with the same shape: `routes[]`, `live{routeId: {status, delay, pos, reason, near}}`, `reports[]`.
