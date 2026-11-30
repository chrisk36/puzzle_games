// Twenty or One: an independent check of the engine against the spec, rule by rule, plus
// hidden-information scans, timer checks and a long seeded fuzz with garbage input.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, START_CHIPS, X_CHOICE_MS, ACTION_MS, EQUATION_MS, SHOWDOWN_MS, FOLD_WIN_MS } from '../engine.js';
import rules from '../rules.js';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32 } from '../../../lib/random.js';
import { makeDeck, isNumber, checkEquation, distance, compareDist, frac } from '../public/equation.js';

// ---- helpers ------------------------------------------------------------------------------------------

function seedFirst(n, seat) {
  for (let s = 1; s < 5000; s++) if (Math.floor(mulberry32(s)() * n) === seat) return s;
  throw new Error('no seed');
}

function setup({ n = 2, decks = {}, chips, handLimit = 15, first = 0, seed, settings } = {}) {
  const clock = new FakeClock();
  const seats = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `P${i}` }));
  const g = { clock, changes: 0 };
  g.m = createMatch({
    seats,
    settings: settings ?? { handLimit },
    clock,
    rng: mulberry32(seed ?? seedFirst(n, first)),
    onChange: () => g.changes++,
    test: { deck: (h) => decks[h], chips },
  });
  return g;
}

/** Cards in deal order for players listed from the first player: [hidden, open 1, open 2, fourth]. */
const stack = (...ps) => [0, 1, 2, 3].flatMap((k) => ps.map((p) => p[k]).filter((c) => c !== undefined));
const plain = (n) => stack(...Array.from({ length: n }, (_, i) => [0, 1, 2, 3].map((k) => `${k + 2 * i}${'GSBD'[k]}`)));
const pl = (m, id, viewer = null) => m.view(viewer).players.find((p) => p.id === id);
const hud = (m, viewer = null) => m.view(viewer).hud;
const ok = (res) => assert.equal(res.ok, true, res.error);
const fails = (res, re) => {
  assert.equal(res.ok, false);
  assert.equal(typeof res.error, 'string');
  if (re) assert.match(res.error, re);
};
const E = (nums, ops = ['+', '-', '/'], sqrt = []) => ({ nums, ops, sqrt });
const lock = (m, id, decl, a, b = a) => m.act(id, { type: 'lock', decl, a, b });
const draft = (m, id, decl, a, b = a) => m.act(id, { type: 'draft', decl, a, b });
function checkRound(m) {
  const phase = m.view(null).phase;
  while (m.view(null).phase === phase && m.view(null).hud.actor) ok(m.act(m.view(null).hud.actor, { type: 'check' }));
}
function toEquations(m) {
  while (m.view(null).phase.startsWith('betting')) checkRound(m);
  assert.equal(m.view(null).phase, 'equation');
}
function perms(a) {
  if (a.length <= 1) return [a];
  return a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
}
/** An arrangement of these cards that hits `target` exactly (no roots), or null. */
function solve(nums, ops, target) {
  const hand = { numbers: nums, ops, roots: 0 };
  for (const n of perms(nums))
    for (const o of perms(ops)) {
      const c = checkEquation(hand, E(n, o));
      if (c.ok && compareDist(distance(c.value, target), frac(0)) === 0) return E(n, o);
    }
  return null;
}
const sumChips = (v) => v.players.reduce((s, p) => s + p.chips, 0);

// ---- the deal ---------------------------------------------------------------------------------------------

describe('verify: the deal', () => {
  test('a × pauses the deal for its owner: later players have no open cards yet', () => {
    const deck = ['5G', '6G', '7G', 'x1', '8G', '9G', '10G', '1G', '2G', '3G', '0G', '0S', '0B'];
    const { m, clock } = setup({ n: 3, decks: { 1: deck } });
    const v = m.view('s0');
    assert.equal(v.phase, 'deal');
    assert.equal(v.hud.actor, 's0');
    assert.equal(v.hud.deadline, clock.now() + X_CHOICE_MS);
    assert.deepEqual(pl(m, 's0').specials, ['x1']);
    assert.deepEqual(pl(m, 's0').ops, ['+', '-', '/'], 'nothing discarded before the choice');
    for (const id of ['s0', 's1', 's2']) assert.deepEqual(pl(m, id).numbers, []);
    assert.equal(m.view('s1').you.hidden, '6G');
    assert.equal(m.view('s1').you.xChoice, null);
    ok(m.act('s0', { type: 'discard', op: '-' }));
    assert.deepEqual(pl(m, 's0').numbers, ['8G', '1G']);
    assert.deepEqual(pl(m, 's1').numbers, ['9G', '2G']);
    assert.deepEqual(pl(m, 's2').numbers, ['10G', '3G']);
    assert.deepEqual(pl(m, 's0').ops, ['+', '/', 'x']);
    assert.equal(m.view(null).phase, 'betting-1');
  });

  test('fourth card × with only + left: + goes without a pause; a third × is itself discarded', () => {
    // s0: open 1 = x1 (choose −), extra 7G; open 2 = 9G; fourth = x2 (forced +), extra x3 (dropped), extra 1G.
    const deck = ['5G', '6G', 'x1', '7G', '8G', '9G', '10G', 'x2', 'x3', '1G', '2G'];
    const { m } = setup({ n: 2, decks: { 1: deck } });
    ok(m.act('s0', { type: 'discard', op: '-' }));
    checkRound(m);
    const v = m.view(null);
    assert.equal(v.phase, 'betting-2', 'no pause for a forced discard');
    const p = pl(m, 's0');
    assert.deepEqual(p.ops, ['/', 'x', 'x']);
    assert.deepEqual(p.opsOut, ['-', '+']);
    assert.deepEqual(p.dropped, ['x3']);
    assert.deepEqual(p.numbers, ['7G', '9G', '1G']);
    assert.deepEqual(pl(m, 's1').numbers, ['8G', '10G', '2G']);
    assert.deepEqual(m.view('s0').you.hand.numbers, ['5G', '7G', '9G', '1G']);
  });

  test('a special drawn for a hidden card goes back into the deck (it can come up again)', () => {
    let again = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { m } = setup({ n: 8, seed, decks: { 1: ['x1'] } });
      const v = m.view(null);
      assert.ok(v.log.some((e) => e.k === 'redraw' && e.card === 'x1'));
      // Finish the deal; x1 is back in the 52 and often turns up face up later.
      for (let guard = 0; guard < 50 && m.view(null).phase === 'deal'; guard++) ok(m.act(hud(m).actor, { type: 'discard', op: '+' }));
      for (const p of m.view(null).players) if (p.specials.includes('x1') || p.dropped.includes('x1')) again++;
      for (const p of m.view(null).players) assert.ok(isNumber(m.view(p.id).you.hidden));
    }
    assert.ok(again > 0, 'the returned special was drawn again in some hands');
  });

  test('ante and a fresh deck every hand; every card dealt in a hand is different', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const n = 2 + (seed % 7);
      const { m, clock } = setup({ n, seed, handLimit: 3 });
      let lastHand = 0;
      for (let guard = 0; guard < 400 && !m.over; guard++) {
        const v = m.view(null);
        if (v.hand !== lastHand) {
          lastHand = v.hand;
          if (!['showdown', 'won'].includes(v.phase)) {
            const inHand = v.players.filter((p) => p.inHand && !p.out);
            for (const p of inHand) assert.ok(p.committed >= 1, 'the ante counts as committed');
          }
        }
        const seen = [];
        for (const p of v.players) {
          if (!p.inHand) continue;
          const own = m.view(p.id).you;
          if (own.hidden) seen.push(own.hidden);
          seen.push(...p.numbers, ...p.specials, ...p.dropped);
        }
        assert.equal(new Set(seen).size, seen.length, 'no card twice in one hand');
        const h = v.hud;
        if (v.phase === 'deal') ok(m.act(h.actor, { type: 'discard', op: '+' }));
        else if (h.actor) ok(m.act(h.actor, { type: 'check' }));
        else if (v.phase === 'equation') clock.advance(EQUATION_MS);
        else clock.advance(SHOWDOWN_MS);
      }
    }
  });
});

// ---- betting ------------------------------------------------------------------------------------------------

describe('verify: betting', () => {
  test('min raise is the size of the last bet or raise; a short raise to the cap is allowed in round 2', () => {
    const { m } = setup({ n: 3, chips: [20, 50, 50], decks: { 1: plain(3) } });
    assert.equal(m.view(null).cap, 20);
    ok(m.act('s0', { type: 'bet', to: 2 }));
    assert.equal(m.view('s1').you.legal.raise.min, 4);
    ok(m.act('s1', { type: 'raise', to: 7 }));
    assert.equal(m.view('s2').you.legal.raise.min, 12, 'raise of 5 → next raise at least 5');
    fails(m.act('s2', { type: 'raise', to: 11 }));
    ok(m.act('s2', { type: 'raise', to: 12 }));
    assert.equal(m.view('s0').you.legal.call, 10);
    assert.equal(m.view('s0').you.legal.raise.min, 17);
    ok(m.act('s0', { type: 'call' }));
    ok(m.act('s1', { type: 'call' }));
    let v = m.view(null);
    assert.equal(v.phase, 'betting-2');
    assert.equal(v.pot, 39);
    assert.equal(v.hud.actor, 's0');
    assert.deepEqual(m.view('s0').you.legal.bet, { min: 1, max: 7 }, 'cap 20 − 13 already in');
    ok(m.act('s0', { type: 'bet', to: 5 }));
    assert.deepEqual(m.view('s1').you.legal.raise, { min: 7, max: 7 });
    ok(m.act('s1', { type: 'raise', to: 7 }));
    assert.equal(m.view('s2').you.legal.raise, null);
    assert.equal(m.view('s2').you.legal.call, 7);
    ok(m.act('s2', { type: 'call' }));
    ok(m.act('s0', { type: 'call' }));
    v = m.view(null);
    assert.equal(v.phase, 'equation');
    assert.deepEqual(
      v.players.map((p) => [p.chips, p.committed]),
      [
        [0, 20],
        [30, 20],
        [30, 20],
      ],
    );
    assert.equal(v.pot, 60);
  });

  test('a betting round ends as soon as everyone still in has matched: the bettor does not act again', () => {
    const { m } = setup({ n: 3, decks: { 1: plain(3) } });
    ok(m.act('s0', { type: 'bet', to: 2 }));
    ok(m.act('s1', { type: 'call' }));
    ok(m.act('s2', { type: 'call' }));
    assert.equal(m.view(null).phase, 'betting-2');
  });

  test('the cap stays at the smallest starting stack even after that player folds', () => {
    const { m } = setup({ n: 3, chips: [5, 50, 50], decks: { 1: plain(3) } });
    ok(m.act('s0', { type: 'fold' }));
    assert.deepEqual(m.view('s1').you.legal.bet, { min: 1, max: 4 });
    fails(m.act('s1', { type: 'bet', to: 5 }), /1 to 4/);
  });

  test('everyone still in reaches the cap in round 1: the fourth card is dealt and round 2 is skipped', () => {
    const { m } = setup({ n: 2, chips: [8, 50], decks: { 1: plain(2) } });
    ok(m.act('s0', { type: 'bet', to: 7 }));
    ok(m.act('s1', { type: 'call' }));
    const v = m.view(null);
    assert.equal(v.phase, 'equation');
    for (const p of v.players) assert.equal(p.numbers.length, 3);
    assert.ok(v.log.some((e) => e.k === 'capped' && e.round === 2));
  });

  test('the last player in during round 2 takes the pot at once; no equations', () => {
    const { m } = setup({ n: 3, decks: { 1: plain(3) } });
    checkRound(m);
    ok(m.act('s0', { type: 'bet', to: 3 }));
    ok(m.act('s1', { type: 'fold' }));
    ok(m.act('s2', { type: 'fold' }));
    const v = m.view('s1');
    assert.equal(v.phase, 'won');
    assert.equal(v.result.winner, 's0');
    assert.equal(v.result.amount, 6);
    assert.equal(pl(m, 's0').chips, 49 - 3 + 6);
    assert.equal(pl(m, 's0', 's1').hidden, 'back');
    fails(lock(m, 's0', 'high', m.view('s0').you.hand ? E(m.view('s0').you.hand.numbers) : null), /not time/);
  });

  test('timeout facing a bet folds; timeout with nothing to call checks; deadlines are absolute', () => {
    const g = setup({ n: 3, decks: { 1: plain(3) } });
    const { m, clock } = g;
    const t0 = clock.now();
    assert.equal(hud(m).deadline, t0 + ACTION_MS);
    clock.advance(ACTION_MS);
    assert.equal(m.view(null).log.at(-1).k, 'check');
    assert.equal(hud(m).actor, 's1');
    assert.equal(hud(m).deadline, t0 + 2 * ACTION_MS);
    ok(m.act('s1', { type: 'bet', to: 2 }));
    const c = g.changes;
    clock.advance(ACTION_MS);
    assert.ok(g.changes > c, 'onChange after the timeout');
    assert.equal(pl(m, 's2').folded, true);
    assert.equal(hud(m).actor, 's0');
  });

  test('wrong-turn, folded and out players cannot bet', () => {
    const { m } = setup({ n: 3, decks: { 1: plain(3) } });
    fails(m.act('s1', { type: 'bet', to: 2 }), /not your turn/);
    ok(m.act('s0', { type: 'fold' }));
    fails(m.act('s0', { type: 'call' }), /not in this hand/);
    fails(m.act('s1', { type: 'discard', op: '+' }), /nothing to discard/);
  });
});

// ---- equations ------------------------------------------------------------------------------------------------

describe('verify: equations', () => {
  // s0: hidden 4G, open r1 (+9G), 1G, fourth 2G. s1: 5G, 6G, 7G, 8G.
  const ROOT_DECK = ['4G', '5G', 'r1', '9G', '6G', '1G', '7G', '2G', '8G'];

  test('every √ must be used, one per number, on your own numbers', () => {
    const { m } = setup({ n: 2, decks: { 1: ROOT_DECK } });
    toEquations(m);
    const hand = m.view('s0').you.hand;
    assert.deepEqual(hand, { numbers: ['4G', '9G', '1G', '2G'], ops: ['+', '-', '/'], roots: 1 });
    const nums = ['9G', '4G', '2G', '1G'];
    fails(lock(m, 's0', 'high', E(nums, ['/', '+', '-'], [])), /1 more √/);
    ok(draft(m, 's0', 'high', E(nums, ['/', '+', '-'], [])), 'an incomplete draft can still be saved');
    fails(draft(m, 's0', 'high', E(nums, ['/', '+', '-'], ['9G', '9G'])));
    fails(draft(m, 's0', 'high', E(nums, ['/', '+', '-'], ['9G', '4G'])));
    fails(draft(m, 's0', 'high', E(nums, ['/', '+', '-'], ['5G'])));
    // 9 ÷ √4 + 2 − 1 = 5.5
    ok(lock(m, 's0', 'high', E(nums, ['/', '+', '-'], ['4G'])));
    ok(lock(m, 's1', 'low', E(['5G', '6G', '7G', '8G'])));
    const e = m.view(null).result.entries.find((x) => x.id === 's0');
    assert.equal(e.eqs[0].value.text, '5.5');
    assert.equal(e.eqs[0].dist, '14.5');
  });

  test('Swing needs both equations valid; a Swing draft with a bad second equation folds at the timeout', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: stack(['10G', '0S', '9S', '1S'], ['0D', '2D', '3D', '4D']) } });
    toEquations(m);
    const good = E(['10G', '9S', '0S', '1S']); // 19
    const div0 = E(['10G', '0S', '9S', '1S'], ['/', '+', '-']);
    fails(lock(m, 's0', 'swing', good, div0), /divides by 0/);
    ok(lock(m, 's0', 'high', good, div0), 'High only needs the first equation');
    // s1: a = 2 + 0 − 3 ÷ 4 = 1.25 is fine, b = 2 ÷ 0 … divides by 0
    const a1 = E(['2D', '0D', '3D', '4D']);
    const b1 = E(['2D', '0D', '3D', '4D'], ['/', '+', '-']);
    fails(lock(m, 's1', 'swing', a1, b1), /Your equation divides by 0/);
    ok(draft(m, 's1', 'swing', a1, b1));
    clock.advance(EQUATION_MS);
    const r = m.view(null).result;
    assert.equal(r.entries.find((e) => e.id === 's1').fold, true);
    assert.equal(r.outcome, 'high');
    assert.deepEqual(r.pay, { s0: 2 });
  });

  test('timeout: a valid arrangement without a declaration folds; a declared one that divides by 0 folds', () => {
    const { m, clock } = setup({ n: 3, decks: { 1: stack(['10G', '9S', '0S', '1S'], ['0G', '2D', '3D', '4D'], ['5B', '6B', '7B', '8B']) } });
    toEquations(m);
    ok(draft(m, 's0', null, E(['10G', '9S', '0S', '1S'])));
    ok(draft(m, 's1', 'low', E(['2D', '0G', '3D', '4D'], ['/', '+', '-'])));
    ok(draft(m, 's2', 'high', E(['5B', '6B', '7B', '8B'])));
    clock.advance(EQUATION_MS);
    const r = m.view(null).result;
    assert.deepEqual(
      r.entries.map((e) => [e.id, e.fold]),
      [
        ['s0', true],
        ['s1', true],
        ['s2', false],
      ],
    );
    assert.deepEqual(r.pay, { s2: 3 });
  });

  test('declarations and equations stay hidden until everyone has locked in, then show at once', () => {
    const { m } = setup({ n: 3, decks: { 1: plain(3) } });
    toEquations(m);
    ok(lock(m, 's0', 'swing', m.view('s0').you.draft.a));
    for (const viewer of [null, 's1', 's2']) {
      const v = m.view(viewer);
      assert.equal(v.result, null);
      const p0 = v.players.find((p) => p.id === 's0');
      for (const k of ['draft', 'decl', 'sub', 'eqs']) assert.ok(!(k in p0), `${k} not sent`);
      assert.ok(!JSON.stringify(v).includes('swing'));
      if (viewer) assert.equal(v.you.sub, null);
    }
    ok(lock(m, 's1', 'low', m.view('s1').you.draft.a));
    assert.equal(m.view(null).result, null);
    ok(lock(m, 's2', 'high', m.view('s2').you.draft.a));
    const r = m.view(null).result;
    assert.deepEqual(
      r.entries.map((e) => e.decl),
      ['swing', 'low', 'high'],
    );
  });

  test('locked in is final; no fold during the equations', () => {
    const { m } = setup({ n: 2, decks: { 1: plain(2) } });
    toEquations(m);
    ok(lock(m, 's0', 'high', m.view('s0').you.draft.a));
    fails(lock(m, 's0', 'low', m.view('s0').you.draft.a), /already locked/);
    fails(m.act('s1', { type: 'fold' }), /no betting/);
  });
});

// ---- the showdown -----------------------------------------------------------------------------------------------

describe('verify: showdown and payouts', () => {
  test('High tie-break counts the hidden card: hidden 10 Gold beats a face-up 10 Silver', () => {
    const { m } = setup({ n: 2, decks: { 1: stack(['10G', '10D', '0S', '1S'], ['0G', '10S', '10B', '1G']) } });
    toEquations(m);
    ok(lock(m, 's0', 'high', E(['10G', '10D', '0S', '1S'])));
    ok(lock(m, 's1', 'high', E(['10S', '10B', '0G', '1G'])));
    const r = m.view(null).result;
    assert.equal(r.entries[0].eqs[0].dist, '0');
    assert.equal(r.entries[1].eqs[0].dist, '0');
    assert.deepEqual(r.pay, { s0: 2 });
  });

  test('Low tie-break counts the hidden card: hidden 0 Dirt beats a face-up 0 Bronze', () => {
    const { m } = setup({ n: 2, decks: { 1: stack(['0D', '3S', '2S', '4S'], ['4B', '0B', '3B', '2B']) } });
    toEquations(m);
    ok(lock(m, 's0', 'low', E(['3S', '2S', '0D', '4S'], ['-', '+', '/'])));
    ok(lock(m, 's1', 'low', E(['3B', '2B', '0B', '4B'], ['-', '+', '/'])));
    assert.deepEqual(m.view(null).result.pay, { s0: 2 });
  });

  test('Swing wins both sides on tie-breaks: takes the whole pot', () => {
    const A = ['10G', '0D', '10S', '2G'];
    const B = ['10B', '0S', '10D', '2S'];
    const ops = ['+', '-', '/'];
    const { m } = setup({ n: 2, decks: { 1: stack(A, B) } });
    toEquations(m);
    ok(lock(m, 's0', 'swing', solve(A, ops, 20), solve(A, ops, 1)));
    ok(lock(m, 's1', 'swing', solve(B, ops, 20), solve(B, ops, 1)));
    const r = m.view(null).result;
    assert.equal(r.outcome, 'swing');
    assert.deepEqual(r.pay, { s0: 2 });
    assert.deepEqual(
      m.view(null).players.map((p) => p.chips),
      [51, 49],
    );
  });

  test('Swing tied on Low and losing the tie-break wins nothing; the Low player then takes it all', () => {
    const A = ['10G', '0S', '10S', '2G'];
    const L = ['3D', '2D', '0D', '4D'];
    const ops = ['+', '-', '/'];
    const { m } = setup({ n: 2, decks: { 1: stack(A, L) } });
    toEquations(m);
    ok(lock(m, 's0', 'swing', solve(A, ops, 20), solve(A, ops, 1)));
    ok(lock(m, 's1', 'low', solve(L, ops, 1)));
    const r = m.view(null).result;
    assert.equal(r.bestHigh, 's0');
    assert.equal(r.bestLow, 's1');
    assert.equal(r.outcome, 'low');
    assert.deepEqual(r.pay, { s1: 2 });
  });

  test('two Swings who each win one side: each side goes to its best non-Swing player', () => {
    const S1 = ['10G', '10S', '0G', '1G']; // 20; low best 2
    const S2 = ['3D', '2D', '0D', '4D']; // low 1; high 7
    const H = ['10B', '9B', '0B', '1B']; // 19
    const L = ['5S', '3S', '1S', '2S']; // 5 − 3 + 1 ÷ 2 = 2.5
    const { m } = setup({ n: 4, decks: { 1: stack(S1, S2, H, L) } });
    toEquations(m);
    ok(lock(m, 's0', 'swing', E(['10G', '10S', '0G', '1G']), E(['10G', '10S', '1G', '0G'], ['/', '+', '-'])));
    ok(lock(m, 's1', 'swing', E(['4D', '3D', '0D', '2D']), E(['3D', '2D', '0D', '4D'], ['-', '+', '/'])));
    ok(lock(m, 's2', 'high', E(['10B', '9B', '0B', '1B'])));
    ok(lock(m, 's3', 'low', E(['5S', '3S', '1S', '2S'], ['-', '+', '/'])));
    const r = m.view(null).result;
    assert.deepEqual([r.bestHigh, r.bestLow], ['s0', 's1']);
    assert.equal(r.outcome, 'split');
    assert.deepEqual(r.pay, { s2: 2, s3: 2 });
  });

  test('a carried pot joins the next hand and goes to its winner', () => {
    const A = ['10G', '0D', '10S', '2G'];
    const B = ['10B', '0S', '10D', '2S'];
    const ops = ['+', '-', '/'];
    // Hand 1: both Swing; s0 has the best High (20), s1 the best Low (1): neither wins both, nobody else is eligible.
    const { m, clock } = setup({ n: 2, decks: { 1: stack(A, B), 2: plain(2) } });
    toEquations(m);
    ok(lock(m, 's0', 'swing', solve(A, ops, 20), E(['10G', '10S', '0D', '2G'], ['/', '+', '-'])));
    ok(lock(m, 's1', 'swing', E(['10B', '10D', '2S', '0S'], ['/', '+', '-']), solve(B, ops, 1)));
    let r = m.view(null).result;
    assert.equal(r.outcome, 'carry');
    assert.equal(sumChips(m.view(null)), 98);
    clock.advance(SHOWDOWN_MS);
    let v = m.view(null);
    assert.equal(v.carried, 2);
    assert.equal(v.pot, 4);
    assert.ok(v.log.some((e) => e.k === 'hand' && e.n === 2 && e.carried === 2));
    ok(m.act(v.hud.actor, { type: 'fold' }));
    r = m.view(null).result;
    assert.equal(r.kind, 'fold');
    assert.equal(r.amount, 4);
    assert.equal(sumChips(m.view(null)), 100);
  });

  test('odd pot: the High winner gets the extra chip', () => {
    const deck = stack(['10G', '9S', '2S', '1S'], ['3D', '2D', '4D', '1D'], ['5G', '5S', '5B', '5D'], ['6G', '6S', '6B', '6D'], ['7G', '7S', '7B', '7D']);
    const { m } = setup({ n: 5, decks: { 1: deck } });
    toEquations(m);
    ok(lock(m, 's0', 'high', E(['10G', '9S', '1S', '2S'])));
    ok(lock(m, 's1', 'low', E(['3D', '2D', '4D', '1D'])));
    for (const id of ['s2', 's3', 's4']) ok(lock(m, id, 'high', m.view(id).you.draft.a));
    const r = m.view(null).result;
    assert.equal(r.pot, 5);
    assert.deepEqual(r.pay, { s0: 3, s1: 2 });
  });
});

// ---- the end -------------------------------------------------------------------------------------------------------

describe('verify: end of the Main Match', () => {
  test('equal chips share a place and the next place is skipped; out players rank below', () => {
    const { m, clock } = setup({ n: 4, chips: [50, 50, 50, 1], handLimit: 1, decks: { 1: plain(4) } });
    assert.equal(m.view(null).phase, 'equation', 'cap 1: no betting');
    ok(lock(m, 's0', 'high', m.view('s0').you.draft.a));
    clock.advance(EQUATION_MS);
    clock.advance(SHOWDOWN_MS);
    assert.equal(m.over, true);
    const res = m.results();
    assert.deepEqual(
      res.rows.map((r) => [r.id, r.place, r.chips, r.out]),
      [
        ['s0', 1, 53, ''],
        ['s1', 2, 49, ''],
        ['s2', 2, 49, ''],
        ['s3', 4, 0, 'Hand 1'],
      ],
    );
    assert.deepEqual(
      res.columns.map((c) => c.label),
      ['Chips', 'Pots won', 'Out'],
    );
  });

  test('handLimit setting: default 15, the host value is used, the match ends after it', () => {
    assert.equal(setup({ settings: {} }).m.view(null).hud.round, 'Hand 1 of 15');
    assert.equal(setup({ settings: { handLimit: 3 } }).m.view(null).hud.round, 'Hand 1 of 3');
    const { m, clock } = setup({ n: 3, handLimit: 2 });
    for (let guard = 0; guard < 200 && !m.over; guard++) {
      const v = m.view(null);
      if (v.phase === 'deal') ok(m.act(v.hud.actor, { type: 'discard', op: '+' }));
      else if (v.hud.actor) ok(m.act(v.hud.actor, { type: 'check' }));
      else clock.advance(EQUATION_MS);
    }
    assert.equal(m.over, true);
    assert.equal(m.view(null).hand, 2);
    assert.equal(m.view(null).hud.phase, 'over');
    assert.equal(m.view(null).hud.deadline, null);
  });

  test('the Main Match stops as soon as one player holds every chip, before the hand limit', () => {
    const WIN = ['10G', '10S', '0G', '1G'];
    const { m, clock } = setup({ n: 2, chips: [3, 50], decks: { 1: stack(['2D', '3D', '4D', '5D'], WIN) } });
    ok(m.act('s0', { type: 'bet', to: 2 }));
    ok(m.act('s1', { type: 'call' }));
    assert.equal(m.view(null).phase, 'equation');
    ok(lock(m, 's0', 'high', m.view('s0').you.draft.a));
    ok(lock(m, 's1', 'high', m.view('s1').you.draft.a));
    assert.equal(pl(m, 's1').chips, 53);
    clock.advance(SHOWDOWN_MS);
    assert.equal(m.over, true);
    assert.equal(m.view(null).hand, 1);
  });

  test('everyone at 0 with the pot carried over: the match still ends cleanly', () => {
    const { m, clock } = setup({ n: 2, chips: [1, 1], decks: { 1: plain(2) } });
    clock.advance(EQUATION_MS);
    clock.advance(SHOWDOWN_MS);
    assert.equal(m.over, true);
    const rows = m.results().rows;
    assert.equal(rows.length, 2);
    for (const r of rows) assert.ok(r.place >= 1);
    m.dispose();
    assert.equal(clock.pending, 0);
  });
});

// ---- presence ---------------------------------------------------------------------------------------------------------

describe('verify: presence', () => {
  test('gone in the equations: the 90 s timer runs as normal and submits the declared draft', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2) } });
    toEquations(m);
    ok(draft(m, 's0', 'high', m.view('s0').you.draft.a));
    m.presence('s0', 'gone');
    clock.advance(EQUATION_MS - 1);
    assert.equal(pl(m, 's0').locked, false);
    ok(lock(m, 's1', 'low', m.view('s1').you.draft.a));
    clock.advance(1);
    assert.equal(m.view(null).phase, 'showdown');
    assert.equal(m.view(null).result.entries[0].fold, false);
  });

  test('away: decisions that come up later (a × in the next deal, the next betting turn) settle at once', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2), 2: ['5G', '6G', '7G', 'x1', '8G', '9G', '10G', '1G', '2G'] } });
    toEquations(m);
    ok(lock(m, 's1', 'high', m.view('s1').you.draft.a));
    m.presence('s0', 'away');
    clock.advance(0);
    assert.equal(m.view(null).phase, 'showdown', 's0 folds at once (no declaration)');
    // Hand 2: s1 is first; s0's × comes up during the deal and is settled at once.
    clock.advance(SHOWDOWN_MS);
    clock.advance(0);
    assert.notEqual(m.view(null).phase, 'deal');
    assert.ok(m.view(null).log.some((e) => e.k === 'x' && e.id === 's0' && e.how === 'away'));
    // s1 acts; s0's betting turn is settled at once (check).
    ok(m.act('s1', { type: 'check' }));
    clock.advance(0);
    assert.equal(m.view(null).phase, 'betting-2');
  });

  test('presence calls for strangers or out players are ignored', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2) } });
    m.presence('nobody', 'away');
    m.presence(null, 'away');
    clock.advance(0);
    assert.equal(hud(m).actor, 's0');
  });

  test('every player away: the Main Match runs to the end on its own', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const n = 2 + (seed % 7);
      const { m, clock } = setup({ n, seed, handLimit: 15 });
      for (let i = 0; i < n; i++) m.presence(`s${i}`, 'away');
      for (let t = 0; t < 400 && !m.over; t++) clock.advance(1000);
      assert.ok(m.over, `seed ${seed}`);
      assert.equal(clock.pending, 0, 'no timers left once it is over');
    }
  });
});

// ---- hidden information ---------------------------------------------------------------------------------------------

const CARD_RE = /"((?:10|[0-9])[GSBD]|x[1-4]|r[1-4])"/g;

/** Every card id in a view, leaving out the table log and the previous hand's result. */
function cardsIn(view) {
  const { log, last, ...rest } = view;
  return new Set([...JSON.stringify(rest).matchAll(CARD_RE)].map((x) => x[1]));
}

/** Check one moment: what each seat and a watcher may know. */
function scan(m, ids) {
  const v0 = m.view(null);
  const hidden = {};
  const dealt = new Set();
  for (const id of ids) {
    const you = m.view(id).you;
    if (you?.hidden) {
      hidden[id] = you.hidden;
      dealt.add(you.hidden);
    }
  }
  for (const p of v0.players) for (const c of [...(p.numbers || []), ...(p.specials || []), ...(p.dropped || [])]) dealt.add(c);
  const revealed = new Set();
  if (v0.result?.kind === 'showdown' && ['showdown', 'over'].includes(v0.phase)) for (const e of v0.result.entries) revealed.add(e.id);
  for (const viewer of [null, ...ids]) {
    const view = m.view(viewer);
    const seen = cardsIn(view);
    for (const c of seen) assert.ok(dealt.has(c), `${viewer ?? 'watcher'} sees undealt card ${c} in ${v0.phase}`);
    for (const [id, card] of Object.entries(hidden)) {
      if (id === viewer || revealed.has(id)) continue;
      assert.ok(!seen.has(card), `${viewer ?? 'watcher'} sees ${id}'s hidden ${card} in ${v0.phase}`);
    }
    if (v0.phase === 'equation') {
      for (const p of view.players) for (const k of ['draft', 'decl', 'sub', 'eqs']) assert.ok(!(k in p));
      if (viewer && view.you?.draft) {
        // only your own draft: every card in it is yours
        const mine = new Set(view.you.hand.numbers);
        for (const eq of [view.you.draft.a, view.you.draft.b]) for (const c of eq.nums) assert.ok(mine.has(c));
      }
      assert.equal(view.result, null);
    }
    // the log only names specials that were shown publicly
    for (const e of view.log) if (e.card) assert.ok(!isNumber(e.card), 'log never names a number card');
  }
  return v0;
}

describe('verify: hidden information', () => {
  test('scan every view at every step of random matches', () => {
    const phases = new Set();
    for (let seed = 1; seed <= 25; seed++) {
      const n = 2 + (seed % 7);
      const rng = mulberry32(seed * 7 + 3);
      const { m, clock } = setup({ n, seed, handLimit: 4 });
      const ids = Array.from({ length: n }, (_, i) => `s${i}`);
      for (let guard = 0; guard < 2000 && !m.over; guard++) {
        const v = scan(m, ids);
        phases.add(v.phase);
        const h = v.hud;
        if (v.phase === 'deal') ok(m.act(h.actor, { type: 'discard', op: rng() < 0.5 ? '+' : '-' }));
        else if (h.actor) {
          const L = m.view(h.actor).you.legal;
          const r = rng();
          const range = L.bet || L.raise;
          if (r < 0.12) ok(m.act(h.actor, { type: 'fold' }));
          else if (r < 0.35 && range) ok(m.act(h.actor, { type: 'bet', to: range.min }));
          else ok(m.act(h.actor, { type: L.check ? 'check' : 'call' }));
        } else if (v.phase === 'equation') {
          const id = h.waiting[Math.floor(rng() * h.waiting.length)];
          const d = m.view(id).you.draft;
          const decl = ['high', 'low', 'swing'][Math.floor(rng() * 3)];
          if (rng() < 0.15) clock.advance(EQUATION_MS);
          else if (!lock(m, id, decl, d.a, d.b).ok) ok(draft(m, id, decl, d.a, d.b));
        } else clock.advance(SHOWDOWN_MS);
      }
      assert.ok(m.over);
      scan(m, ids);
    }
    for (const p of ['deal', 'betting-1', 'betting-2', 'equation', 'showdown', 'won']) assert.ok(phases.has(p), `scanned ${p}`);
  });
});

// ---- timers --------------------------------------------------------------------------------------------------------------

describe('verify: timers', () => {
  test('every countdown fires exactly at its absolute deadline, never earlier', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const n = 2 + (seed % 5);
      const { m, clock } = setup({ n, seed, handLimit: 3 });
      for (let guard = 0; guard < 300 && !m.over; guard++) {
        const before = m.view(null);
        const dl = before.hud.deadline;
        assert.ok(typeof dl === 'number' && dl > clock.now(), `deadline ahead in ${before.phase}`);
        const snap = (v) => JSON.stringify([v.phase, v.hand, v.hud.actor, v.hud.waiting, v.hud.deadline]);
        clock.advance(dl - clock.now() - 1);
        assert.equal(snap(m.view(null)), snap(before), `nothing happens before the deadline (${before.phase})`);
        clock.advance(1);
        assert.notEqual(snap(m.view(null)), snap(before), `the timeout fires at the deadline (${before.phase})`);
      }
      assert.ok(m.over);
      assert.equal(m.view(null).hud.deadline, null);
    }
  });

  test('timeouts: × 15 s, action 30 s, equations 90 s, showdown 10 s, fold win 5 s', () => {
    assert.deepEqual([X_CHOICE_MS, ACTION_MS, EQUATION_MS, SHOWDOWN_MS, FOLD_WIN_MS], [15000, 30000, 90000, 10000, 5000]);
  });

  test('dispose clears every timer in every phase', () => {
    const at = {
      deal: (g) => g,
      betting: (g) => g,
      equation: (g) => toEquations(g.m),
      showdown: (g) => {
        toEquations(g.m);
        g.clock.advance(EQUATION_MS);
      },
      won: (g) => ok(g.m.act('s0', { type: 'fold' })),
      awayNudge: (g) => g.m.presence('s0', 'away'),
    };
    for (const [name, go] of Object.entries(at)) {
      const decks = { 1: name === 'deal' ? ['5G', '6G', 'x1'] : plain(2) };
      const g = setup({ n: 2, decks });
      go(g);
      assert.ok(g.clock.pending > 0, name);
      g.m.dispose();
      assert.equal(g.clock.pending, 0, name);
      g.clock.advance(10 * 60_000);
    }
  });
});

// ---- fuzz ------------------------------------------------------------------------------------------------------------------

describe('verify: fuzz', () => {
  test('thousands of random and garbage actions from random seats: no throw, invariants hold, always ends', () => {
    const errors = [];
    const orig = console.error;
    console.error = (...a) => errors.push(a.map(String).join(' '));
    try {
      const garbage = [
        null,
        undefined,
        7,
        'check',
        [],
        { type: 'constructor' },
        { type: '__proto__' },
        { type: 'toString' },
        { type: 'bet', to: -5 },
        { type: 'bet', to: 1e309 },
        { type: 'bet', to: '3' },
        { type: 'bet', to: { valueOf: () => 3 } },
        { type: 'raise', to: NaN },
        { type: 'discard', op: '×' },
        { type: 'discard', op: ['+'] },
        { type: 'lock', decl: 'high' },
        { type: 'lock', decl: 'high', a: { nums: [], ops: [], sqrt: [] }, b: null },
        { type: 'lock', decl: 'swing', a: { nums: ['1G', '1G', '1G', '1G'], ops: ['+', '+', '+'], sqrt: [] } },
        { type: 'draft', decl: 'toString', a: { nums: ['__proto__'], ops: ['toString', 'valueOf', 'constructor'], sqrt: 'x' } },
        { type: 'draft', decl: null, a: { nums: [1, 2, 3, 4], ops: [1, 2, 3], sqrt: [{}] }, b: 'x' },
        { type: 'draft', decl: 'low', a: { nums: null, ops: null, sqrt: null }, b: {} },
      ];
      let steps = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const n = 2 + (seed % 7);
        const rng = mulberry32(seed * 101);
        const pick = (arr) => arr[Math.floor(rng() * arr.length)];
        const { m, clock } = setup({ n, seed, handLimit: 5 });
        const ids = Array.from({ length: n }, (_, i) => `s${i}`);
        const total = n * START_CHIPS;
        const vanished = 0; // chips only leave play when a pot carries out of the last hand
        for (let k = 0; k < 400 && !m.over; k++, steps++) {
          const who = rng() < 0.9 ? pick(ids) : pick([null, 'ghost', '']);
          const r = rng();
          let a;
          if (r < 0.25) a = pick(garbage);
          else if (r < 0.45) a = { type: pick(['check', 'call', 'fold']) };
          else if (r < 0.6) a = { type: pick(['bet', 'raise']), to: Math.floor(rng() * 60) - 5 };
          else if (r < 0.68) a = { type: 'discard', op: pick(['+', '-']) };
          else if (r < 0.85 && who && m.view(who).you?.draft) {
            const d = m.view(who).you.draft;
            a = { type: pick(['draft', 'lock']), decl: pick(['high', 'low', 'swing', null]), a: d.a, b: d.b };
          } else a = null;
          if (a !== null || r < 0.85) {
            const res = m.act(who, a);
            assert.equal(typeof res.ok, 'boolean');
            if (!res.ok) assert.ok(typeof res.error === 'string' && res.error.length > 0 && res.error.length < 120);
          }
          if (rng() < 0.08) m.presence(pick(ids), pick(['here', 'gone', 'away']));
          if (rng() < 0.3) clock.advance(pick([0, 1, 999, 5000, 15000, 30000, 90000]));
          // invariants
          const w = m.view(null);
          assert.ok(w.hud.phase in rules.phaseToTab, `phase ${w.hud.phase}`);
          assert.ok(w.hud.deadline === null || w.hud.deadline >= clock.now());
          assert.ok(clock.pending <= 2);
          const chips = sumChips(w);
          for (const p of w.players) assert.ok(Number.isInteger(p.chips) && p.chips >= 0, 'chips are whole and never negative');
          if (['deal', 'betting-1', 'betting-2', 'equation'].includes(w.phase)) assert.equal(chips + w.pot, total - vanished);
          else if (w.phase === 'showdown') assert.equal(chips + (w.result.outcome === 'carry' ? w.result.pot : 0), total - vanished);
          for (const p of w.players) {
            if (!p.inHand || p.out) continue;
            assert.equal(p.ops.length, 3);
            assert.ok(p.ops.includes('/'));
            assert.ok(p.numbers.length <= 3);
            assert.ok(p.committed <= w.cap, 'nobody commits more than the cap');
          }
          if (w.phase === 'equation')
            for (const id of ids) {
              const you = m.view(id).you;
              if (you?.draft) assert.equal(you.hand.numbers.length, 4);
            }
        }
        // Everyone leaves: the match must finish by itself.
        for (const id of ids) m.presence(id, 'away');
        for (let t = 0; t < 1000 && !m.over; t++) clock.advance(1000);
        assert.ok(m.over, `seed ${seed} ended`);
        const rows = m.results().rows;
        assert.equal(rows.length, n);
        assert.deepEqual(new Set(rows.map((r) => r.id)).size, n);
        assert.ok(rows.every((r, i) => i === 0 || r.place >= rows[i - 1].place));
        assert.equal(rows[0].place, 1);
        m.dispose();
        assert.equal(clock.pending, 0);
      }
      assert.ok(steps > 5000, `${steps} steps`);
    } finally {
      console.error = orig;
    }
    assert.deepEqual(errors, [], 'the engine never hit an internal error');
  });
});
