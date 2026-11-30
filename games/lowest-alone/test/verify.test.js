// Lowest Alone: an independent check of every rule in the spec, line by line, plus a hidden-
// information scan of every view at every step, timer and presence semantics, and a seeded fuzz of
// act(), presence() and the clock. Driven directly with FakeClock and seeded randomness.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32 } from '../../../lib/random.js';
import { createMatch, ROUNDS, CYCLE, SELECT_MS, CHOOSE_MS, RESULT_MS } from '../engine.js';
import rules from '../rules.js';

const FULL = [1, 2, 3, 4, 5, 6, 7, 8];
const PHASES = ['select', 'choose', 'result', 'over'];

/**
 * A match whose clock wraps every timer callback, so a test can prove onChange() follows every
 * change a timer makes.
 */
function mk(n = 4, seed = 7, rng = null) {
  const fake = new FakeClock();
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  const seats = ids.map((id, i) => ({ id, name: `Player ${i}` }));
  let changes = 0;
  let m = null;
  const snap = () => JSON.stringify([null, ...ids].map((id) => m.view(id)));
  const silent = []; // timer callbacks that changed a view without calling onChange
  const clock = {
    now: fake.now,
    clearTimeout: fake.clearTimeout,
    setTimeout: (fn, ms) =>
      fake.setTimeout(() => {
        const before = snap();
        const c = changes;
        fn();
        if (snap() !== before && changes === c) silent.push(new Error('timer changed state without onChange').stack);
      }, ms),
  };
  m = createMatch({ seats, settings: {}, clock, rng: rng || mulberry32(seed), onChange: () => changes++ });
  return { m, clock: fake, ids, silent, changes: () => changes };
}

const ok = (res) => assert.deepEqual(res, { ok: true });
const bad = (res) => {
  assert.equal(res.ok, false);
  assert.equal(typeof res.error, 'string');
  assert.ok(res.error.length > 0 && res.error.length < 80, `short error: ${res.error}`);
};
const pub = (m, id) => m.view(null).players.find((p) => p.id === id);

/** Lock in for everyone still placing: their two lowest cards, lower LEFT (or given cards). */
function selectAll(m, ids, cards = {}) {
  for (const id of ids) {
    const v = m.view(id);
    if (v.phase !== 'select' || v.you.sel) continue;
    const [l, r] = cards[id] || v.you.hand;
    ok(m.act(id, { type: 'select', left: l, right: r }));
  }
}
function chooseAll(m, ids, sides = {}) {
  for (const id of ids) {
    const v = m.view(id);
    if (v.phase !== 'choose' || v.you.choice) continue;
    ok(m.act(id, { type: 'choose', side: sides[id] || 'left' }));
  }
}
/** Hand, box and discards together are always exactly 1–8, with no overlaps. */
function assertCardsAccounted(m, ids) {
  for (const id of ids) {
    const v = m.view(id);
    const me = v.players.find((p) => p.id === id);
    const all = [...v.you.hand, ...(me.box == null ? [] : [me.box]), ...me.discards].sort((a, b) => a - b);
    assert.deepEqual(all, FULL, `${id}: hand ${v.you.hand} box ${me.box} discards ${me.discards}`);
  }
}

// ==== SETUP ========================================================================================

test('spec setup: hand 1–8 each, 18 rounds in cycles of 6, empty holding box, 3–8 players', () => {
  assert.equal(ROUNDS, 18);
  assert.equal(CYCLE, 6);
  for (const n of [3, 8]) {
    const { m, ids } = mk(n);
    for (const id of ids) {
      const v = m.view(id);
      assert.deepEqual(v.you.hand, FULL);
      const me = v.players.find((p) => p.id === id);
      assert.equal(me.box, null);
      assert.deepEqual(me.discards, []);
      assert.equal(me.points + me.tokens, 0);
    }
    assert.equal(m.view(null).players.length, n);
    m.dispose();
  }
});

// ==== ROUND FLOW ===================================================================================

test('spec 1: Select lasts 30 s, from an absolute server deadline that other players acting never moves', () => {
  const { m, clock, ids } = mk(4);
  const t0 = clock.now();
  assert.equal(m.view(null).hud.deadline, t0 + 30_000);
  assert.equal(SELECT_MS, 30_000);
  clock.advance(10_000);
  ok(m.act('p0', { type: 'select', left: 1, right: 2 }));
  assert.equal(m.view('p1').hud.deadline, t0 + 30_000, 'deadline is absolute and unchanged');
  clock.advance(19_999);
  assert.equal(m.view(null).phase, 'select');
  clock.advance(1);
  assert.equal(m.view(null).phase, 'choose');
  m.dispose();
});

test('spec 1: selection validation in round 2 (box card, discarded card, duplicates, outside 1–8)', () => {
  const { m, clock, ids } = mk(3);
  selectAll(m, ids, { p0: [3, 6] });
  chooseAll(m, ids, { p0: 'left' });
  clock.advance(RESULT_MS);
  assert.equal(m.view(null).round, 2);
  assert.deepEqual(m.view('p0').you.hand, [1, 2, 4, 5, 7, 8], 'box card 6 and discarded 3 are out of hand');
  bad(m.act('p0', { type: 'select', left: 6, right: 1 }));
  bad(m.act('p0', { type: 'select', left: 1, right: 6 }));
  bad(m.act('p0', { type: 'select', left: 3, right: 1 }));
  bad(m.act('p0', { type: 'select', left: 1, right: 1 }));
  bad(m.act('p0', { type: 'select', left: 0, right: 1 }));
  bad(m.act('p0', { type: 'select', left: 9, right: 1 }));
  bad(m.act('p0', { type: 'select', left: -1, right: 1 }));
  bad(m.act('p0', { type: 'select', left: 1.5, right: 2 }));
  bad(m.act('p0', { type: 'select', left: '1', right: '2' }));
  bad(m.act('p0', { type: 'select', left: null, right: 2 }));
  bad(m.act('p0', { type: 'select', left: NaN, right: 2 }));
  bad(m.act('p0', { type: 'select', left: Infinity, right: 2 }));
  assert.equal(m.view('p0').you.sel, null, 'nothing was locked by the bad tries');
  ok(m.act('p0', { type: 'select', left: 8, right: 1 }));
  assert.deepEqual(m.view('p0').you.sel, { left: 8, right: 1 }, 'the slots are kept as sent');
  m.dispose();
});

test('spec 1: select timeout = 2 random legal cards (from hand only), for each unlocked player, with both slots used', () => {
  const seen = new Map();
  const sides = new Set();
  for (let seed = 1; seed <= 300; seed++) {
    const { m, clock, ids } = mk(3, seed);
    // Round 1 with fixed plays so round 2 has a box (6) and a discard (3) for p0.
    selectAll(m, ids, { p0: [3, 6] });
    chooseAll(m, ids, { p0: 'left' });
    clock.advance(RESULT_MS);
    ok(m.act('p1', { type: 'select', left: 4, right: 5 }));
    clock.advance(SELECT_MS);
    const v = m.view('p0');
    assert.equal(v.phase, 'choose');
    const sel = v.you.sel;
    assert.notEqual(sel.left, sel.right);
    for (const n of [sel.left, sel.right]) {
      assert.ok([1, 2, 4, 5, 7, 8].includes(n), `legal card ${n}`);
      seen.set(n, (seen.get(n) || 0) + 1);
    }
    sides.add(`${Math.min(sel.left, sel.right) === sel.left ? 'low-left' : 'low-right'}`);
    assert.deepEqual(m.view('p1').you.sel, { left: 4, right: 5 }, 'a locked-in player keeps their cards');
    assert.equal(pub(m, 'p0').random.cards, true, 'marked random after the reveal');
    assert.equal(pub(m, 'p1').random.cards, false);
    m.dispose();
  }
  assert.deepEqual([...seen.keys()].sort(), [1, 2, 4, 5, 7, 8], 'every legal card can come up');
  assert.equal(sides.size, 2, 'random slots, not always lower LEFT');
});

test('spec 2: all placed cards flip face up at the same moment, for every viewer', () => {
  const { m, ids } = mk(4);
  const cards = { p0: [1, 5], p1: [2, 6], p2: [3, 7], p3: [4, 8] };
  for (const id of ids.slice(0, 3)) {
    ok(m.act(id, { type: 'select', left: cards[id][0], right: cards[id][1] }));
    for (const viewer of [null, ...ids]) for (const p of m.view(viewer).players) assert.equal(p.cards, null, 'nothing shows before everyone is in');
  }
  ok(m.act('p3', { type: 'select', left: 4, right: 8 }));
  for (const viewer of [null, ...ids]) {
    const v = m.view(viewer);
    assert.equal(v.phase, 'choose');
    assert.deepEqual(
      v.players.map((p) => [p.cards.left, p.cards.right]),
      ids.map((id) => cards[id]),
    );
  }
  m.dispose();
});

test('spec 3: Choose lasts 20 s from the reveal; timeout = a random side, both sides possible', () => {
  const sidesSeen = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const { m, clock, ids } = mk(3, seed);
    clock.advance(5_000);
    selectAll(m, ids);
    const t = clock.now();
    assert.equal(m.view(null).hud.deadline, t + 20_000);
    assert.equal(CHOOSE_MS, 20_000);
    ok(m.act('p0', { type: 'choose', side: 'right' }));
    clock.advance(19_999);
    assert.equal(m.view(null).phase, 'choose');
    clock.advance(1);
    const v = m.view(null);
    assert.equal(v.phase, 'result');
    assert.equal(v.players[0].choice, 'right', 'a made choice is kept');
    assert.equal(v.players[0].random.choice, false);
    for (const p of v.players.slice(1)) {
      assert.ok(['left', 'right'].includes(p.choice));
      assert.equal(p.played, p.cards[p.choice]);
      assert.equal(p.random.choice, true);
      sidesSeen.add(p.choice);
    }
    m.dispose();
  }
  assert.equal(sidesSeen.size, 2);
});

test('spec 4: choices stay hidden until all are in, then show at the same moment', () => {
  const { m, ids } = mk(3);
  selectAll(m, ids);
  ok(m.act('p0', { type: 'choose', side: 'right' }));
  ok(m.act('p1', { type: 'choose', side: 'left' }));
  for (const viewer of [null, ...ids]) {
    const v = m.view(viewer);
    assert.equal(v.result, null);
    for (const p of v.players) {
      assert.equal(p.choice, null);
      assert.equal(p.played, null);
    }
  }
  ok(m.act('p2', { type: 'choose', side: 'right' }));
  for (const viewer of [null, ...ids]) {
    assert.deepEqual(
      m.view(viewer).players.map((p) => p.choice),
      ['right', 'left', 'right'],
    );
  }
  m.dispose();
});

test('spec 5: resolve with cancellations: the lowest number left wins its value in points plus 1 token', () => {
  const { m, ids } = mk(6);
  // played: 1, 1, 2, 2, 4, 6 -> 1s and 2s cancel; 4 wins.
  const plays = { p0: [1, 8], p1: [8, 1], p2: [2, 7], p3: [7, 2], p4: [4, 3], p5: [6, 5] };
  selectAll(m, ids, plays);
  chooseAll(m, ids, { p0: 'left', p1: 'right', p2: 'left', p3: 'right', p4: 'left', p5: 'left' });
  const v = m.view(null);
  assert.equal(v.result.winner, 'p4');
  assert.equal(v.result.number, 4);
  assert.deepEqual(v.result.cancelled, [1, 2]);
  assert.deepEqual(
    v.players.map((p) => [p.points, p.tokens]),
    [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
      [4, 1],
      [0, 0],
    ],
  );
  // The unplayed cards (8, 7, 3, 5) never count: 8 placed by p0 does not cancel anything.
  assert.deepEqual(
    v.result.tally.map((t) => t.number),
    [1, 2, 4, 6],
  );
  m.dispose();
});

test('spec 5: three or more of the same number cancel too; all cancelled = no winner, no points', () => {
  const { m, clock, ids } = mk(5);
  selectAll(m, ids, { p0: [5, 1], p1: [5, 2], p2: [5, 3], p3: [7, 4], p4: [7, 6] });
  chooseAll(m, ids);
  const v = m.view(null);
  assert.equal(v.result.winner, null);
  assert.equal(v.result.number, null);
  assert.deepEqual(v.result.cancelled, [5, 7]);
  for (const p of v.players) assert.equal(p.points + p.tokens, 0);
  clock.advance(RESULT_MS);
  assert.deepEqual(m.view(null).history[0], { round: 1, winner: null, number: null, cancelled: [5, 7] });
  m.dispose();
});

test('spec 5: a high number wins when every lower played number cancels (8 points)', () => {
  const { m, ids } = mk(3);
  selectAll(m, ids, { p0: [1, 2], p1: [1, 3], p2: [8, 4] });
  chooseAll(m, ids);
  const w = pub(m, 'p2');
  assert.equal(w.points, 8);
  assert.equal(w.tokens, 1);
  assert.equal(w.total, 9);
  m.dispose();
});

test('spec 6: cleanup per player: played discarded, box card back to hand, unplayed into the box', () => {
  const { m, clock, ids } = mk(3);
  selectAll(m, ids, { p0: [2, 6], p1: [1, 7], p2: [3, 4] });
  chooseAll(m, ids, { p0: 'left', p1: 'right', p2: 'right' });
  assert.equal(pub(m, 'p0').box, 6);
  assert.deepEqual(pub(m, 'p0').discards, [2]);
  assert.deepEqual(m.view('p0').you.hand, [1, 3, 4, 5, 7, 8]);
  clock.advance(RESULT_MS);
  // Round 2: p0 plays 8 and boxes 1; the boxed 6 returns to hand.
  selectAll(m, ids, { p0: [1, 8] });
  chooseAll(m, ids, { p0: 'right' });
  assert.equal(pub(m, 'p0').box, 1);
  assert.deepEqual(pub(m, 'p0').discards, [2, 8]);
  assert.deepEqual(m.view('p0').you.hand, [3, 4, 5, 6, 7]);
  assertCardsAccounted(m, ids);
  clock.advance(RESULT_MS);
  // Round 3: the 1 is boxed (unavailable next round only), the 6 is back and selectable.
  bad(m.act('p0', { type: 'select', left: 1, right: 3 }));
  ok(m.act('p0', { type: 'select', left: 6, right: 3 }));
  m.dispose();
});

test('cycle: selectable counts 8, 6, 5, 4, 3, 2; round 6 is forced; fresh hands and empty boxes after rounds 6 and 12', () => {
  const { m, clock, ids } = mk(3, 11);
  let points = null;
  for (let r = 1; r <= 18; r++) {
    const v = m.view('p0');
    const cr = ((r - 1) % 6) + 1;
    assert.equal(v.round, r);
    assert.equal(v.cycle, Math.ceil(r / 6));
    assert.equal(v.hud.round, `Round ${r} of 18 · Cycle ${Math.ceil(r / 6)}`);
    assert.equal(v.you.hand.length, [8, 6, 5, 4, 3, 2][cr - 1], `round ${r}`);
    if (cr === 1) {
      for (const id of ids) {
        assert.deepEqual(m.view(id).you.hand, FULL);
        assert.equal(pub(m, id).box, null);
        assert.deepEqual(pub(m, id).discards, []);
      }
      if (points) assert.deepEqual(m.view(null).players.map((p) => [p.points, p.tokens]), points, 'points and tokens carry over');
    }
    if (cr === 6) {
      assert.equal(v.phase, 'choose', 'forced round starts at Choose');
      for (const id of ids) {
        const me = m.view(id).you;
        assert.equal(me.forced, true);
        assert.deepEqual([me.sel.left, me.sel.right], me.hand, 'both remaining cards, lower LEFT');
      }
      assert.equal(m.view(null).hud.deadline, clock.now() + CHOOSE_MS);
    } else {
      assert.equal(v.phase, 'select');
      selectAll(m, ids);
    }
    chooseAll(m, ids, { p0: r % 2 ? 'left' : 'right', p1: 'right', p2: 'left' });
    assertCardsAccounted(m, ids);
    if (cr === 6) {
      for (const id of ids) {
        assert.equal(m.view(id).you.hand.length, 1);
        assert.equal(pub(m, id).discards.length, 6);
      }
    }
    points = m.view(null).players.map((p) => [p.points, p.tokens]);
    clock.advance(RESULT_MS);
  }
  assert.equal(m.over, true);
  m.dispose();
});

// ==== PUBLIC INFORMATION / HIDDEN INFORMATION ======================================================

/** Paths where two JSON values differ. */
function diff(a, b, path = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap((k) => diff(a[k], b[k], `${path}.${k}`));
  }
  return [path];
}

test('hidden: an action that does not end a step changes nothing anyone else can see but "done" and "waiting"', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const rng = mulberry32(seed * 7919);
    const n = 3 + Math.floor(rng() * 6);
    const { m, clock, ids } = mk(n, seed);
    while (!m.over) {
      const v = m.view(null);
      const owed = v.hud.waiting || [];
      if (owed.length >= 2) {
        // Act for one player who is not the last one: every other viewer's view may only change
        // in that player's done flag and in hud.waiting.
        const actor = owed[Math.floor(rng() * owed.length)];
        const others = [null, ...ids.filter((x) => x !== actor)];
        const before = others.map((x) => m.view(x));
        const mine = m.view(actor);
        if (v.phase === 'select') {
          const hand = mine.you.hand;
          const i = Math.floor(rng() * hand.length);
          let j = Math.floor(rng() * (hand.length - 1));
          if (j >= i) j++;
          ok(m.act(actor, { type: 'select', left: hand[i], right: hand[j] }));
        } else ok(m.act(actor, { type: 'choose', side: rng() < 0.5 ? 'left' : 'right' }));
        const idx = ids.indexOf(actor);
        others.forEach((x, k) => {
          const d = diff(before[k], m.view(x));
          const allowed = new Set([`.players.${idx}.done`, '.hud.waiting']);
          for (const path of d) assert.ok(allowed.has(path) || path.startsWith('.hud.waiting.'), `seed ${seed}: viewer ${x} saw ${path} change`);
        });
      } else if (owed.length === 1) {
        if (v.phase === 'select') {
          const hand = m.view(owed[0]).you.hand;
          ok(m.act(owed[0], { type: 'select', left: hand[0], right: hand[hand.length - 1] }));
        } else ok(m.act(owed[0], { type: 'choose', side: 'left' }));
      } else clock.advance(RESULT_MS);
    }
    m.dispose();
  }
});

/** Everything a viewer may see, checked against the true state the test tracks. */
function scanView(m, viewer, ids, truth) {
  const v = m.view(viewer);
  assert.ok(PHASES.includes(v.phase));
  assert.ok(PHASES.includes(v.hud.phase));
  const json = JSON.stringify(v);
  // Hands only in "you", and only your own.
  if (viewer == null) assert.equal(v.you, null);
  else assert.equal(v.you.id, viewer);
  for (const p of v.players) {
    assert.deepEqual(
      Object.keys(p).sort(),
      ['box', 'cards', 'choice', 'discards', 'done', 'id', 'lastWin', 'name', 'played', 'points', 'random', 'tokens', 'total'],
      'no extra (hidden) fields in a public row',
    );
    if (v.phase === 'select') {
      assert.equal(p.cards, null);
      assert.equal(p.random.cards, false);
    }
    if (v.phase === 'select' || v.phase === 'choose') {
      assert.equal(p.choice, null);
      assert.equal(p.played, null);
      assert.equal(p.random.choice, false);
    }
  }
  if (v.phase === 'select' || v.phase === 'choose') assert.equal(v.result, null);
  // No other player's hand, selection or choice anywhere outside its public slot.
  assert.ok(!/"hand"/.test(JSON.stringify(v.players)) && !/"sel"/.test(JSON.stringify(v.players)));
  assert.ok(!json.includes('"selBy"') && !json.includes('"choiceBy"') && !json.includes('"presence"'));
  // Public at all times: every player's points, tokens, discards and box.
  for (const p of v.players) {
    const t = truth.get(p.id);
    assert.equal(p.points, t.points);
    assert.equal(p.tokens, t.tokens);
  }
  // The hud never names hidden things; yourTurn only for a seat that owes something.
  if (viewer == null) assert.equal(v.hud.yourTurn, false);
  return v;
}

test('hidden: scan every view (each seat and a watcher) at every step of random full games', () => {
  for (let seed = 1; seed <= 15; seed++) {
    const rng = mulberry32(seed);
    const n = 3 + (seed % 6);
    const { m, clock, ids } = mk(n, seed);
    const truth = new Map(ids.map((id) => [id, { points: 0, tokens: 0 }]));
    let guard = 0;
    while (!m.over && guard++ < 10_000) {
      const v = m.view(null);
      if (v.phase === 'result') {
        // The test's own score keeping, from the round's result (once per round).
        const key = `r${v.round}`;
        if (v.result.winner && !truth.has(key)) {
          truth.set(key, true);
          const t = truth.get(v.result.winner);
          t.points += v.result.number;
          t.tokens += 1;
        }
        for (const x of [null, ...ids]) scanView(m, x, ids, truth);
        clock.advance(RESULT_MS);
        continue;
      }
      for (const x of [null, ...ids]) scanView(m, x, ids, truth);
      const owed = v.hud.waiting;
      const r = rng();
      if (r < 0.1) clock.advance(v.hud.deadline - clock.now()); // a timeout
      else {
        const id = owed[Math.floor(rng() * owed.length)];
        if (v.phase === 'select') {
          const hand = m.view(id).you.hand;
          const sh = hand.slice().sort(() => rng() - 0.5);
          ok(m.act(id, { type: 'select', left: sh[0], right: sh[1] }));
        } else ok(m.act(id, { type: 'choose', side: rng() < 0.5 ? 'left' : 'right' }));
      }
    }
    assert.equal(m.over, true);
    for (const x of [null, ...ids]) scanView(m, x, ids, truth);
    m.dispose();
  }
});

test('public at all times: points, tokens, discards and box cards of every player are in every view', () => {
  const { m, clock, ids } = mk(3);
  selectAll(m, ids, { p0: [1, 5], p1: [2, 6], p2: [3, 7] });
  chooseAll(m, ids);
  clock.advance(RESULT_MS);
  for (const phase of ['select', 'choose']) {
    for (const viewer of [null, ...ids]) {
      const v = m.view(viewer);
      assert.equal(v.phase, phase);
      assert.deepEqual(
        v.players.map((p) => [p.points, p.tokens, p.box, p.discards]),
        [
          [1, 1, 5, [1]],
          [0, 0, 6, [2]],
          [0, 0, 7, [3]],
        ],
      );
    }
    if (phase === 'select') selectAll(m, ids);
  }
  m.dispose();
});

// ==== END ===========================================================================================

/** Play a whole match with given plays per round: fn(round, ids) -> { cards, sides }. */
function playMatch(n, fn) {
  const { m, clock, ids } = mk(n, 3);
  for (let r = 1; r <= ROUNDS; r++) {
    const { cards = {}, sides = {} } = fn(r, ids, m) || {};
    if (m.view(null).phase === 'select') selectAll(m, ids, cards);
    chooseAll(m, ids, sides);
    clock.advance(RESULT_MS);
  }
  return { m, clock, ids };
}

test('end: the match ends after round 18; final score = points + 1 per token; results ranked', () => {
  const { m, ids } = playMatch(3, (r, ids, m) => {
    // p0 always plays its lowest card alone; p1 and p2 always play the same card (cancel).
    const h0 = m.view('p0').you.hand;
    const h1 = m.view('p1').you.hand;
    const h2 = m.view('p2').you.hand;
    return { sides: { p0: 'left', p1: 'right', p2: 'right' }, cards: { p0: [h0[0], h0[1]], p1: [h1[0], h1[1]], p2: [h2[0], h2[1]] } };
  });
  assert.equal(m.over, true);
  const v = m.view(null);
  assert.equal(v.phase, 'over');
  assert.equal(v.hud.deadline, null);
  assert.equal(v.hud.phase, 'over');
  const res = m.results();
  const total = (id) => res.rows.find((r) => r.id === id).total;
  for (const p of v.players) assert.equal(total(p.id), p.points + p.tokens);
  for (let i = 1; i < res.rows.length; i++) assert.ok(res.rows[i - 1].total >= res.rows[i].total);
  assert.deepEqual(
    res.columns.map((c) => c.key),
    ['total', 'points', 'tokens', 'lastWin'],
  );
  assert.equal(m.act('p0', { type: 'select', left: 1, right: 2 }).ok, false, 'no actions after the end');
  m.dispose();
});

/**
 * A scripted 4-player match. Rounds 1–5 of each cycle: everyone places their two highest cards
 * and plays the higher one (so everyone's hand is the same and everything cancels), which leaves
 * 1 and 3 for the forced last round of each cycle. `last[c]` gives each player's side in that
 * round of cycle c (left = 1, right = 3).
 */
function scripted(last) {
  const n = 4;
  const { m, clock, ids } = mk(n, 5);
  for (let r = 1; r <= ROUNDS; r++) {
    const cr = ((r - 1) % CYCLE) + 1;
    if (cr < CYCLE) {
      const cards = {};
      for (const id of ids) {
        const h = m.view(id).you.hand;
        cards[id] = [h[h.length - 1], h[h.length - 2]];
      }
      selectAll(m, ids, cards);
      chooseAll(m, ids, {});
      assert.equal(m.view(null).result.winner, null, `round ${r} cancels`);
    } else {
      for (const id of ids) assert.deepEqual(m.view(id).you.sel, { left: 1, right: 3 }, `round ${r} is forced 1 / 3`);
      chooseAll(m, ids, last[Math.ceil(r / CYCLE) - 1]);
    }
    clock.advance(RESULT_MS);
  }
  assert.equal(m.over, true);
  return { m, res: m.results() };
}

test('end: tie on final score -> more tokens ranks higher (even over a more recent win); never-winners share a place', () => {
  const { m, res } = scripted([
    { p0: 'right', p1: 'left', p2: 'right', p3: 'right' }, // round 6: p1 alone on 1 -> +1, 1 token
    { p0: 'right', p1: 'left', p2: 'right', p3: 'right' }, // round 12: p1 again -> total 4, 2 tokens
    { p0: 'right', p1: 'left', p2: 'left', p3: 'left' }, // round 18: 1s cancel; p0 alone on 3 -> total 4, 1 token
  ]);
  assert.deepEqual(
    res.rows.map((r) => [r.id, r.place, r.total, r.points, r.tokens, r.lastWin]),
    [
      ['p1', 1, 4, 2, 2, 'Round 12'],
      ['p0', 2, 4, 3, 1, 'Round 18'],
      ['p2', 3, 0, 0, 0, '–'],
      ['p3', 3, 0, 0, 0, '–'],
    ],
  );
  m.dispose();
});

test('end: tie on score and tokens -> the most recent round win ranks higher', () => {
  const { m, res } = scripted([
    { p0: 'left', p1: 'right', p2: 'right', p3: 'right' }, // round 6: p0 wins with 1
    { p0: 'right', p1: 'left', p2: 'right', p3: 'right' }, // round 12: p1 wins with 1
    { p0: 'left', p1: 'left', p2: 'left', p3: 'left' }, // round 18: everything cancels
  ]);
  assert.deepEqual(
    res.rows.map((r) => [r.id, r.place, r.total, r.tokens, r.lastWin]),
    [
      ['p1', 1, 2, 1, 'Round 12'],
      ['p0', 2, 2, 1, 'Round 6'],
      ['p2', 3, 0, 0, '–'],
      ['p3', 3, 0, 0, '–'],
    ],
  );
  m.dispose();
});

test('end: nobody ever won -> everyone shares first place', () => {
  const all = { p0: 'left', p1: 'left', p2: 'left', p3: 'left' };
  const { m, res } = scripted([all, all, all]);
  assert.deepEqual(
    res.rows.map((r) => r.place),
    [1, 1, 1, 1],
  );
  m.dispose();
});

// ==== TIMERS AND PRESENCE ===========================================================================

test('timers: every deadline is absolute server time, set from the clock at the start of each step', () => {
  const { m, clock, ids } = mk(3);
  const t0 = clock.now();
  assert.equal(m.view('p0').hud.deadline, t0 + SELECT_MS);
  clock.advance(SELECT_MS);
  assert.equal(m.view('p0').hud.deadline, t0 + SELECT_MS + CHOOSE_MS);
  clock.advance(CHOOSE_MS);
  assert.equal(m.view('p0').phase, 'result');
  assert.equal(m.view('p0').hud.deadline, t0 + SELECT_MS + CHOOSE_MS + RESULT_MS);
  assert.equal(m.view('p0').deadline, m.view('p0').hud.deadline);
  m.dispose();
});

test("presence 'gone': nothing is settled early; the timeout default applies at the deadline", () => {
  const { m, clock, ids } = mk(3);
  m.presence('p0', 'gone');
  clock.advance(0);
  ok(m.act('p1', { type: 'select', left: 1, right: 2 }));
  ok(m.act('p2', { type: 'select', left: 1, right: 2 }));
  clock.advance(SELECT_MS - 1);
  assert.equal(m.view(null).phase, 'select');
  assert.deepEqual(m.view(null).hud.waiting, ['p0']);
  clock.advance(1);
  assert.equal(m.view(null).phase, 'choose');
  assert.equal(pub(m, 'p0').random.cards, true);
  m.dispose();
});

test("presence 'away': owed decisions settle at once (select and choose), and each new one too, until 'here'", () => {
  const { m, clock, ids, silent } = mk(3);
  clock.advance(3_000);
  m.presence('p0', 'away');
  clock.advance(0);
  assert.notEqual(m.view('p0').you.sel, null, 'select settled at once');
  assert.equal(m.view(null).phase, 'select');
  selectAll(m, ids);
  assert.equal(m.view(null).phase, 'choose');
  clock.advance(0);
  assert.notEqual(m.view('p0').you.choice, null, 'choose settled at once');
  chooseAll(m, ids);
  assert.equal(m.view(null).phase, 'result');
  clock.advance(RESULT_MS);
  clock.advance(0);
  assert.notEqual(m.view('p0').you.sel, null, 'new round settled at once');
  m.presence('p0', 'here');
  selectAll(m, ids);
  clock.advance(0);
  assert.equal(m.view('p0').you.choice, null, 'back: no more auto decisions');
  assert.deepEqual(silent, []);
  m.dispose();
});

test("presence 'away' then 'here' before the settle fires: nothing is settled", () => {
  const { m, clock } = mk(3);
  m.presence('p1', 'away');
  m.presence('p1', 'here');
  clock.advance(0);
  assert.equal(m.view('p1').you.sel, null);
  m.dispose();
});

test("presence 'away' with a locked-in player: nothing is changed for them", () => {
  const { m, clock } = mk(3);
  ok(m.act('p1', { type: 'select', left: 7, right: 8 }));
  m.presence('p1', 'away');
  clock.advance(0);
  assert.deepEqual(m.view('p1').you.sel, { left: 7, right: 8 });
  m.dispose();
});

test("presence: unknown seats and states are ignored without throwing", () => {
  const { m, clock } = mk(3);
  m.presence('nobody', 'away');
  m.presence('p0', 'sleeping');
  m.presence(null, 'away');
  m.presence(undefined, undefined);
  clock.advance(0);
  assert.equal(m.view('p0').you.sel, null);
  m.dispose();
});

test('everyone away: the match plays itself to the end in 18 result pauses; no timers left; onChange on each step', () => {
  const { m, clock, ids, silent, changes } = mk(5);
  for (const id of ids) m.presence(id, 'away');
  let t = 0;
  while (!m.over && t < 100) {
    clock.advance(RESULT_MS);
    t++;
  }
  assert.equal(m.over, true);
  assert.ok(t <= ROUNDS + 1, `ended after ${t} pauses`);
  assert.equal(clock.pending, 0, 'nothing left scheduled once over');
  assert.deepEqual(silent, []);
  assert.ok(changes() >= ROUNDS * 2, `onChange ${changes()} times`);
  m.dispose();
});

test('dispose clears every timer, in every phase and with an away settle pending', () => {
  for (const step of [0, 1, 2, 3]) {
    const { m, clock, ids } = mk(3);
    if (step >= 1) selectAll(m, ids);
    if (step >= 2) chooseAll(m, ids);
    if (step === 3) m.presence('p0', 'away');
    if (step === 3) clock.advance(RESULT_MS); // a new round with an away settle scheduled
    m.presence('p1', 'away');
    assert.ok(clock.pending > 0);
    m.dispose();
    assert.equal(clock.pending, 0, `step ${step}`);
  }
});

test('hud: the shape is complete in every phase; yourTurn only while you owe a decision', () => {
  const { m, clock, ids } = mk(3);
  const check = (expect) => {
    for (const viewer of [null, ...ids]) {
      const hud = m.view(viewer).hud;
      assert.deepEqual(Object.keys(hud).sort(), ['actor', 'deadline', 'label', 'phase', 'round', 'waiting', 'yourTurn']);
      assert.equal(hud.actor, null);
      assert.equal(typeof hud.label, 'string');
      assert.ok(hud.label.length > 0);
      assert.equal(hud.phase, expect);
      assert.ok(Object.keys(rules.phaseToTab).includes(hud.phase), `phase ${hud.phase} is mapped`);
      const owes = (hud.waiting || []).includes(viewer);
      assert.equal(hud.yourTurn, owes);
    }
  };
  check('select');
  ok(m.act('p0', { type: 'select', left: 1, right: 2 }));
  assert.equal(m.view('p0').hud.yourTurn, false);
  selectAll(m, ids);
  check('choose');
  chooseAll(m, ids);
  check('result');
  for (let i = 0; i < 40 && !m.over; i++) clock.advance(SELECT_MS + CHOOSE_MS + RESULT_MS);
  check('over');
  m.dispose();
});

// ==== FUZZ ==========================================================================================

test('fuzz: thousands of random and garbage actions from random seats, presence changes and clock jumps', () => {
  const garbage = [
    undefined,
    null,
    0,
    1,
    '',
    'select',
    [],
    {},
    { type: 'select' },
    { type: 'select', left: 1 },
    { type: 'select', left: 1, right: 1 },
    { type: 'select', left: 0, right: 9 },
    { type: 'select', left: '1', right: '2' },
    { type: 'select', left: { valueOf: () => 1 }, right: 2 },
    { type: 'select', left: 1e308, right: -1e308 },
    { type: 'choose' },
    { type: 'choose', side: 'up' },
    { type: 'choose', side: 'LEFT' },
    { type: 'choose', side: ['left'] },
    { type: '__proto__' },
    { type: 'constructor' },
    { type: 'toString' },
    { type: 'end' },
    { type: 'join' },
  ];
  for (let seed = 1; seed <= 12; seed++) {
    const rng = mulberry32(seed * 101);
    const n = 3 + (seed % 6);
    const { m, clock, ids, silent } = mk(n, seed);
    const actors = [...ids, 'ghost', null, undefined, '__proto__'];
    let lastRound = 1;
    let lastHist = 0;
    for (let step = 0; step < 3000 && !m.over; step++) {
      const r = rng();
      const who = actors[Math.floor(rng() * actors.length)];
      if (r < 0.45) {
        let res;
        if (rng() < 0.5) res = m.act(who, garbage[Math.floor(rng() * garbage.length)]);
        else {
          const a = 1 + Math.floor(rng() * 9);
          const b = 1 + Math.floor(rng() * 9);
          res = rng() < 0.5 ? m.act(who, { type: 'select', left: a, right: b }) : m.act(who, { type: 'choose', side: rng() < 0.5 ? 'left' : 'right' });
        }
        assert.equal(typeof res.ok, 'boolean');
        if (!res.ok) assert.equal(typeof res.error, 'string');
      } else if (r < 0.55) {
        m.presence(who, ['here', 'gone', 'away', 'bogus'][Math.floor(rng() * 4)]);
      } else {
        clock.advance(Math.floor(rng() * 12_000));
      }
      // invariants
      const v = m.view(null);
      assert.ok(v.round >= lastRound && v.round <= ROUNDS);
      lastRound = v.round;
      assert.ok(v.history.length >= lastHist && v.history.length <= ROUNDS);
      lastHist = v.history.length;
      assert.ok(PHASES.includes(v.phase));
      if (!m.over) assert.ok(v.hud.deadline >= clock.now(), 'deadline in the future');
      const pts = v.players.reduce((s, p) => s + p.points, 0);
      const toks = v.players.reduce((s, p) => s + p.tokens, 0);
      assert.equal(pts, v.history.reduce((s, x) => s + (x.number || 0), 0), 'points = sum of winning numbers');
      assert.equal(toks, v.history.filter((x) => x.winner).length, 'one token per won round');
      for (const p of v.players) assert.equal(p.total, p.points + p.tokens);
      assertCardsAccounted(m, ids);
      if (v.phase === 'select' || v.phase === 'choose') {
        for (const p of v.players) assert.equal(p.played, null);
      }
    }
    // Everyone goes away: the match must reach its end by itself.
    for (const id of ids) m.presence(id, 'away');
    for (let i = 0; i < 200 && !m.over; i++) clock.advance(RESULT_MS);
    assert.equal(m.over, true, `seed ${seed} reached the end`);
    assert.equal(m.view(null).history.length, ROUNDS);
    assert.equal(clock.pending, 0);
    const res = m.results();
    assert.equal(res.rows.length, n);
    assert.deepEqual(silent, [], 'onChange after every timer change');
    m.dispose();
  }
});

// ==== SOURCE HYGIENE ================================================================================

test('engine: server clock and the given rng only', () => {
  const src = fs.readFileSync(new URL('../engine.js', import.meta.url), 'utf8');
  for (const bad of [/Date\.now/, /Math\.random/, /(^|[^.\w])setTimeout\(/m, /setInterval/, /performance\.now/]) assert.ok(!bad.test(src), `engine uses ${bad}`);
});

test('naming: no show names or original game names anywhere in the game folder', () => {
  const root = new URL('../', import.meta.url);
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const u = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
      if (e.isDirectory()) walk(u);
      else files.push(u);
    }
  };
  walk(root);
  // The banned names, encoded so that this file doesn't spell them out either.
  const banned = ['ZGV2aWw=', 'bmV0ZmxpeA==', 'cmVtb3ZlIG9uZQ==', 'ZXF1YXRpb24gaGktbG8=', 'c25pcGVy', 'dGltZSBhdWN0aW9u'].map((b) => Buffer.from(b, 'base64').toString());
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8').toLowerCase();
    for (const b of banned) assert.ok(!src.includes(b), `${f.pathname} mentions a banned name`);
  }
});

// ==== RULES TEXT ====================================================================================

test('rules: every spec rule is in exactly one tab, with the engine numbers', () => {
  const tabText = new Map(rules.tabs.map((t) => [t.id, JSON.stringify(t.sections).replace(/\*\*/g, '')]));
  const checklist = [
    ['goal', /lowest number that nobody else plays/i],
    ['every player alone', /no teams/i],
    ['hand of 8, 1 to 8', /hand of 8 cards, numbered 1 to 8/i],
    ['18 rounds in three cycles of 6', /18 rounds\*?\*?, in three cycles of 6/i],
    ['holding box max 1 card', /at most 1 card/i],
    ['box card not selectable', /can’t select it/i],
    ['box empty at cycle start', /empty at the start of every cycle/i],
    [`select ${SELECT_MS / 1000} s`, new RegExp(`Select \\(${SELECT_MS / 1000} seconds\\)`)],
    ['all placed cards flip together', /turn face up at the same moment/i],
    [`choose ${CHOOSE_MS / 1000} s`, new RegExp(`Choose \\(${CHOOSE_MS / 1000} seconds\\)`)],
    ['choices revealed together', /choice is shown at the same moment/i],
    [`result pause ${RESULT_MS / 1000} s`, new RegExp(`${RESULT_MS / 1000} seconds, then the next round`)],
    ['select timeout: 2 random cards', /2 random cards from your hand/i],
    ['choose timeout: random side', /LEFT or RIGHT is picked at random/i],
    ['duplicates cancel', /played by 2 or more players is cancelled/i],
    ['lowest remaining wins', /lowest number wins/i],
    ['points = number + 1 token', /points equal to that number, plus 1 victory token/i],
    ['no winner when all cancel', /every played card is cancelled, nobody wins/i],
    ['played card discarded for the cycle', /discarded for the rest of the cycle/i],
    ['box card returns to hand', /holding box goes back to your hand/i],
    ['unplayed card into the box', /didn’t play goes into your holding box/i],
    ['cycle reset after rounds 6 and 12', /After rounds 6 and 12/i],
    ['points and tokens carry over', /Points and tokens carry over/i],
    ['round 6 forced', /both are forced/i],
    ['public info', /points, victory tokens, discarded cards and holding-box card/i],
    ['hands hidden', /Your hand is hidden/i],
    ['ends after round 18', /ends after round 18/i],
    ['final score', /points \+ 1 bonus point per victory token/i],
    ['tie: more tokens', /More victory tokens/i],
    ['tie: most recent win', /Won a round more recently/i],
    ['tie: shared place', /share the place/i],
    ['disconnect: 30 s', /30 seconds to come back/i],
    ['away: defaults at once', /made at once with the timeout default/i],
    ['play again', /Play again/],
  ];
  for (const [rule, re] of checklist) {
    const tabs = [...tabText].filter(([, text]) => re.test(text)).map(([id]) => id);
    assert.equal(tabs.length, 1, `"${rule}" is in ${tabs.length ? tabs.join(', ') : 'no tab'}`);
  }
  // The holding-box tab carries a worked example; scoring has one with cancellations.
  assert.ok(rules.tabs.find((t) => t.id === 'holding-box').sections.some((s) => s.example));
  assert.ok(/cancelled/.test(JSON.stringify(rules.tabs.find((t) => t.id === 'scoring').sections.find((s) => s.example).example)));
  // phaseToTab covers every phase the engine emits.
  for (const p of PHASES) assert.ok(rules.phaseToTab[p], `phase ${p} mapped`);
  assert.equal(rules.phaseToTab.lobby, 'overview');
  // The intro has no timers, tie-breaks or edge cases.
  const intro = JSON.stringify(rules.intro.bullets);
  assert.ok(!/second|timeout|tie|disconnect/i.test(intro), 'intro stays top-level');
});
