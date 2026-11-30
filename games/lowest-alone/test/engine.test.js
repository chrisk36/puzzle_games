// Lowest Alone engine: every rule, timer, default, presence state, hidden-information check and the
// final ranking, driven directly with FakeClock and seeded randomness.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32 } from '../../../lib/random.js';
import { createMatch, resolvePlays, rankRows, ROUNDS, CYCLE, SELECT_MS, CHOOSE_MS, RESULT_MS } from '../engine.js';
import rules from '../rules.js';

const NAMES = ['Ana', 'Bo', 'Cy', 'Di', 'Ed', 'Fay', 'Gus', 'Hal'];
const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const FULL = [1, 2, 3, 4, 5, 6, 7, 8];

function setup(n = 3, seed = 1) {
  const clock = new FakeClock();
  const seats = IDS.slice(0, n).map((id, i) => ({ id, name: NAMES[i] }));
  let changes = 0;
  const m = createMatch({ seats, settings: {}, clock, rng: mulberry32(seed), onChange: () => changes++ });
  return { m, clock, seats, ids: seats.map((s) => s.id), changes: () => changes };
}

const ok = (res) => assert.deepEqual(res, { ok: true });
const row = (m, id, viewer = id) => m.view(viewer).players.find((p) => p.id === id);
const hand = (m, id) => m.view(id).you.hand;

/** Play a round: plays = { id: [left, right, side] }. */
function play(m, plays) {
  for (const [id, [left, right]] of Object.entries(plays)) if (m.view(id).phase === 'select' && !m.view(id).you.sel) ok(m.act(id, { type: 'select', left, right }));
  for (const [id, [, , side]] of Object.entries(plays)) ok(m.act(id, { type: 'choose', side }));
}
/** Everyone places their two lowest cards and plays LEFT (identical hands -> everything cancels). */
function playSame(m, ids) {
  const plays = {};
  for (const id of ids) {
    const v = m.view(id);
    const sel = v.you.sel;
    plays[id] = sel ? [sel.left, sel.right, 'left'] : [v.you.hand[0], v.you.hand[1], 'left'];
  }
  play(m, plays);
}

// ---- pure rules -------------------------------------------------------------------------------

test('resolve: numbers played by 2+ players cancel; the lowest number left wins', () => {
  const r = resolvePlays([
    { id: 'ana', card: 1 },
    { id: 'bo', card: 1 },
    { id: 'di', card: 2 },
    { id: 'ed', card: 2 },
    { id: 'cy', card: 4 },
    { id: 'fay', card: 6 },
  ]);
  assert.equal(r.winner, 'cy');
  assert.equal(r.number, 4);
  assert.deepEqual(r.cancelled, [1, 2]);
  assert.deepEqual(
    r.tally.map((t) => [t.number, t.ids.length, t.cancelled]),
    [
      [1, 2, true],
      [2, 2, true],
      [4, 1, false],
      [6, 1, false],
    ],
  );
});

test('resolve: everything cancelled means no winner', () => {
  const r = resolvePlays([
    { id: 'a', card: 3 },
    { id: 'b', card: 3 },
    { id: 'c', card: 5 },
    { id: 'd', card: 5 },
  ]);
  assert.equal(r.winner, null);
  assert.equal(r.number, null);
  assert.deepEqual(r.cancelled, [3, 5]);
  assert.equal(resolvePlays([{ id: 'a', card: 8 }, { id: 'b', card: 8 }, { id: 'c', card: 8 }]).winner, null);
});

test('resolve: a high unique number wins when every lower one cancels', () => {
  const r = resolvePlays([
    { id: 'a', card: 1 },
    { id: 'b', card: 1 },
    { id: 'c', card: 8 },
  ]);
  assert.equal(r.winner, 'c');
  assert.equal(r.number, 8);
});

test('ranking: final score, then tokens, then the most recent round win, else a shared place', () => {
  const rows = rankRows([
    { id: 'low', points: 1, tokens: 1, lastWin: 3 }, // 2
    { id: 'tokens2', points: 10, tokens: 2, lastWin: 4 }, // 12, 2 tokens
    { id: 'tokens3', points: 9, tokens: 3, lastWin: 2 }, // 12, 3 tokens: above tokens2
    { id: 'recent', points: 4, tokens: 1, lastWin: 17 }, // 5, won round 17
    { id: 'older', points: 4, tokens: 1, lastWin: 9 }, // 5, won round 9
    { id: 'never1', points: 0, tokens: 0, lastWin: null },
    { id: 'never2', points: 0, tokens: 0, lastWin: null },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.id, r.place, r.total]),
    [
      ['tokens3', 1, 12],
      ['tokens2', 2, 12],
      ['recent', 3, 5],
      ['older', 4, 5],
      ['low', 5, 2],
      ['never1', 6, 0],
      ['never2', 6, 0],
    ],
  );
});

// ---- setup and the first round ----------------------------------------------------------------

test('a Main Match starts at round 1: hands 1–8, empty boxes, no discards, 0 points', () => {
  const { m, clock } = setup(3);
  const v = m.view('a');
  assert.equal(v.round, 1);
  assert.equal(v.cycle, 1);
  assert.equal(v.phase, 'select');
  assert.deepEqual(v.you.hand, FULL);
  for (const p of v.players) {
    assert.equal(p.box, null);
    assert.deepEqual(p.discards, []);
    assert.equal(p.points, 0);
    assert.equal(p.tokens, 0);
    assert.equal(p.cards, null);
    assert.equal(p.done, false);
  }
  assert.deepEqual(v.hud, {
    phase: 'select',
    label: 'Select two cards',
    round: 'Round 1 of 18 · Cycle 1',
    deadline: clock.now() + SELECT_MS,
    actor: null,
    waiting: ['a', 'b', 'c'],
    yourTurn: true,
  });
  assert.equal(m.over, false);
});

test('select: validation', () => {
  const { m } = setup(3);
  const bad = [
    [{ type: 'select', left: 1 }, 'Pick two cards.'],
    [{ type: 'select', left: 1, right: 1 }, 'Pick two different cards.'],
    [{ type: 'select', left: 0, right: 2 }, 'Pick two cards from your hand.'],
    [{ type: 'select', left: 2, right: 9 }, 'Pick two cards from your hand.'],
    [{ type: 'select', left: '2', right: 3 }, 'Pick two cards.'],
    [{ type: 'select', left: 2.5, right: 3 }, 'Pick two cards.'],
    [{ type: 'choose', side: 'left' }, 'It is not time to choose.'],
    [{ type: 'nope' }, 'Unknown action.'],
  ];
  for (const [action, error] of bad) assert.deepEqual(m.act('a', action), { ok: false, error });
  assert.equal(m.act('zz', { type: 'select', left: 1, right: 2 }).ok, false, 'a watcher cannot act');
  ok(m.act('a', { type: 'select', left: 2, right: 5 }));
  assert.deepEqual(m.act('a', { type: 'select', left: 3, right: 4 }), { ok: false, error: 'Your cards are already locked in.' });
  assert.deepEqual(m.view('a').you.sel, { left: 2, right: 5 });
});

test('act never throws on junk', () => {
  const { m } = setup(3);
  for (const junk of [undefined, null, 0, 'select', [], { type: 'select', left: {}, right: [] }, { type: 'choose', side: {} }, { type: {} }]) {
    const res = m.act('a', junk);
    assert.equal(res.ok, false);
    assert.equal(typeof res.error, 'string');
  }
});

// ---- hidden information ----------------------------------------------------------------------------

test('hidden: hands only go to their owner; placed cards stay hidden until everyone is revealed', () => {
  const { m } = setup(3);
  ok(m.act('a', { type: 'select', left: 3, right: 7 }));
  const b = m.view('b');
  const w = m.view(null);
  assert.equal(w.you, null);
  for (const v of [b, w]) {
    const ana = v.players.find((p) => p.id === 'a');
    assert.equal(ana.done, true, 'that Ana locked in is public');
    assert.equal(ana.cards, null, 'which cards is not');
    for (const p of v.players) assert.ok(!('hand' in p) && !('sel' in p), 'no hands or selections in the public rows');
  }
  assert.equal(b.you.sel, null);
  assert.deepEqual(m.view('a').you.sel, { left: 3, right: 7 });
  assert.equal(row(m, 'a', 'a').cards, null, 'not even your own row shows them before the reveal');

  ok(m.act('b', { type: 'select', left: 1, right: 2 }));
  ok(m.act('c', { type: 'select', left: 1, right: 8 }));
  // Revealed to everyone at once, watchers included.
  for (const viewer of ['a', 'b', 'c', null]) {
    const v = m.view(viewer);
    assert.equal(v.phase, 'choose');
    assert.deepEqual(
      v.players.map((p) => p.cards),
      [
        { left: 3, right: 7 },
        { left: 1, right: 2 },
        { left: 1, right: 8 },
      ],
    );
  }
});

test('hidden: choices stay hidden until all are revealed', () => {
  const { m } = setup(3);
  ok(m.act('a', { type: 'select', left: 1, right: 2 }));
  ok(m.act('b', { type: 'select', left: 1, right: 2 }));
  ok(m.act('c', { type: 'select', left: 3, right: 4 }));
  ok(m.act('a', { type: 'choose', side: 'right' }));
  assert.deepEqual(m.act('a', { type: 'choose', side: 'left' }), { ok: false, error: 'You have already chosen.' });
  assert.deepEqual(m.act('b', { type: 'choose', side: 'middle' }), { ok: false, error: 'Choose left or right.' });
  for (const viewer of ['b', 'c', null]) {
    const ana = row(m, 'a', viewer);
    assert.equal(ana.done, true);
    assert.equal(ana.choice, null);
    assert.equal(ana.played, null);
    assert.equal(m.view(viewer).result, null);
  }
  assert.equal(m.view('a').you.choice, 'right');
  assert.equal(m.view('b').you.choice, null);
  assert.deepEqual(m.view('a').hud.waiting, ['b', 'c']);
  assert.equal(m.view('a').hud.yourTurn, false);
  assert.equal(m.view('b').hud.yourTurn, true);
});

// ---- resolve and cleanup ---------------------------------------------------------------------------

test('a round: duplicates cancel, the lowest unique number scores its value and a token', () => {
  const { m, clock } = setup(4);
  // Ana 1, Bo 1 (cancel); Cy 3; Di 5. Cy wins 3.
  play(m, { a: [1, 6, 'left'], b: [2, 1, 'right'], c: [3, 4, 'left'], d: [8, 5, 'right'] });
  const v = m.view(null);
  assert.equal(v.phase, 'result');
  assert.deepEqual(
    v.players.map((p) => [p.id, p.played, p.choice]),
    [
      ['a', 1, 'left'],
      ['b', 1, 'right'],
      ['c', 3, 'left'],
      ['d', 5, 'right'],
    ],
  );
  assert.equal(v.result.winner, 'c');
  assert.equal(v.result.number, 3);
  assert.deepEqual(v.result.cancelled, [1]);
  assert.deepEqual(
    v.players.map((p) => [p.points, p.tokens, p.total, p.lastWin]),
    [
      [0, 0, 0, null],
      [0, 0, 0, null],
      [3, 1, 4, 1],
      [0, 0, 0, null],
    ],
  );
  assert.deepEqual(v.history, [{ round: 1, winner: 'c', number: 3, cancelled: [1] }]);
  assert.equal(v.hud.phase, 'result');
  assert.equal(v.hud.label, 'Round 1 result');
  assert.equal(v.hud.deadline, clock.now() + RESULT_MS);
  assert.equal(v.hud.waiting, null);
});

test('a round where every played number cancels has no winner and no points', () => {
  const { m } = setup(4);
  play(m, { a: [2, 6, 'left'], b: [2, 1, 'left'], c: [6, 4, 'left'], d: [8, 6, 'right'] });
  const v = m.view(null);
  assert.equal(v.result.winner, null);
  assert.deepEqual(v.result.cancelled, [2, 6]);
  for (const p of v.players) assert.equal(p.points + p.tokens, 0);
  assert.deepEqual(v.history[0], { round: 1, winner: null, number: null, cancelled: [2, 6] });
});

test('cleanup: played card discarded, boxed card back to hand, unplayed card into the box', () => {
  const { m, clock } = setup(3);
  play(m, { a: [2, 6, 'left'], b: [3, 4, 'left'], c: [5, 7, 'left'] });
  // Visible as soon as the round resolves.
  assert.deepEqual(row(m, 'a', 'b').discards, [2]);
  assert.equal(row(m, 'a', 'b').box, 6);
  assert.deepEqual(hand(m, 'a'), [1, 3, 4, 5, 7, 8]);

  clock.advance(RESULT_MS);
  assert.equal(m.view('a').round, 2);
  assert.deepEqual(m.act('a', { type: 'select', left: 6, right: 1 }), { ok: false, error: 'Your 6 is in your holding box this round.' });
  assert.deepEqual(m.act('a', { type: 'select', left: 2, right: 1 }), { ok: false, error: 'Your 2 is already discarded this cycle.' });
  play(m, { a: [1, 8, 'right'], b: [1, 2, 'left'], c: [1, 2, 'left'] });
  const ana = row(m, 'a', null);
  assert.deepEqual(ana.discards, [2, 8]);
  assert.equal(ana.box, 1);
  assert.deepEqual(hand(m, 'a'), [3, 4, 5, 6, 7], 'the 6 is back, the 1 is boxed');

  clock.advance(RESULT_MS);
  ok(m.act('a', { type: 'select', left: 6, right: 3 }));
});

test('selectable cards per round of a cycle: 8, 6, 5, 4, 3, 2 (and the last two are forced)', () => {
  const { m, clock, ids } = setup(3);
  const counts = [];
  for (let r = 1; r <= CYCLE; r++) {
    const v = m.view('a');
    counts.push(v.you.hand.length);
    if (r < CYCLE) assert.equal(v.phase, 'select');
    playSame(m, ids);
    clock.advance(RESULT_MS);
  }
  assert.deepEqual(counts, [8, 6, 5, 4, 3, 2]);
});

test('last round of a cycle: both cards placed for everyone, straight to Choose', () => {
  const { m, clock, ids } = setup(3);
  for (let r = 1; r < CYCLE; r++) {
    playSame(m, ids);
    clock.advance(RESULT_MS);
  }
  const v = m.view('a');
  assert.equal(v.round, 6);
  assert.equal(v.phase, 'choose');
  assert.equal(v.hud.deadline, clock.now() + CHOOSE_MS);
  const [lo, hi] = v.you.hand;
  assert.deepEqual(v.you.sel, { left: lo, right: hi });
  assert.equal(v.you.forced, true);
  assert.deepEqual(m.view(null).players[0].cards, { left: lo, right: hi });
  assert.deepEqual(m.view(null).players[0].random, { cards: false, choice: false }, 'forced is not random');
});

test('new cycle after rounds 6 and 12: fresh hands and empty boxes; points and tokens carry over', () => {
  const { m, clock, ids } = setup(3);
  // Round 1: Ana wins with 1.
  play(m, { a: [1, 2, 'left'], b: [3, 4, 'left'], c: [3, 4, 'left'] });
  clock.advance(RESULT_MS);
  for (let r = 2; r <= 6; r++) {
    // Bo and Cy share hands; Ana plays whatever, so she may win again. Just finish the cycle.
    const plays = {};
    for (const id of ids) {
      const v = m.view(id);
      const s = v.you.sel || { left: v.you.hand[0], right: v.you.hand[1] };
      plays[id] = [s.left, s.right, 'right'];
    }
    play(m, plays);
    clock.advance(RESULT_MS);
  }
  const before = m.view(null).players.map((p) => [p.points, p.tokens]);
  const v = m.view('a');
  assert.equal(v.round, 7);
  assert.equal(v.cycle, 2);
  assert.equal(v.hud.round, 'Round 7 of 18 · Cycle 2');
  assert.deepEqual(v.you.hand, FULL);
  for (const p of v.players) {
    assert.equal(p.box, null);
    assert.deepEqual(p.discards, []);
  }
  assert.ok(before[0][0] >= 1 && before[0][1] >= 1, 'Ana kept her points and tokens');
  assert.deepEqual(
    v.players.map((p) => [p.points, p.tokens]),
    before,
  );
  for (let r = 7; r <= 12; r++) {
    playSame(m, ids);
    clock.advance(RESULT_MS);
  }
  assert.equal(m.view('a').round, 13);
  assert.equal(m.view('a').cycle, 3);
  assert.deepEqual(m.view('a').you.hand, FULL);
});

// ---- timers and defaults --------------------------------------------------------------------------

test('select timeout: 2 random cards from hand (never the boxed or discarded ones); unlocked players only', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { m, clock } = setup(3, seed);
    play(m, { a: [4, 5, 'left'], b: [1, 2, 'left'], c: [1, 2, 'left'] });
    clock.advance(RESULT_MS);
    ok(m.act('b', { type: 'select', left: 3, right: 6 }));
    const t0 = clock.now();
    assert.equal(m.view('a').hud.deadline, t0 + SELECT_MS);
    clock.advance(SELECT_MS - 1);
    assert.equal(m.view('a').phase, 'select');
    clock.advance(1);
    const v = m.view('a');
    assert.equal(v.phase, 'choose');
    const { left, right } = v.you.sel;
    assert.notEqual(left, right);
    for (const n of [left, right]) {
      assert.ok([1, 2, 3, 6, 7, 8].includes(n), `seed ${seed}: ${n} is in Ana's hand`);
    }
    assert.deepEqual(row(m, 'a', null).random, { cards: true, choice: false });
    assert.deepEqual(row(m, 'b', null).random, { cards: false, choice: false });
    assert.deepEqual(row(m, 'b', null).cards, { left: 3, right: 6 }, 'a locked-in player keeps their cards');
  }
});

test('select timeout cards are spread over all legal cards and both slots', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 200; seed++) {
    const { m, clock } = setup(3, seed);
    clock.advance(SELECT_MS);
    const { left, right } = m.view('a').you.sel;
    seen.add(`${left}-${right}`);
  }
  assert.ok(seen.size > 30, `only ${seen.size} different placements`);
});

test('choose timeout: a random side; deadline 20 s from the reveal', () => {
  let lefts = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const { m, clock } = setup(3, seed);
    ok(m.act('a', { type: 'select', left: 1, right: 2 }));
    ok(m.act('b', { type: 'select', left: 3, right: 4 }));
    ok(m.act('c', { type: 'select', left: 5, right: 6 }));
    const t0 = clock.now();
    assert.equal(m.view('a').hud.deadline, t0 + CHOOSE_MS);
    ok(m.act('b', { type: 'choose', side: 'right' }));
    clock.advance(CHOOSE_MS - 1);
    assert.equal(m.view('a').phase, 'choose');
    clock.advance(1);
    const v = m.view(null);
    assert.equal(v.phase, 'result');
    const ana = v.players[0];
    assert.ok(['left', 'right'].includes(ana.choice));
    assert.equal(ana.played, ana.cards[ana.choice]);
    assert.deepEqual(ana.random, { cards: false, choice: true });
    assert.equal(v.players[1].choice, 'right');
    assert.equal(v.players[1].random.choice, false);
    if (ana.choice === 'left') lefts++;
  }
  assert.ok(lefts > 10 && lefts < 50, `left ${lefts} of 60`);
});

test('the result stays up for RESULT_MS, then the next round starts; onChange on every timer step', () => {
  const { m, clock, ids, changes } = setup(3);
  playSame(m, ids);
  const n0 = changes();
  clock.advance(RESULT_MS - 1);
  assert.equal(m.view('a').phase, 'result');
  assert.equal(changes(), n0);
  clock.advance(1);
  assert.equal(m.view('a').phase, 'select');
  assert.equal(m.view('a').round, 2);
  assert.equal(changes(), n0 + 1);
  clock.advance(SELECT_MS);
  assert.equal(changes(), n0 + 2);
  clock.advance(CHOOSE_MS);
  assert.equal(changes(), n0 + 3);
  assert.equal(m.view('a').phase, 'result');
});

// ---- presence --------------------------------------------------------------------------------------

test("gone: a dropped player's timers run as normal", () => {
  const { m, clock } = setup(3);
  m.presence('c', 'gone');
  ok(m.act('a', { type: 'select', left: 1, right: 2 }));
  ok(m.act('b', { type: 'select', left: 1, right: 2 }));
  clock.advance(0);
  assert.equal(m.view('a').phase, 'select');
  assert.deepEqual(m.view('a').hud.waiting, ['c']);
  clock.advance(SELECT_MS);
  assert.equal(m.view('a').phase, 'choose');
  assert.equal(row(m, 'c', null).random.cards, true);
});

test('away: every decision resolves at once with its default, now and for each new decision, until back', () => {
  const { m, clock, changes } = setup(3);
  ok(m.act('a', { type: 'select', left: 1, right: 2 }));
  const n0 = changes();
  m.presence('c', 'away');
  clock.advance(0);
  assert.ok(changes() > n0, 'onChange after settling');
  assert.ok(m.view('c').you.sel, 'placed at once');
  assert.equal(m.view('a').phase, 'select', 'Bo still to act');
  ok(m.act('b', { type: 'select', left: 1, right: 2 }));
  assert.equal(m.view('a').phase, 'choose');
  clock.advance(0);
  assert.ok(m.view('c').you.choice, 'chose at once');
  ok(m.act('a', { type: 'choose', side: 'left' }));
  ok(m.act('b', { type: 'choose', side: 'left' }));
  assert.equal(m.view('a').phase, 'result');
  assert.equal(row(m, 'c', null).random.cards, true);
  assert.equal(row(m, 'c', null).random.choice, true);

  clock.advance(RESULT_MS);
  assert.equal(m.view('a').round, 2);
  clock.advance(0);
  assert.ok(m.view('c').you.sel, 'round 2: placed at once again');

  m.presence('c', 'here');
  ok(m.act('a', { type: 'select', left: 3, right: 4 }));
  ok(m.act('b', { type: 'select', left: 3, right: 4 }));
  clock.advance(CHOOSE_MS - 1000);
  assert.equal(m.view('c').you.choice, null, 'back: Cy chooses for himself');
  assert.equal(m.view('c').hud.yourTurn, true);
});

test('away while the result is up: nothing owed until the next round, then settled at once', () => {
  const { m, clock, ids } = setup(3);
  playSame(m, ids);
  m.presence('b', 'away');
  clock.advance(RESULT_MS - 1);
  assert.equal(m.view('a').phase, 'result');
  assert.equal(m.view('b').hud.waiting, null, 'nothing owed during the result');
  assert.equal(m.view('b').round, 1);
  clock.advance(1); // round 2 starts; Bo's cards are placed in the same instant
  assert.equal(m.view('a').round, 2);
  assert.ok(m.view('b').you.sel);
  assert.equal(row(m, 'b', null).random.cards, false, 'hidden until the reveal');
  assert.equal(m.view('a').you.sel, null);
  assert.deepEqual(m.view('a').hud.waiting, ['a', 'c']);
});

test('everyone away: the Main Match plays itself to the end', () => {
  const { m, clock, ids, changes } = setup(4, 7);
  for (const id of ids) m.presence(id, 'away');
  for (let i = 0; i < ROUNDS * 2 && !m.over; i++) clock.advance(RESULT_MS);
  assert.equal(m.over, true);
  assert.equal(m.view(null).history.length, ROUNDS);
  assert.ok(changes() >= ROUNDS * 2);
  assert.equal(clock.pending, 0, 'no timers left once over');
});

// ---- the end ---------------------------------------------------------------------------------------

test('the Main Match ends after round 18, once its result has been shown', () => {
  const { m, clock, ids } = setup(3);
  for (let r = 1; r <= ROUNDS; r++) {
    assert.equal(m.view('a').round, r);
    playSame(m, ids);
    if (r < ROUNDS) clock.advance(RESULT_MS);
  }
  assert.equal(m.over, false);
  assert.equal(m.view('a').phase, 'result');
  assert.equal(m.view('a').hud.label, 'Round 18 result');
  clock.advance(RESULT_MS);
  assert.equal(m.over, true);
  const v = m.view('a');
  assert.equal(v.phase, 'over');
  assert.equal(v.hud.phase, 'over');
  assert.equal(v.hud.deadline, null);
  assert.equal(v.hud.yourTurn, false);
  assert.deepEqual(m.act('a', { type: 'select', left: 1, right: 2 }), { ok: false, error: 'The Main Match is over.' });
  // Everyone played the same all game: nobody won, so all share first place.
  const res = m.results();
  assert.deepEqual(
    res.columns.map((c) => c.key),
    ['total', 'points', 'tokens', 'lastWin'],
  );
  assert.deepEqual(
    res.rows.map((r) => [r.id, r.place, r.total, r.lastWin]),
    [
      ['a', 1, 0, '–'],
      ['b', 1, 0, '–'],
      ['c', 1, 0, '–'],
    ],
  );
});

test('results rank a real game by final score, tokens and the most recent win', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { m, clock, ids } = setup(5, seed);
    for (let i = 0; i < 200 && !m.over; i++) clock.advance(SELECT_MS); // everyone on timeout defaults
    assert.equal(m.over, true);
    const players = m.view(null).players;
    const res = m.results();
    const expect = rankRows(players.map((p) => ({ id: p.id, points: p.points, tokens: p.tokens, lastWin: p.lastWin })));
    assert.deepEqual(
      res.rows.map((r) => [r.id, r.place, r.total, r.points, r.tokens]),
      expect.map((r) => [r.id, r.place, r.total, r.points, r.tokens]),
    );
    const wins = m.view(null).history.filter((x) => x.winner);
    assert.equal(players.reduce((t, p) => t + p.tokens, 0), wins.length, 'one token per won round');
    assert.equal(players.reduce((t, p) => t + p.points, 0), wins.reduce((t, x) => t + x.number, 0), 'points = winning numbers');
    for (const r of res.rows) {
      const p = players.find((x) => x.id === r.id);
      assert.equal(r.lastWin, p.lastWin ? `Round ${p.lastWin}` : '–');
    }
    assert.ok(ids.every((id) => res.rows.some((r) => r.id === id)));
  }
});

test('random full games keep every card accounted for, every round, for 3 to 8 players', () => {
  for (let n = 3; n <= 8; n++) {
    for (let seed = 1; seed <= 3; seed++) {
      const { m, clock, ids } = setup(n, seed * 31 + n);
      const rng = mulberry32(seed + 1000 * n);
      let rounds = 0;
      while (!m.over) {
        const v0 = m.view(null);
        if (v0.phase === 'select') {
          for (const id of ids) {
            const v = m.view(id);
            if (v.you.sel || rng() < 0.15) continue; // some players time out
            const h = [...v.you.hand];
            const a = h.splice(Math.floor(rng() * h.length), 1)[0];
            const b = h[Math.floor(rng() * h.length)];
            ok(m.act(id, { type: 'select', left: a, right: b }));
          }
          if (m.view(null).phase === 'select') clock.advance(SELECT_MS);
        } else if (v0.phase === 'choose') {
          for (const id of ids) if (!m.view(id).you.choice && rng() < 0.85) ok(m.act(id, { type: 'choose', side: rng() < 0.5 ? 'left' : 'right' }));
          if (m.view(null).phase === 'choose') clock.advance(CHOOSE_MS);
        } else if (v0.phase === 'result') {
          rounds++;
          const k = ((v0.round - 1) % CYCLE) + 1;
          for (const id of ids) {
            const v = m.view(id);
            const p = v.players.find((x) => x.id === id);
            const all = [...v.you.hand, p.box, ...p.discards].sort((x, y) => x - y);
            assert.deepEqual(all, FULL, `n=${n} round ${v0.round}: every card in exactly one place`);
            assert.equal(p.discards.length, k);
            assert.equal(v.you.hand.length, 7 - k);
            assert.ok(p.discards.includes(p.played) && p.box === p.cards[p.choice === 'left' ? 'right' : 'left']);
          }
          const res = v0.result;
          const plays = v0.players.map((p) => ({ id: p.id, card: p.played }));
          assert.deepEqual(res.winner, resolvePlays(plays).winner);
          clock.advance(RESULT_MS);
        }
      }
      assert.equal(rounds, ROUNDS);
    }
  }
});

test('hud: every phase the engine emits is in the rulebook phase map', () => {
  const { m, clock, ids } = setup(3);
  const phases = new Set();
  const note = () => phases.add(m.view('a').hud.phase);
  while (!m.over) {
    note();
    for (const id of ids) {
      const v = m.view(id);
      if (v.phase === 'select' && !v.you.sel) ok(m.act(id, { type: 'select', left: v.you.hand[0], right: v.you.hand[1] }));
    }
    note();
    for (const id of ids) if (m.view(id).phase === 'choose') ok(m.act(id, { type: 'choose', side: 'left' }));
    note();
    clock.advance(RESULT_MS);
  }
  note();
  assert.deepEqual([...phases].sort(), ['choose', 'over', 'result', 'select']);
  for (const p of [...phases, 'lobby']) assert.ok(rules.phaseToTab[p], `phaseToTab has ${p}`);
  assert.equal(rules.phaseToTab.lobby, 'overview');
});

test('dispose clears every timer', () => {
  const { m, clock } = setup(3);
  m.presence('a', 'away');
  m.dispose();
  assert.equal(clock.pending, 0);
  const b = setup(3);
  b.m.dispose();
  assert.equal(b.clock.pending, 0);
});

test('a watcher sees only public information and never has a turn', () => {
  const { m } = setup(3);
  m.presence('nobody', 'away'); // unknown seats are ignored
  m.presence('a', 'sideways'); // so are unknown states
  const w = m.view(null);
  assert.equal(w.you, null);
  assert.equal(w.hud.yourTurn, false);
  assert.deepEqual(w.hud.waiting, ['a', 'b', 'c']);
  assert.ok(!JSON.stringify(w).includes('"hand"'));
  assert.deepEqual(m.act(null, { type: 'select', left: 1, right: 2 }), { ok: false, error: "You're watching this Main Match." });
});
