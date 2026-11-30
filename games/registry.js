// The games registry: the one file that drives the hub's navigation, its game cards, and which
// game servers get mounted. Pure data, no imports: the server imports it, and the browser
// loads the same file from /static/registry.js.
//
// Add a game:   make games/<id>/ with a server.js that exports attach(server, basePath),
//               then add one entry to GAMES below. See README.md, "Add a new game".
// Add a season: add one entry to the section's `subsections` list.

export const SITE = {
  title: 'Puzzle Games',
  welcome: 'Multiplayer games to play with friends in the browser.',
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
    blurb: 'Fan-made versions of games from the show.',
    credit: true,
    subsections: [
      // Season 1 and Season 2 go here later, e.g.
      // { id: 'season-1', title: 'Season 1', path: '/devils-plan/season-1', blurb: '…' },
      {
        id: 'season-3',
        title: 'Season 3',
        path: '/devils-plan/season-3',
        blurb: 'Games from the third season.',
      },
    ],
  },
  {
    id: 'christians-games',
    title: "Christian's Games",
    path: '/christians-games',
    blurb: 'Original games.',
    empty: 'Nothing here yet.',
    subsections: [],
  },
];

/**
 * Every game. `path` must be `<section path>[/<subsection id>]/<id>`.
 * status: 'live' (mounted and playable) or 'coming-soon' (card only, nothing mounted).
 * entry: the game's server module, relative to this file. It must export attach(server, basePath).
 * aliases: old paths that redirect here (for links shared before the hub existed).
 * accent: optional, the game's own color for its card on the hub.
 */
export const GAMES = [
  {
    id: 'heavy-13',
    title: 'Heavy 13',
    section: 'devils-plan',
    subsection: 'season-3',
    path: '/devils-plan/season-3/heavy-13',
    description: 'Add weights to three scales. Whoever pushes a scale to 13 loses points.',
    players: '2–12 players',
    accent: '#ff3d63', // the game's own color, used on its hub card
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
    description: 'Find the 4 cards that match every rule. First correct guess wins.',
    players: '1–8 players',
    accent: '#46d3c4',
    status: 'live',
    entry: './secret-code/server.js',
    aliases: ['/secret-code', '/secretcode'],
  },
];
