# Parlor

Party games to play with friends in the browser. Every game is a free-for-all: each player
competes for themselves. One Node process serves everything, on one free Render web service.

| Game | Players | Type |
|---|---|---|
| Overload (Season 3) | 2–12 | Strategy |
| Hidden Code (Season 3) | 1–8 | Deduction |
| Twenty or One | 2–8 | Betting |
| Called Shot | 2–8 | Betting |
| Hold Out | 3–8 | Bidding |
| Lowest Alone | 3–8 | Bidding |

Unofficial fan project. Not affiliated with Netflix. Overload and Hidden Code are fan versions of
Heavy 13 and Secret Code, games from *The Devil's Plan*, Season 3; their pages credit the show and
link to it. The other four games are originals.

## How it plays

1. **Home** (`/`): set your name (saved in this browser, up to 16 characters), then either type a
   room's 4-letter code or pick a game.
2. **Game intro** (`/games/<id>`): the goal, a few bullets, and **New game**, **Join game** and
   **Full rules** (`/games/<id>/rules`, tabbed and deep-linkable: `#scoring`, `#calls/…`).
3. **Waiting room** (`/room/ABCD`): the code in four large tiles, a copy-invite-link button, the
   seats (host, ready), host settings, **Start game** once the minimum number of players is in.
4. **Main Match**: the game's own play screen under a status bar that always shows the round,
   phase, countdown and whose turn it is, with **Rules** (a drawer that never pauses or hides the
   game) and **Leave**.
5. **Results**: a ranked table, then **Play again** (host).

Rooms live in memory. A player who drops out has 30 seconds to come back (refresh, reconnect)
before their decisions start taking the timeout defaults; the seat stays theirs. Empty rooms
close after 10 minutes.

## Run it locally

Requires Node.js 20 or newer.

```bash
npm install
npm start            # http://localhost:3000
npm test             # rooms, site, rules files, and every game's engine tests
```

`npm run dev` restarts on file changes. Open several browser windows (a private window counts as
another person) to play against yourself. `ONLY_GAMES=overload,hidden-code npm start` loads just
those games.

## Deploy to Render (one free web service)

1. Push this repository to GitHub.
2. On [dashboard.render.com](https://dashboard.render.com): **New → Web Service**, pick the repository.
3. Settings: **Root Directory** blank, **Runtime** Node, **Build Command** `npm install`,
   **Start Command** `npm start`, **Instance Type** Free, **Health Check Path** `/healthz`.

Or **New → Blueprint**, which reads `render.yaml`. Every push to the deployed branch redeploys.

Free-tier behaviour: the instance sleeps after 15 idle minutes and the next visitor wakes it (up to
a minute; pages show "Waking up the server…"). A restart, deploy or sleep ends every room;
players who come back see "Room ABCD no longer exists".

Old links redirect: the old game pages (`/games/heavy-13`, `/games/secret-code`,
`/devils-plan/season-3/heavy-13` and friends, `/heavy-13`, `/secretcode`, …) go to the game's
intro, old Heavy 13 invites (`…#ABCD`) go
straight to that room, and the retired section pages go home.

## Environment variables

| Variable | Default | What |
|---|---|---|
| `PORT` | 3000 | Port to listen on (Render sets this) |
| `CHOOSE_SECONDS` | 150 | Overload: time to lock in a token and card |
| `REVEAL_SECONDS` | 10 | Overload: everything face-up before study time |
| `STUDY_SECONDS` | 90 | Overload: study time before turns |
| `HURRY_FLOOR_SECONDS` | 15 | Overload: time players who didn't Hurry always keep |
| `TURN_SECONDS` | 30 | Overload: a turn when you can still pass |
| `NO_PASS_TURN_SECONDS` | 5 | Overload: a turn once your pass is used up |
| `ONLY_GAMES` | all | Development: load only these games (comma-separated ids) |

## Theme

A high-stakes game in a dark room under one hard light: black, a full range of neutral greys, and
red only where something is at stake (your turn, a running timer's last ten seconds, a live bet,
the primary action). Everything is defined once, in `hub/static/theme.css`; no other file
contains a colour value (a test enforces it).

- **Greys build the hierarchy.** Page `--bg`, panels `--grey-900`, raised `--grey-800`, hover
  `--grey-700`, 1px `--grey-600` lines. Depth comes from stepping through greys, not shadows. The
  only gradient is one faint spotlight on the page background.
- **Red, sparingly.** `--red` fills primary buttons; `--red-text` is red used as text or thin
  marks; at most two red elements on screen outside game pieces. Errors never use red: they use
  `--warn`, outlined, with an icon.
- **Supporting colours, one job each:** `--gold` pieces, tokens and first place; `--bone` paper
  pieces; `--steel` notes; `--ok` connected, ready, success.
- **Type:** Barlow Condensed in caps for headings, Inter for reading, JetBrains Mono for every
  number (timers, chips, scores, room codes). Small labels are 11px caps with wide tracking.
- **Shape and motion:** 2px corners on chips and inputs, 4–6px on buttons and panels. Fades and
  short slides of 150–250 ms, no bounce. Timers stay steady until the last ten seconds, then turn
  red. "Your turn" is a red bar that draws across the top of the screen once. All motion stops
  under `prefers-reduced-motion`.

### Game identities

Each game is a different room in the same building: same architecture, different furnishings. A
game's identity lives in `games/<id>/public/identity.css`, scoped to `[data-game="<id>"]`, and
sets only variables plus its cover drawing:

| Variable | What |
|---|---|
| `--house-tint` | the game's one extra colour, used only in its table area, intro header and cover |
| `--table-bg` | the play surface (default black) |
| `--piece-face`, `--piece-edge`, `--piece-ink` | what the pieces are made of |
| `--motif-url`, `--motif-size`, `--motif-height` | one repeating 1px-line detail (a mask image) |
| `--display-font` (+ weight, case, tracking) | the game's title and its big numbers only |
| `--cover-bg`, `--cover-pool` | the room behind its cover art, and the pool of light under the pieces |
| `--table-art` (+ size, position, repeat) | framing drawn on its table: rulers, corner brackets, chalk smudges |

Every identity choice comes from the game's own pieces and rules, and shows up as something you
can see, not as a label: Overload's tables are measured like a balance, Hidden Code shows the real
cards you picked, Called Shot frames the table like a scope. Plaques, intros and waiting rooms set
each game's title in its own face and house tint.

The status bar, buttons, inputs, ledger, timers, rulebook drawer and results table never change
by game. Colours that are game data (Hidden Code's five card colours, Overload's three scales,
Twenty or One's suit metals) are defined in the game's identity file and never recoloured.

| Game | Drawn from | House tint | Material | Motif | Display face |
|---|---|---|---|---|---|
| Overload | weighing room | aged brass | brass and blackened iron | ruler ticks | Zilla Slab |
| Hidden Code | index cards and typed clues | manila | paper and ink | redaction bars | Courier Prime |
| Twenty or One | blackboard | chalk | slate and chalk, metal suit inlays | chalk ruling | Cabin Sketch |
| Called Shot | a scope over the table | gunmetal | brushed steel | the reticle | Share Tech Mono |
| Hold Out | one clock, one button | none | glass and light | the ring | IBM Plex Mono Light |
| Lowest Alone | two ballot slips | bone | card stock | the strike and the stamp | Anton |

## How it fits together

```
server.js                 One HTTP server: pages, static files, /api, /healthz, old-link redirects.
lib/rooms.js              The room system: codes, seats, host, ready, settings, presence, results.
lib/clock.js, random.js   Clocks and randomness for engines (FakeClock and seeded rng for tests).
lib/names.js              Username rules (trimmed, 1–16 characters).
games/registry.js         Every game: player counts, type, settings, old paths. Drives the site.
games/README.md           The contract for a game: engine, play screen, rules file.
games/<id>/engine.js      The game's rules on the server: hidden information, timers, results.
games/<id>/rules.js       Every word of the game's rule text (intro, rulebook tabs, phase map).
games/<id>/public/        The play screen (client.js, client.css) and identity.css.
hub/index.html            The one page shell.
hub/static/theme.css      Every colour, font, radius and timing.
hub/static/ui.css         Shared components (buttons, panels, cards, ledger, timers, tables).
hub/static/app.js         Router: home, intros, rulebook pages, 404.
hub/static/room.js        The room page: waiting room, status bar, play screen mount, results.
hub/static/rulebook.js    The rulebook: tabs, deep links, the drawer, "?" hints.
tools/                    Browser helpers (playwright-core + system Chrome), a quick flow, the gallery.
docs/briefs/              The owner's game spec and visual briefs.
CLAUDE.md, .claude/       Standing rules and the saved agent workflows for working on this repo.
```

- **Server-authoritative.** Engines hold all shuffles, timers and hidden information; each player
  receives only what they may see. Every countdown is an absolute server time.
- **One channel.** Every room rides one Socket.IO endpoint (`/socket.io`); each room is its own
  Socket.IO room, so nobody receives another room's traffic.
- **No instructional text on play screens.** Play screens show state and verb-labelled actions;
  all rule text comes from the game's `rules.js` through the shared intro, rulebook and hints.

## Add a game

See [games/README.md](games/README.md): add `games/<id>/` with an engine, a rules file, a play
screen and an identity file, then one entry in `games/registry.js` and a cover in
`hub/static/covers.js`. `npm test` checks the rules file's structure and the theme rules.
