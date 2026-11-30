export const meta = {
  name: 'polish',
  description: 'Desktop polish of the site pages and every game screen in parallel, then a read-only critic that compares every screenshot side by side for consistency',
  whenToUse: 'A final quality pass before showing or shipping: formatting, alignment, consistency across games, scrolling, red budget; also refreshes the screenshot gallery. Optional args.games: [ids] (default: every game) and args.site: false to skip the site pages.',
  phases: [
    { title: 'Polish', detail: 'site pages + one agent per game; fix formatting and consistency; recapture the gallery' },
    { title: 'Critique', detail: 'one read-only agent compares every screenshot and lists inconsistencies' },
  ],
}

const GAME_IDS = args?.games || ['overload', 'hidden-code', 'twenty-or-one', 'called-shot', 'hold-out', 'lowest-alone']
const WITH_SITE = args?.site !== false

const COMMON = `
You are doing a POLISH pass on Parlor, the party-game site in your current working directory. Everything is built; this pass is about quality only. Other agents work in parallel in this checkout, each on its own files: keep strictly to your boundaries.

READ FIRST: CLAUDE.md (the owner's standing rules; they override everything here), docs/briefs/visual.md, games/README.md, hub/static/theme.css, ui.css, hub.css.

THE BAR: desktop only (1440×900 and 1280×800; don't break phones). During play nothing scrolls (measure scrollHeight <= innerHeight); site pages keep the main content and action above the fold. Properly formatted: aligned columns and baselines, consistent spacing, no wrapped button labels, no orphan words, no clipped or overlapping text, numbers in mono and right-aligned in tables, labels in the shared small-caps style. Visual choices make sense for the game and show real pieces; no concept labels. Theme variables only (no hex outside theme.css and identity.css), red only for what's at stake (aim for two red elements at most outside game pieces), warnings in --warn with an icon. No instructional text on play screens. Copy: short, formal, present tense; change wording only on buttons, labels and status lines, never rules text. Don't change game logic or rules text. Don't add features.

TOOLS: npm test (all must pass). Server: ONLY_GAMES=<ids, or omit> PORT=<your port> node server.js > .scratch/polish/<you>-server.log 2>&1 & (stop it at the end). Browser: tools/browser.mjs (launch, players, openRoom, measure) from scripts under .scratch/polish/<you>/ (run from the repo root; import '../../../tools/browser.mjs'; BASE=http://localhost:<port>). LOOK at every screenshot with the Read tool; fix, recapture, look again. No git commands that change anything. No new dependencies.
`

const GALLERY = (dir) => `
GALLERY: when done, recapture into .scratch/gallery/${dir}/ (delete old PNGs first; NN-name.png, viewport only, 1440×900 unless noted) with .scratch/gallery/${dir}/captions.json: [{ "file": "...", "caption": "One plain sentence." }]. The owner reviews through these screenshots, so make every state clear.`

const UNITS = []
if (WITH_SITE) {
  UNITS.push({
    id: 'site',
    port: 3401,
    brief: `YOUR AREA: the site pages and shared room screens. You own hub/static/* and the cover CSS blocks inside games/*/public/identity.css (only the cover rules). Don't touch games/*/public/client.*, engines or rules.js. Check: home (front desk with name + code entry in every state, plaques and covers, open rooms with and without rooms), every intro (with and without a saved name, Join game open, credit lines), every rules page and tab (tables, numbered steps, examples, deep links), the 404, the room messages (gone, opened elsewhere, in use), the name popover, the waiting room (host/guest, 1/3/8/12 players, ready, settings, join form, full), the in-match status bar across games, the rules drawer, results (ties, many players, long names). If a shared component looks wrong in a game's screenshots under .scratch/gallery/<game>/, fix it in the shared CSS without breaking the games.${GALLERY('site')} Site gallery: home, home with a code found, each intro, two or three rules tabs, waiting room host and guest, results, 404, room gone, plus 1280×800 home and waiting room.`,
  })
}
GAME_IDS.forEach((id, i) =>
  UNITS.push({
    id,
    port: 3402 + i,
    brief: `YOUR AREA: the play screen of ${id}. You own ONLY games/${id}/public/client.js, client.css, identity.css (variables only; cover rules belong to the site agent) and tests under games/${id}/test/. Play full Main Matches with 3–4 players (and the maximum once) at both sizes, with the rules drawer open in at least two phases; check every phase for scrolling, formatting, spacing that matches the other games (compare .scratch/gallery/*/), red budget, identity, the signature moment, the final board and results. Fix what you find.${GALLERY(id)}`,
  }),
)

const POLISH_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    fixed: { type: 'array', items: { type: 'string' } },
    leftAlone: { type: 'array', items: { type: 'string' } },
    noScroll: { type: 'boolean' },
    testsPassing: { type: 'boolean' },
    sharedIssues: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'fixed', 'leftAlone', 'testsPassing', 'sharedIssues'],
}

phase('Polish')
const polished = await parallel(
  UNITS.map((u) => () =>
    agent(`${COMMON}\n\n${u.brief}\n\nYour id: ${u.id}. Your port: ${u.port}. Report when your area is right and the gallery is captured.`, {
      label: `polish:${u.id}`,
      phase: 'Polish',
      schema: POLISH_SCHEMA,
    }),
  ),
)

phase('Critique')
const critique = await agent(
  `${COMMON}\n\nYOUR ROLE: the consistency critic. Do NOT edit any files. Look at EVERY screenshot in .scratch/gallery/ side by side with the Read tool and list everything inconsistent across the site or still badly formatted: label styles, paddings, panel styles, ledgers, button sizes, misaligned numbers, wrapped labels, clipped text, too much red, anything unfinished or that makes no sense for how the game plays. For each: file, what's wrong, where the fix belongs (shared CSS or which game). Start your own server (port 3499, all games) to confirm anything unclear.\n\nThe polish agents reported:\n${JSON.stringify(polished, null, 1).slice(0, 20000)}`,
  {
    label: 'critique',
    phase: 'Critique',
    schema: {
      type: 'object',
      properties: {
        issues: {
          type: 'array',
          items: {
            type: 'object',
            properties: { severity: { type: 'string', enum: ['major', 'minor'] }, where: { type: 'string' }, problem: { type: 'string' }, fixBelongsIn: { type: 'string' } },
            required: ['severity', 'where', 'problem', 'fixBelongsIn'],
          },
        },
        overall: { type: 'string' },
      },
      required: ['issues', 'overall'],
    },
  },
)
return { polished, critique }
