// Twenty or One: the cards and the equations. Pure functions, no DOM and no Node APIs: the engine
// imports this file to validate and score equations (authoritative) and the play screen imports
// the same file for the live result and the Lock in state.
//
// Card ids are unique: number cards are value + suit letter ("7G", "10D", "0S"), the four
// multiply cards are "x1".."x4" and the four square-root cards "r1".."r4".
//
// An equation is { nums: [4 number card ids, in order], ops: [3 operator kinds, in order],
// sqrt: [number card ids that carry a square root] }. Operator kinds: '+', '-', '/', 'x'.

/** Suits from lowest to highest: Dirt < Bronze < Silver < Gold. */
export const SUITS = ['D', 'B', 'S', 'G'];
export const SUIT_NAME = { G: 'Gold', S: 'Silver', B: 'Bronze', D: 'Dirt' };
/** How each operator kind is written. */
export const OP_TEXT = { '+': '+', '-': '−', '/': '÷', x: '×' };
export const OP_NAME = { '+': 'plus', '-': 'minus', '/': 'divided by', x: 'times' };
export const BASE_OPS = ['+', '-', '/'];
export const TARGET = { high: 20, low: 1 };
export const EPS = 1e-9;

export function makeDeck() {
  const deck = [];
  for (let v = 0; v <= 10; v++) for (const s of SUITS) deck.push(`${v}${s}`);
  for (let i = 1; i <= 4; i++) deck.push(`x${i}`, `r${i}`);
  return deck;
}

export const isNumber = (id) => typeof id === 'string' && /^(?:[0-9]|10)[GSBD]$/.test(id);
export const isTimes = (id) => typeof id === 'string' && /^x[1-4]$/.test(id);
export const isRoot = (id) => typeof id === 'string' && /^r[1-4]$/.test(id);
export const cardValue = (id) => parseInt(id, 10);
export const cardSuit = (id) => id.slice(-1);
/** Total order on number cards: value first, then suit (Gold highest). */
export const cardRank = (id) => cardValue(id) * 4 + SUITS.indexOf(cardSuit(id));
export const cardLabel = (id) =>
  isNumber(id) ? `${cardValue(id)} ${SUIT_NAME[cardSuit(id)]}` : isTimes(id) ? 'Multiply' : isRoot(id) ? 'Square root' : '?';

export const highestCard = (nums) => nums.reduce((a, b) => (cardRank(b) > cardRank(a) ? b : a));
export const lowestCard = (nums) => nums.reduce((a, b) => (cardRank(b) < cardRank(a) ? b : a));

// ---- exact numbers -------------------------------------------------------------------------------
// A value is { exact: true, n, d } (a BigInt fraction in lowest terms, d > 0) or
// { exact: false, f } (a float, once a square root is irrational).

const babs = (a) => (a < 0n ? -a : a);
function gcd(a, b) {
  a = babs(a);
  b = babs(b);
  while (b) [a, b] = [b, a % b];
  return a;
}
export function frac(n, d = 1n) {
  n = BigInt(n);
  d = BigInt(d);
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d) || 1n;
  return { exact: true, n: n / g, d: d / g };
}
const flt = (f) => ({ exact: false, f });
export const toFloat = (v) => (v.exact ? Number(v.n) / Number(v.d) : v.f);

function add(a, b) {
  return a.exact && b.exact ? frac(a.n * b.d + b.n * a.d, a.d * b.d) : flt(toFloat(a) + toFloat(b));
}
function sub(a, b) {
  return a.exact && b.exact ? frac(a.n * b.d - b.n * a.d, a.d * b.d) : flt(toFloat(a) - toFloat(b));
}
function mul(a, b) {
  return a.exact && b.exact ? frac(a.n * b.n, a.d * b.d) : flt(toFloat(a) * toFloat(b));
}
function div(a, b) {
  return a.exact && b.exact ? frac(a.n * b.d, a.d * b.n) : flt(toFloat(a) / toFloat(b));
}
const isZero = (v) => (v.exact ? v.n === 0n : Math.abs(v.f) < EPS);
const absV = (v) => (v.exact ? frac(babs(v.n), v.d) : flt(Math.abs(v.f)));

/** The value of one number card, with or without a square root on it. */
export function termValue(id, rooted) {
  const v = cardValue(id);
  if (!rooted) return frac(v);
  const r = Math.round(Math.sqrt(v));
  return r * r === v ? frac(r) : flt(Math.sqrt(v));
}

/**
 * Evaluate N op N op N op N with × and ÷ first (left to right), then + and − (left to right).
 * `terms` are values, `ops` operator kinds. Returns { value } or { error: 'div0' }.
 */
export function evaluate(terms, ops) {
  const parts = [terms[0]];
  const signs = ['+'];
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const v = terms[i + 1];
    const last = parts.length - 1;
    if (op === 'x') parts[last] = mul(parts[last], v);
    else if (op === '/') {
      if (isZero(v)) return { error: 'div0' };
      parts[last] = div(parts[last], v);
    } else {
      parts.push(v);
      signs.push(op);
    }
  }
  let acc = parts[0];
  for (let j = 1; j < parts.length; j++) acc = signs[j] === '+' ? add(acc, parts[j]) : sub(acc, parts[j]);
  return { value: acc };
}

/** |value - target| as a value. */
export const distance = (v, target) => absV(sub(v, frac(target)));

/** Compare two distances: < 0 if a is smaller. Exact when both are exact, else within 1e-9. */
export function compareDist(a, b) {
  if (a.exact && b.exact) {
    const l = a.n * b.d;
    const r = b.n * a.d;
    return l < r ? -1 : l > r ? 1 : 0;
  }
  const d = toFloat(a) - toFloat(b);
  return Math.abs(d) < EPS ? 0 : d < 0 ? -1 : 1;
}

// ---- formatting ----------------------------------------------------------------------------------

const MINUS = '−';
function decimal(x, places = 3) {
  if (Math.abs(x) < 5e-10) x = 0;
  let s = x.toFixed(places).replace(/\.?0+$/, '');
  if (s === '-0') s = '0';
  return s.replace('-', MINUS);
}
/** Decimal places of an exact fraction if it terminates within `max` places, else null. */
function terminating(v, max = 3) {
  let d = v.d;
  let twos = 0;
  let fives = 0;
  while (d % 2n === 0n) {
    d /= 2n;
    twos++;
  }
  while (d % 5n === 0n) {
    d /= 5n;
    fives++;
  }
  const places = Math.max(twos, fives);
  return d === 1n && places <= max ? places : null;
}
/**
 * How a value reads: { text, approx }. Whole numbers and short decimals as they are ("20",
 * "9.375"); other fractions exactly with an approximation ("61/3", approx "20.333"); irrational
 * results approximately ("≈19.873").
 */
export function formatValue(v) {
  if (v.exact) {
    if (v.d === 1n) return { text: String(v.n).replace('-', MINUS), approx: null };
    const x = Number(v.n) / Number(v.d);
    if (terminating(v) !== null) return { text: decimal(x), approx: null };
    return { text: `${String(v.n).replace('-', MINUS)}/${v.d}`, approx: decimal(x) };
  }
  return { text: `≈${decimal(v.f)}`, approx: null };
}
/** A distance as a short number: "0", "0.5", "≈0.333" (rounded to 3 places when it must be). */
export function formatDist(v) {
  if (v.exact) {
    const x = Number(v.n) / Number(v.d);
    return v.d === 1n || terminating(v) !== null ? decimal(x) : `≈${decimal(x)}`;
  }
  const s = decimal(v.f);
  return Math.abs(Number(s.replace(MINUS, '-')) - v.f) > EPS ? `≈${s}` : s;
}
/** Plain-text equation, e.g. "√9 × 6 + 4 ÷ 2". */
export function equationText(eq) {
  const root = new Set(eq.sqrt || []);
  let s = '';
  eq.nums.forEach((id, i) => {
    s += `${root.has(id) ? '√' : ''}${cardValue(id)}`;
    if (i < eq.ops.length) s += ` ${OP_TEXT[eq.ops[i]]} `;
  });
  return s;
}

// ---- hands and equations ---------------------------------------------------------------------------

const sameMultiset = (a, b) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');

/**
 * The default arrangement for a hand: numbers in the order they were dealt, operators in the
 * order held, square roots on the first numbers.
 * hand: { numbers: [4 ids], ops: [3 kinds], roots: count }
 */
export function defaultEquation(hand) {
  return { nums: [...hand.numbers], ops: [...hand.ops], sqrt: hand.numbers.slice(0, hand.roots) };
}

/**
 * Check an equation against a hand.
 *   { ok: false, malformed: true, error }  not this hand's cards (refused outright)
 *   { ok: false, error, reason }           a legal draft that can't be locked in yet
 *                                          (reason: 'roots' | 'div0')
 *   { ok: true, value }                    valid, with its exact or float value
 */
export function checkEquation(hand, eq) {
  const bad = (error) => ({ ok: false, malformed: true, error });
  if (!eq || typeof eq !== 'object') return bad('Your equation is missing.');
  const { nums, ops, sqrt } = eq;
  if (!Array.isArray(nums) || nums.length !== 4 || !nums.every(isNumber)) return bad('Use your 4 number cards.');
  if (!sameMultiset(nums, hand.numbers)) return bad('Use your own 4 number cards, once each.');
  if (!Array.isArray(ops) || ops.length !== 3 || !ops.every((o) => o in OP_TEXT)) return bad('Use your 3 operators.');
  if (!sameMultiset(ops, hand.ops)) return bad('Use your own 3 operators, once each.');
  if (!Array.isArray(sqrt) || sqrt.length > hand.roots || new Set(sqrt).size !== sqrt.length || !sqrt.every((id) => nums.includes(id))) {
    return bad('Each √ goes on a different one of your numbers.');
  }
  if (sqrt.length < hand.roots) {
    const left = hand.roots - sqrt.length;
    return { ok: false, reason: 'roots', error: `Attach ${left} more √.` };
  }
  const root = new Set(sqrt);
  const res = evaluate(
    nums.map((id) => termValue(id, root.has(id))),
    ops,
  );
  if (res.error) return { ok: false, reason: 'div0', error: 'Your equation divides by 0.' };
  return { ok: true, value: res.value };
}

/** Plain copy of an equation, keeping only the known fields. */
export const cleanEquation = (eq) => ({ nums: [...eq.nums], ops: [...eq.ops], sqrt: [...eq.sqrt] });

/** "high" | "low" | "swing", or null. */
export const DECLS = ['high', 'low', 'swing'];
export const DECL_TEXT = { high: 'High', low: 'Low', swing: 'Swing' };

/**
 * The equations a declaration needs, each with its target: High uses `a` (aimed at 20), Low uses
 * `a` (aimed at 1), Swing uses `a` for 20 and `b` for 1.
 */
export function equationsFor(decl, a, b) {
  if (decl === 'high') return [{ side: 'high', eq: a }];
  if (decl === 'low') return [{ side: 'low', eq: a }];
  if (decl === 'swing') return [
    { side: 'high', eq: a },
    { side: 'low', eq: b },
  ];
  return [];
}
