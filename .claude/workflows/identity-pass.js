export const meta = {
  name: 'identity-pass',
  description: "Apply each game's visual identity and a no-scroll desktop layout to its play screen, then an independent review that fixes issues and captures a screenshot gallery",
  whenToUse: "Restyling one or more games' play screens (a new identity, a layout rework, a no-scroll pass). Pass args.games: [{ id, port, brief }] where brief describes the game's identity kit; see docs/briefs/visual.md.",
  phases: [
    { title: 'Apply', detail: 'one agent per game: identity, signature moment, no-scroll layout, formatting' },
    { title: 'Review', detail: 'a fresh agent per game checks the brief, measures scrolling, fixes, captures the gallery' },
  ],
}

// args.games: [{ id: 'overload', port: 3301, brief: 'Identity kit: house tint, material, motif, display face, signature moment…' }]
const GAMES = args?.games || []
if (!GAMES.length) throw new Error('identity-pass: pass args.games = [{ id, port, brief }]')

const COMMON = `
You are working in the repository in your current working directory (Parlor, a party-game site). Other agents work IN PARALLEL in this checkout, one per game: keep strictly to your boundaries.

READ FIRST: CLAUDE.md (the owner's standing rules: they override everything here), docs/briefs/visual.md (the owner's theme and identity briefs), games/README.md (the contract; ctx API incl. ctx.dimChrome), hub/static/theme.css, hub/static/ui.css (shared components: .btn .primary .ghost .danger, .panel .emph, .tag, .badge, .dot, .pc cards reading --piece-face/--piece-edge/--piece-ink, .flip, .ledger with li.acting, .table, .timer, .label, .warn-box), hub/static/hub.css (.hud status bar; .match-body table area sized to the viewport, reading --table-bg/--table-art), your game's engine.js and rules.js (to understand the game; do NOT change them), and a finished identity for reference (games/hidden-code/public/ or games/overload/public/).

THE OWNER'S RULES, in short (CLAUDE.md has them in full): no scrolling during play at 1440×900 and 1280×800 (measure document.scrollingElement.scrollHeight <= innerHeight in every phase); every visual choice comes from the game's real pieces and rules and shows on screen, never as a label; show real pieces, not placeholders; everything properly formatted (alignment, no wrapped labels, no orphans, no clipping); desktop only for now (don't break phones).

BOUNDARIES: edit ONLY games/<id>/public/client.js, client.css, identity.css (only [data-game="<id>"] variables and the cover CSS; a test fails if it styles shared components), and tests under games/<id>/test/. Not engine.js, rules.js, lib/, hub/, server.js, the registry or other games: report shared problems in sharedIssues. No hex colours in client files (a test enforces it): theme variables, plus game variables defined in identity.css. No gradients unless the identity brief asks for one. No emoji. No git commands that change anything. Copy changes only on buttons, labels and status lines (short, formal, no exclamation marks).

WHAT TO DO: make the identity unmistakable on the real pieces (material, motif where it means something, display face on the title and big numbers only, house tint only inside the table area); implement the signature moment (short, instant under prefers-reduced-motion); the player list as a .ledger (acting row .acting); red only for what's at stake (at most two red elements outside game pieces); warnings in --warn with an icon; numbers in mono; lay the screen out as a fixed board that never scrolls; keep every test passing and the play screen free of instructional text.

HOW: npm test (all pass). Server: ONLY_GAMES=<id> PORT=<your port> node server.js > .scratch/<id>/server.log 2>&1 & (stop it at the end). Browser: tools/browser.mjs (launch, players, openRoom, measure) from scripts under .scratch/<id>/ (run from the repo root; import '../../tools/browser.mjs'; BASE=http://localhost:<port>). LOOK at your screenshots with the Read tool in every phase and fix what's unclear, cramped or misaligned.
`

const GALLERY = `
GALLERY (required): save PNG screenshots at 1440×900, viewport only, from one player's view unless another shows more, into .scratch/gallery/<id>/ (delete old PNGs there first): 01-waiting-room.png, then one per distinct phase and key state of a round (NN-<phase>.png), NN-rules-drawer.png (open mid-round), NN-results.png (end of a full Main Match; fast legal moves are fine), and NN-1280-<busiest phase>.png at 1280×800. Write .scratch/gallery/<id>/captions.json: [{ "file": "...", "caption": "One plain sentence: what the screen shows." }]. Build the page with: node tools/gallery.mjs`

const APPLY_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    summary: { type: 'string' },
    noScroll: { type: 'object', properties: { at1440x900: { type: 'boolean' }, at1280x800: { type: 'boolean' }, worstPhase: { type: 'string' } }, required: ['at1440x900', 'at1280x800'] },
    briefAdaptations: { type: 'array', items: { type: 'string' } },
    testsPassing: { type: 'boolean' },
    sharedIssues: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'summary', 'noScroll', 'testsPassing', 'sharedIssues'],
}
const REVIEW_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    findings: { type: 'array', items: { type: 'object', properties: { severity: { type: 'string', enum: ['major', 'minor'] }, description: { type: 'string' }, fixed: { type: 'boolean' } }, required: ['severity', 'description', 'fixed'] } },
    noScroll: { type: 'object', properties: { at1440x900: { type: 'boolean' }, at1280x800: { type: 'boolean' } }, required: ['at1440x900', 'at1280x800'] },
    redCountMax: { type: 'number' },
    testsPassing: { type: 'boolean' },
    gallery: { type: 'array', items: { type: 'string' } },
    sharedIssues: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'findings', 'noScroll', 'testsPassing', 'gallery', 'sharedIssues'],
}

return await pipeline(
  GAMES,
  (g) =>
    agent(`${COMMON}\n\nYOUR GAME: ${g.id}. Port ${g.port}.\n${g.brief}\n\nDo the work, verify every phase in the browser at both desktop sizes, keep the tests passing, then report.`, {
      label: `apply:${g.id}`,
      phase: 'Apply',
      schema: APPLY_SCHEMA,
    }),
  (applied, g) =>
    agent(
      `${COMMON}\n\nYOUR GAME: ${g.id}. Port ${g.port + 100}.\n${g.brief}\n\nYOUR ROLE: an independent reviewer. Another agent just applied the identity and layout and reported:\n${JSON.stringify(applied ?? {}, null, 2)}\n\nDon't trust the report. At 1440×900 and 1280×800 go through EVERY phase and state of a full Main Match (and once at the maximum player count): scrolling (measured), formatting, the owner's principle (real pieces, no labels, signature visible and sensible), theme rules (red budget, warnings, mono numbers, ledger, tests), no instructional text, no console errors, nothing hidden leaked. Fix every real problem in your allowed files, rerun the tests, then produce the gallery.\n${GALLERY}`,
      { label: `review:${g.id}`, phase: 'Review', schema: REVIEW_SCHEMA },
    ).then((review) => ({ id: g.id, applied, review })),
)
