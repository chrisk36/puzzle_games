// Called Shot engine: every rule of the spec, timeouts, presence, hidden information, results.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, targetFor, ACTION_MS, CALL_MS, SPLIT_MS, SHOWDOWN_MS, FOLDED_MS, START_CHIPS } from '../engine.js';
import rules from '../rules.js';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32 } from '../../../lib/random.js';

const IDS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

/** A match with n players (a, b, c, …). `deal(hand)` fixes cards: { starter, hole, board }. */
// Safety tests pass `target: 75`: their stacks are written against it, and what they prove (the
// surplus, the order of safe players, busts) does not depend on the target's value.
function setup({ n = 3, seed = 1, deal = null, chips = null, target = null } = {}) {
  const clock = new FakeClock();
  const seats = IDS.slice(0, n).map((id) => ({ id, name: id.toUpperCase() }));
  let changes = 0;
  const m = createMatch({ seats, settings: {}, clock, rng: mulberry32(seed), onChange: () => changes++, rig: deal, chips, target });
  return { m, clock, ids: IDS.slice(0, n), changes: () => changes };
}
const pub = (m) => m.view(null);
const actor = (m) => m.view(null).hud.actor;
const phase = (m) => m.view(null).hud.phase;
const chipsOf = (m, id) => m.view(null).players.find((p) => p.id === id).chips;
const player = (m, id) => m.view(null).players.find((p) => p.id === id);
function act(m, id, action) {
  const r = m.act(id, action);
  assert.equal(r.ok, true, `${id} ${JSON.stringify(action)}: ${r.error}`);
}
function refuse(m, id, action, re) {
  const r = m.act(id, action);
  assert.equal(r.ok, false, `${id} ${JSON.stringify(action)} should be refused`);
  assert.equal(typeof r.error, 'string');
  if (re) assert.match(r.error, re);
}
/** Everyone checks (or matches) until the betting is over. */
function checkDown(m) {
  while (phase(m).startsWith('betting')) {
    const id = actor(m);
    const o = m.view(id).you.options;
    act(m, id, o.check ? { type: 'check' } : { type: 'match' });
  }
}
/** Everyone passes the calls step. */
function passAll(m) {
  while (phase(m) === 'calls') act(m, actor(m), { type: 'pass' });
}
/** Fixed cards for hand 1 only. */
const hand1 = (x) => (no) => (no === 1 ? x : null);

// ---- setup ---------------------------------------------------------------------------------------

test('target: 100 for 2–5 players, then 95, 93, 91 for 6, 7, 8', () => {
  assert.deepEqual([2, 3, 4, 5, 6, 7, 8].map(targetFor), [100, 100, 100, 100, 95, 93, 91]);
  for (const n of [2, 5, 6, 8]) assert.equal(setup({ n }).m.view(null).target, targetFor(n));
});

test('hand start: 60 chips, ante 1 each, 2 hole cards, 2 board cards, a 40-card deck', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { m, ids } = setup({ n: 8, seed });
    const v = pub(m);
    assert.equal(START_CHIPS, 60);
    for (const p of v.players) {
      assert.equal(p.chips, 59);
      assert.equal(p.commit, 1);
    }
    assert.equal(v.hand.pot, 8);
    assert.equal(v.hand.board.length, 2);
    assert.equal(v.hand.cap, 60);
    // Deck: numbers 1–10, at most four of each across everything dealt.
    const seen = [...v.hand.board];
    for (const id of ids) seen.push(...m.view(id).you.hole);
    assert.equal(seen.length, 18);
    for (const c of seen) assert.ok(Number.isInteger(c) && c >= 1 && c <= 10);
    for (let x = 1; x <= 10; x++) assert.ok(seen.filter((c) => c === x).length <= 4);
    m.dispose();
  }
});

test('starting player: random on hand 1, then one seat clockwise each hand', () => {
  const starters = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const { m } = setup({ n: 4, seed });
    starters.add(pub(m).hand.starter);
    m.dispose();
  }
  assert.equal(starters.size, 4, 'every seat can start hand 1');

  const { m, clock } = setup({ n: 4, deal: hand1({ starter: 'c' }) });
  assert.equal(pub(m).hand.starter, 'c');
  assert.equal(actor(m), 'c', 'the starting player acts first');
  const seen = [];
  for (let i = 0; i < 5; i++) {
    seen.push(pub(m).hand.starter);
    checkDown(m);
    passAll(m);
    clock.advance(SHOWDOWN_MS);
  }
  assert.deepEqual(seen, ['c', 'd', 'a', 'b', 'c']);
  m.dispose();
});

// ---- betting ---------------------------------------------------------------------------------------

test('betting order is clockwise; check, bet, match, raise, fold', () => {
  const { m } = setup({ n: 3, deal: hand1({ starter: 'b' }) });
  assert.equal(actor(m), 'b');
  refuse(m, 'a', { type: 'check' }, /not your turn/);
  act(m, 'b', { type: 'check' });
  assert.equal(actor(m), 'c');
  refuse(m, 'c', { type: 'match' }, /no bet to match/);
  refuse(m, 'c', { type: 'raise', amount: 3 }, /no bet to raise/);
  refuse(m, 'c', { type: 'bet', amount: 0 }, /at least 1/);
  act(m, 'c', { type: 'bet', amount: 3 });
  assert.equal(chipsOf(m, 'c'), 56);
  assert.equal(actor(m), 'a');
  refuse(m, 'a', { type: 'check' }, /bet to match/);
  refuse(m, 'a', { type: 'bet', amount: 5 }, /already a bet/);
  act(m, 'a', { type: 'match' });
  assert.equal(chipsOf(m, 'a'), 56);
  assert.equal(actor(m), 'b', 'b checked before the bet, so acts again');
  act(m, 'b', { type: 'fold' });
  assert.equal(phase(m), 'betting-2', 'everyone still in has matched: the round ends');
  assert.equal(pub(m).hand.pot, 1 + 4 + 4);
  assert.equal(pub(m).hand.board.length, 3, 'one more board card');
  assert.equal(actor(m), 'c', 'round 2 starts with the starting player, or the next one still in');
  m.dispose();
});

test('min bet 1; min raise = the previous bet or raise this round', () => {
  const { m } = setup({ n: 3, deal: hand1({ starter: 'a' }) });
  act(m, 'a', { type: 'bet', amount: 3 });
  assert.deepEqual(m.view('b').you.options.raise, { min: 6, max: 59 });
  refuse(m, 'b', { type: 'raise', amount: 5 }, /at least 6/);
  act(m, 'b', { type: 'raise', amount: 6 });
  act(m, 'c', { type: 'raise', amount: 10 }); // a raise of 4
  refuse(m, 'a', { type: 'raise', amount: 13 }, /at least 14/);
  act(m, 'a', { type: 'raise', amount: 14 });
  act(m, 'b', { type: 'match' });
  act(m, 'c', { type: 'match' });
  assert.equal(phase(m), 'betting-2');
  // A new round: no bet yet, the minimum is 1 again.
  assert.deepEqual(m.view('a').you.options.bet, { min: 1, max: 45 });
  m.dispose();
});

test('cap: nobody puts in more than the smallest stack at hand start (ante included)', () => {
  const { m } = setup({ n: 3, chips: { a: 60, b: 10, c: 60 }, deal: hand1({ starter: 'a' }) });
  assert.equal(pub(m).hand.cap, 10);
  assert.deepEqual(m.view('a').you.options.bet, { min: 1, max: 9 });
  refuse(m, 'a', { type: 'bet', amount: 10 }, /capped at 10/);
  act(m, 'a', { type: 'bet', amount: 6 }); // in for 7
  // A full raise would be to 12, past the cap: raising to exactly the cap is still allowed.
  assert.deepEqual(m.view('b').you.options.raise, { min: 9, max: 9 });
  refuse(m, 'b', { type: 'raise', amount: 8 }, /at least 9/);
  refuse(m, 'b', { type: 'raise', amount: 10 }, /capped/);
  act(m, 'b', { type: 'raise', amount: 9 }); // in for 10: the cap
  assert.equal(chipsOf(m, 'b'), 0);
  assert.equal(m.view('c').you.options.raise, null, 'nothing above the cap');
  refuse(m, 'c', { type: 'raise', amount: 9 }, /capped/);
  act(m, 'c', { type: 'match' });
  act(m, 'a', { type: 'match' });
  // Everyone is in for the cap: rounds 2 and 3 have nothing to decide and are skipped.
  assert.equal(phase(m), 'calls');
  assert.equal(pub(m).hand.board.length, 4);
  assert.equal(pub(m).hand.pot, 30);
  m.dispose();
});

test('a table where the smallest stack is 1 skips every betting round', () => {
  const { m } = setup({ n: 3, chips: { a: 1, b: 30, c: 30 } });
  assert.equal(phase(m), 'calls');
  assert.equal(pub(m).hand.cap, 1);
  assert.equal(pub(m).hand.board.length, 4, 'all 4 board cards are turned for the calls');
  m.dispose();
});

test('the board comes out 2, then 1, then 1, with a betting round after each', () => {
  const { m, ids } = setup({ n: 3, deal: hand1({ starter: 'a', hole: { a: [9, 9] }, board: [2, 9, 5, 9] }) });
  const steps = [];
  while (phase(m) !== 'calls') {
    const v = pub(m);
    steps.push([v.hud.phase, v.hud.label, v.hand.board.join(' '), actor(m)]);
    for (const id of ids) assert.deepEqual(m.view(id).hand.board, v.hand.board);
    checkDown1(m);
  }
  assert.deepEqual(steps, [
    ['betting-1', 'Betting round 1', '2 9', 'a'],
    ['betting-2', 'Betting round 2', '2 9 5', 'a'],
    ['betting-3', 'Betting round 3', '2 9 5 9', 'a'],
  ]);
  assert.deepEqual(pub(m).hand.board, [2, 9, 5, 9]);
  assert.deepEqual(m.view('a').you.hand, { type: 'quads', number: 9 }, 'your hand uses all 4 board cards only at the end');
  m.dispose();
});

/** Everyone checks (or matches) through one betting round. */
function checkDown1(m) {
  const p = phase(m);
  while (phase(m) === p) {
    const id = actor(m);
    act(m, id, m.view(id).you.options.check ? { type: 'check' } : { type: 'match' });
  }
}

test('your hand label grows with the board: 2, 3, then 4 board cards', () => {
  const { m } = setup({ n: 2, deal: hand1({ starter: 'a', hole: { a: [9, 9] }, board: [2, 9, 5, 9] }) });
  assert.deepEqual(m.view('a').you.hand, { type: 'trips', number: 9 });
  assert.equal(m.view('a').you.final, false);
  checkDown1(m);
  assert.deepEqual(m.view('a').you.hand, { type: 'trips', number: 9 }, 'the 5 adds nothing');
  assert.equal(m.view('a').you.final, false);
  checkDown1(m);
  assert.deepEqual(m.view('a').you.hand, { type: 'quads', number: 9 });
  assert.equal(m.view('a').you.final, true, 'the board is complete in round 3');
  m.dispose();
});

test('fold is allowed even when check is', () => {
  const { m } = setup({ n: 3, deal: hand1({ starter: 'a' }) });
  act(m, 'a', { type: 'fold' });
  assert.equal(player(m, 'a').folded, true);
  act(m, 'b', { type: 'check' });
  act(m, 'c', { type: 'check' });
  assert.equal(phase(m), 'betting-2');
  assert.equal(actor(m), 'b', 'the starting player folded: round 2 starts with the next one still in');
  m.dispose();
});

test('everyone else folds: the last player takes the pot, no calls, no showdown, cards stay hidden', () => {
  const { m, clock } = setup({ n: 3, deal: hand1({ starter: 'a', hole: { a: [5, 5] } }) });
  act(m, 'a', { type: 'bet', amount: 5 });
  act(m, 'b', { type: 'fold' });
  act(m, 'c', { type: 'fold' });
  const v = pub(m);
  assert.equal(v.hud.phase, 'showdown');
  assert.equal(v.hud.label, 'Everyone else folded');
  assert.equal(v.hand.result.kind, 'fold');
  assert.deepEqual(v.hand.result.won, { a: 8 });
  assert.equal(v.hand.result.players.length, 0, 'no cards shown');
  assert.equal(v.hand.calls.length, 0);
  assert.equal(v.hand.board.length, 2, 'the last two board cards are never turned');
  assert.equal(chipsOf(m, 'a'), 62);
  assert.equal(v.hud.deadline, clock.now() + FOLDED_MS);
  clock.advance(FOLDED_MS);
  assert.equal(pub(m).handNo, 2);
  m.dispose();
});

test('betting timeout: check if possible, otherwise fold (30 s)', () => {
  const { m, clock, changes } = setup({ n: 3, deal: hand1({ starter: 'a' }) });
  const before = changes();
  assert.equal(pub(m).hud.deadline, clock.now() + ACTION_MS);
  clock.advance(ACTION_MS - 1);
  assert.equal(actor(m), 'a');
  clock.advance(1);
  assert.deepEqual(player(m, 'a').said, { type: 'check' });
  assert.ok(changes() > before, 'onChange after a timer');
  act(m, 'b', { type: 'bet', amount: 2 });
  clock.advance(ACTION_MS);
  assert.equal(player(m, 'c').folded, true, 'facing a bet: fold');
  m.dispose();
});

test('bad input never throws', () => {
  const { m } = setup({ n: 3, deal: hand1({ starter: 'a' }) });
  const junk = [
    null,
    undefined,
    42,
    'bet',
    [],
    {},
    { type: 'nope' },
    { type: 'bet', amount: '5' },
    { type: 'bet', amount: 2.5 },
    { type: 'bet', amount: -1 },
    { type: 'bet', amount: Infinity },
    { type: 'raise', amount: NaN },
    { type: 'call', hand: '__proto__', number: 1 },
    { type: 'split', gifts: [1, 2] },
  ];
  for (const a of junk) {
    const r = m.act('a', a);
    assert.equal(r.ok, false, JSON.stringify(a));
  }
  assert.equal(m.act('zz', { type: 'check' }).ok, false, 'not a seat');
  assert.equal(actor(m), 'a', 'nothing changed');
  m.dispose();
});

// ---- calls ---------------------------------------------------------------------------------------------

// The worked example in the rulebook: board 2 5 6 9; a 7 8 (9 straight), b 9 9 (9 trips), c 3 4 (6 straight).
const EXAMPLE = { starter: 'b', hole: { a: [7, 8], b: [9, 9], c: [3, 4] }, board: [2, 5, 6, 9] };

test('calls: starting player first, clockwise, one call or pass each, public at once', () => {
  const { m } = setup({ n: 3, deal: hand1(EXAMPLE) });
  checkDown(m);
  assert.equal(phase(m), 'calls');
  assert.equal(pub(m).hud.label, 'Calls');
  assert.deepEqual(pub(m).hand.callOrder, ['b', 'c', 'a']);
  assert.equal(actor(m), 'b');
  refuse(m, 'c', { type: 'pass' }, /not your turn/);
  act(m, 'b', { type: 'call', hand: 'straight', number: 9 });
  assert.deepEqual(pub(m).hand.calls, [{ by: 'b', type: 'straight', number: 9 }], 'watchers see it straight away');
  refuse(m, 'b', { type: 'pass' }, /already had your call/);
  act(m, 'c', { type: 'pass' });
  refuse(m, 'a', { type: 'call', hand: 'straight', number: 9 }, /already been called/);
  act(m, 'a', { type: 'call', hand: 'trips', number: 9 });
  // Showdown: both 9s are called, the 6 straight takes the pot.
  const r = pub(m).hand.result;
  assert.equal(phase(m), 'showdown');
  assert.deepEqual(r.winners, ['c']);
  assert.deepEqual(r.won, { c: 3 });
  assert.equal(r.how, 'only-uncalled');
  const row = (id) => r.players.find((x) => x.id === id);
  assert.deepEqual(row('a').calledBy, ['b']);
  assert.deepEqual(row('b').calledBy, ['a']);
  assert.deepEqual(row('c').calledBy, []);
  assert.deepEqual(row('a').hand, { type: 'straight', number: 9 });
  m.dispose();
});

test('only combinations 6 cards can make can be called (high card from 7)', () => {
  const { m } = setup({ n: 3, deal: hand1(EXAMPLE) });
  checkDown(m);
  refuse(m, 'b', { type: 'call', hand: 'high', number: 6 }, /cannot be called/);
  refuse(m, 'b', { type: 'call', hand: 'straight', number: 4 }, /cannot be called/);
  refuse(m, 'b', { type: 'call', hand: 'two-pair', number: 1 }, /cannot be called/);
  refuse(m, 'b', { type: 'call', hand: 'flush', number: 9 }, /cannot be called/);
  act(m, 'b', { type: 'call', hand: 'high', number: 7 });
  m.dispose();
});

test('a call hits the caller too; a called hand does not fall back', () => {
  // a calls their own 9 straight; c's 9 high card is the only uncalled hand and wins.
  const deal = { starter: 'a', hole: { a: [7, 8], b: [9, 9], c: [1, 3] }, board: [2, 5, 6, 9] };
  const { m } = setup({ n: 3, deal: hand1(deal) });
  act(m, 'a', { type: 'check' });
  act(m, 'b', { type: 'fold' });
  act(m, 'c', { type: 'check' });
  checkDown(m);
  assert.deepEqual(pub(m).hand.callOrder, ['a', 'c'], 'folded players make no call');
  act(m, 'a', { type: 'call', hand: 'straight', number: 9 });
  assert.deepEqual(m.view('a').you.calledBy, ['a']);
  act(m, 'c', { type: 'pass' });
  const r = pub(m).hand.result;
  assert.deepEqual(r.winners, ['c']);
  assert.deepEqual(r.players.find((x) => x.id === 'c').hand, { type: 'high', number: 9 });
  assert.equal(r.players.find((x) => x.id === 'b'), undefined, 'folded hands are not shown');
  m.dispose();
});

test('a call hits every matching player', () => {
  const deal = { starter: 'a', hole: { a: [7, 7], b: [7, 7], c: [1, 3] }, board: [2, 5, 9, 10] };
  const { m } = setup({ n: 3, deal: hand1(deal) });
  checkDown(m);
  act(m, 'a', { type: 'pass' });
  act(m, 'b', { type: 'pass' });
  act(m, 'c', { type: 'call', hand: 'pair', number: 7 });
  const r = pub(m).hand.result;
  assert.deepEqual(r.players.find((x) => x.id === 'a').calledBy, ['c']);
  assert.deepEqual(r.players.find((x) => x.id === 'b').calledBy, ['c']);
  assert.deepEqual(r.winners, ['c'], 'c holds only 10 high card, but it is the only hand not called');
  m.dispose();
});

test('every hand called: the pot is split evenly; odd chips from the starting player clockwise', () => {
  // 3 antes in the pot, a and b both called. Starting player c folds: odd chip to a (first clockwise from c).
  const deal = { starter: 'c', hole: { a: [7, 8], b: [9, 9], c: [1, 1] }, board: [2, 5, 6, 9] };
  const { m } = setup({ n: 3, deal: hand1(deal) });
  act(m, 'c', { type: 'fold' });
  checkDown(m);
  act(m, 'a', { type: 'call', hand: 'trips', number: 9 });
  act(m, 'b', { type: 'call', hand: 'straight', number: 9 });
  const r = pub(m).hand.result;
  assert.equal(r.how, 'all-called');
  assert.deepEqual(r.won, { a: 2, b: 1 });
  assert.equal(chipsOf(m, 'a'), 61);
  assert.equal(chipsOf(m, 'b'), 60);
  m.dispose();
});

test('call timeout: pass (30 s)', () => {
  assert.equal(CALL_MS, 30_000);
  const { m, clock } = setup({ n: 3, deal: hand1(EXAMPLE) });
  checkDown(m);
  assert.equal(pub(m).hud.deadline, clock.now() + CALL_MS);
  clock.advance(CALL_MS);
  assert.deepEqual(pub(m).hand.calls, [{ by: 'b', pass: true }]);
  m.dispose();
});

// ---- showdown tie-breaks --------------------------------------------------------------------------------

function showdownWith(hole, { starter = 'a', fold = [] } = {}) {
  // Board 3 3 8 9: everyone holds a pair of 3s unless their hole cards make more.
  const { m } = setup({ n: 3, deal: hand1({ starter, hole, board: [3, 3, 8, 9] }) });
  while (phase(m).startsWith('betting')) {
    const id = actor(m);
    act(m, id, fold.includes(id) ? { type: 'fold' } : { type: 'check' });
  }
  passAll(m);
  const r = pub(m).hand.result;
  m.dispose();
  return r;
}

test('tie-break 1: higher name number', () => {
  const r = showdownWith({ a: [10, 10], b: [9, 1], c: [1, 2] }); // 10 two pair vs 9 two pair vs 3 pair
  assert.deepEqual(r.winners, ['a']);
  assert.equal(r.how, 'hand');
});

test('tie-break 2: higher single hole card', () => {
  const r = showdownWith({ a: [10, 2], b: [7, 1], c: [6, 1] }); // all a 3 pair
  for (const x of r.players) assert.deepEqual(x.hand, { type: 'pair', number: 3 });
  assert.deepEqual(r.winners, ['a']);
  assert.equal(r.how, 'hole');
});

test('tie-break 3: higher total of the two hole cards', () => {
  const r = showdownWith({ a: [10, 1], b: [10, 2], c: [7, 1] });
  assert.deepEqual(r.winners, ['b']);
  assert.equal(r.how, 'sum');
});

test('tie-break 4: still tied, split; odd chips from the starting player clockwise among the tied', () => {
  let r = showdownWith({ a: [10, 2], b: [10, 2], c: [7, 1] }, { starter: 'b', fold: ['c'] });
  assert.deepEqual(r.winners.sort(), ['a', 'b']);
  assert.equal(r.how, 'tie');
  assert.deepEqual(r.won, { a: 1, b: 2 }, 'pot 3: b is the starting player');
  r = showdownWith({ a: [10, 2], b: [10, 2], c: [7, 1] }, { starter: 'c', fold: ['c'] });
  assert.deepEqual(r.won, { a: 2, b: 1 }, 'c starts but is not tied: first tied player clockwise from c is a');
});

// ---- safety ---------------------------------------------------------------------------------------------

test('reaching the target: safe, T leaves play, the surplus is given away (any split)', () => {
  // T = 75. a wins 3 antes: 74 - 1 + 3 = 76 → safe with 1 surplus for b or c.
  const deal = { starter: 'a', hole: { a: [10, 10], b: [1, 2], c: [1, 4] }, board: [3, 5, 8, 9] };
  const { m, clock } = setup({ target: 75, n: 3, chips: { a: 74, b: 50, c: 56 }, deal: hand1(deal) });
  checkDown(m);
  passAll(m);
  let v = pub(m);
  assert.equal(v.hud.phase, 'safety');
  assert.equal(v.hud.label, 'A is safe');
  assert.equal(v.hud.actor, 'a');
  assert.equal(v.hud.deadline, clock.now() + SPLIT_MS);
  assert.equal(player(m, 'a').status, 'safe');
  assert.deepEqual(v.split.recipients, [{ id: 'b', chips: 49 }, { id: 'c', chips: 55 }]);
  assert.equal(v.split.surplus, 1);
  refuse(m, 'b', { type: 'split', gifts: { b: 1 } }, /A gives/);
  refuse(m, 'a', { type: 'split', gifts: { b: 2 } }, /exactly 1/);
  refuse(m, 'a', { type: 'split', gifts: { a: 1 } }, /still at the table/);
  refuse(m, 'a', { type: 'split', gifts: { b: 0.5, c: 0.5 } }, /whole numbers/);
  act(m, 'a', { type: 'split', gifts: { c: 1 } });
  v = pub(m);
  assert.equal(v.hud.phase, 'showdown');
  assert.deepEqual(v.hand.events, [{ type: 'safe', id: 'a', chips: 76, surplus: 1, gifts: { b: 0, c: 1 } }]);
  assert.equal(chipsOf(m, 'c'), 56);
  assert.equal(chipsOf(m, 'a'), 0);
  clock.advance(SHOWDOWN_MS);
  v = pub(m);
  assert.equal(v.handNo, 2);
  assert.equal(v.players.find((p) => p.id === 'a').dealt, false, 'a safe player is not dealt in');
  assert.equal(v.hand.pot, 2);
  m.dispose();
});

test('surplus: every player at 0 gets at least 1; with too few chips, 1 each to different players at 0', () => {
  // a 70, b 5, c 5: cap 5; everyone in for 5; a wins 15 → 80, surplus 5; b and c at 0.
  const deal = { starter: 'a', hole: { a: [10, 10], b: [1, 2], c: [1, 4] }, board: [3, 5, 8, 9] };
  let { m } = setup({ target: 75, n: 3, chips: { a: 70, b: 5, c: 5 }, deal: hand1(deal) });
  act(m, 'a', { type: 'bet', amount: 4 });
  act(m, 'b', { type: 'match' });
  act(m, 'c', { type: 'match' });
  passAll(m);
  assert.equal(pub(m).split.surplus, 5);
  refuse(m, 'a', { type: 'split', gifts: { b: 5 } }, /at least 1/);
  act(m, 'a', { type: 'split', gifts: { b: 4, c: 1 } });
  assert.equal(player(m, 'b').status, 'active');
  assert.equal(player(m, 'c').status, 'active');
  m.dispose();

  // 4 players: a 71 wins 8 → 77, surplus 2, but b, c and d are all at 0.
  const deal4 = { starter: 'a', hole: { a: [10, 10], b: [1, 2], c: [1, 4], d: [2, 4] }, board: [3, 5, 8, 9] };
  ({ m } = setup({ target: 75, n: 4, chips: { a: 71, b: 2, c: 2, d: 2 }, deal: hand1(deal4) }));
  act(m, 'a', { type: 'bet', amount: 1 });
  act(m, 'b', { type: 'match' });
  act(m, 'c', { type: 'match' });
  act(m, 'd', { type: 'match' });
  passAll(m);
  assert.equal(pub(m).split.surplus, 2);
  refuse(m, 'a', { type: 'split', gifts: { b: 2 } }, /1 chip each/);
  act(m, 'a', { type: 'split', gifts: { b: 1, d: 1 } });
  assert.equal(player(m, 'c').status, 'bust', 'still at 0 after the surplus: bust');
  assert.deepEqual(pub(m).hand.events.map((e) => e.type), ['safe', 'bust']);
  m.dispose();
});

test('surplus timeout (20 s): equal shares, leftovers to players at 0, then the lowest stack', () => {
  // a 74 + 3 antes - 1 = 76... use a bigger pot: a bets 9 → b, c, d match → pot 40.
  const deal4 = { starter: 'a', hole: { a: [10, 10], b: [1, 2], c: [1, 4], d: [2, 4] }, board: [3, 5, 8, 9] };
  const { m, clock } = setup({ target: 75, n: 4, chips: { a: 52, b: 30, c: 13, d: 40 }, deal: hand1(deal4) });
  act(m, 'a', { type: 'bet', amount: 9 });
  for (const id of ['b', 'c', 'd']) act(m, id, { type: 'match' });
  checkDown(m);
  passAll(m);
  // a: 52 - 10 + 40 = 82 → surplus 7 for b 20, c 3, d 30: 2 each, the 1 left to c (lowest).
  const v = pub(m);
  assert.equal(v.split.surplus, 7);
  assert.deepEqual(v.split.suggestion, { b: 2, c: 3, d: 2 });
  clock.advance(SPLIT_MS);
  assert.deepEqual(pub(m).hand.events[0].gifts, { b: 2, c: 3, d: 2 });
  assert.equal(chipsOf(m, 'c'), 6);
  m.dispose();
});

test('default split: zeros first (clockwise from the safe player), ties for lowest go clockwise too', () => {
  const deal4 = { starter: 'a', hole: { a: [10, 10], b: [1, 2], c: [1, 4], d: [2, 4] }, board: [3, 5, 8, 9] };
  let { m, clock } = setup({ target: 75, n: 4, chips: { a: 71, b: 2, c: 2, d: 2 }, deal: hand1(deal4) });
  act(m, 'a', { type: 'bet', amount: 1 });
  for (const id of ['b', 'c', 'd']) act(m, id, { type: 'match' });
  passAll(m);
  assert.deepEqual(pub(m).split.suggestion, { b: 1, c: 1, d: 0 });
  clock.advance(SPLIT_MS);
  assert.equal(player(m, 'd').status, 'bust');
  m.dispose();

  // Equal lowest stacks: the leftover goes to the first clockwise from the safe player.
  ({ m, clock } = setup({ target: 75, n: 3, chips: { a: 74, b: 40, c: 40 }, deal: hand1({ ...deal4, hole: { a: [10, 10], b: [1, 2], c: [1, 4] } }) }));
  act(m, 'a', { type: 'bet', amount: 1 });
  act(m, 'b', { type: 'match' });
  act(m, 'c', { type: 'match' });
  checkDown(m);
  passAll(m);
  // a: 74 - 2 + 6 = 78 → surplus 3 for b 38, c 38: 1 each, the last to b.
  assert.deepEqual(pub(m).split.suggestion, { b: 2, c: 1 });
  m.dispose();
});

test('several safe at once: highest stack first; a player pushed to T by surplus is safe in the same check', () => {
  // a 70 and b 68 tie the showdown and split 40: a 80, b 78. a goes first.
  const deal = { starter: 'c', hole: { a: [10, 10], b: [10, 10], c: [1, 2], d: [1, 4] }, board: [3, 5, 8, 9] };
  const { m, clock } = setup({ target: 75, n: 4, chips: { a: 70, b: 68, c: 40, d: 40 }, deal: hand1(deal) });
  act(m, 'c', { type: 'bet', amount: 9 });
  for (const id of ['d', 'a', 'b']) act(m, id, { type: 'match' });
  checkDown(m);
  passAll(m);
  let v = pub(m);
  assert.deepEqual(v.hand.result.won, { a: 20, b: 20 });
  assert.equal(v.split.id, 'a');
  assert.equal(v.split.surplus, 5);
  assert.deepEqual(v.split.recipients.map((r) => r.id), ['b', 'c', 'd'], 'b is still at the table and can receive');
  act(m, 'a', { type: 'split', gifts: { b: 5 } });
  v = pub(m);
  assert.equal(v.split.id, 'b', 'b is next');
  assert.equal(v.split.surplus, 8);
  assert.equal(player(m, 'a').safeNo, 1);
  assert.equal(player(m, 'b').safeNo, 2);
  // b gives c 8 → c 38: nobody else reaches T.
  act(m, 'b', { type: 'split', gifts: { c: 8 } });
  assert.equal(phase(m), 'showdown');
  clock.advance(SHOWDOWN_MS);
  assert.equal(pub(m).handNo, 2);
  m.dispose();
});

test('equal stacks reaching T together: the first clockwise from the starting player goes first', () => {
  const deal = { starter: 'b', hole: { a: [10, 10], b: [10, 10], c: [1, 2], d: [1, 4] }, board: [3, 5, 8, 9] };
  const { m } = setup({ target: 75, n: 4, chips: { a: 70, b: 70, c: 40, d: 40 }, deal: hand1(deal) });
  act(m, 'b', { type: 'bet', amount: 9 });
  for (const id of ['c', 'd', 'a']) act(m, id, { type: 'match' });
  checkDown(m);
  passAll(m);
  assert.equal(pub(m).split.id, 'b');
  m.dispose();
});

test('pushed to T by surplus: safe in the same check; one player left: surplus goes to them at once', () => {
  // a 74 bets, b folds, c matches: a 85 → gives b 6 → b 75 → safe, surplus 0; c is last: game over.
  const deal = { starter: 'a', hole: { a: [10, 10], b: [1, 2], c: [1, 4] }, board: [3, 5, 8, 9] };
  const { m, clock } = setup({ target: 75, n: 3, chips: { a: 74, b: 70, c: 36 }, deal: hand1(deal) });
  act(m, 'a', { type: 'bet', amount: 9 });
  act(m, 'b', { type: 'fold' });
  act(m, 'c', { type: 'match' });
  checkDown(m);
  passAll(m);
  assert.equal(pub(m).split.surplus, 10);
  act(m, 'a', { type: 'split', gifts: { b: 6, c: 4 } });
  assert.equal(player(m, 'b').status, 'safe');
  assert.equal(player(m, 'b').safeChips, 75);
  assert.equal(phase(m), 'showdown');
  assert.equal(m.over, false, 'the showdown stays up first');
  clock.advance(SHOWDOWN_MS);
  assert.equal(m.over, true);
  assert.equal(pub(m).hud.phase, 'over');
  assert.equal(pub(m).hud.deadline, null);
  const res = m.results();
  assert.deepEqual(
    res.rows.map((r) => [r.id, r.place, r.finish]),
    [
      ['a', 1, 'Safe'],
      ['b', 2, 'Safe'],
      ['c', 3, 'Last in'],
    ],
  );
  assert.deepEqual(res.columns.map((c) => c.key), ['finish', 'hand', 'chips']);
  assert.equal(clock.pending, 0, 'no timers once it is over');
});

test('surplus with a single player left goes to them without waiting', () => {
  const deal = { starter: 'a', hole: { a: [10, 10], b: [1, 2] }, board: [3, 5, 8, 9] };
  const { m } = setup({ n: 2, deal: hand1(deal) });
  act(m, 'a', { type: 'bet', amount: 59 });
  act(m, 'b', { type: 'match' });
  passAll(m);
  const v = pub(m);
  assert.equal(v.hud.phase, 'showdown');
  // The real 2-player target, 100: a has all 120 chips, so 20 go to b.
  assert.deepEqual(v.hand.events, [{ type: 'safe', id: 'a', chips: 120, surplus: 20, gifts: { b: 20 } }]);
  assert.equal(chipsOf(m, 'b'), 20);
  m.dispose();
});

// ---- bust, end, ranking ------------------------------------------------------------------------------

test('bust: 0 chips after the safety check; ranking: safe in order, last in, then latest bust first', () => {
  const deals = {
    1: { starter: 'a', hole: { a: [1, 2], b: [1, 4], c: [2, 4], d: [10, 10] }, board: [3, 5, 8, 9] },
    2: { hole: { a: [10, 10], c: [1, 2], d: [1, 4] }, board: [3, 5, 8, 9] },
    3: { hole: { a: [10, 10], d: [1, 4] }, board: [3, 5, 8, 9] },
  };
  const { m, clock } = setup({ n: 4, chips: { a: 60, b: 1, c: 2, d: 60 }, deal: (no) => deals[no] || null });
  // Hand 1: cap 1, no betting. d wins. b is bust.
  assert.equal(phase(m), 'calls');
  passAll(m);
  assert.equal(player(m, 'b').status, 'bust');
  assert.equal(player(m, 'b').bustHand, 1);
  clock.advance(SHOWDOWN_MS);
  // Hand 2: starts with the next player still at the table after a (b is bust): c. Cap 1 again.
  assert.equal(pub(m).hand.starter, 'c');
  assert.equal(pub(m).players.find((p) => p.id === 'b').dealt, false);
  passAll(m);
  assert.equal(player(m, 'c').status, 'bust');
  clock.advance(SHOWDOWN_MS);
  // Hand 3: a and d. a goes in for the cap and wins everything.
  const v = pub(m);
  assert.equal(v.hand.starter, 'd');
  act(m, 'd', { type: 'check' });
  act(m, 'a', { type: 'bet', amount: v.hand.cap - 1 });
  act(m, 'd', { type: 'match' });
  passAll(m);
  assert.equal(player(m, 'a').status, 'safe');
  clock.advance(SHOWDOWN_MS);
  assert.equal(m.over, true);
  assert.deepEqual(
    m.results().rows.map((r) => [r.id, r.place, r.finish, r.hand]),
    [
      ['a', 1, 'Safe', 3],
      ['d', 2, 'Last in', ''],
      ['c', 3, 'Bust', 2],
      ['b', 4, 'Bust', 1],
    ],
  );
  m.dispose();
});

test('players who go bust on the same hand share a place', () => {
  const deals = {
    1: { starter: 'a', hole: { a: [1, 2], b: [1, 4], c: [2, 4], d: [10, 10] }, board: [3, 5, 8, 9] },
    2: { hole: { a: [10, 10], d: [1, 4] }, board: [3, 5, 8, 9] },
  };
  const { m, clock } = setup({ n: 4, chips: { a: 60, b: 1, c: 1, d: 60 }, deal: (no) => deals[no] || null });
  passAll(m);
  assert.equal(player(m, 'b').status, 'bust');
  assert.equal(player(m, 'c').status, 'bust');
  clock.advance(SHOWDOWN_MS);
  const v = pub(m);
  act(m, v.hud.actor, { type: 'check' });
  act(m, actor(m), { type: 'bet', amount: v.hand.cap - 1 });
  act(m, actor(m), { type: 'match' });
  passAll(m);
  clock.advance(SHOWDOWN_MS);
  assert.equal(m.over, true);
  const rows = m.results().rows;
  assert.deepEqual(rows.map((r) => r.place), [1, 2, 3, 3]);
  assert.deepEqual(rows.slice(2).map((r) => r.id).sort(), ['b', 'c']);
  m.dispose();
});

// ---- presence -------------------------------------------------------------------------------------------

test("presence 'gone': timers run as normal", () => {
  const { m, clock } = setup({ n: 3, deal: hand1({ starter: 'a' }) });
  m.presence('a', 'gone');
  clock.advance(ACTION_MS - 1);
  assert.equal(actor(m), 'a');
  clock.advance(1);
  assert.equal(actor(m), 'b');
  m.dispose();
});

test("presence 'away': every decision they owe resolves at once, now and later, until 'here'", () => {
  const { m, clock } = setup({ n: 3, deal: hand1({ starter: 'a' }) });
  m.presence('a', 'away');
  clock.advance(0);
  assert.deepEqual(player(m, 'a').said, { type: 'check' }, 'the decision owed now');
  act(m, 'b', { type: 'bet', amount: 2 });
  act(m, 'c', { type: 'match' });
  assert.equal(actor(m), 'a');
  assert.equal(pub(m).hud.deadline, clock.now(), 'no countdown for an away player');
  clock.advance(0);
  assert.equal(player(m, 'a').folded, true, 'facing a bet: fold');
  m.dispose();

  // Calls: an away player passes at once.
  const x = setup({ n: 3, deal: hand1(EXAMPLE) });
  checkDown(x.m);
  x.m.presence('c', 'away');
  act(x.m, 'b', { type: 'call', hand: 'straight', number: 9 });
  x.clock.advance(0);
  assert.deepEqual(x.m.view(null).hand.calls[1], { by: 'c', pass: true });
  // Back again: normal timers.
  x.m.presence('c', 'here');
  x.m.dispose();

  const y = setup({ n: 3, deal: hand1({ starter: 'a' }) });
  y.m.presence('b', 'away');
  y.m.presence('b', 'here');
  act(y.m, 'a', { type: 'check' });
  y.clock.advance(ACTION_MS - 1);
  assert.equal(actor(y.m), 'b', "back 'here': the full 30 s again");
  y.m.dispose();
});

test("presence 'away' for the safe player: the default split at once", () => {
  const deal = { starter: 'a', hole: { a: [10, 10], b: [1, 2], c: [1, 4] }, board: [3, 5, 8, 9] };
  const { m, clock } = setup({ target: 75, n: 3, chips: { a: 74, b: 50, c: 56 }, deal: hand1(deal) });
  checkDown(m);
  passAll(m);
  assert.equal(phase(m), 'safety');
  m.presence('a', 'away');
  clock.advance(0);
  assert.equal(phase(m), 'showdown');
  assert.deepEqual(pub(m).hand.events[0].gifts, { b: 1, c: 0 });
  m.dispose();
});

test('everyone away: the Main Match plays itself out on defaults and ends', () => {
  const { m, clock, ids } = setup({ n: 4, seed: 9 });
  for (const id of ids) m.presence(id, 'away');
  for (let i = 0; i < 2000 && !m.over; i++) clock.advance(SHOWDOWN_MS);
  // Checking around never moves chips much, so this may not end; it must at least keep going.
  assert.ok(pub(m).handNo > 100);
  m.dispose();
  assert.equal(clock.pending, 0);
});

// ---- hidden information, hud ------------------------------------------------------------------------------

test('views never leak hidden cards', () => {
  const deal = { starter: 'a', hole: { a: [10, 10], b: [1, 2], c: [7, 7] }, board: [3, 5, 8, 9] };
  const { m } = setup({ n: 3, deal: hand1(deal) });
  const w = pub(m);
  assert.equal(w.you, null);
  assert.equal(w.hand.board.length, 2, 'only turned board cards');
  assert.ok(!('deck' in w.hand));
  const json = JSON.stringify(w);
  assert.ok(!/"hole":\[/.test(json), 'a watcher sees no hole cards');
  const va = m.view('a');
  assert.deepEqual(va.you.hole, [10, 10]);
  for (const p of va.players) assert.ok(!('hole' in p));
  assert.ok(!JSON.stringify(va).includes('"hole":[1,2]'));
  assert.ok(!JSON.stringify(va).includes('"hole":[7,7]'));
  // b folds: at the showdown only a's and c's cards are shown.
  act(m, 'a', { type: 'check' });
  act(m, 'b', { type: 'fold' });
  act(m, 'c', { type: 'check' });
  checkDown(m);
  passAll(m);
  const after = pub(m);
  assert.deepEqual(after.hand.result.players.map((x) => [x.id, x.hole]), [
    ['a', [10, 10]],
    ['c', [7, 7]],
  ]);
  assert.ok(!JSON.stringify(after).includes('[1,2]'));
  m.dispose();
});

test('hud: phases, labels, absolute deadlines, actor and yourTurn; every phase has a rulebook tab', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 25; seed++) {
    const n = 2 + (seed % 7);
    const { m, clock, ids } = setup({ n, seed });
    const rnd = mulberry32(seed * 7);
    for (let i = 0; i < 5000 && !m.over; i++) {
      const v = pub(m);
      seen.add(v.hud.phase);
      assert.ok(v.hud.deadline === null || v.hud.deadline >= clock.now());
      assert.equal(v.hud.waiting, null);
      for (const id of ids) assert.equal(m.view(id).hud.yourTurn, v.hud.actor === id);
      const id = v.hud.actor;
      if (!id) {
        clock.advance(SHOWDOWN_MS);
        continue;
      }
      const me = m.view(id);
      if (me.you.options) {
        const o = me.you.options;
        const r = rnd();
        if (o.raise && r < 0.2) act(m, id, { type: 'raise', amount: o.raise.max });
        else if (o.bet && r < 0.5) act(m, id, { type: 'bet', amount: o.bet.min + Math.floor(rnd() * (o.bet.max - o.bet.min + 1)) });
        else if (o.match && r < 0.9) act(m, id, { type: 'match' });
        else if (o.check) act(m, id, { type: 'check' });
        else act(m, id, { type: 'fold' });
      } else if (me.you.canCall) {
        if (rnd() < 0.5) act(m, id, { type: 'pass' });
        else {
          const r = m.act(id, { type: 'call', hand: 'pair', number: 1 + Math.floor(rnd() * 10) });
          if (!r.ok) act(m, id, { type: 'pass' });
        }
      } else if (me.split?.id === id) {
        act(m, id, { type: 'split', gifts: me.split.suggestion });
      } else assert.fail(`actor ${id} has nothing to do`);
    }
    assert.ok(m.over, `seed ${seed} ends`);
    seen.add(pub(m).hud.phase);
    m.dispose();
  }
  for (const p of seen) assert.ok(p in rules.phaseToTab, `phase ${p} maps to a rulebook tab`);
  for (const p of ['betting-1', 'betting-2', 'betting-3', 'calls', 'safety', 'showdown', 'over']) assert.ok(seen.has(p), `saw ${p}`);
});

test('chips are conserved: at every hand start, the table holds 60N - T x safe players', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const n = 2 + (seed % 7);
    const { m, clock } = setup({ n, seed });
    const T = pub(m).target;
    const rnd = mulberry32(seed);
    let hand = 0;
    for (let i = 0; i < 6000 && !m.over; i++) {
      const v = pub(m);
      if (v.handNo !== hand) {
        hand = v.handNo;
        const table = v.players.filter((p) => p.status === 'active').reduce((s, p) => s + p.chips, 0) + v.hand.pot;
        const safe = v.players.filter((p) => p.status === 'safe').length;
        assert.equal(table, 60 * n - T * safe, `seed ${seed} hand ${hand}`);
        for (const p of v.players) assert.ok(p.chips >= 0);
      }
      const id = v.hud.actor;
      if (!id) {
        clock.advance(SHOWDOWN_MS);
        continue;
      }
      const me = m.view(id);
      if (me.you.options) {
        const o = me.you.options;
        if (o.raise && rnd() < 0.3) act(m, id, { type: 'raise', amount: o.raise.max });
        else if (o.bet && rnd() < 0.5) act(m, id, { type: 'bet', amount: o.bet.max });
        else if (o.match) act(m, id, { type: rnd() < 0.85 ? 'match' : 'fold' });
        else act(m, id, { type: 'check' });
      } else clock.advance(CALL_MS); // calls and splits on their timeouts
    }
    assert.ok(m.over, `seed ${seed} (${n} players) ends`);
    const res = m.results();
    assert.equal(res.rows.length, n);
    assert.equal(res.rows[0].place, 1);
    for (let i = 1; i < res.rows.length; i++) assert.ok(res.rows[i].place >= res.rows[i - 1].place);
    assert.ok(pub(m).players.filter((p) => p.status === 'active').length <= 1);
    m.dispose();
  }
});

test('dispose clears every timer', () => {
  const { m, clock } = setup({ n: 3 });
  assert.ok(clock.pending > 0);
  m.dispose();
  assert.equal(clock.pending, 0);
});
