// Called Shot: an independent pass over the spec, rule by rule, plus a hidden-information scan,
// timer and presence checks, and a seeded fuzzer over act(). Written apart from engine.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createMatch,
  targetFor,
  ACTION_MS,
  CALL_MS,
  SPLIT_MS,
  SHOWDOWN_MS,
  FOLDED_MS,
  START_CHIPS,
} from '../engine.js';
import { bestHand, CALLABLE, TYPES, isCallable } from '../public/hands.js';
import rules from '../rules.js';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32 } from '../../../lib/random.js';

const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

// Safety tests pass `target: 75`: their stacks are written against it, and what they prove (the
// surplus, the order of safe players, busts) does not depend on the target's value.
function setup({ n = 3, seed = 7, rig = null, chips = null, target = null } = {}) {
  const clock = new FakeClock();
  const ids = IDS.slice(0, n);
  const seats = ids.map((id) => ({ id, name: `P-${id}` }));
  let changes = 0;
  const m = createMatch({ seats, settings: {}, clock, rng: mulberry32(seed), onChange: () => changes++, rig, chips, target });
  return { m, clock, ids, changes: () => changes };
}
const V = (m) => m.view(null);
const phase = (m) => V(m).hud.phase;
const actor = (m) => V(m).hud.actor;
const P = (m, id) => V(m).players.find((p) => p.id === id);
const chips = (m, id) => P(m, id).chips;
const ok = (m, id, a) => {
  const r = m.act(id, a);
  assert.equal(r.ok, true, `${id} ${JSON.stringify(a)} refused: ${r.error}`);
};
const bad = (m, id, a, re) => {
  const r = m.act(id, a);
  assert.equal(r.ok, false, `${id} ${JSON.stringify(a)} should be refused`);
  assert.equal(typeof r.error, 'string');
  assert.ok(r.error.length > 0 && r.error.length < 90, `short error: ${r.error}`);
  if (re) assert.match(r.error, re);
};
const checkDown = (m) => {
  while (phase(m).startsWith('betting')) {
    const id = actor(m);
    ok(m, id, m.view(id).you.options.check ? { type: 'check' } : { type: 'match' });
  }
};
/** Everyone checks (or matches) until the current betting round ends. */
const checkRound = (m) => {
  const p = phase(m);
  assert.ok(p.startsWith('betting'), `in a betting round, not ${p}`);
  while (phase(m) === p) {
    const id = actor(m);
    ok(m, id, m.view(id).you.options.check ? { type: 'check' } : { type: 'match' });
  }
};
const passAll = (m) => {
  while (phase(m) === 'calls') ok(m, actor(m), { type: 'pass' });
};
const only1 = (x) => (no) => (no === 1 ? x : null);
const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// ---- an independent reference evaluator -------------------------------------------------------

const ORDER = ['high', 'pair', 'two-pair', 'trips', 'straight', 'full-house', 'quads'];
function ref5(five) {
  const s = [...five].sort((x, y) => x - y);
  const cnt = new Map();
  for (const c of s) cnt.set(c, (cnt.get(c) || 0) + 1);
  const g = [...cnt].sort((x, y) => y[1] - x[1] || y[0] - x[0]);
  const shape = g.map((x) => x[1]).join('');
  if (shape === '41') return { type: 'quads', number: g[0][0] };
  if (shape === '32') return { type: 'full-house', number: g[0][0] };
  if (shape === '11111' && s[4] - s[0] === 4) return { type: 'straight', number: s[4] };
  if (shape === '311') return { type: 'trips', number: g[0][0] };
  if (shape === '221') return { type: 'two-pair', number: g[0][0] };
  if (shape === '2111') return { type: 'pair', number: g[0][0] };
  return { type: 'high', number: s[4] };
}
const refCmp = (a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || a.number - b.number;
function ref6(six) {
  let best = null;
  for (let skip = 0; skip < 6; skip++) {
    const h = ref5(six.filter((_, i) => i !== skip));
    if (!best || refCmp(h, best) > 0) best = h;
  }
  return best;
}
function allSixes() {
  const out = [];
  const walk = (v, left, acc) => {
    if (!left) return out.push(acc);
    if (v > 10) return;
    for (let k = 0; k <= Math.min(4, left); k++) walk(v + 1, left - k, [...acc, ...Array(k).fill(v)]);
  };
  walk(1, 6, []);
  return out;
}

// ---- HANDS --------------------------------------------------------------------------------------

test('hands: best 5 of 6 matches a reference evaluator on every possible 6 cards', () => {
  const sixes = allSixes();
  assert.ok(sixes.length > 4000);
  for (const six of sixes) {
    // Order of the cards must not matter.
    const shuffled = [...six].reverse();
    assert.deepEqual(bestHand(shuffled), ref6(six), `cards ${six.join(' ')}`);
  }
});

test('hands: spec examples, no wrap-around, highest name number among same-type options', () => {
  assert.deepEqual(bestHand([10, 1, 2, 3, 4, 7]), { type: 'high', number: 10 }, '10-1-2-3-4 is not a straight');
  assert.deepEqual(bestHand([1, 2, 3, 4, 5, 9]), { type: 'straight', number: 5 }, '1 is low');
  assert.deepEqual(bestHand([2, 3, 4, 5, 6, 7]), { type: 'straight', number: 7 });
  assert.deepEqual(bestHand([6, 7, 8, 9, 10, 1]), { type: 'straight', number: 10 });
  assert.deepEqual(bestHand([3, 3, 7, 7, 9, 9]), { type: 'two-pair', number: 9 });
  assert.deepEqual(bestHand([7, 7, 7, 9, 9, 9]), { type: 'full-house', number: 9 });
  assert.deepEqual(bestHand([5, 5, 5, 5, 9, 9]), { type: 'quads', number: 5 });
  assert.deepEqual(bestHand([4, 4, 4, 1, 2, 9]), { type: 'trips', number: 4 });
  assert.deepEqual(bestHand([10, 10, 1, 3, 5, 7]), { type: 'pair', number: 10 });
  assert.deepEqual(bestHand([9, 7, 5, 3, 2, 1]), { type: 'high', number: 9 });
  // A straight beats three of a kind even when the trips are higher.
  assert.deepEqual(bestHand([4, 5, 6, 7, 8, 8]), { type: 'straight', number: 8 });
  assert.deepEqual(bestHand([6, 6, 6, 7, 8, 9]), { type: 'trips', number: 6 }, 'no 5 in a row');
});

test('hands: callable combinations are exactly what 6 cards can make (high card from 7)', () => {
  const found = Object.fromEntries(ORDER.map((t) => [t, new Set()]));
  for (const six of allSixes()) {
    const h = ref6(six);
    found[h.type].add(h.number);
  }
  for (const t of ORDER) assert.deepEqual([...CALLABLE[t]], [...found[t]].sort((a, b) => a - b), t);
  assert.deepEqual([...CALLABLE.high], [7, 8, 9, 10], 'owner fix: high card starts at 7');
  assert.deepEqual([...CALLABLE.straight], [5, 6, 7, 8, 9, 10]);
  assert.deepEqual([...CALLABLE['two-pair']], [2, 3, 4, 5, 6, 7, 8, 9, 10]);
  for (const t of ['pair', 'trips', 'full-house', 'quads']) assert.deepEqual([...CALLABLE[t]], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(TYPES, ORDER);
  assert.equal(isCallable('high', 6), false);
  assert.equal(isCallable('straight', 4), false);
  assert.equal(isCallable('toString', 1), false);
  assert.equal(isCallable('pair', '5'), false);
});

// ---- COMPONENTS / SETUP -------------------------------------------------------------------------

test('setup: 60 chips each, target fixed from the starting player count', () => {
  assert.equal(START_CHIPS, 60);
  const want = { 2: 100, 3: 100, 4: 100, 5: 100, 6: 95, 7: 93, 8: 91 };
  for (const [n, t] of Object.entries(want)) {
    assert.equal(targetFor(Number(n)), t);
    const { m } = setup({ n: Number(n) });
    assert.equal(V(m).target, t);
    m.dispose();
  }
  // T does not change once players leave the table.
  const { m, clock } = setup({ n: 6, chips: { a: 100, b: 60, c: 60, d: 60, e: 60, f: 60 }, rig: only1({ starter: 'a' }) });
  checkDown(m);
  passAll(m);
  if (phase(m) === 'safety') clock.advance(SPLIT_MS);
  clock.advance(SHOWDOWN_MS);
  assert.equal(P(m, 'a').status, 'safe');
  assert.equal(V(m).target, 95, 'still 95 with 5 left');
  m.dispose();
});

test('deck: 40 cards (1-10, four each), fresh and shuffled every hand', () => {
  const deals = new Set();
  for (let seed = 1; seed <= 30; seed++) {
    const { m, clock, ids } = setup({ n: 8, seed });
    for (let hand = 0; hand < 3; hand++) {
      checkDown(m);
      const cards = [...V(m).hand.board];
      const dealt = ids.filter((id) => P(m, id).dealt);
      for (const id of dealt) {
        const hole = m.view(id).you.hole;
        assert.equal(hole.length, 2);
        cards.push(...hole);
      }
      assert.equal(cards.length, 4 + 2 * dealt.length);
      for (const c of cards) assert.ok(Number.isInteger(c) && c >= 1 && c <= 10);
      for (let x = 1; x <= 10; x++) assert.ok(cards.filter((c) => c === x).length <= 4, `at most four ${x}s`);
      deals.add(cards.join(','));
      passAll(m);
      while (phase(m) === 'safety') clock.advance(SPLIT_MS);
      clock.advance(SHOWDOWN_MS);
    }
    m.dispose();
  }
  assert.equal(deals.size, 90, 'every hand is a fresh shuffle');
});

// ---- HAND FLOW ----------------------------------------------------------------------------------

test('hand flow: ante, 2 hole, 2 board, betting 1, 1 board, betting 2, 1 board, betting 3, calls, showdown, safety', () => {
  const { m, ids } = setup({ n: 4, rig: only1({ starter: 'b', board: [1, 4, 7, 10] }) });
  let v = V(m);
  assert.equal(v.phase, 'betting-1');
  assert.equal(v.hand.pot, 4, 'ante 1 each');
  for (const p of v.players) assert.equal(p.chips, 59);
  assert.deepEqual(v.hand.board, [1, 4], '2 board cards first');
  for (const id of ids) assert.equal(m.view(id).you.hole.length, 2);
  checkRound(m);
  v = V(m);
  assert.equal(v.phase, 'betting-2');
  assert.deepEqual(v.hand.board, [1, 4, 7], 'then 1 more');
  checkRound(m);
  v = V(m);
  assert.equal(v.phase, 'betting-3');
  assert.deepEqual(v.hand.board, [1, 4, 7, 10], 'then the last one');
  checkRound(m);
  v = V(m);
  assert.equal(v.phase, 'calls', 'calls come after betting round 3');
  assert.deepEqual(v.hand.board, [1, 4, 7, 10]);
  passAll(m);
  v = V(m);
  assert.ok(['showdown', 'safety'].includes(v.phase));
  assert.equal(v.hand.result.kind, 'showdown');
  assert.equal(v.hand.result.players.length, 4);
  m.dispose();
});

test('ante: only players still at the table pay (safe and bust players are not dealt)', () => {
  const { m, clock } = setup({ target: 75, n: 3, chips: { a: 80, b: 50, c: 50 }, rig: only1({ starter: 'a' }) });
  checkDown(m);
  passAll(m);
  while (phase(m) === 'safety') clock.advance(SPLIT_MS);
  assert.equal(P(m, 'a').status, 'safe');
  clock.advance(SHOWDOWN_MS);
  const v = V(m);
  assert.equal(v.hand.no, 2);
  assert.equal(P(m, 'a').dealt, false);
  assert.equal(P(m, 'a').chips, 0);
  assert.equal(v.hand.pot, 2, 'only b and c ante');
  assert.equal(m.view('a').you.hole, null);
  m.dispose();
});

// ---- BETTING ------------------------------------------------------------------------------------

test('betting: starting player random on hand 1, rotates clockwise, skipping safe players', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const { m } = setup({ n: 5, seed });
    seen.add(V(m).hand.starter);
    assert.equal(actor(m), V(m).hand.starter, 'starting player acts first');
    m.dispose();
  }
  assert.equal(seen.size, 5);

  // b is safe after hand 1; the start passes b by.
  const { m, clock } = setup({
    target: 75,
    n: 4,
    chips: { a: 60, b: 90, c: 60, d: 60 },
    rig: (no) => (no === 1 ? { starter: 'a', hole: { b: [10, 10] }, board: [10, 10, 1, 2] } : null),
  });
  checkDown(m);
  passAll(m);
  while (phase(m) === 'safety') ok(m, 'b', { type: 'split', gifts: V(m).split.suggestion });
  assert.equal(P(m, 'b').status, 'safe');
  clock.advance(SHOWDOWN_MS);
  assert.equal(V(m).hand.starter, 'c', 'b is skipped');
  checkDown(m);
  passAll(m);
  clock.advance(SHOWDOWN_MS);
  assert.equal(V(m).hand.starter, 'd');
  checkDown(m);
  passAll(m);
  clock.advance(SHOWDOWN_MS);
  assert.equal(V(m).hand.starter, 'a');
  m.dispose();
});

test('betting: action goes clockwise; round ends when everyone still in has checked or matched', () => {
  const { m } = setup({ n: 4, rig: only1({ starter: 'c' }) });
  const order = [];
  ok(m, 'c', { type: 'check' });
  order.push('c');
  assert.equal(actor(m), 'd');
  ok(m, 'd', { type: 'bet', amount: 2 });
  assert.equal(actor(m), 'a');
  ok(m, 'a', { type: 'fold' });
  assert.equal(actor(m), 'b');
  ok(m, 'b', { type: 'match' });
  assert.equal(actor(m), 'c', 'c checked before the bet: must act again');
  assert.equal(phase(m), 'betting-1');
  ok(m, 'c', { type: 'match' });
  assert.equal(phase(m), 'betting-2', 'd does not act again: everyone matched');
  assert.equal(actor(m), 'c', 'round 2 starts with the starting player');
  assert.equal(V(m).hand.pot, 4 + 2 * 3);
  m.dispose();
});

test('betting: rounds 2 and 3 and calls start with the next player still in when the starter folded', () => {
  const { m } = setup({ n: 4, rig: only1({ starter: 'b' }) });
  ok(m, 'b', { type: 'fold' });
  ok(m, 'c', { type: 'check' });
  ok(m, 'd', { type: 'check' });
  ok(m, 'a', { type: 'check' });
  assert.equal(phase(m), 'betting-2');
  assert.equal(actor(m), 'c');
  checkRound(m);
  assert.equal(phase(m), 'betting-3');
  assert.equal(actor(m), 'c');
  checkRound(m);
  assert.equal(phase(m), 'calls');
  assert.deepEqual(V(m).hand.callOrder, ['c', 'd', 'a']);
  assert.equal(actor(m), 'c');
  bad(m, 'b', { type: 'pass' }, /not in this hand/);
  m.dispose();
});

test('betting: min bet 1, min raise = previous bet or raise; amounts are whole chips', () => {
  const { m } = setup({ n: 3, rig: only1({ starter: 'a' }) });
  bad(m, 'a', { type: 'bet', amount: 0 }, /at least 1/);
  bad(m, 'a', { type: 'bet', amount: 1.5 });
  bad(m, 'a', { type: 'bet', amount: '3' });
  bad(m, 'a', { type: 'bet' });
  ok(m, 'a', { type: 'bet', amount: 1 });
  assert.deepEqual(m.view('b').you.options.raise.min, 2, 'raise by at least 1');
  ok(m, 'b', { type: 'raise', amount: 5 }); // a raise of 4
  bad(m, 'c', { type: 'raise', amount: 8 }, /at least 9/);
  ok(m, 'c', { type: 'raise', amount: 9 });
  ok(m, 'a', { type: 'match' });
  ok(m, 'b', { type: 'match' });
  assert.equal(phase(m), 'betting-2');
  assert.deepEqual(m.view(actor(m)).you.options.bet, { min: 1, max: 60 - 10 }, 'resets each round; cap 60 less the 10 in');
  m.dispose();
});

test('betting: cap = smallest stack among active players at hand start, ante included', () => {
  const { m } = setup({ n: 3, chips: { a: 12, b: 60, c: 40 }, rig: only1({ starter: 'b' }) });
  const v = V(m);
  assert.equal(v.hand.cap, 12);
  assert.deepEqual(m.view('b').you.options.bet, { min: 1, max: 11 }, 'ante counts toward the cap');
  bad(m, 'b', { type: 'bet', amount: 12 }, /capped at 12/);
  ok(m, 'b', { type: 'bet', amount: 6 });
  // A min raise would be to 12 this round (level 13) > cap: raising to exactly the cap is allowed.
  assert.deepEqual(m.view('c').you.options.raise, { min: 11, max: 11 });
  ok(m, 'c', { type: 'raise', amount: 11 });
  assert.equal(m.view('a').you.options.raise, null, 'no raise past the cap');
  bad(m, 'a', { type: 'raise', amount: 12 }, /capped/);
  ok(m, 'a', { type: 'match' });
  assert.equal(chips(m, 'a'), 0, 'smallest stack is all in: never more than they have');
  ok(m, 'b', { type: 'match' });
  // Everyone is at the cap: rounds 2 and 3 are skipped, but their board cards are still turned.
  assert.equal(phase(m), 'calls');
  assert.equal(V(m).hand.board.length, 4);
  for (const p of V(m).players) assert.ok(p.commit <= 12);
  m.dispose();
});

test('betting timeout: 30 s, check when legal, otherwise fold; deadlines are absolute', () => {
  const { m, clock } = setup({ n: 3, rig: only1({ starter: 'a' }) });
  const t0 = clock.now();
  assert.equal(V(m).hud.deadline, t0 + ACTION_MS);
  clock.advance(ACTION_MS - 1);
  assert.equal(actor(m), 'a');
  clock.advance(1);
  assert.equal(P(m, 'a').said?.type ?? null, 'check');
  assert.equal(actor(m), 'b');
  assert.equal(V(m).hud.deadline, clock.now() + ACTION_MS, 'a fresh absolute deadline');
  ok(m, 'b', { type: 'bet', amount: 4 });
  clock.advance(ACTION_MS);
  assert.equal(P(m, 'c').folded, true, 'facing a bet: fold');
  m.dispose();
});

test('everyone else folds: the pot goes to the last player, the rest of the hand skipped, safety still runs', () => {
  const { m, clock } = setup({ target: 75, n: 3, chips: { a: 74, b: 60, c: 60 }, rig: only1({ starter: 'b' }) });
  ok(m, 'b', { type: 'fold' });
  ok(m, 'c', { type: 'fold' });
  const v = V(m);
  assert.equal(v.hand.result.kind, 'fold');
  assert.deepEqual(v.hand.result.winners, ['a']);
  assert.equal(v.hand.board.length, 2, 'no more board cards');
  assert.equal(v.hand.calls.length, 0, 'no calls');
  assert.deepEqual(v.hand.result.players, [], 'no cards shown');
  // a: 74 - 1 + 3 = 76 >= 75: safe, surplus 1 to be given.
  assert.equal(P(m, 'a').status, 'safe');
  assert.equal(phase(m), 'safety');
  m.dispose();

  const x = setup({ n: 3, rig: only1({ starter: 'a' }) });
  ok(x.m, 'a', { type: 'bet', amount: 3 });
  ok(x.m, 'b', { type: 'fold' });
  ok(x.m, 'c', { type: 'fold' });
  assert.equal(chips(x.m, 'a'), 62);
  assert.equal(phase(x.m), 'showdown');
  assert.equal(V(x.m).hud.deadline, x.clock.now() + FOLDED_MS);
  x.clock.advance(FOLDED_MS);
  assert.equal(V(x.m).hand.no, 2);
  x.m.dispose();

  // Folds in round 2 and in round 3: board cards still face down stay down.
  for (const [round, shown] of [
    [2, 3],
    [3, 4],
  ]) {
    const y = setup({ n: 3, rig: only1({ starter: 'a', board: [1, 4, 7, 10] }) });
    while (phase(y.m) !== `betting-${round}`) checkRound(y.m);
    ok(y.m, 'a', { type: 'bet', amount: 2 });
    ok(y.m, 'b', { type: 'fold' });
    ok(y.m, 'c', { type: 'fold' });
    const w = V(y.m);
    assert.equal(w.hand.result.kind, 'fold', `round ${round}`);
    assert.deepEqual(w.hand.board, [1, 4, 7, 10].slice(0, shown), `round ${round}: ${shown} board cards, no more`);
    assert.equal(w.hand.calls.length, 0);
    assert.deepEqual(w.hand.result.players, []);
    y.clock.advance(FOLDED_MS);
    assert.deepEqual(V(y.m).last.board, [1, 4, 7, 10].slice(0, shown), 'the last-hand line shows the same board');
    y.m.dispose();
  }
});

test('board: 2 cards, then 1, then 1; nothing face down is ever in any view', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const n = 2 + (seed % 7);
    const { m, ids } = setup({ n, seed });
    const full = [];
    const seen = { 'betting-1': 0, 'betting-2': 0, 'betting-3': 0 };
    for (let r = 1; r <= 3 && phase(m) === `betting-${r}`; r++) {
      const b = V(m).hand.board;
      assert.equal(b.length, r + 1, `round ${r}: ${r + 1} board cards`);
      // Earlier cards never change; each round adds exactly one.
      assert.deepEqual(b.slice(0, full.length), full);
      full.splice(0, full.length, ...b);
      for (const id of [...ids, null]) assert.deepEqual(m.view(id).hand.board, b, 'everyone sees the same board');
      assert.equal(V(m).hud.label, `Betting round ${r}`);
      seen[`betting-${r}`]++;
      checkRound(m);
    }
    assert.deepEqual(Object.values(seen), [1, 1, 1], `seed ${seed}: three betting rounds`);
    assert.equal(phase(m), 'calls');
    assert.equal(V(m).hand.board.length, 4);
    m.dispose();
  }
});

test('cap reached in round 2: round 3 is skipped and its board card is still turned', () => {
  const { m } = setup({ n: 3, chips: { a: 20, b: 60, c: 60 }, rig: only1({ starter: 'a', board: [1, 4, 7, 10] }) });
  checkRound(m);
  assert.equal(phase(m), 'betting-2');
  ok(m, 'a', { type: 'bet', amount: 19 }); // in for 20: the cap
  ok(m, 'b', { type: 'match' });
  ok(m, 'c', { type: 'match' });
  assert.equal(phase(m), 'calls', 'nothing left to decide in round 3');
  assert.deepEqual(V(m).hand.board, [1, 4, 7, 10]);
  assert.equal(V(m).hand.pot, 60);
  m.dispose();
});

test('betting round 3: min bet resets, timeout checks or folds, label and rulebook tab', () => {
  const { m, clock } = setup({ n: 3, rig: only1({ starter: 'b' }) });
  ok(m, 'b', { type: 'bet', amount: 4 });
  ok(m, 'c', { type: 'match' });
  ok(m, 'a', { type: 'match' });
  checkRound(m);
  assert.equal(phase(m), 'betting-3');
  assert.equal(actor(m), 'b', 'round 3 starts with the starting player');
  assert.equal(V(m).hud.label, 'Betting round 3');
  assert.equal(rules.phaseToTab['betting-3'], 'actions');
  assert.deepEqual(m.view('b').you.options.bet, { min: 1, max: 60 - 5 }, 'a new round: bet from 1, cap 60 less the 5 in');
  assert.equal(V(m).hud.deadline, clock.now() + ACTION_MS);
  clock.advance(ACTION_MS);
  assert.equal(P(m, 'b').said?.type, 'check', 'timeout: check when legal');
  ok(m, 'c', { type: 'bet', amount: 3 });
  clock.advance(ACTION_MS);
  assert.equal(P(m, 'a').folded, true, 'timeout facing a bet: fold');
  m.dispose();
});

test('rigged deal: the exact board in every phase, the same for every seat, the watcher and a stranger', () => {
  const board = [3, 8, 5, 10];
  const hole = { a: [1, 1], b: [2, 2], c: [9, 9], d: [4, 6] };
  const { m, ids } = setup({ n: 4, rig: only1({ starter: 'c', hole, board }) });
  const want = { 'betting-1': [3, 8], 'betting-2': [3, 8, 5], 'betting-3': board, calls: board };
  const seen = [];
  while (phase(m) in want) {
    const p = phase(m);
    for (const s of [...ids, null, 'zz']) assert.deepEqual(m.view(s).hand.board, want[p], `${p}, seat ${s}`);
    // Your hand label uses exactly the cards turned so far.
    for (const id of ids) assert.deepEqual(m.view(id).you.hand, bestHand([...hole[id], ...want[p]]), `${p}, ${id}'s hand`);
    if (!seen.includes(p)) seen.push(p);
    if (p === 'calls') ok(m, actor(m), { type: 'pass' });
    else checkRound(m);
  }
  assert.deepEqual(seen, ['betting-1', 'betting-2', 'betting-3', 'calls']);
  assert.deepEqual(V(m).hand.board, board, 'the showdown uses all 4');
  m.dispose();
});

test('cap reached in round 1: rounds 2 and 3 are skipped, every board card is turned, the calls start at once', () => {
  const { m, clock } = setup({ n: 3, chips: { a: 10, b: 60, c: 60 }, rig: only1({ starter: 'b', board: [2, 4, 6, 8] }) });
  ok(m, 'b', { type: 'bet', amount: 9 }); // in for 10: the cap
  ok(m, 'c', { type: 'fold' });
  ok(m, 'a', { type: 'match' });
  assert.equal(phase(m), 'calls');
  assert.deepEqual(V(m).hand.board, [2, 4, 6, 8]);
  assert.equal(actor(m), 'b', 'the starting player calls first');
  assert.equal(V(m).hud.deadline, clock.now() + CALL_MS);
  assert.equal(clock.pending, 1, 'no timer left over from a skipped round');
  m.dispose();
});

test('betting round 3: the min raise resets; a big raise in round 2 does not carry over', () => {
  const { m } = setup({ n: 3, rig: only1({ starter: 'a' }) });
  checkRound(m);
  ok(m, 'a', { type: 'bet', amount: 2 });
  ok(m, 'b', { type: 'raise', amount: 12 }); // a raise of 10
  ok(m, 'c', { type: 'match' });
  ok(m, 'a', { type: 'match' });
  assert.equal(phase(m), 'betting-3');
  const o = m.view('a').you.options;
  assert.deepEqual(o.bet, { min: 1, max: 60 - 13 }, 'bet from 1; cap 60 less the 13 in');
  assert.equal(o.toMatch, 0);
  ok(m, 'a', { type: 'bet', amount: 1 });
  assert.equal(m.view('b').you.options.raise.min, 2, 'raise by at least the round-3 bet, not round 2’s raise');
  ok(m, 'b', { type: 'raise', amount: 2 });
  m.dispose();
});

test("betting round 3: 'gone' keeps the countdown; 'away' checks or folds at once", () => {
  const { m, clock } = setup({ n: 3, rig: only1({ starter: 'a', board: [1, 4, 7, 10] }) });
  checkRound(m);
  checkRound(m);
  assert.equal(phase(m), 'betting-3');
  assert.equal(actor(m), 'a');
  const deadline = V(m).hud.deadline;
  m.presence('a', 'gone');
  assert.equal(V(m).hud.deadline, deadline, 'gone: the same absolute deadline');
  clock.advance(ACTION_MS - 1);
  assert.equal(actor(m), 'a');
  m.presence('a', 'away');
  assert.equal(V(m).hud.deadline, clock.now(), 'away: the deadline is now');
  clock.advance(0);
  assert.equal(P(m, 'a').said.type, 'check', 'away with nothing to match: check');
  ok(m, 'b', { type: 'bet', amount: 5 });
  m.presence('c', 'away');
  clock.advance(0);
  assert.equal(P(m, 'c').folded, true, 'away facing a bet: fold');
  // a, still away, faces the bet too: folds at once, and b wins with the whole board up.
  const v = V(m);
  assert.equal(v.hand.result.kind, 'fold');
  assert.deepEqual(v.hand.result.winners, ['b']);
  assert.deepEqual(v.hand.board, [1, 4, 7, 10]);
  m.dispose();
});

// ---- CALLS --------------------------------------------------------------------------------------

test('calls: starting player first, clockwise, folded players skipped, one each, public at once', () => {
  const { m } = setup({ n: 4, rig: only1({ starter: 'c' }) });
  ok(m, 'c', { type: 'check' });
  ok(m, 'd', { type: 'fold' });
  ok(m, 'a', { type: 'check' });
  ok(m, 'b', { type: 'check' });
  checkDown(m);
  assert.equal(phase(m), 'calls');
  assert.deepEqual(V(m).hand.callOrder, ['c', 'a', 'b']);
  bad(m, 'a', { type: 'pass' }, /not your turn/);
  bad(m, 'd', { type: 'call', hand: 'pair', number: 5 }, /not in this hand/);
  ok(m, 'c', { type: 'call', hand: 'straight', number: 8 });
  // Public at once, to watchers and every seat.
  assert.deepEqual(V(m).hand.calls, [{ by: 'c', type: 'straight', number: 8 }]);
  assert.deepEqual(m.view('d').hand.calls, [{ by: 'c', type: 'straight', number: 8 }]);
  bad(m, 'c', { type: 'pass' }, /already/);
  bad(m, 'a', { type: 'call', hand: 'straight', number: 8 }, /already been called/);
  bad(m, 'a', { type: 'call', hand: 'high', number: 6 });
  bad(m, 'a', { type: 'call', hand: 'straight', number: 4 });
  bad(m, 'a', { type: 'call', hand: 'two-pair', number: 1 });
  bad(m, 'a', { type: 'call', hand: 'pair', number: 11 });
  bad(m, 'a', { type: 'call', hand: 'flush', number: 5 });
  bad(m, 'a', { type: 'call' });
  ok(m, 'a', { type: 'call', hand: 'high', number: 7 });
  ok(m, 'b', { type: 'pass' });
  assert.equal(V(m).hand.result.kind, 'showdown');
  m.dispose();
});

test('calls timeout: 30 s, pass', () => {
  assert.equal(CALL_MS, 30_000, 'the owner set calls to 30 s');
  const { m, clock } = setup({ n: 3, rig: only1({ starter: 'a' }) });
  checkDown(m);
  assert.equal(V(m).hud.deadline, clock.now() + CALL_MS);
  clock.advance(CALL_MS - 1);
  assert.equal(V(m).hand.calls.length, 0);
  clock.advance(1);
  assert.deepEqual(V(m).hand.calls, [{ by: 'a', pass: true }]);
  assert.equal(actor(m), 'b');
  m.dispose();
});

/** Hand 1 with fixed cards, starter a; everyone checks down; then calls in seat order. */
function showdownWith({ n, hole, board, calls = {}, chips: c = null, starter = 'a' }) {
  const x = setup({ n, chips: c, rig: only1({ starter, hole, board }) });
  checkDown(x.m);
  while (phase(x.m) === 'calls') {
    const id = actor(x.m);
    ok(x.m, id, calls[id] ? { type: 'call', ...calls[id] } : { type: 'pass' });
  }
  return x;
}

test('a call hits every matching player, the caller included; called hands rank below every uncalled hand', () => {
  // Board 2 5 6 9: a 7 8 = 9 straight, b 7 8 = 9 straight, c 1 1 = 1 pair.
  const { m } = showdownWith({
    n: 3,
    hole: { a: [7, 8], b: [7, 8], c: [1, 1] },
    board: [2, 5, 6, 9],
    calls: { a: { hand: 'straight', number: 9 } },
  });
  const r = V(m).hand.result;
  const row = (id) => r.players.find((p) => p.id === id);
  assert.deepEqual(row('a').calledBy, ['a'], 'the caller is hit too');
  assert.deepEqual(row('b').calledBy, ['a']);
  assert.deepEqual(row('c').calledBy, []);
  assert.deepEqual(r.winners, ['c'], 'a lowly pair beats two called straights');
  assert.equal(r.won.c, 3);
  m.dispose();
});

test('a called hand does not fall back to a lower hand', () => {
  // a: 9 9 + 9 9 2 5 = 9 four of a kind (also holds a 9 full house... no: a 9 three of a kind etc.).
  // b: 3 4 + board = 2 3 4 5 + 9 9 = 5 straight.
  const { m } = showdownWith({
    n: 2,
    hole: { a: [9, 9], b: [3, 4] },
    board: [9, 9, 2, 5],
    calls: { b: { hand: 'quads', number: 9 } },
    starter: 'b',
  });
  const r = V(m).hand.result;
  assert.deepEqual(r.players.find((p) => p.id === 'a').hand, { type: 'quads', number: 9 });
  assert.deepEqual(r.winners, ['b'], 'the called quads lose to a straight, with no fallback');
  m.dispose();
  // A call that names a lower hand the player could also make does not hit them.
  const y = showdownWith({
    n: 2,
    hole: { a: [9, 9], b: [3, 4] },
    board: [9, 9, 2, 5],
    calls: { b: { hand: 'trips', number: 9 } },
    starter: 'b',
  });
  assert.deepEqual(V(y.m).hand.result.players.find((p) => p.id === 'a').calledBy, []);
  assert.deepEqual(V(y.m).hand.result.winners, ['a']);
  y.m.dispose();
});

test('every hand called: split evenly among all of them; odd chips from the starting player clockwise', () => {
  // 3 players, everyone holds a 9 straight; pot 3 + bets.
  const { m } = setup({ n: 3, rig: only1({ starter: 'b', hole: { a: [7, 8], b: [7, 8], c: [7, 8] }, board: [5, 6, 9, 1] }) });
  // Make the pot 3 + 1 (b bets 1, everyone else folds? no: keep all in). Use: b bets 1, c and a match.
  ok(m, 'b', { type: 'bet', amount: 1 });
  ok(m, 'c', { type: 'match' });
  ok(m, 'a', { type: 'match' });
  checkDown(m);
  ok(m, 'b', { type: 'call', hand: 'straight', number: 9 });
  ok(m, 'c', { type: 'pass' });
  ok(m, 'a', { type: 'pass' });
  const r = V(m).hand.result;
  assert.equal(r.how, 'all-called');
  assert.equal(r.pot, 6);
  assert.deepEqual(r.won, { a: 2, b: 2, c: 2 });
  m.dispose();

  // Pot 4 among 3 (one folded after the ante): odd chip to the starting player b first.
  const x = setup({ n: 4, rig: only1({ starter: 'c', hole: { a: [7, 8], b: [7, 8], c: [7, 8] }, board: [5, 6, 9, 1] }) });
  ok(x.m, 'c', { type: 'check' });
  ok(x.m, 'd', { type: 'fold' });
  checkDown(x.m);
  ok(x.m, 'c', { type: 'call', hand: 'straight', number: 9 });
  ok(x.m, 'a', { type: 'pass' });
  ok(x.m, 'b', { type: 'pass' });
  const r2 = V(x.m).hand.result;
  assert.equal(r2.pot, 4);
  assert.deepEqual(r2.won, { c: 2, a: 1, b: 1 }, 'odd chip to c, the starting player');
  x.m.dispose();
});

// ---- SHOWDOWN -----------------------------------------------------------------------------------

test('showdown: best uncalled hand by type then name number; no kickers', () => {
  // Board 1 2 6 8. a 8 3 = 8 pair; b 6 10 = 6 pair. Same type: name number decides.
  let x = showdownWith({ n: 2, hole: { a: [8, 3], b: [6, 10] }, board: [1, 2, 6, 8] });
  assert.deepEqual(V(x.m).hand.result.winners, ['a']);
  assert.equal(V(x.m).hand.result.how, 'hand');
  x.m.dispose();
  // Higher type wins regardless of name number: b 2 pair? use two pair 2 vs pair 10.
  x = showdownWith({ n: 2, hole: { a: [10, 3], b: [1, 2] }, board: [1, 2, 10, 7] });
  // a: 10 10 pair... and 1? a = 10 3 1 2 10 7 -> pair 10. b = 1 2 1 2 10 7 -> two pair 2.
  assert.deepEqual(V(x.m).hand.result.winners, ['b']);
  x.m.dispose();
});

test('tie-breaks: higher single hole card, then higher hole total, then split', () => {
  // Board 9 9 1 2 (pair 9 on board). a 3 8; b 4 7; c 5 6. All 9 pair; a has the highest hole card.
  let x = showdownWith({ n: 3, hole: { a: [3, 8], b: [4, 7], c: [5, 6] }, board: [9, 9, 1, 2] });
  // careful: b 4 + 1 2 ... no straight (1 2 4 7 9). c 5 6 + 1 2: 1 2 5 6 9. a 3 8 + 1 2: 1 2 3 8 9.
  assert.deepEqual(V(x.m).hand.result.winners, ['a']);
  assert.equal(V(x.m).hand.result.how, 'hole');
  x.m.dispose();
  // Same highest hole card 8: a 8 3 (11), b 8 5 (13): total decides.
  x = showdownWith({ n: 2, hole: { a: [8, 3], b: [8, 5] }, board: [9, 9, 1, 2] });
  // a: 1 2 3 8 9 9 -> 9 pair (no straight 1-5); b: 1 2 5 8 9 9 -> 9 pair.
  assert.deepEqual(V(x.m).hand.result.winners, ['b']);
  assert.equal(V(x.m).hand.result.how, 'sum');
  x.m.dispose();
  // Everything equal: split, odd chip from the starting player clockwise among the tied.
  x = setup({ n: 4, rig: only1({ starter: 'a', hole: { b: [8, 3], d: [8, 3], a: [4, 6], c: [5, 7] }, board: [10, 10, 1, 2] }) });
  // a 4 6: 1 2 4 6 10 10 -> 10 pair, hole 6. c 5 7 -> 10 pair, hole 7. b/d 8 3 -> 10 pair, hole 8.
  // pot 4 + a bet: a bets 1, everyone matches -> 8; d and b tie, split 4/4. Make the pot odd: a folds after.
  ok(x.m, 'a', { type: 'bet', amount: 2 });
  ok(x.m, 'b', { type: 'match' });
  ok(x.m, 'c', { type: 'fold' });
  ok(x.m, 'd', { type: 'match' });
  // pot = 4 + 2*3 = 10, players in: a, b, d. Round 2: a bets 1, b and d match.
  ok(x.m, 'a', { type: 'bet', amount: 1 });
  ok(x.m, 'b', { type: 'match' });
  ok(x.m, 'd', { type: 'match' });
  checkDown(x.m); // round 3: everyone checks
  // pot 13; a, b, d in. a's 10 pair with hole 6 loses to b and d (hole 8, total 11). b, d split 13.
  passAll(x.m);
  const r = V(x.m).hand.result;
  assert.equal(r.pot, 13);
  assert.deepEqual(r.winners.sort(), ['b', 'd']);
  assert.deepEqual(r.won, { b: 7, d: 6 }, 'odd chip: from the starting player a clockwise, b comes first');
  x.m.dispose();
  // Starter c: clockwise c, d, a, b -> d gets the odd chip.
  x = setup({ n: 4, rig: only1({ starter: 'c', hole: { b: [8, 3], d: [8, 3], a: [4, 6], c: [5, 7] }, board: [10, 10, 1, 2] }) });
  ok(x.m, 'c', { type: 'fold' });
  ok(x.m, 'd', { type: 'bet', amount: 2 });
  ok(x.m, 'a', { type: 'match' });
  ok(x.m, 'b', { type: 'match' });
  checkDown(x.m);
  passAll(x.m);
  const r2 = V(x.m).hand.result;
  assert.equal(r2.pot, 4 + 6);
  assert.deepEqual(r2.won, { d: 5, b: 5 });
  x.m.dispose();
  x = setup({ n: 4, rig: only1({ starter: 'c', hole: { b: [8, 3], d: [8, 3], a: [4, 6], c: [5, 7] }, board: [10, 10, 1, 2] }) });
  ok(x.m, 'c', { type: 'fold' });
  ok(x.m, 'd', { type: 'bet', amount: 1 });
  ok(x.m, 'a', { type: 'match' });
  ok(x.m, 'b', { type: 'match' });
  checkDown(x.m);
  passAll(x.m);
  const r3 = V(x.m).hand.result;
  assert.equal(r3.pot, 1 + 2 * 3);
  assert.deepEqual(r3.won, { d: 4, b: 3 }, 'from c clockwise: d is the first tied player');
  x.m.dispose();
});

test('showdown: hole cards of the players in it are revealed to everyone, folded ones never', () => {
  const x = setup({ n: 3, rig: only1({ starter: 'a', hole: { a: [1, 2], b: [3, 4], c: [9, 10] }, board: [5, 5, 7, 7] }) });
  ok(x.m, 'a', { type: 'check' });
  ok(x.m, 'b', { type: 'check' });
  ok(x.m, 'c', { type: 'fold' });
  checkDown(x.m);
  passAll(x.m);
  for (const viewer of [null, 'a', 'b', 'c', 'zz']) {
    const v = x.m.view(viewer);
    const holes = Object.fromEntries(v.hand.result.players.map((p) => [p.id, p.hole]));
    assert.deepEqual(holes, { a: [1, 2], b: [3, 4] });
    assert.ok(!JSON.stringify({ ...v, you: null }).includes('[9,10]'), 'c folded: never shown');
  }
  x.m.dispose();
});

// ---- SAFETY -------------------------------------------------------------------------------------

test('safety: T leaves play, the surplus must all be given; any split; zeros need 1 each', () => {
  // a wins with 10 10 on a 10 10 board: four of a kind.
  const x = setup({
    target: 75,
    n: 4,
    chips: { a: 70, b: 60, c: 60, d: 0 + 30 },
    rig: only1({ starter: 'a', hole: { a: [10, 10] }, board: [10, 10, 1, 3] }),
  });
  ok(x.m, 'a', { type: 'bet', amount: 2 });
  for (const id of ['b', 'c', 'd']) ok(x.m, id, { type: 'match' });
  checkDown(x.m);
  passAll(x.m);
  // pot 4 + 8 = 12; a: 70 - 3 + 12 = 79 -> surplus 4.
  let v = V(x.m);
  assert.equal(v.phase, 'safety');
  assert.equal(v.hud.actor, 'a');
  assert.equal(v.hud.deadline, x.clock.now() + SPLIT_MS);
  assert.equal(v.split.surplus, 4);
  assert.deepEqual(v.split.recipients.map((r) => r.id), ['b', 'c', 'd']);
  assert.equal(P(x.m, 'a').chips, 0);
  assert.equal(P(x.m, 'a').safeChips, 79);
  assert.equal(m_view_you(x.m, 'a').status, 'safe');
  assert.equal(x.m.view('a').hud.yourTurn, true);
  bad(x.m, 'b', { type: 'split', gifts: { c: 4 } }, /gives this surplus/);
  bad(x.m, 'a', { type: 'split', gifts: { b: 3 } }, /exactly 4/);
  bad(x.m, 'a', { type: 'split', gifts: { b: 5, c: -1 } });
  bad(x.m, 'a', { type: 'split', gifts: { a: 4 } }, /still at the table/);
  bad(x.m, 'a', { type: 'split', gifts: { b: 1.5, c: 2.5 } });
  bad(x.m, 'a', { type: 'split', gifts: [4] });
  bad(x.m, 'a', { type: 'split' });
  ok(x.m, 'a', { type: 'split', gifts: { d: 4 } });
  v = V(x.m);
  assert.equal(v.phase, 'showdown');
  assert.equal(chips(x.m, 'd'), 30 - 3 + 4);
  // Chips in play: 220 total at the start, T = 75 removed.
  assert.equal(sum(v.players.map((p) => p.chips)), 70 + 60 + 60 + 30 - 75);
  x.m.dispose();
});
const m_view_you = (m, id) => m.view(id).you;

test('safety: split gifts with prototype keys are refused and never break the match', () => {
  const x = setup({
    target: 75,
    n: 3,
    chips: { a: 74, b: 60, c: 60 },
    rig: only1({ starter: 'b' }),
  });
  ok(x.m, 'b', { type: 'fold' });
  ok(x.m, 'c', { type: 'fold' });
  // a: 74 - 1 + 3 = 76: surplus 1.
  assert.equal(phase(x.m), 'safety');
  const errs = [];
  const orig = console.error;
  console.error = (...args) => errs.push(args);
  try {
    for (const key of ['toString', 'constructor', 'hasOwnProperty', '__proto__', 'valueOf']) {
      const gifts = JSON.parse(`{"${key}": 1}`);
      bad(x.m, 'a', { type: 'split', gifts });
    }
  } finally {
    console.error = orig;
  }
  assert.deepEqual(errs, [], 'no internal error');
  assert.equal(phase(x.m), 'safety', 'still waiting for a valid split');
  assert.equal(V(x.m).split.surplus, 1);
  x.clock.advance(SPLIT_MS);
  assert.equal(phase(x.m), 'showdown');
  assert.equal(chips(x.m, 'b') + chips(x.m, 'c'), 59 + 59 + 1);
  x.m.dispose();
});

test('safety: default split at 20 s spreads evenly, remainder to the lowest stack', () => {
  // a safe with surplus 7; b, c, d at different stacks.
  const x = setup({
    target: 75,
    n: 4,
    chips: { a: 81, b: 30, c: 10, d: 50 },
    rig: only1({ starter: 'b' }),
  });
  ok(x.m, 'b', { type: 'fold' });
  ok(x.m, 'c', { type: 'fold' });
  ok(x.m, 'd', { type: 'fold' });
  // a: 81 - 1 + 4 = 84 -> surplus 9 = 3 each, no remainder. Use a different stack: see below.
  assert.equal(V(x.m).split.surplus, 9);
  assert.deepEqual(V(x.m).split.suggestion, { b: 3, c: 3, d: 3 });
  x.m.dispose();

  const y = setup({ target: 75, n: 4, chips: { a: 79, b: 30, c: 10, d: 50 }, rig: only1({ starter: 'b' }) });
  ok(y.m, 'b', { type: 'fold' });
  ok(y.m, 'c', { type: 'fold' });
  ok(y.m, 'd', { type: 'fold' });
  // a: 79 - 1 + 4 = 82 -> surplus 7: 2 each, 1 left to c (lowest at 9).
  assert.deepEqual(V(y.m).split.suggestion, { b: 2, c: 3, d: 2 });
  y.clock.advance(SPLIT_MS - 1);
  assert.equal(phase(y.m), 'safety');
  y.clock.advance(1);
  assert.equal(phase(y.m), 'showdown');
  assert.deepEqual([chips(y.m, 'b'), chips(y.m, 'c'), chips(y.m, 'd')], [31, 12, 51]);
  y.m.dispose();
});

test('safety: several players at T, highest stack first; surplus can push another to T', () => {
  // b and c both above T after the hand; c has more, so c goes first even though b sits earlier.
  const x = setup({ target: 75, n: 4, chips: { a: 40, b: 80, c: 90, d: 30 }, rig: only1({ starter: 'a' }) });
  ok(x.m, 'a', { type: 'fold' });
  ok(x.m, 'b', { type: 'fold' });
  ok(x.m, 'c', { type: 'fold' });
  // d wins 4. b 79, c 89 -> c first (surplus 14), then b.
  assert.equal(V(x.m).split.id, 'c');
  ok(x.m, 'c', { type: 'split', gifts: { a: 1, b: 12, d: 1 } });
  assert.equal(P(x.m, 'c').safeNo, 1);
  // b: 79 + 12 = 91 -> surplus 16.
  assert.equal(V(x.m).split.id, 'b');
  assert.equal(V(x.m).split.surplus, 16);
  assert.deepEqual(V(x.m).split.recipients.map((r) => r.id), ['d', 'a']);
  ok(x.m, 'b', { type: 'split', gifts: { a: 10, d: 6 } });
  assert.equal(P(x.m, 'b').safeNo, 2);
  assert.equal(phase(x.m), 'showdown');
  x.m.dispose();

  // Surplus pushes d to T: d is safe in the same check.
  const y = setup({ target: 75, n: 4, chips: { a: 40, b: 80, c: 20, d: 70 }, rig: only1({ starter: 'a' }) });
  ok(y.m, 'a', { type: 'fold' });
  ok(y.m, 'b', { type: 'fold' });
  ok(y.m, 'c', { type: 'fold' });
  // d wins 4: 69 + 4 = 73 < 75. b at 79 is safe: surplus 4.
  assert.equal(V(y.m).split.id, 'b');
  ok(y.m, 'b', { type: 'split', gifts: { c: 0, d: 4, a: 0 } });
  // d: 77 -> safe too, surplus 2 to a and c.
  assert.equal(V(y.m).split.id, 'd');
  assert.equal(V(y.m).split.surplus, 2);
  ok(y.m, 'd', { type: 'split', gifts: { a: 1, c: 1 } });
  assert.deepEqual([P(y.m, 'b').safeNo, P(y.m, 'd').safeNo], [1, 2]);
  y.m.dispose();
});

test('bust: a remaining player at 0 after the surplus is given is out; too little surplus for every 0', () => {
  // a and c go all in at the cap and lose to b; then b is safe with too small a surplus? Use chips.
  const x = setup({
    target: 75,
    n: 4,
    chips: { a: 5, b: 70, c: 5, d: 60 },
    rig: only1({ starter: 'a', hole: { b: [10, 10], a: [1, 2], c: [3, 4] }, board: [10, 10, 5, 7] }),
  });
  // cap 5: a bets 4 (all in), b, c match, d folds.
  ok(x.m, 'a', { type: 'bet', amount: 4 });
  ok(x.m, 'b', { type: 'match' });
  ok(x.m, 'c', { type: 'match' });
  ok(x.m, 'd', { type: 'fold' });
  assert.equal(phase(x.m), 'calls');
  passAll(x.m);
  // pot 5 * 3 + 1 = 16; b: 65 + 16 = 81 -> safe, surplus 6. a, c at 0; d at 59.
  const v = V(x.m);
  assert.equal(v.split.surplus, 6);
  bad(x.m, 'b', { type: 'split', gifts: { a: 0, c: 0, d: 6 } }, /at 0 chips/);
  bad(x.m, 'b', { type: 'split', gifts: { a: 6, c: 0, d: 0 } }, /at 0 chips/);
  ok(x.m, 'b', { type: 'split', gifts: { a: 5, c: 1, d: 0 } });
  assert.equal(P(x.m, 'a').status, 'active');
  assert.equal(P(x.m, 'c').status, 'active');
  x.m.dispose();

  // Surplus 1, two players at 0: one of them gets it, the other is bust.
  const y = setup({
    target: 75,
    n: 4,
    chips: { a: 5, b: 66, c: 5, d: 60 },
    rig: only1({ starter: 'a', hole: { b: [10, 10], a: [1, 2], c: [3, 4] }, board: [10, 10, 5, 7] }),
  });
  ok(y.m, 'a', { type: 'bet', amount: 4 });
  ok(y.m, 'b', { type: 'match' });
  ok(y.m, 'c', { type: 'match' });
  ok(y.m, 'd', { type: 'fold' });
  passAll(y.m);
  // b: 61 + 16 = 77 -> surplus 2: one each to a and c is required.
  assert.equal(V(y.m).split.surplus, 2);
  bad(y.m, 'b', { type: 'split', gifts: { a: 2 } });
  bad(y.m, 'b', { type: 'split', gifts: { d: 2 } });
  ok(y.m, 'b', { type: 'split', gifts: { a: 1, c: 1 } });
  y.m.dispose();

  const z = setup({
    target: 75,
    n: 4,
    chips: { a: 5, b: 65, c: 5, d: 60 },
    rig: only1({ starter: 'a', hole: { b: [10, 10], a: [1, 2], c: [3, 4] }, board: [10, 10, 5, 7] }),
  });
  ok(z.m, 'a', { type: 'bet', amount: 4 });
  ok(z.m, 'b', { type: 'match' });
  ok(z.m, 'c', { type: 'match' });
  ok(z.m, 'd', { type: 'fold' });
  passAll(z.m);
  // b: 60 + 16 = 76 -> surplus 1, two players at 0.
  assert.equal(V(z.m).split.surplus, 1);
  assert.deepEqual(V(z.m).split.suggestion, { c: 1, d: 0, a: 0 }, 'first clockwise from the safe player at 0');
  bad(z.m, 'b', { type: 'split', gifts: { d: 1 } });
  ok(z.m, 'b', { type: 'split', gifts: { a: 1 } });
  assert.equal(P(z.m, 'c').status, 'bust');
  assert.equal(P(z.m, 'a').status, 'active');
  assert.equal(P(z.m, 'c').bustHand, 1);
  z.m.dispose();
});

test('end: at most one player neither safe nor bust; ranking safe order, last in, latest bust first', () => {
  // 3 players. Hand 1: c busts (all in, loses). Hand 2: a gets safe; b is last in.
  const x = setup({
    target: 75,
    n: 3,
    chips: { a: 70, b: 40, c: 3 },
    rig: (no) =>
      no === 1
        ? { starter: 'a', hole: { a: [10, 10], b: [1, 2], c: [3, 4] }, board: [10, 10, 5, 7] }
        : no === 2
          ? { hole: { b: [7, 8], c: [1, 2] }, board: [9, 9, 3, 6] }
          : null,
  });
  ok(x.m, 'a', { type: 'bet', amount: 2 });
  ok(x.m, 'b', { type: 'match' });
  ok(x.m, 'c', { type: 'match' });
  assert.equal(phase(x.m), 'calls', 'cap 3 reached: rounds 2 and 3 skipped');
  passAll(x.m);
  // a: 67 + 9 = 76 -> safe? 76 >= 75 yes. Surplus 1 to b... (c at 0 must get it).
  assert.equal(V(x.m).split?.id, 'a');
  ok(x.m, 'a', { type: 'split', gifts: { c: 1 } });
  assert.equal(P(x.m, 'c').status, 'active', 'c got the chip');
  x.clock.advance(SHOWDOWN_MS);
  assert.equal(x.m.over, false);
  // Hand 2: b vs c. c antes its last chip.
  assert.equal(V(x.m).hand.cap, 1);
  assert.equal(phase(x.m), 'calls');
  passAll(x.m);
  x.clock.advance(SHOWDOWN_MS);
  assert.equal(x.m.over, true);
  const res = x.m.results();
  assert.deepEqual(
    res.rows.map((r) => [r.id, r.place, r.finish]),
    [
      ['a', 1, 'Safe'],
      ['b', 2, 'Last in'],
      ['c', 3, 'Bust'],
    ],
  );
  assert.equal(V(x.m).hud.phase, 'over');
  assert.equal(V(x.m).hud.deadline, null);
  assert.equal(x.clock.pending, 0, 'no timers after the end');
  bad(x.m, 'b', { type: 'check' }, /over/);
  x.m.dispose();
});

test('ranking: later bust ranks higher; same-hand busts share a place', () => {
  // 5 players. Hand 1: d and e bust together. Hand 2: c busts. Then a safe, b last in.
  const x = setup({
    n: 5,
    chips: { a: 60, b: 60, c: 30, d: 2, e: 2 },
    rig: (no) =>
      no === 1
        ? { starter: 'a', hole: { a: [10, 10], d: [1, 2], e: [3, 4] }, board: [10, 10, 5, 7] }
        : null,
  });
  // cap 2: a bets 1, everyone matches.
  ok(x.m, 'a', { type: 'bet', amount: 1 });
  for (const id of ['b', 'c', 'd', 'e']) ok(x.m, id, { type: 'match' });
  passAll(x.m);
  // a wins 10: 58 + 10 = 68. d, e bust together.
  assert.equal(P(x.m, 'd').status, 'bust');
  assert.equal(P(x.m, 'e').status, 'bust');
  x.clock.advance(SHOWDOWN_MS);
  // Everyone away from here: the match plays itself out.
  for (const id of x.ids) x.m.presence(id, 'away');
  for (let i = 0; i < 1e6 && !x.m.over; i++) x.clock.advance(1000);
  assert.ok(x.m.over);
  const rows = x.m.results().rows;
  const place = Object.fromEntries(rows.map((r) => [r.id, r.place]));
  assert.equal(place.d, place.e, 'same hand: shared place');
  assert.equal(place.d, 4);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => r.id).slice(-2).sort(), ['d', 'e']);
  // Places are non-decreasing and start at 1.
  assert.equal(rows[0].place, 1);
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i].place >= rows[i - 1].place);
  x.m.dispose();
});

test('target 100: once one of 3 is safe, the other two can never reach it; they play on until one is bust', () => {
  // 180 chips. a gets safe with exactly 100; b and c hold 80 between them, under the target for good.
  const { m, clock, ids } = setup({ n: 3, chips: { a: 98, b: 41, c: 41 }, rig: only1({ starter: 'b' }) });
  assert.equal(V(m).target, 100);
  ok(m, 'b', { type: 'fold' });
  ok(m, 'c', { type: 'fold' });
  assert.equal(P(m, 'a').status, 'safe');
  assert.equal(chips(m, 'b') + chips(m, 'c'), 80);
  // Everyone away: no stall, the match still ends.
  for (const id of ids) m.presence(id, 'away');
  for (let i = 0; i < 5e6 && !m.over; i++) {
    clock.advance(1000);
    if (i % 97 === 0) {
      const v = V(m);
      assert.equal(v.target, 100, 'the target never changes');
      const pot = v.phase.startsWith('betting') || v.phase === 'calls' ? v.hand.pot : 0;
      assert.equal(sum(v.players.map((p) => p.chips)) + pot + 100, 180, 'chips conserved');
    }
  }
  assert.ok(m.over);
  const rows = m.results().rows;
  assert.deepEqual(
    rows.map((r) => [r.place, r.finish]),
    [
      [1, 'Safe'],
      [2, 'Last in'],
      [3, 'Bust'],
    ],
  );
  assert.equal(rows[1].chips, 80, 'the last player in holds every chip still in play');
  assert.equal(clock.pending, 0);
  m.dispose();
});

test('target 100 with 2 players: everyone away always ends with one safe player', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { m, clock, ids } = setup({ n: 2, seed });
    for (const id of ids) m.presence(id, 'away');
    for (let i = 0; i < 5e6 && !m.over; i++) clock.advance(1000);
    assert.ok(m.over, `seed ${seed}`);
    const rows = m.results().rows;
    assert.equal(rows[0].finish, 'Safe');
    assert.ok(rows[0].chips >= 100);
    assert.equal(clock.pending, 0);
    m.dispose();
  }
});

// ---- PRESENCE -----------------------------------------------------------------------------------

test("presence 'gone': timers run as normal and the default applies when they run out", () => {
  const { m, clock } = setup({ n: 3, rig: only1({ starter: 'a' }) });
  m.presence('a', 'gone');
  clock.advance(0);
  assert.equal(actor(m), 'a');
  clock.advance(ACTION_MS - 1);
  assert.equal(actor(m), 'a');
  clock.advance(1);
  assert.equal(actor(m), 'b');
  m.dispose();
});

test("presence 'away': owed decisions settle at once (betting, calls, split), now and later, until 'here'", () => {
  const { m, clock } = setup({ n: 3, chips: { a: 60, b: 60, c: 60 }, rig: only1({ starter: 'a' }) });
  // c is not up yet and goes away: nothing happens until it is c's turn, then it settles at once.
  m.presence('c', 'away');
  clock.advance(0);
  assert.equal(actor(m), 'a');
  assert.equal(V(m).hud.deadline, clock.now() + ACTION_MS);
  ok(m, 'a', { type: 'bet', amount: 2 });
  assert.equal(actor(m), 'b');
  m.presence('b', 'away');
  assert.equal(V(m).hud.deadline, clock.now(), 'the deadline is now');
  clock.advance(0);
  assert.equal(P(m, 'b').folded, true, 'away facing a bet: folds at once');
  assert.equal(P(m, 'c').folded, true, "and c, away, folds the moment it is c's turn");
  // a won by folds: 59 - 2 + 5 = 62. Next hand: b (the new starter) and c, still away, check at once.
  clock.advance(FOLDED_MS);
  assert.equal(V(m).hand.no, 2);
  assert.equal(V(m).hand.starter, 'b');
  // Away players still ante and are dealt.
  assert.equal(P(m, 'b').dealt, true);
  assert.equal(P(m, 'b').commit, 1);
  assert.equal(P(m, 'b').said.type, 'check');
  assert.equal(P(m, 'c').said.type, 'check');
  assert.equal(actor(m), 'a');
  m.presence('b', 'here');
  m.presence('c', 'here');
  ok(m, 'a', { type: 'check' });
  // Round 2 starts with b, who is back: the normal timer again.
  assert.equal(actor(m), 'b');
  assert.equal(V(m).hud.deadline, clock.now() + ACTION_MS);
  checkDown(m);
  // Calls: b away -> pass at once.
  assert.equal(actor(m), 'b');
  m.presence('b', 'away');
  clock.advance(0);
  assert.deepEqual(V(m).hand.calls[0], { by: 'b', pass: true });
  m.dispose();
});

test("presence 'away' for a safe player owing a split: the default split at once", () => {
  const { m, clock } = setup({ target: 75, n: 3, chips: { a: 79, b: 60, c: 20 }, rig: only1({ starter: 'b' }) });
  m.presence('a', 'away');
  ok(m, 'b', { type: 'fold' });
  ok(m, 'c', { type: 'fold' });
  // a: 78 + 3 = 81 -> surplus 6, split 3 / 3.
  assert.equal(phase(m), 'safety');
  clock.advance(0);
  assert.equal(phase(m), 'showdown');
  assert.equal(chips(m, 'b'), 62);
  assert.equal(chips(m, 'c'), 22);
  m.dispose();
});

test('dispose clears every timer in every phase', () => {
  for (const stop of ['betting-1', 'betting-2', 'betting-3', 'calls', 'safety', 'showdown']) {
    const { m, clock } = setup({ target: 75, n: 3, chips: { a: 79, b: 60, c: 60 }, rig: only1({ starter: 'b', hole: { a: [10, 10] }, board: [10, 10, 1, 2] }) });
    const go = () => {
      if (phase(m) === stop) return true;
      return false;
    };
    for (let i = 0; i < 50 && !go(); i++) {
      const p = phase(m);
      const id = actor(m);
      if (p.startsWith('betting')) ok(m, id, m.view(id).you.options.check ? { type: 'check' } : { type: 'match' });
      else if (p === 'calls') ok(m, id, { type: 'pass' });
      else clock.advance(1000);
    }
    assert.equal(phase(m), stop);
    assert.ok(clock.pending >= 1);
    m.dispose();
    assert.equal(clock.pending, 0, `${stop}: no timers left`);
  }
});

// ---- HIDDEN INFORMATION -----------------------------------------------------------------------------

/** Every seat's view, the watcher's and a stranger's: only `you` and hud.yourTurn may differ. */
function scanViews(m, ids, dealtHoles) {
  const w = m.view(null);
  const strip = (v) => JSON.stringify({ ...v, you: null, hud: { ...v.hud, yourTurn: null } });
  assert.equal(w.you, null);
  assert.equal(w.hud.yourTurn, false);
  assert.equal(strip(m.view('nobody')), strip(w), 'a stranger is a watcher');
  const publicJson = strip(w);
  assert.ok(!/deck/i.test(JSON.stringify(w)), 'no deck in a view');
  const revealed = new Set(w.hand.result?.kind === 'showdown' ? w.hand.result.players.map((p) => p.id) : []);
  // Hole cards appear only under hand.result.players (and last.players), and only for showdown players.
  const holesSeen = [];
  JSON.parse(publicJson, (k, val) => {
    if (k === 'hole' && val) holesSeen.push(val);
    return val;
  });
  const lastIds = new Set(w.last?.kind === 'showdown' ? w.last.players.map((p) => p.id) : []);
  assert.equal(holesSeen.length, revealed.size + lastIds.size, 'only showdown hands are public');
  for (const id of ids) {
    const v = m.view(id);
    assert.equal(strip(v), publicJson, `${id}: nothing but 'you' is personal`);
    const you = v.you;
    assert.equal(you.id, id);
    if (dealtHoles[id]) assert.deepEqual(you.hole, dealtHoles[id]);
    const others = ids.filter((o) => o !== id && dealtHoles[o]);
    const youJson = JSON.stringify(you);
    for (const o of others) {
      if (dealtHoles[o].join() === (dealtHoles[id] || []).join()) continue;
      assert.ok(!youJson.includes(`[${dealtHoles[o].join(',')}]`) || revealed.has(o), `${id} sees ${o}'s hole`);
    }
    assert.equal(v.hud.yourTurn, w.hud.actor === id);
  }
  // Board: only what is turned up.
  const n = w.hand.board.length;
  const turned = { 'betting-1': 2, 'betting-2': 3, 'betting-3': 4 }[w.phase];
  if (turned) assert.equal(n, turned);
  else if (w.hand.result?.kind !== 'fold') assert.equal(n, 4);
  else assert.ok([2, 3, 4].includes(n));
}

test('hidden information: every view at every phase leaks nothing', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const n = 2 + (seed % 7);
    const { m, clock, ids } = setup({ n, seed });
    const rng = mulberry32(seed + 100);
    let holes = {};
    let handNo = 0;
    for (let step = 0; step < 400 && !m.over; step++) {
      const w = V(m);
      if (w.hand.no !== handNo) {
        handNo = w.hand.no;
        holes = Object.fromEntries(ids.map((id) => [id, m.view(id).you.hole]).filter(([, h]) => h));
      }
      scanViews(m, ids, holes);
      // Your own hand label uses only the cards you can see.
      for (const id of ids) {
        const you = m.view(id).you;
        if (you.hole) assert.deepEqual(you.hand, bestHand([...you.hole, ...w.hand.board]));
      }
      const id = w.hud.actor;
      if (w.phase.startsWith('betting')) {
        const o = m.view(id).you.options;
        const r = rng();
        if (r < 0.15) ok(m, id, { type: 'fold' });
        else if (r < 0.3 && (o.bet || o.raise)) ok(m, id, { type: o.bet ? 'bet' : 'raise', amount: (o.bet || o.raise).min });
        else ok(m, id, o.check ? { type: 'check' } : { type: 'match' });
      } else if (w.phase === 'calls') {
        const t = TYPES[Math.floor(rng() * TYPES.length)];
        const num = CALLABLE[t][Math.floor(rng() * CALLABLE[t].length)];
        const r = m.act(id, { type: 'call', hand: t, number: num });
        if (!r.ok) ok(m, id, { type: 'pass' });
      } else if (w.phase === 'safety') {
        ok(m, id, { type: 'split', gifts: w.split.suggestion });
      } else clock.advance(SHOWDOWN_MS);
    }
    m.dispose();
  }
});

test('hidden information: the label for your hand ignores board cards not yet turned', () => {
  const { m } = setup({ n: 2, rig: only1({ starter: 'a', hole: { a: [9, 9] }, board: [1, 3, 9, 9] }) });
  assert.deepEqual(m.view('a').you.hand, { type: 'pair', number: 9 });
  assert.equal(m.view('a').you.final, false);
  checkDown(m);
  assert.deepEqual(m.view('a').you.hand, { type: 'quads', number: 9 });
  m.dispose();
});

test('hidden information: no view depends on a board card that is still face down', () => {
  // Three matches dealt alike except for hand 1's face-down cards, played with the same moves.
  // Until a variant's differing card is turned, every view (each seat, the watcher, a stranger)
  // must be identical, then and in every later hand (the "last hand" line included).
  const HOLE = { a: [1, 2], b: [3, 4], c: [5, 6], d: [7, 8], e: [1, 3], f: [2, 4], g: [5, 7], h: [6, 8] };
  const BOARDS = [
    [9, 10, 9, 10],
    [9, 10, 1, 2], // differs from the 3rd card on
    [9, 10, 9, 1], // differs in the 4th card only
  ];
  const HIDDEN_UNTIL = [null, 2, 3]; // board cards a variant shares with the first match
  let compared = 0;
  const stayedHidden = [0, 0, 0];
  for (let seed = 1; seed <= 60; seed++) {
    const n = 2 + (seed % 7);
    const ids = IDS.slice(0, n);
    const hole = Object.fromEntries(ids.map((id) => [id, HOLE[id]]));
    const xs = BOARDS.map((board) => setup({ n, seed, rig: only1({ starter: ids[seed % n], hole, board }) }));
    const alive = [true, true, true];
    const rng = mulberry32(seed * 31);
    let shown1 = 2; // hand 1's board cards turned up
    for (let step = 0; step < 500 && !xs[0].m.over; step++) {
      const base = xs[0].m;
      const w = V(base);
      if (w.hand.no === 1) shown1 = w.hand.board.length;
      for (const k of [1, 2]) {
        if (alive[k] && shown1 > HIDDEN_UNTIL[k]) alive[k] = false;
        if (!alive[k]) continue;
        for (const s of [...ids, null, 'zz']) {
          assert.deepEqual(xs[k].m.view(s), base.view(s), `seed ${seed}, step ${step}, seat ${s}, variant ${k}`);
          compared++;
        }
      }
      // One move, the same in every match still compared.
      const id = w.hud.actor;
      const r = rng();
      let move;
      if (r < 0.06) {
        const who = ids[Math.floor(rng() * n)];
        const state = ['here', 'gone', 'away'][Math.floor(rng() * 3)];
        move = (x) => x.m.presence(who, state);
      } else if (r < 0.15 || !id) move = (x) => x.clock.advance(5000);
      else if (w.phase.startsWith('betting')) {
        const o = base.view(id).you.options;
        const k = rng();
        const range = o.bet || o.raise;
        const a = k < 0.25 ? { type: 'fold' } : k < 0.45 && range ? { type: o.bet ? 'bet' : 'raise', amount: range.min } : { type: o.check ? 'check' : 'match' };
        move = (x) => x.m.act(id, a);
      } else if (w.phase === 'calls') {
        const t = TYPES[Math.floor(rng() * TYPES.length)];
        const num = CALLABLE[t][Math.floor(rng() * CALLABLE[t].length)];
        move = (x) => x.m.act(id, { type: 'call', hand: t, number: num }).ok || x.m.act(id, { type: 'pass' });
      } else if (w.phase === 'safety') {
        const gifts = w.split.suggestion;
        move = (x) => x.m.act(id, { type: 'split', gifts });
      }
      xs.forEach((x, k) => (k === 0 || alive[k]) && move(x));
    }
    alive.forEach((a, k) => a && k && stayedHidden[k]++);
    for (const x of xs) x.m.dispose();
  }
  assert.ok(compared > 5000, `${compared} views compared`);
  // Some hands were won by folds before the cards came up: those matches stayed identical to the end.
  assert.ok(stayedHidden[1] > 0 && stayedHidden[2] > 0, `stayed hidden: ${stayedHidden}`);
});

// ---- HUD and RULES --------------------------------------------------------------------------------

test('hud: every phase the engine emits maps to a rulebook tab; labels and actors', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 6; seed++) {
    const { m, clock, ids } = setup({ n: 3 + (seed % 4), seed, chips: null });
    // Nobody acts: every decision waits out its countdown, so every phase is seen.
    for (let i = 0; i < 400000 && !m.over; i++) {
      // Later on, everyone goes away so the Main Match finishes quickly.
      if (i === 6000) for (const id of ids) m.presence(id, 'away');
      const v = V(m);
      seen.add(v.hud.phase);
      assert.ok(v.hud.phase in rules.phaseToTab, `phase ${v.hud.phase} has a tab`);
      assert.equal(typeof v.hud.label, 'string');
      assert.ok(v.hud.label.length > 0);
      assert.equal(v.hud.round, `Hand ${v.hand.no}`);
      assert.equal(v.hud.waiting, null);
      if (v.hud.phase !== 'over') assert.ok(Number.isFinite(v.hud.deadline) && v.hud.deadline >= clock.now());
      if (['betting-1', 'betting-2', 'betting-3', 'calls', 'safety'].includes(v.hud.phase)) assert.ok(ids.includes(v.hud.actor));
      else assert.equal(v.hud.actor, null);
      clock.advance(1000);
    }
    assert.ok(m.over);
    seen.add(V(m).hud.phase);
    m.dispose();
  }
  for (const p of ['betting-1', 'betting-2', 'betting-3', 'calls', 'showdown', 'over']) assert.ok(seen.has(p), p);
  assert.equal(rules.phaseToTab.lobby, 'overview');
  assert.equal(rules.phaseToTab['betting-1'], 'actions');
  assert.equal(rules.phaseToTab.calls, 'calls');
  assert.match(rules.phaseToTab.showdown, /^scoring/);
  assert.equal(rules.phaseToTab.over, 'end');
});

test('rules: tabs in the fixed order with the two game tabs after Round flow', () => {
  assert.deepEqual(
    rules.tabs.map((t) => t.id),
    ['overview', 'setup', 'turn-order', 'round-flow', 'hand-rankings', 'calls', 'actions', 'scoring', 'edge-cases', 'end'],
  );
  assert.equal(rules.tabs.find((t) => t.id === 'hand-rankings').label, 'Hand rankings');
  assert.equal(rules.tabs.find((t) => t.id === 'calls').label, 'Calls');
  // Names this game must never use, kept in rot13 so this file does not spell them out either.
  const rot13 = (x) => x.replace(/[a-z]/gi, (c) => String.fromCharCode(((c.toLowerCase().charCodeAt(0) - 97 + 13) % 26) + (c < 'a' ? 65 : 97)));
  const banned = new RegExp(['favcr', 'qrivy', 'argsyvk', 'ubyq.?rz', 'rdhngvba uv', 'gvzr nhpgvba', 'erzbir bar'].map(rot13).join('|'), 'i');
  assert.ok(!banned.test(JSON.stringify(rules)));
});

/** The tab ids whose text matches `re`. */
const tabsWith = (re) => rules.tabs.filter((t) => re.test(JSON.stringify(t))).map((t) => t.id);

test('rules: each spec rule is written in exactly one tab', () => {
  const where = [
    [/40 cards/, 'setup'],
    [/60 chips/, 'setup'],
    [/a little lower at bigger tables/, 'setup'],
    [/picked at random/, 'turn-order'],
    [/1 chip in the pot/, 'round-flow'],
    [/shuffled fresh/, 'round-flow'],
    [/Betting round 3/, 'round-flow'],
    [/third board card/, 'round-flow'],
    [/fourth and last board card/, 'round-flow'],
    [/Board cards still face down stay down/, 'round-flow'],
    [/Betting rounds 2 and 3 start/, 'turn-order'],
    [/the round is skipped; the board cards are still turned up/, 'actions'],
    [/best 5 cards from your 6/, 'hand-rankings'],
    [/10 1 2 3 4/, 'hand-rankings'],
    [/several hands of your best type/, 'hand-rankings'],
    [/No kickers/, 'hand-rankings'],
    [/public as soon/, 'calls'],
    [/cannot be called again/, 'calls'],
    [/the caller included/, 'calls'],
    [/does not fall back/, 'calls'],
    [/High card starts at 7/, 'calls'],
    [/smallest stack among the players/, 'actions'],
    [/no side pots/, 'actions'],
    [/At least 1 chip/, 'actions'],
    [/last bet or raise this round/, 'actions'],
    [/must get at least 1/, 'actions'],
    [/best hand that nobody called takes the whole pot/, 'scoring'],
    [/split evenly among all of them/, 'scoring'],
    [/target-many chips are removed/, 'scoring'],
    [/higher single hole card/, 'edge-cases'],
    [/higher total of the two hole cards/, 'edge-cases'],
    [/odd chips are handed out/i, 'edge-cases'],
    [/highest stack goes first/, 'edge-cases'],
    [/Check if you can, otherwise fold/, 'edge-cases'],
    [/30 seconds to come back/, 'edge-cases'],
    [/0 chips after the safety check is bust/, 'end'],
    [/at most one player is neither safe nor bust/, 'end'],
    [/the later you went bust, the higher you rank/, 'end'],
    [/Play again/, 'end'],
  ];
  for (const [re, tab] of where) assert.deepEqual(tabsWith(re), [tab], `${re} belongs in ${tab} only`);
  // The engine's numbers match the text.
  const text = JSON.stringify(rules);
  assert.ok(text.includes(`${ACTION_MS / 1000} s`) && text.includes(`${CALL_MS / 1000} s`) && text.includes(`${SPLIT_MS / 1000} s`));
  assert.ok(text.includes(`${SHOWDOWN_MS / 1000} seconds`) && text.includes(`${FOLDED_MS / 1000} seconds`));
});

test('rules: the target table is the engine’s, and the goal matches how the match ranks', () => {
  const sec = rules.tabs.find((t) => t.id === 'setup').sections.find((s) => s.heading === 'The target');
  const rows = Object.fromEntries(sec.table.rows);
  assert.deepEqual(rows, { '2 to 5': '100', 6: '95', 7: '93', 8: '91' });
  for (const n of [2, 3, 4, 5]) assert.equal(String(targetFor(n)), rows['2 to 5']);
  for (const n of [6, 7, 8]) assert.equal(String(targetFor(n)), rows[n]);
  // Above 75, the last player still in ranks above every bust player: nothing says they lose.
  assert.ok(!/last player who is not safe loses/i.test(JSON.stringify(rules)));
});

test('rules: every "?" hint on the play screen points at a real tab and section', () => {
  const src = fs.readFileSync(new URL('../public/client.js', import.meta.url), 'utf8');
  const hints = [...src.matchAll(/ctx\.hint\(\s*'([^']+)'\s*,\s*(null|'([^']+)')/g)].map((x) => [x[1], x[3] || null]);
  assert.ok(hints.length >= 4, 'found the hints');
  const slug = (s) =>
    String(s)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  for (const [tabId, secId] of hints) {
    const tab = rules.tabs.find((t) => t.id === tabId);
    assert.ok(tab, `hint tab ${tabId}`);
    if (secId) assert.ok(tab.sections.some((s) => (s.id || slug(s.heading)) === secId), `hint section ${tabId}/${secId}`);
  }
});

// ---- FUZZ ---------------------------------------------------------------------------------------------

const GARBAGE = [
  null,
  undefined,
  0,
  'check',
  [],
  {},
  { type: 5 },
  { type: 'nope' },
  { type: 'bet', amount: -3 },
  { type: 'bet', amount: 1e9 },
  { type: 'bet', amount: NaN },
  { type: 'bet', amount: '2' },
  { type: 'raise', amount: 2.5 },
  { type: 'raise', amount: null },
  { type: 'call', hand: 'straight', number: 3 },
  { type: 'call', hand: 'high', number: 6 },
  { type: 'call', hand: '__proto__', number: 1 },
  { type: 'call', hand: 'pair', number: '5' },
  { type: 'call', hand: null },
  { type: 'split', gifts: null },
  { type: 'split', gifts: 'all' },
  { type: 'split', gifts: { toString: 3 } },
  { type: 'split', gifts: JSON.parse('{"__proto__": 2}') },
  { type: 'split', gifts: { a: 1e9 } },
  { type: 'split', gifts: { b: -1, c: 100 } },
  { type: '__proto__' },
  { type: 'constructor' },
  { type: 'toString' },
];

function invariants(m, n, ids, clock) {
  const v = V(m);
  const T = v.target;
  const safe = v.players.filter((p) => p.status === 'safe').length;
  const onTable = sum(v.players.map((p) => p.chips));
  for (const p of v.players) {
    assert.ok(Number.isInteger(p.chips) && p.chips >= 0, `chips ${p.id} ${p.chips}`);
    if (p.status !== 'active') assert.equal(p.chips, 0);
    if (p.dealt) assert.ok(p.commit <= v.hand.cap, 'commit within the cap');
  }
  let total = onTable + T * safe;
  if (v.phase.startsWith('betting') || v.phase === 'calls') total += v.hand.pot;
  if (v.phase === 'safety') total += v.split.surplus;
  assert.equal(total, START_CHIPS * n, `chips conserved in ${v.phase}`);
  // Cards: 2 hole each for the dealt, a legal board, at most four of each value.
  const cards = [...v.hand.board];
  for (const id of ids) {
    const you = m.view(id).you;
    if (P(m, id).dealt) {
      assert.equal(you.hole.length, 2);
      cards.push(...you.hole);
    } else assert.equal(you.hole, null);
  }
  for (let x = 1; x <= 10; x++) assert.ok(cards.filter((c) => c === x).length <= 4);
  const turned = { 'betting-1': 2, 'betting-2': 3, 'betting-3': 4, calls: 4 }[v.phase];
  if (turned) assert.equal(v.hand.board.length, turned, `board in ${v.phase}`);
  else assert.ok([2, 3, 4].includes(v.hand.board.length));
  assert.ok(v.hud.phase in rules.phaseToTab);
  if (v.hud.phase !== 'over') assert.ok(v.hud.deadline >= clock.now(), 'deadline in the future');
  // Pot never negative; a betting actor is in the hand.
  assert.ok(v.hand.pot >= 0);
  if (v.phase.startsWith('betting')) assert.ok(P(m, v.hud.actor).inHand);
  // The match is over exactly when at most one player is still at the table.
  const left = v.players.filter((p) => p.status === 'active').length;
  if (m.over) assert.ok(left <= 1);
}

test('fuzz: thousands of random and garbage actions never throw, chips and cards stay sound, all-away ends', () => {
  const errs = [];
  const orig = console.error;
  console.error = (...args) => errs.push(args.map(String).join(' '));
  try {
    for (let seed = 1; seed <= 24; seed++) {
      const n = 2 + (seed % 7);
      const rng = mulberry32(seed * 7919);
      const { m, clock, ids } = setup({ n, seed });
      const seatsPlus = [...ids, 'zz', null, undefined, '__proto__', 'toString'];
      const pick = (xs) => xs[Math.floor(rng() * xs.length)];
      for (let step = 0; step < 2500 && !m.over; step++) {
        const r = rng();
        const v = V(m);
        if (r < 0.55 && v.hud.actor) {
          const id = v.hud.actor;
          const you = m.view(id).you;
          let a;
          if (v.phase.startsWith('betting')) {
            const o = you.options;
            const range = o.bet || o.raise;
            const k = rng();
            if (k < 0.12) a = { type: 'fold' };
            else if (k < 0.45 && range) a = { type: o.bet ? 'bet' : 'raise', amount: range.min - 1 + Math.floor(rng() * (range.max - range.min + 3)) };
            else a = o.check ? { type: 'check' } : { type: 'match' };
          } else if (v.phase === 'calls') {
            a = rng() < 0.3 ? { type: 'pass' } : { type: 'call', hand: pick(TYPES), number: Math.floor(rng() * 12) };
          } else if (v.phase === 'safety') {
            if (rng() < 0.5) a = { type: 'split', gifts: v.split.suggestion };
            else {
              const gifts = {};
              let left = v.split.surplus;
              for (const rcp of v.split.recipients) {
                const g = Math.floor(rng() * (left + 1));
                gifts[rcp.id] = g;
                left -= g;
              }
              a = { type: 'split', gifts };
            }
          }
          const res = m.act(id, a);
          assert.equal(typeof res.ok, 'boolean');
          if (!res.ok) assert.equal(typeof res.error, 'string');
        } else if (r < 0.75) {
          const res = m.act(pick(seatsPlus), pick(GARBAGE));
          assert.equal(res.ok, false);
          assert.equal(typeof res.error, 'string');
        } else if (r < 0.82) {
          m.presence(pick(seatsPlus), pick(['here', 'gone', 'away', 'away', 'bogus']));
        } else {
          clock.advance(Math.floor(rng() * 32000));
        }
        // Views for anyone never throw.
        for (const s of seatsPlus) m.view(s);
        invariants(m, n, ids, clock);
      }
      for (const id of ids) m.presence(id, 'away');
      for (let i = 0; i < 2e6 && !m.over; i++) {
        clock.advance(1000);
        if (i % 50 === 0) invariants(m, n, ids, clock);
      }
      assert.ok(m.over, `seed ${seed}: everyone away still reaches the end`);
      invariants(m, n, ids, clock);
      const res = m.results();
      assert.equal(res.rows.length, n);
      assert.deepEqual(new Set(res.rows.map((r) => r.id)), new Set(ids));
      assert.equal(res.rows[0].place, 1);
      for (let i = 1; i < res.rows.length; i++) assert.ok(res.rows[i].place >= res.rows[i - 1].place);
      for (const c of res.columns) assert.ok(c.key && c.label);
      assert.equal(clock.pending, 0);
      m.dispose();
    }
  } finally {
    console.error = orig;
  }
  assert.deepEqual(errs, [], 'no internal errors were swallowed');
});

test('whole matches at the real targets: bold betting gets players safe, chips are conserved at every step', () => {
  let safes = 0;
  for (let seed = 1; seed <= 42; seed++) {
    const n = 2 + (seed % 7);
    const { m, clock, ids } = setup({ n, seed });
    const rng = mulberry32(seed + 999);
    for (let step = 0; step < 20000 && !m.over; step++) {
      invariants(m, n, ids, clock);
      const v = V(m);
      assert.equal(v.target, targetFor(n), 'the target never changes');
      const id = v.hud.actor;
      if (!id) clock.advance(SHOWDOWN_MS);
      else if (v.phase.startsWith('betting')) {
        const o = m.view(id).you.options;
        const range = o.bet || o.raise;
        const k = rng();
        if (k < 0.1) ok(m, id, { type: 'fold' });
        else if (k < 0.5 && range) ok(m, id, { type: o.bet ? 'bet' : 'raise', amount: range.max });
        else ok(m, id, o.check ? { type: 'check' } : { type: 'match' });
      } else if (v.phase === 'calls') ok(m, id, { type: 'pass' });
      else ok(m, id, { type: 'split', gifts: v.split.suggestion });
    }
    assert.ok(m.over, `seed ${seed}: the match ends`);
    invariants(m, n, ids, clock);
    for (const r of m.results().rows) {
      if (r.finish !== 'Safe') continue;
      safes++;
      assert.ok(r.chips >= targetFor(n));
    }
    m.dispose();
  }
  assert.ok(safes >= 42, `${safes} players got safe`);
});
