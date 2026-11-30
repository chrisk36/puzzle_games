# Parlor: notes for Claude

Parlor is a site of multiplayer party games for friends: one Node process (Express + Socket.IO) on
one free Render web service. Every game is a free-for-all. Six games: Overload, Hidden Code, Twenty or
One, Called Shot, Hold Out, Lowest Alone. Read README.md for the overview and games/README.md for the
contract every game follows (engine, play screen, rules file, identity).

## Commands

```bash
npm start                                   # http://localhost:3000
ONLY_GAMES=overload PORT=3101 node server.js  # just some games, on another port
npm test                                    # everything (rooms, site, rules files, every engine)
node --test "games/<id>/test/*.test.js"     # one game (a bare directory doesn't work on Node 22)
node tools/flow.mjs <game> [players] [width] [height]   # quick browser look, screenshots in .scratch/flow/
node tools/gallery.mjs && open .scratch/gallery/index.html   # screenshot gallery page
```

Browser checks use playwright-core (a dev dependency) with the system's Google Chrome; helpers are in
tools/browser.mjs (launch, players, openRoom, measure). Scratch files go in .scratch/ (git-ignored).

## The owner's standing rules

These came from the owner over many rounds of review. Follow them without being asked.

**Layout**
- Desktop first: design and check at 1440×900 and 1280×800. Phones are out of scope for now: don't
  design or test for them, just don't break what works.
- No scrolling during play. Everything a player needs to act and follow the game fits below the
  status bar in every phase. Measure it (document.scrollingElement.scrollHeight <= innerHeight).
  Site pages keep the main content and action above the fold.
- Everything properly formatted: aligned columns, no wrapped button labels, no orphan words, no
  clipped or overflowing text, consistent spacing. Check screenshots of every state, not just one.

**Visuals**
- Theme: black, neutral greys, red only where something is at stake now (aim for at most two red
  elements outside game pieces). Every colour, font, radius and timing lives in hub/static/theme.css;
  a game's own colours live in its games/<id>/public/identity.css. No hex values anywhere else (a test
  enforces it). Warnings and errors use --warn with an icon, never red. Numbers in mono.
- Each game has an identity drawn from its real pieces and rules (material, motif, display face,
  signature moment), implemented visually, never as a label or concept name. Show real game pieces,
  not placeholders (e.g. Hidden Code's picks show the actual cards). Game-data colours (Hidden Code's
  card colours, Overload's scale colours, Twenty or One's suit metals) never change.
- Shared chrome (status bar, buttons, ledger, timers, rules drawer, results) never varies by game.

**Play screens and rules**
- No instructional text on play screens: only state and verb-labelled actions. A disabled action may
  give a one-line reason (aria-disabled + data-reason). All rule text lives in games/<id>/rules.js
  and reaches players through the intro, the rulebook and "?" hints.
- Copy: short, formal, present tense, no exclamation marks.
- Game logic and rules text change only when the owner asks; visual passes never touch them.

**Names and credits**
- Overload and Hidden Code are fan versions of Heavy 13 and Secret Code from The Devil's Plan,
  Season 3, credited on their intro pages (the `credit` field in games/registry.js) with a link to
  the show. The site footer says "Unofficial fan project. Not affiliated with Netflix."
- Twenty or One, Called Shot, Hold Out and Lowest Alone are original games. Don't give them the
  show's game names or credit them as the show's games.
- No owner or personal branding anywhere on the site.

## How to work here

- Commit in logical steps with clear messages (one commit per game or concern). Never push without
  the owner asking; pushing redeploys Render.
- Keep npm test green. Check visual work in the browser and look at the screenshots.
- When a rule is underspecified, choose the simplest playable version, write it into the rules text,
  and tell the owner what you assumed.
- The owner can't playtest multiplayer alone: for visual or game changes, capture screenshots of
  every state (gallery below) so they can review.
- Report progress plainly and often during long runs.

## Agent workflows

Saved in .claude/workflows/ (run by name with the Workflow tool) and .claude/agents/ (subagent
types). They all read this file and docs/briefs/ (the owner's game spec and visual briefs).

| Workflow | Use it for | Args |
|---|---|---|
| `build-game` | A new game (or a port) from a rules brief: build, then an adversarial check that proves every rule with tests and fixes | `{ games: [{ id, port, brief }] }` (add the registry entry first) |
| `identity-pass` | Restyle play screens: identity, signature moment, no-scroll layout, then a review that captures the gallery | `{ games: [{ id, port, brief }] }` |
| `polish` | Final desktop pass over the site and every game, then a read-only critic over all screenshots | optional `{ games: [ids], site: false }` |

| Agent | Use it for |
|---|---|
| `game-checker` | One game, adversarially: rules proven by tests, hidden-info scan, act() fuzz, play screen and rules file checks; fixes inside the game's folder |
| `ui-critic` | Read-only: compares every screenshot in .scratch/gallery/ and lists inconsistencies and where each fix belongs |

The usual order for a new game: register it, `build-game`, add a cover in hub/static/covers.js and an
identity.css, `identity-pass`, then `polish`. Agents working in parallel must keep to their own
folders; shared problems come back in their reports for you to fix in shared files.

## Gotchas

- Engines never use Date.now(), Math.random() or the global setTimeout: they get clock and rng
  (tests pass FakeClock and mulberry32).
- The room sends a socket a new state only when that socket's view changed (otherwise timing leaks
  hidden moves). Games where a disconnect is itself a move set `hidePresence` in the registry.
- The page's body carries data-* attributes (e.g. data-page): game screens must scope delegated
  event selectors to their own root.
- The table area (.match-body) is sized to the viewport minus the status bar (--hud-h, kept current
  by a ResizeObserver); game boards use calc(100dvh - var(--hud-h) - 45px) (the table's padding and
  border). Change both together.
- Old URLs redirect via each registry entry's `aliases` (including /games/heavy-13 and
  /games/secret-code). Usernames are 1–16 characters, unique per room, case-insensitive.
