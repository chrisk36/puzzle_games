// The games registry: the one file that drives the hub's navigation, its game cards, and which
// game servers get mounted. Pure data, no imports: the server imports it, and the browser
// loads the same file from /static/registry.js.
//
// Add a game:   make games/<id>/ with a server.js that exports attach(server, basePath),
//               then add one entry to GAMES below. See README.md, "Add a new game".
// Add a season: add one entry to the section's `subsections` list.

export const SITE = {
  title: 'The Back Room',
  tagline: 'Games of trust, nerve and arithmetic. The house keeps the lights on. Mostly.',
  welcome: 'Pull up a chair. Pick a game. Nobody here is on your side, but they will learn your name.',
};

/** Full credit, shown on the Devil's Plan pages, in each of its games, and in the site footer. */
export const DEVILS_PLAN_CREDIT =
  "Heavy 13 and Secret Code are fan-made recreations of games from The Devil's Plan Season 3, " +
  'a Netflix original series produced by TEO. This is an unofficial, non-commercial fan project ' +
  'and is not affiliated with or endorsed by Netflix or TEO.';

export const DEVILS_PLAN_URL = 'https://www.netflix.com/title/81653386';

/**
 * Top-level tabs, in order. Each section's `subsections` become subtabs (in order).
 * A section with no subsections lists its games directly.
 */
export const SECTIONS = [
  {
    id: 'devils-plan',
    title: "The Devil's Plan",
    path: '/devils-plan',
    blurb: "Fan-made recreations of games from the show. The rules are faithful. The lighting is our fault.",
    credit: true,
    subsections: [
      // Season 1 and Season 2 go here later, e.g.
      // { id: 'season-1', title: 'Season 1', path: '/devils-plan/season-1', blurb: '…' },
      {
        id: 'season-3',
        title: 'Season 3',
        path: '/devils-plan/season-3',
        blurb: 'Two games from the third season. One is about weight. The other is about who blinks first.',
      },
    ],
  },
  {
    id: 'christians-games',
    title: "Christian's Games",
    path: '/christians-games',
    blurb: 'Original games, built in the back room.',
    empty: 'Nothing here yet… for now.',
    subsections: [],
  },
];

/**
 * Every game. `path` must be `<section path>[/<subsection id>]/<id>`.
 * status: 'live' (mounted and playable) or 'coming-soon' (card only, nothing mounted).
 * entry: the game's server module, relative to this file. It must export attach(server, basePath).
 * aliases: old paths that redirect here (for links shared before the hub existed).
 */
export const GAMES = [
  {
    id: 'heavy-13',
    title: 'Heavy 13',
    section: 'devils-plan',
    subsection: 'season-3',
    path: '/devils-plan/season-3/heavy-13',
    description: 'Three scales. Thirteen breaks them. Drop your weight, or make someone else do it.',
    players: '2–12 players',
    status: 'live',
    entry: './heavy-13/server.js',
    aliases: ['/heavy-13', '/heavy13'],
  },
  {
    id: 'secret-code',
    title: 'Secret Code',
    section: 'devils-plan',
    subsection: 'season-3',
    path: '/devils-plan/season-3/secret-code',
    description: 'Twenty-six cards, a handful of rules, exactly one answer. One guess each. Race.',
    players: '1–8 players',
    status: 'live',
    entry: './secret-code/server.js',
    aliases: ['/secret-code', '/secretcode'],
  },
];
