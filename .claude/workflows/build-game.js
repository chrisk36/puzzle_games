export const meta = {
  name: 'build-game',
  description: 'Build one or more games on the room system (engine, rules file, play screen, tests), each followed by an adversarial check that fixes what it finds',
  whenToUse: 'Adding a new game, or porting an existing one, from a written rules brief. Pass args.games: [{ id, port, brief }]. Register the game in games/registry.js first.',
  phases: [
    { title: 'Build', detail: 'one agent per game, each only in games/<id>/' },
    { title: 'Verify', detail: 'a fresh agent per game proves every rule with tests, checks hidden info and the play screen, fixes' },
  ],
}

// args.games: [{ id: 'my-game', port: 3201, brief: 'The rules, or where to find them (e.g. a section of docs/briefs/...)' }]
const GAMES = args?.games || []
if (!GAMES.length) throw new Error('build-game: pass args.games = [{ id, port, brief }]')

const COMMON = `
You are working in the repository in your current working directory (Parlor: Node 22 ESM, Express, Socket.IO). The room system, site, theme and rules system are built. Other agents may work IN PARALLEL in this checkout on other games: keep strictly to your boundaries.

READ FIRST: CLAUDE.md (project rules and conventions; it overrides anything below), games/README.md (the exact engine / play screen / rules contract), docs/briefs/game-spec.md and docs/briefs/visual.md (the owner's briefs), one finished game as a reference (games/hidden-code/ or games/lowest-alone/), lib/rooms.js, hub/static/room.js, hub/static/theme.css, hub/static/ui.css, lib/clock.js (FakeClock), lib/random.js, test/fixtures/tap-engine.js, and your game's entry in games/registry.js.

BOUNDARIES: create/edit files ONLY under games/<your id>/ (scratch files under .scratch/<your id>/). Do not edit lib/, hub/, server.js, games/registry.js, test/, package.json or other games; report shared problems in sharedIssues. No git commands that change anything. No new dependencies.

ENGINE: server-authoritative (shuffles with the given rng via lib/random.js, timers via clock.setTimeout, never Date.now/Math.random/global setTimeout); view(seat) never leaks hidden information, view(null) is a watcher; absolute hud.deadline for every countdown; presence 'gone' keeps timers running, 'away' resolves owed decisions at once with their timeout defaults; act() validates everything and never throws; onChange() after timer-driven changes; dispose() clears timers; results() ranks with shared places where ties share; hud on every view with phase ids that rules.js phaseToTab maps.

PLAY SCREEN (public/client.js, client.css, identity.css): state and verb-labelled actions only, no instructional text; disabled actions may carry a one-line reason (aria-disabled + data-reason + title); "?" hints via ctx.hint; theme variables only (no hex outside identity.css), red only for what's at stake, warnings in --warn; numbers in --font-mono; the player list as a .ledger; desktop first and NO SCROLLING during play at 1440×900 and 1280×800 (measure it); identity drawn from the game's real pieces (see docs/briefs/visual.md); scope everything under .g-<id> and [data-game="<id>"].

RULES FILE (rules.js): every rule in the brief in exactly one tab, fixed tab order (overview, setup, turn-order, round-flow, [game tabs with labels], actions, scoring, edge-cases, end), intro of one goal sentence + 3–5 bullets + tags, phaseToTab covering every phase; any assumption you make goes into the rules text and your report. test/rules.test.js checks the shape.

TESTS: node:test in games/<id>/test/*.test.js driving the engine with FakeClock and seeded rng; cover every rule, timeout, presence case, hidden-info check and ranking. Run: npm test (or node --test "games/<id>/test/*.test.js" test/*.test.js; a bare directory argument does not work on Node 22).

BROWSER: start a server with ONLY_GAMES=<id> PORT=<your port> node server.js > .scratch/<id>/server.log 2>&1 & and stop it at the end (lsof -ti:<port> | xargs kill). Use tools/browser.mjs (launch, players, openRoom, measure) from scripts under .scratch/<id>/ (run them from the repo root; import from '../../tools/browser.mjs'; set BASE=http://localhost:<port>). Play full Main Matches with several players, screenshot every phase at 1440×900 and 1280×800, LOOK at them with the Read tool, fix what's wrong. No page or console errors.
`

const BUILD_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    summary: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    testsPassing: { type: 'boolean' },
    testCount: { type: 'number' },
    browserPlayedFullMatch: { type: 'boolean' },
    assumptions: { type: 'array', items: { type: 'string' } },
    sharedIssues: { type: 'array', items: { type: 'string' } },
    knownGaps: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'summary', 'testsPassing', 'browserPlayedFullMatch', 'assumptions', 'sharedIssues'],
}
const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: { severity: { type: 'string', enum: ['critical', 'major', 'minor'] }, area: { type: 'string' }, description: { type: 'string' }, fixed: { type: 'boolean' } },
        required: ['severity', 'description', 'fixed'],
      },
    },
    testsPassing: { type: 'boolean' },
    testCount: { type: 'number' },
    browserPlayedFullMatch: { type: 'boolean' },
    sharedIssues: { type: 'array', items: { type: 'string' } },
    remainingRisks: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'findings', 'testsPassing', 'sharedIssues'],
}

return await pipeline(
  GAMES,
  (g) =>
    agent(`${COMMON}\n\nYOUR GAME: ${g.id}. Port ${g.port}.\n${g.brief}\n\nBuild it completely, test it, play it end to end in the browser, then report.`, {
      label: `build:${g.id}`,
      phase: 'Build',
      schema: BUILD_SCHEMA,
    }),
  (built, g) =>
    agent(
      `${COMMON}\n\nYOUR GAME: ${g.id}. Port ${g.port + 100}.\n${g.brief}\n\nYOUR ROLE: an independent, adversarial verifier. Another agent built it and reported:\n${JSON.stringify(built ?? {}, null, 2)}\n\nAssume there are bugs; don't trust the report or the existing tests. For EACH rule in the brief, find the code and prove it with a targeted test. Scan every view for hidden-information leaks at every step. Fuzz act() with random and garbage actions from random seats (seeded, thousands of steps): no throws, invariants hold, the match always ends when everyone goes away. Check the play screen for instructional text, hex colours, scrolling at both desktop sizes, and the rules file for every rule in exactly one tab. Fix every real problem inside games/${g.id}/ and report each finding.`,
      { label: `verify:${g.id}`, phase: 'Verify', schema: VERIFY_SCHEMA },
    ).then((verified) => ({ id: g.id, built, verified })),
)
