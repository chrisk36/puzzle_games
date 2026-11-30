# How a game plugs in

Every game is one folder, `games/<id>/`, plus one entry in `games/registry.js`. The room system
(`lib/rooms.js`), the room page (`hub/static/room.js`) and the rules system
(`hub/static/rulebook.js`) are shared, so a game supplies only its rules, its rule text and its
play screen:

```
games/<id>/
  engine.js          server: the rules, all hidden information, all timers (required)
  rules.js           every word of rule text, as data (required)
  public/client.js   the play screen (required), served at /static/games/<id>/client.js
  public/client.css  its styles (required, may be tiny), scoped under .g-<id>
  public/identity.css  the game's identity: variables scoped to [data-game="<id>"] + its cover
  public/*.js        optional pure modules shared by client and engine (e.g. an evaluator)
  test/*.test.js     node:test suites; `npm test` runs them
```

## 1. Engine (`engine.js`)

```js
export function createMatch({ seats, settings, clock, rng, onChange }) { … return match; }
```

- `seats`: `[{ id, name }]` in seat order (clockwise). `id` is a short opaque string.
- `settings`: the waiting-room settings from the registry entry (e.g. `{ handLimit: 15 }`).
- `clock`: `{ now(), setTimeout(fn, ms), clearTimeout(handle) }`. **Never** use `Date.now()` or
  the global `setTimeout` in an engine; tests pass `FakeClock` from `lib/clock.js`.
- `rng`: `() => float in [0, 1)`. **Never** use `Math.random()`. Helpers: `lib/random.js`
  (`shuffle(arr, rng)`, `randInt(rng, n)`, `mulberry32(seed)` for tests).
- `onChange()`: call after every state change you make on your own (timers firing). Changes made
  inside `act()` and `presence()` are broadcast anyway, but calling it there too is harmless.

The match object:

| member | |
|---|---|
| `view(seatId \| null)` | Everything that seat may see, as plain JSON. `null` = a watcher: public information only. Never include another player's hidden information. Must include `hud` (below). |
| `act(seatId, action)` | `action` is whatever the client sent (an object with a `type`). Validate everything. Return `{ ok: true }` or `{ ok: false, error: 'One short sentence.' }`. Never throw for bad input. |
| `presence(seatId, state)` | `'here'`, `'gone'` (disconnected, under 30 s: their timers keep running) or `'away'` (30 s or more, or they left the room: every decision they owe resolves **at once** with its timeout default, now and for the rest of the match until they're `'here'` again). |
| `over` | `true` once the Main Match has ended. The room then shows the results table. |
| `results()` | `{ columns: [{ key, label, align? }], rows: [{ id, place, …cells }] }`, rows in rank order, `place` 1-based (equal places for shared places). The room adds the Place and Player columns itself. |
| `dispose()` | Clear every timer. |
| `canJoin()` / `join({ id, name })` | Optional, only with `lateJoin: true` in the registry. |
| `leave(seatId)` | Optional. Return `true` if the engine dropped the seat (the room then frees it). Otherwise the seat stays and is treated as `'away'`. |
| `end()` | Optional, only with `endable: true`: the host ends the Main Match. |

### `hud` (in every view)

The room page draws the status bar (always visible, also repeated in the rules drawer) from it:

```js
hud: {
  phase: 'betting-1',          // phase id: the rulebook's phaseToTab keys
  label: 'Betting round 1',    // what's happening now, short
  round: 'Hand 3 of 15',       // optional
  deadline: 1712345678901,     // server time (ms) the current countdown ends, or null
  actor: 'a1b2c3d4e5',         // whose turn, when one player acts; else null
  waiting: ['…', '…'],         // simultaneous decisions: who still has to act; else null
  yourTurn: true,              // this viewer must act now
}
```

Every timer runs on server time: put the absolute `deadline` in the view; never a "seconds left".

## 2. Play screen (`public/client.js`)

```js
export function mount(root, ctx) {
  // build the screen inside `root` (a div.g-<id>)
  return { update(game, room) { … }, unmount() { … } };
}
```

`update` receives the engine's `view(you)` and the room view (`room.seats`: `[{ id, name,
connected, away }]`, `room.you`, `room.hostId`) on every change. `ctx`:

| | |
|---|---|
| `ctx.you` | your seat id, or `null` when watching |
| `ctx.act(action)` | sends to `engine.act`; resolves `{ ok, error }`. Errors are already shown as a toast. |
| `ctx.now()` | server time estimate (ms), for countdowns |
| `ctx.name(id)` / `ctx.seat(id)` | a seat's name / `{ id, name, connected, away }` |
| `ctx.hint(tab, section, label)` | markup for a small **?** button that opens the rulebook at that tab/section |
| `ctx.openRules(tab, section)` | open the rulebook drawer |
| `ctx.dimChrome(on)` | dim the status bar and footer to near-black while the game needs full focus (e.g. an auction) |
| `ctx.toast(msg)` | brief message |
| `ctx.h`, `ctx.raw`, `ctx.esc`, `ctx.fmtClock` | escaping template helpers (see `hub/static/dom.js`) |

Rules for the play screen:

- **No instructional text.** Only state (cards, chips, timers, scores, whose turn) and actions
  (buttons labelled with a verb: "Bet 3", "Lock in", "Pass"). No rule paragraphs, no "how to
  play", no captions explaining controls. Labels like "Your hand" or "Pot 12" are state.
- A disabled action may say why in one line: `aria-disabled="true" data-reason="Bet is capped at
  12 this hand" title="…"` (the site shows it on hover and tap; clicks are blocked). That is the
  only rule-adjacent text allowed.
- A **?** (`ctx.hint`) may sit beside a complex control or phase label.
- The room page already shows the round, phase, countdown, whose turn, Rules and Leave in the
  sticky status bar. Don't repeat them in a second bar (a big countdown inside a game is fine
  where the game is about time).
- Look: the site theme (`hub/static/theme.css`: blacks, greys, red for what's at stake) and the
  shared components in `hub/static/ui.css` (`.btn` `.primary` `.secondary` `.ghost`, `.panel`,
  `.tag`, `.badge`, `.pc` cards, `.ledger` player list, `.table`, `.timer`, `.label`, `.flip`).
  Every number in mono (`var(--font-mono)`). No colour values in client.css or client.js: use the
  theme variables and your identity variables. No emoji (draw icons with SVG or CSS). 44px touch
  targets, text contrast at least 4.5:1, works at 375px and 1440px wide.
- Identity (`public/identity.css`, scoped to `[data-game="<id>"]`): the game's one house tint,
  its material (`--piece-face`, `--piece-edge`, `--piece-ink`), a 1px-line motif (`--motif-url`
  mask), a display face (`--display-font`) for its title and big numbers only, and its cover
  drawing. Game-data colours (cards, scales, suits) are variables here too. The identity applies
  only inside the table area, the intro header and the cover; never restyle shared components.
- Delegate events on your own root and scope selectors to your own classes: ancestors of the root
  (the page) carry their own `data-*` attributes.
- Escape every player name (`ctx.h` does it).

## 3. Rules (`rules.js`)

```js
export default {
  intro: {
    goal: 'One sentence.',
    bullets: ['3 to 5 short bullets: how a round goes and how you win.'],
    tags: { players: '2–8 players', length: '30–45 min', type: 'Betting' },
  },
  tabs: [
    { id: 'overview', sections: [{ heading: 'Goal', body: '…' }] },
    // … in this order: overview, setup, turn-order, round-flow, [game-specific tabs],
    // actions, scoring, edge-cases, end. Omit a tab only if the game truly has nothing for it.
    // Game-specific tabs need a label: { id: 'sniping', label: 'Sniping', sections: [...] }
  ],
  phaseToTab: { lobby: 'overview', 'betting-1': 'actions', snipe: 'sniping', showdown: 'scoring' },
};
```

A section: `{ id?, heading, body?, steps?, table?, example? }`.

- `body`: a string or an array of paragraphs. `**bold**` is the only markup.
- `steps`: numbered steps, for anything that happens in order.
- `table`: `{ head: ['Hand', 'Name number'], rows: [['Four of a kind', 'The quad value'], …] }`.
- `example`: a string or `{ title?, body?, steps?, table? }`. One worked example where it helps.
- `id` (optional, defaults to the heading as a slug) is what `ctx.hint(tab, section)` and
  `/games/<id>/rules#tab/section` point at.

Rules for the text: the intro fits one phone screen (no edge cases, timers or tie-breaks there).
Every rule appears in exactly one tab. No tab longer than about two phone screens. Short headed
sections, plain words, sentence case. `test/rules.test.js` checks the structure of every game's
file.

## 4. Registry entry (`games/registry.js`)

`id`, `title`, `season` (or `null`), `description` (one line), `minPlayers`, `maxPlayers`, `type`
(`betting` / `bidding` / `deduction` / `strategy`), `length`, `settings` (host-set options:
`{ id, label, min, max, default }`), `aliases` (old paths), and optionally `lateJoin`, `endable`.
Add a cover drawing to `hub/static/covers.js` (otherwise the card shows the initials).
