# Puzzle Games

A small game hub: multiplayer browser games for friends, all served by **one Node process** on
**one Render free web service**.

| Game | URL | Players |
|---|---|---|
| Heavy 13 | `/devils-plan/season-3/heavy-13` | 2–12, 4-letter room codes |
| Secret Code | `/devils-plan/season-3/secret-code` | up to 8, one shared room, spectators welcome |

The hub has a home page (`/`), two top-level tabs, **The Devil's Plan** (`/devils-plan`, with a
subtab per season: `/devils-plan/season-3`) and **Christian's Games** (`/christians-games`, empty
for now), an About & credits page (`/about`), and an in-theme 404 for anything else. Every tab
is a real URL, so links, back/forward and refresh all work.

## Credit

Heavy 13 and Secret Code are fan-made recreations of games from *The Devil's Plan* Season 3, a
Netflix original series produced by TEO. This is an unofficial, non-commercial fan project and
is not affiliated with or endorsed by Netflix or TEO. Watch the show on
[Netflix](https://www.netflix.com/title/81653386).

The credit appears on the Devil's Plan section page, the Season 3 page, inside each game, in
the site-wide footer, and in full on `/about`. All visuals are original: no Netflix or show
logos, artwork, screenshots, fonts or music.

## Run it locally

Requires Node.js 20 or newer.

```bash
npm install
npm start            # http://localhost:3000
npm test             # hub tests + Secret Code's puzzle and server tests
```

`npm run dev` restarts on file changes. Open several browser windows (or a private window for
a second person) to play against yourself. Friends on the same Wi-Fi can join at
`http://<your-computer's-IP>:3000`.

## Deploy to Render (one free web service)

1. Push this repository to GitHub.
2. On [dashboard.render.com](https://dashboard.render.com): **New → Web Service**, pick the repository.
3. Settings:
   - **Root Directory:** leave blank
   - **Runtime / Language:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
   - **Health Check Path** (under Advanced): `/healthz`
4. **Create Web Service.** The server listens on the `PORT` Render provides.

Or use **New → Blueprint**, which reads `render.yaml` and sets up the same service.

Every push to the deployed branch redeploys automatically.

### Free-tier behavior

- **It sleeps.** After 15 idle minutes the instance spins down; the next visitor wakes it, which
  can take up to a minute. While a page waits on the server it shows a "Waking up the server…"
  screen (the hub on load, Heavy 13 when reconnecting or creating/joining, Secret Code on connect).
- **Rooms are in memory.** A restart, deploy or sleep ends every game in progress. Players who
  come back see "That room no longer exists" (Heavy 13) or "Your old seat is gone… Join again"
  (Secret Code) instead of a broken screen.

### Old URLs

The two games used to be separate Render services, each at the root of its own domain.

- **The old `*.onrender.com` addresses stop working** once those services are deleted or
  suspended. Share the new hub URL instead. (If the new service ends up on one of the old
  hostnames, the redirects below take over.)
- On the hub, old-style paths redirect: `/heavy-13`, `/heavy13` → Heavy 13 and `/secret-code`,
  `/secretcode` → Secret Code. An old Heavy 13 invite (`<site>/#ABCD`) forwards to
  `/devils-plan/season-3/heavy-13#ABCD`.

## Environment variables

| Variable | Default | What |
|---|---|---|
| `PORT` | 3000 | Port to listen on (Render sets this) |
| `CHOOSE_SECONDS` | 150 | Heavy 13: time to lock in a token and card |
| `REVEAL_SECONDS` | 10 | Heavy 13: everything face-up before study time |
| `STUDY_SECONDS` | 90 | Heavy 13: study time before turns |
| `HURRY_FLOOR_SECONDS` | 15 | Heavy 13: time players who didn't Hurry always keep |
| `TURN_SECONDS` | 30 | Heavy 13: a turn when you can still pass |
| `NO_PASS_TURN_SECONDS` | 5 | Heavy 13: a turn once your pass is used up |

## How it fits together

```
server.js                 The hub server: one HTTP server, mounts every live game, serves the hub pages.
games/registry.js         THE games registry: sections, seasons, games. Drives nav, cards and mounting.
lib/names.js              Username rules shared by all games (trimmed, 1–16 characters).
hub/index.html            The hub page (one page; hub/static/hub.js renders each route).
hub/static/hub.css        The hub's look. Only the hub page loads it.
hub/static/kit.js         Loaded by every page: hub-wide username, the "← Hub" link, the waking screen.
games/heavy-13/           Heavy 13 (server.js + public/index.html). Real-time: Server-Sent Events.
games/secret-code/        Secret Code (server.js, src/, public/, test/). Real-time: Socket.IO.
test/hub.test.js          Hub tests: routing, prefixes, both games at once, Heavy 13 edge cases.
```

- **Path prefixes.** Each game is mounted at its registry `path`. All of its HTTP routes, assets
  and its real-time channel live under that prefix (`…/heavy-13/api/events`,
  `…/secret-code/socket.io`), so the games never receive each other's messages, and each keeps
  its own in-memory state.
- **Separate pages, separate styles.** Each game is its own HTML page with its own stylesheet;
  the hub's CSS is never loaded there. The shared "← Hub" link and waking screen render inside
  Shadow DOM, so they can't leak styles in either direction.
- **One username.** Stored in `localStorage` under `hub.username`, shown in the hub header (with
  Edit), and prefilled in each game's join screen. Changing it in a game updates the hub name.
  Old per-game keys (`heavy13name`, `secretCode.username`) are migrated automatically. Each game's
  server still checks the name per room, case-insensitively.
- **Room codes stay per game.** Heavy 13 invite links look like
  `/devils-plan/season-3/heavy-13#ABCD`: with a saved name you go straight into the room,
  otherwise it asks for a name first.

## Add a new game

1. **Make the folder** `games/<id>/` with a `server.js` that exports:

   ```js
   // basePath is the game's registry path, e.g. '/christians-games/my-game'.
   export function attach(server, basePath, { env } = {}) {
     return {
       handle(req, res, next) { /* req.url is relative to basePath; call next() for 404 */ },
       health() { return { rooms: 0 }; },   // optional: shown in /healthz
       close() {},                          // optional: stop timers on shutdown
     };
   }
   ```

   `handle` can be a plain `(req, res, next)` function or an Express app. Use `server` only if
   you need WebSocket upgrades, e.g. `new Server(server, { path: basePath + '/socket.io' })`.

2. **Make every URL in the client prefix-aware.** Put `<meta name="base-path" content="%BASE_PATH%">`
   in the page and have the server replace `%BASE_PATH%` with `basePath` when serving it (see
   either existing game). Build all asset, fetch and socket URLs from that value. Never use a
   root-relative path like `/api/…`. Add `<script src="/static/kit.js"></script>` and a
   `<hub-back></hub-back>` element for the "← Hub" link, and use `HubKit.getName()` /
   `HubKit.setName()` for the username.

3. **Add one entry** to `GAMES` in `games/registry.js`:

   ```js
   {
     id: 'my-game',
     title: 'My Game',
     section: 'christians-games',      // a SECTIONS id
     subsection: null,                 // or a season id, e.g. 'season-3'
     path: '/christians-games/my-game', // <section or subsection path>/<id>
     description: 'One line for the card.',
     players: '2–6 players',
     status: 'live',                   // or 'coming-soon' (card only, nothing mounted)
     entry: './my-game/server.js',     // relative to games/registry.js
     aliases: [],                      // old paths to redirect here
     accent: '#ff3d63',                // optional: the game's color on its hub card
   },
   ```

   On the hub, the game's card shows its initials as cover art until you add a drawing of
   its pieces to `ART` in `hub/static/hub.js` (see Heavy 13 and Secret Code). Return a
   `summary` string from `health()` and the card shows it as a live count ("3 playing now").

4. If the game has its own dependencies, add them to the root `package.json`. If it has tests,
   put them in `games/<id>/test/*.test.js` and `npm test` picks them up.

5. Run `npm test` (the hub checks the registry at startup: unknown sections or a path that
   doesn't match `<section>/<subsection>/<id>` stop the server with a clear error), then
   `npm start` and click through.

**Add a season** (e.g. Season 1): add `{ id: 'season-1', title: 'Season 1', path:
'/devils-plan/season-1', blurb: '…' }` to the Devil's Plan section's `subsections` in
`games/registry.js`. The subtab, route and page appear automatically.
