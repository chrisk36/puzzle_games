// The games registry: the one list that drives the home page, each game's intro page, the room
// system's player limits, and which engines the server loads. Pure data, no imports: the server
// imports it, and the browser loads the same file from /static/registry.js.
//
// Add a game: see README.md, "Add a game". In short: games/<id>/engine.js (server rules),
// games/<id>/rules.js (all rule text), games/<id>/public/client.js + client.css (play screen),
// then one entry below.

/** Where the credited show can be watched. */
export const SHOW_URL = 'https://www.netflix.com/title/81653386';

export const SITE = {
  name: 'Parlor',
  tagline: 'Party games for friends. Everyone plays for themselves.',
  footer: 'Unofficial fan project. Not affiliated with Netflix.',
};

/** Rulebook tabs, in the fixed order every game uses. Game-specific tabs go after round-flow. */
export const TAB_ORDER = [
  { id: 'overview', label: 'Overview' },
  { id: 'setup', label: 'Setup' },
  { id: 'turn-order', label: 'Turn order' },
  { id: 'round-flow', label: 'Round flow' },
  { id: 'actions', label: 'Actions' },
  { id: 'scoring', label: 'Scoring' },
  { id: 'edge-cases', label: 'Tie-breaks & edge cases' },
  { id: 'end', label: 'End of game' },
];

/** Card tags for the kind of game. */
export const TYPES = {
  betting: 'Betting',
  bidding: 'Bidding',
  deduction: 'Deduction',
  strategy: 'Strategy',
};

/**
 * Every game, in the order the home page lists them.
 *   id           URL slug: the intro is /games/<id>, the rulebook /games/<id>/rules
 *   room         the game's room in the building (its identity; see games/<id>/public/identity.css)
 *   season       show season shown as a tag, or null
 *   credit       for fan versions of a show's games: the credit line on the intro page
 *   minPlayers / maxPlayers   enforced by the room system (Start, joining)
 *   lateJoin     people can join a Main Match that has started (between rounds)
 *   endable      the host ends the Main Match (for games with no natural end)
 *   settings     host-set options in the waiting room: { id, label, min, max, default }
 *   aliases      old paths that redirect to the intro page
 */
export const GAMES = [
  {
    id: 'heavy-13',
    room: 'The Assay Office',
    title: 'Heavy 13',
    season: 3,
    credit: "A fan version of a game from The Devil's Plan, Season 3.",
    description: 'Add weights to three scales. Whoever pushes a scale to 13 loses points.',
    minPlayers: 2,
    maxPlayers: 12,
    type: 'strategy',
    length: '30–45 min',
    settings: [],
    aliases: ['/heavy-13', '/heavy13', '/devils-plan/season-3/heavy-13'],
  },
  {
    id: 'secret-code',
    room: 'The Cipher Room',
    title: 'Secret Code',
    season: 3,
    credit: "A fan version of a game from The Devil's Plan, Season 3.",
    description: 'Find the 4 cards that match every rule. First correct guess wins.',
    minPlayers: 1,
    maxPlayers: 8,
    type: 'deduction',
    length: '5 min a round',
    lateJoin: true,
    endable: true,
    settings: [],
    aliases: ['/secret-code', '/secretcode', '/devils-plan/season-3/secret-code'],
  },
  {
    id: 'twenty-or-one',
    room: 'The Slate',
    title: 'Twenty or One',
    season: null,
    description: 'Bet on your cards, then build an equation closest to 20 or to 1.',
    minPlayers: 2,
    maxPlayers: 8,
    type: 'betting',
    length: '30–45 min',
    settings: [{ id: 'handLimit', label: 'Hand limit', min: 1, max: 50, default: 15 }],
    aliases: [],
  },
  {
    id: 'called-shot',
    room: 'The Range',
    title: 'Called Shot',
    season: null,
    description: 'Bet on your best hand, and call out hands to knock them down.',
    minPlayers: 2,
    maxPlayers: 8,
    type: 'betting',
    length: '30–60 min',
    settings: [],
    aliases: [],
  },
  {
    id: 'hold-out',
    room: 'The Vault Clock',
    title: 'Hold Out',
    season: null,
    description: 'Hold the button longer than everyone else. Your time bank is hidden, even from you.',
    minPlayers: 3,
    maxPlayers: 8,
    type: 'bidding',
    length: '20–30 min',
    settings: [],
    aliases: [],
  },
  {
    id: 'lowest-alone',
    room: 'The Two Slips',
    title: 'Lowest Alone',
    season: null,
    description: 'Play the lowest number nobody else plays.',
    minPlayers: 3,
    maxPlayers: 8,
    type: 'bidding',
    length: '15–25 min',
    settings: [],
    aliases: [],
  },
];

export const gameById = (id) => GAMES.find((g) => g.id === id) || null;
export const playersLabel = (g) =>
  g.minPlayers === g.maxPlayers ? `${g.minPlayers} players` : `${g.minPlayers}–${g.maxPlayers} players`;
