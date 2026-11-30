// Called Shot hands: one pure module for the engine (the showdown) and the play screen (your
// hand's label, the call picker). No DOM, no imports.
//
// The deck is the numbers 1 to 10, four of each, with no suits. A hand is the best 5 of a
// player's 6 cards (2 hole + 4 board). It has a type and a "name number":
//   quads       four of a kind   the quad value
//   full-house  full house       the triple value
//   straight    straight         its highest card (5 in a row, 1 is low, no wrap-around)
//   trips       three of a kind  the triple value
//   two-pair    two pair         the higher pair
//   pair        pair             the pair value
//   high        high card        the highest card
// Among several 5-card hands of the best type, the one with the highest name number counts.
// No kickers: two hands of the same type and name number are equal here.

/** Hand types, lowest first. */
export const TYPES = ['high', 'pair', 'two-pair', 'trips', 'straight', 'full-house', 'quads'];
export const RANK = Object.freeze(Object.fromEntries(TYPES.map((t, i) => [t, i])));

/** As they read in a call: "8 straight", "3 full house", "10 pair". */
export const TYPE_WORDS = Object.freeze({
  quads: 'four of a kind',
  'full-house': 'full house',
  straight: 'straight',
  trips: 'three of a kind',
  'two-pair': 'two pair',
  pair: 'pair',
  high: 'high card',
});
/** As a heading or a button: "Four of a kind". */
export const TYPE_TITLES = Object.freeze(
  Object.fromEntries(TYPES.map((t) => [t, TYPE_WORDS[t][0].toUpperCase() + TYPE_WORDS[t].slice(1)])),
);

export const VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const COPIES = 4;

/** "8 straight" */
export const handLabel = (h) => (h ? `${h.number} ${TYPE_WORDS[h.type]}` : '');

/**
 * Evaluate up to 5 cards as they are (no choosing). With fewer than 5 cards only the types those
 * cards can make are possible (used for the live "your hand so far" label).
 * @param {number[]} cards
 * @returns {{ type: string, number: number }}
 */
export function evaluate(cards) {
  const counts = new Map();
  for (const c of cards) counts.set(c, (counts.get(c) || 0) + 1);
  const byCount = (n) =>
    [...counts]
      .filter(([, k]) => k === n)
      .map(([v]) => v)
      .sort((a, b) => b - a);
  const quads = byCount(4);
  const trips = byCount(3);
  const pairs = byCount(2);
  const top = Math.max(...cards);
  if (quads.length) return { type: 'quads', number: quads[0] };
  if (trips.length && pairs.length) return { type: 'full-house', number: trips[0] };
  if (cards.length === 5 && counts.size === 5 && top - Math.min(...cards) === 4) return { type: 'straight', number: top };
  if (trips.length) return { type: 'trips', number: trips[0] };
  if (pairs.length >= 2) return { type: 'two-pair', number: pairs[0] };
  if (pairs.length) return { type: 'pair', number: pairs[0] };
  return { type: 'high', number: top };
}

/** Positive when a ranks above b (type first, then name number). */
export const compareHands = (a, b) => RANK[a.type] - RANK[b.type] || a.number - b.number;

/**
 * The hand a player holds: the best type over every 5-card choice from their cards, and among
 * those the highest name number. With 5 or fewer cards, the cards as they are.
 * @param {number[]} cards 1 to 6 cards
 */
export function bestHand(cards) {
  if (cards.length <= 5) return evaluate(cards);
  let best = null;
  const n = cards.length;
  // Every 5-card choice: leave out (n - 5) cards. With 6 cards that is 6 choices.
  const choose = (start, picked) => {
    if (picked.length === 5) {
      const h = evaluate(picked);
      if (!best || compareHands(h, best) > 0) best = h;
      return;
    }
    for (let i = start; i <= n - (5 - picked.length); i++) choose(i + 1, [...picked, cards[i]]);
  };
  choose(0, []);
  return best;
}

/**
 * Every type + name number a player can hold with 6 cards from this deck (worked out by trying
 * every possible 6 cards). These, and only these, can be called. type -> ascending numbers.
 */
export const CALLABLE = (() => {
  const found = new Map(TYPES.map((t) => [t, new Set()]));
  const walk = (v, left, hand) => {
    if (left === 0) {
      const h = bestHand(hand);
      found.get(h.type).add(h.number);
      return;
    }
    if (v > 10) return;
    for (let k = Math.min(COPIES, left); k >= 0; k--) walk(v + 1, left - k, k ? [...hand, ...Array(k).fill(v)] : hand);
  };
  walk(1, 6, []);
  return Object.freeze(Object.fromEntries(TYPES.map((t) => [t, Object.freeze([...found.get(t)].sort((a, b) => a - b))])));
})();

/** Can `type` + `number` be called at all? (Validates untrusted input too.) */
export const isCallable = (type, number) =>
  typeof type === 'string' && Object.hasOwn(CALLABLE, type) && Number.isInteger(number) && CALLABLE[type].includes(number);

/** Does this call hit this hand? */
export const hits = (call, hand) => !!call && !call.pass && !!hand && call.type === hand.type && call.number === hand.number;
