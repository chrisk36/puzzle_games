// Twenty or One engine: every rule of the spec, driven with FakeClock, seeded randomness and
// scripted decks (test.deck(hand) lists the cards drawn first that hand, in order).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, START_CHIPS, X_CHOICE_MS, ACTION_MS, EQUATION_MS, SHOWDOWN_MS, FOLD_WIN_MS } from '../engine.js';
import rules from '../rules.js';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32 } from '../../../lib/random.js';
import { isNumber, isRoot } from '../public/equation.js';

/** A seed whose first draw makes `seat` the first player of hand 1. */
function seedFirst(n, seat) {
  for (let s = 1; s < 1000; s++) if (Math.floor(mulberry32(s)() * n) === seat) return s;
  throw new Error('no seed');
}

function setup({ n = 2, decks = {}, chips, handLimit = 15, first = 0, seed } = {}) {
  const clock = new FakeClock();
  const seats = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `P${i}` }));
  const g = { clock, changes: 0 };
  g.m = createMatch({
    seats,
    settings: { handLimit },
    clock,
    rng: mulberry32(seed ?? seedFirst(n, first)),
    onChange: () => g.changes++,
    test: { deck: (h) => decks[h], chips },
  });
  return g;
}

/** Deal order for players listed from the first player: hidden cards, two open passes, fourth cards. */
const stack = (...ps) => [0, 1, 2, 3].flatMap((k) => ps.map((p) => p[k]).filter((c) => c !== undefined));
/** Number-only hands for n players that never pause the deal. */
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

/** Everyone checks until the current betting round is over. */
function checkRound(m) {
  const phase = m.view(null).phase;
  while (m.view(null).phase === phase && m.view(null).hud.actor) ok(m.act(m.view(null).hud.actor, { type: 'check' }));
}
function toEquations(m) {
  while (m.view(null).phase.startsWith('betting')) checkRound(m);
  assert.equal(m.view(null).phase, 'equation');
}

// ---- setup and the deal ------------------------------------------------------------------------------

describe('setup and the deal', () => {
  test('50 chips each, ante 1, cap = smallest stack, hand 1 of the hand limit', () => {
    const { m } = setup({ n: 3, decks: { 1: plain(3) } });
    const v = m.view(null);
    assert.equal(START_CHIPS, 50);
    assert.deepEqual(
      v.players.map((p) => p.chips),
      [49, 49, 49],
    );
    assert.equal(v.pot, 3);
    assert.equal(v.cap, 50);
    assert.equal(v.hand, 1);
    assert.equal(v.hud.round, 'Hand 1 of 15');
    assert.equal(v.phase, 'betting-1');
    assert.equal(v.hud.actor, 's0');
    for (const p of v.players) assert.deepEqual(p.ops, ['+', '-', '/']);
  });

  test('hand 1 starts with a random player', () => {
    const firsts = new Set();
    for (let seed = 1; seed <= 30; seed++) firsts.add(setup({ n: 3, seed, decks: { 1: plain(3) } }).m.view(null).first);
    assert.deepEqual([...firsts].sort(), ['s0', 's1', 's2']);
  });

  test('one hidden card and two open cards each, dealt seat by seat from the first player', () => {
    const { m } = setup({ n: 2, first: 1, decks: { 1: stack(['5G', '7G', '9G', '1G'], ['6G', '8G', '10G', '2G']) } });
    // s1 is first: it gets the first hidden card and the first open card of each pass.
    assert.equal(m.view('s1').you.hidden, '5G');
    assert.equal(m.view('s0').you.hidden, '6G');
    assert.deepEqual(pl(m, 's1').numbers, ['7G', '9G']);
    assert.deepEqual(pl(m, 's0').numbers, ['8G', '10G']);
  });

  test('hidden cards: only the owner sees theirs; watchers see none; the deck is never sent', () => {
    const { m } = setup({ n: 2, decks: { 1: stack(['5G', '7G', '9G', '1G'], ['6G', '8G', '10G', '2G']) } });
    assert.equal(pl(m, 's0', 's0').hidden, '5G');
    assert.equal(pl(m, 's0', 's1').hidden, 'back');
    assert.equal(pl(m, 's1', 's0').hidden, 'back');
    const s1 = JSON.stringify(m.view('s1'));
    const watch = JSON.stringify(m.view(null));
    assert.ok(!s1.includes('"5G"'));
    assert.ok(!watch.includes('"5G"') && !watch.includes('"6G"'));
    assert.equal(m.view(null).you, null);
    assert.equal(m.view('nobody').you, null);
    // the fourth cards are still in the deck
    for (const v of [s1, watch, JSON.stringify(m.view('s0'))]) assert.ok(!v.includes('"1G"') && !v.includes('"2G"') && !v.includes('deck'));
  });

  test('the hidden card is always a number: a special is shown, shuffled back and redrawn', () => {
    for (const special of ['x1', 'r2']) {
      const { m } = setup({ n: 2, decks: { 1: [special] } });
      const v = m.view('s1');
      assert.deepEqual(
        v.log.filter((e) => e.k === 'redraw').slice(0, 1).map((e) => [e.id, e.card]),
        [['s0', special]],
      );
      assert.ok(isNumber(m.view('s0').you.hidden));
    }
  });

  test('√ face up: kept, and one more face-up card at once', () => {
    const { m } = setup({ n: 2, decks: { 1: ['5G', '6G', 'r1', '7G', '8G', '9G', '10G', '1G', '2G'] } });
    const p = pl(m, 's0');
    assert.deepEqual(p.specials, ['r1']);
    assert.deepEqual(p.numbers, ['7G', '9G']);
    assert.deepEqual(pl(m, 's1').numbers, ['8G', '10G']);
    assert.equal(m.view('s0').you.hand.roots, 1);
    assert.ok(m.view(null).log.some((e) => e.k === 'root' && e.id === 's0'));
  });

  test('× face up: the deal waits for that player to discard + or −, then deals their extra card', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: ['5G', '6G', 'x1', '7G', '8G', '9G', '10G', '1G', '2G'] } });
    let v = m.view('s0');
    assert.equal(v.phase, 'deal');
    assert.equal(v.hud.phase, 'deal');
    assert.equal(v.hud.label, 'Dealing');
    assert.equal(v.hud.actor, 's0');
    assert.equal(v.hud.yourTurn, true);
    assert.equal(v.hud.deadline, clock.now() + X_CHOICE_MS);
    assert.deepEqual(v.you.xChoice, { card: 'x1' });
    assert.equal(hud(m, 's1').yourTurn, false);
    assert.deepEqual(pl(m, 's1').numbers, [], 'the deal is paused');
    fails(m.act('s1', { type: 'discard', op: '+' }), /nothing to discard/);
    fails(m.act('s0', { type: 'discard', op: '/' }), /\+ or your −/);
    fails(m.act('s0', { type: 'check' }), /no betting/);
    ok(m.act('s0', { type: 'discard', op: '-' }));
    const p = pl(m, 's0');
    assert.deepEqual(p.ops, ['+', '/', 'x']);
    assert.deepEqual(p.opsOut, ['-']);
    assert.deepEqual(p.specials, ['x1']);
    assert.deepEqual(p.numbers, ['7G', '9G']);
    assert.deepEqual(pl(m, 's1').numbers, ['8G', '10G']);
    assert.equal(m.view(null).phase, 'betting-1');
  });

  test('× timeout: after 15 s the + is discarded', () => {
    const g = setup({ n: 2, decks: { 1: ['5G', '6G', 'x1', '7G', '8G', '9G', '10G', '1G', '2G'] } });
    g.clock.advance(X_CHOICE_MS - 1);
    assert.equal(g.m.view(null).phase, 'deal');
    const before = g.changes;
    g.clock.advance(1);
    assert.deepEqual(pl(g.m, 's0').ops, ['-', '/', 'x']);
    assert.ok(g.m.view(null).log.some((e) => e.k === 'x' && e.op === '+' && e.how === 'timeout'));
    assert.equal(g.m.view(null).phase, 'betting-1');
    assert.ok(g.changes > before, 'onChange after a timer');
  });

  test('× with only one of + and − left: that one goes, without waiting', () => {
    const { m } = setup({ n: 2, decks: { 1: ['5G', '6G', 'x1', '7G', '8G', 'x2', '9G', '10G', '1G', '2G'] } });
    ok(m.act('s0', { type: 'discard', op: '-' }));
    const p = pl(m, 's0');
    assert.deepEqual(p.ops, ['/', 'x', 'x']);
    assert.deepEqual(p.opsOut, ['-', '+']);
    assert.deepEqual(p.numbers, ['7G', '9G']);
    assert.equal(m.view(null).phase, 'betting-1');
  });

  test('× with neither + nor − left: the × is discarded and the extra card still comes', () => {
    // x1 (choose), its extra x2 (forced), its extra x3 (dropped), its extra 7G
    const { m } = setup({ n: 2, decks: { 1: ['5G', '6G', 'x1', 'x2', 'x3', '7G', '8G', '9G', '10G', '1G', '2G'] } });
    assert.equal(m.view(null).phase, 'deal');
    ok(m.act('s0', { type: 'discard', op: '+' }));
    const p = pl(m, 's0');
    assert.deepEqual(p.specials, ['x1', 'x2']);
    assert.deepEqual(p.dropped, ['x3']);
    assert.deepEqual(p.ops, ['/', 'x', 'x']);
    assert.deepEqual(p.numbers, ['7G', '9G']);
    checkRound(m);
    assert.equal(m.view('s0').you.hand.numbers.length, 4);
  });

  test('specials chain: an extra card that is special brings another', () => {
    const { m } = setup({ n: 2, decks: { 1: ['5G', '6G', 'r1', 'x1', '7G', '8G', '9G', '10G', '1G', '2G'] } });
    ok(m.act('s0', { type: 'discard', op: '+' }));
    assert.deepEqual(pl(m, 's0').specials, ['r1', 'x1']);
    assert.deepEqual(pl(m, 's0').numbers, ['7G', '9G']);
  });

  test('the fourth card: special rules apply there too, and the deal waits again', () => {
    const { m } = setup({ n: 2, decks: { 1: ['5G', '6G', '7G', '8G', '9G', '10G', 'x1', '1G', '2G'] } });
    checkRound(m);
    const v = m.view('s0');
    assert.equal(v.phase, 'deal');
    assert.equal(v.hud.label, 'Fourth card');
    assert.equal(v.hud.actor, 's0');
    ok(m.act('s0', { type: 'discard', op: '+' }));
    assert.deepEqual(pl(m, 's0').numbers, ['7G', '9G', '1G']);
    assert.deepEqual(pl(m, 's1').numbers, ['8G', '10G', '2G']);
    assert.equal(m.view(null).phase, 'betting-2');
  });

  test('after the fourth card: exactly 4 numbers, 3 operators (÷ always), and every √ kept', () => {
    let checked = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const n = 2 + (seed % 7);
      const { m, clock } = setup({ n, seed });
      for (let guard = 0; guard < 200 && m.view(null).phase !== 'equation'; guard++) {
        const h = hud(m);
        if (m.view(null).phase === 'deal') ok(m.act(h.actor, { type: 'discard', op: seed % 2 ? '+' : '-' }));
        else if (h.actor) ok(m.act(h.actor, { type: 'check' }));
        else clock.advance(1000);
      }
      for (const p of m.view(null).players) {
        const you = m.view(p.id).you;
        assert.equal(you.hand.numbers.length, 4);
        assert.equal(new Set(you.hand.numbers).size, 4);
        assert.ok(you.hand.numbers.every(isNumber));
        assert.equal(you.hand.ops.length, 3);
        assert.ok(you.hand.ops.includes('/'));
        assert.equal(you.hand.roots, p.specials.filter(isRoot).length);
        checked++;
      }
    }
    assert.ok(checked > 200);
  });
});

// ---- betting -----------------------------------------------------------------------------------------------

describe('betting', () => {
  test('checks all round end it; round 2 starts with the same first player', () => {
    const { m } = setup({ n: 2, first: 1, decks: { 1: plain(2) } });
    assert.equal(hud(m).actor, 's1');
    ok(m.act('s1', { type: 'check' }));
    assert.equal(hud(m).actor, 's0');
    ok(m.act('s0', { type: 'check' }));
    const v = m.view(null);
    assert.equal(v.phase, 'betting-2');
    assert.equal(v.hud.actor, 's1');
    assert.equal(pl(m, 's0').numbers.length, 3);
  });

  test('round 2 starts with the next player still in when the first player folded', () => {
    const { m } = setup({ n: 3, decks: { 1: plain(3) } });
    ok(m.act('s0', { type: 'fold' }));
    ok(m.act('s1', { type: 'check' }));
    ok(m.act('s2', { type: 'check' }));
    assert.equal(m.view(null).phase, 'betting-2');
    assert.equal(hud(m).actor, 's1');
    assert.equal(pl(m, 's0').numbers.length, 2, 'no fourth card for a folded player');
  });

  test('bet at least 1, whole chips; raise by at least the last bet or raise; call; turn order', () => {
    const { m } = setup({ n: 3, decks: { 1: plain(3) } });
    assert.deepEqual(m.view('s0').you.legal, { check: true, call: 0, bet: { min: 1, max: 49 }, raise: null, fold: true });
    fails(m.act('s1', { type: 'check' }), /not your turn/);
    fails(m.act('s0', { type: 'bet', to: 0 }), /1 to 49/);
    fails(m.act('s0', { type: 'bet', to: 2.5 }), /whole number/);
    fails(m.act('s0', { type: 'bet', to: 50 }), /1 to 49/);
    fails(m.act('s0', { type: 'call' }), /nothing to call/);
    ok(m.act('s0', { type: 'bet', to: 3 }));
    fails(m.act('s1', { type: 'check' }), /call 3 or fold/);
    assert.deepEqual(m.view('s1').you.legal.raise, { min: 6, max: 49 });
    fails(m.act('s1', { type: 'raise', to: 5 }), /6 to 49/);
    ok(m.act('s1', { type: 'raise', to: 6 }));
    assert.equal(m.view('s2').you.legal.call, 6);
    assert.equal(m.view('s2').you.legal.raise.min, 9);
    fails(m.act('s2', { type: 'raise', to: 8 }));
    ok(m.act('s2', { type: 'raise', to: 10 }));
    assert.equal(m.view('s0').you.legal.call, 7);
    assert.equal(m.view('s0').you.legal.raise.min, 14);
    ok(m.act('s0', { type: 'call' }));
    assert.equal(m.view(null).phase, 'betting-1', 's1 still has to match');
    ok(m.act('s1', { type: 'call' }));
    const v = m.view(null);
    assert.equal(v.phase, 'betting-2');
    assert.equal(v.pot, 33);
    assert.deepEqual(
      v.players.map((p) => [p.chips, p.committed]),
      [
        [39, 11],
        [39, 11],
        [39, 11],
      ],
    );
    assert.deepEqual(m.view('s0').you.legal.bet, { min: 1, max: 39 }, 'the cap counts what is already in');
  });

  test('the cap: smallest stack at hand start, ante included; raising exactly to it is always allowed', () => {
    const { m } = setup({ n: 3, chips: [10, 50, 50], decks: { 1: plain(3) } });
    assert.equal(m.view(null).cap, 10);
    fails(m.act('s0', { type: 'bet', to: 10 }), /1 to 9/);
    ok(m.act('s0', { type: 'bet', to: 5 }));
    assert.deepEqual(m.view('s1').you.legal.raise, { min: 9, max: 9 });
    ok(m.act('s1', { type: 'raise', to: 9 }), 'a short raise to the cap');
    assert.equal(m.view('s2').you.legal.raise, null);
    fails(m.act('s2', { type: 'raise', to: 10 }), /capped at 10/);
    ok(m.act('s2', { type: 'call' }));
    ok(m.act('s0', { type: 'call' }));
    // Everyone still in is at the cap: round 2 is skipped after the fourth card.
    const v = m.view(null);
    assert.equal(v.phase, 'equation');
    assert.equal(v.pot, 30);
    assert.ok(v.log.some((e) => e.k === 'capped' && e.round === 2));
    assert.equal(pl(m, 's0').numbers.length, 3);
    assert.equal(pl(m, 's0').chips, 0);
  });

  test('a 1-chip stack makes the cap 1: no betting at all', () => {
    const { m } = setup({ n: 2, chips: [1, 50], decks: { 1: plain(2) } });
    const v = m.view(null);
    assert.equal(v.cap, 1);
    assert.equal(v.phase, 'equation');
    assert.equal(v.log.filter((e) => e.k === 'capped').length, 2);
    assert.equal(pl(m, 's1').numbers.length, 3);
  });

  test('30 s per action; timeout checks if it can, otherwise folds', () => {
    const g = setup({ n: 2, decks: { 1: plain(2) } });
    const { m, clock } = g;
    assert.equal(hud(m).deadline, clock.now() + ACTION_MS);
    clock.advance(ACTION_MS - 1);
    assert.equal(hud(m).actor, 's0');
    clock.advance(1);
    assert.ok(m.view(null).log.some((e) => e.k === 'check' && e.id === 's0' && e.auto));
    assert.equal(hud(m).actor, 's1');
    ok(m.act('s1', { type: 'bet', to: 4 }));
    clock.advance(ACTION_MS);
    assert.ok(m.view(null).log.some((e) => e.k === 'fold' && e.id === 's0' && e.auto));
    assert.equal(m.view(null).phase, 'won');
    assert.equal(pl(m, 's1').chips, 51);
  });

  test('folding is allowed even when a check is', () => {
    const { m } = setup({ n: 3, decks: { 1: plain(3) } });
    ok(m.act('s0', { type: 'fold' }));
    assert.equal(pl(m, 's0').folded, true);
  });

  test('the last player in takes the pot at once: no fourth card, no equations, cards stay hidden', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2), 2: plain(2) } });
    ok(m.act('s0', { type: 'bet', to: 5 }));
    ok(m.act('s1', { type: 'fold' }));
    const v = m.view('s1');
    assert.equal(v.phase, 'won');
    assert.equal(v.hud.phase, 'won');
    assert.deepEqual(v.result, { kind: 'fold', hand: 1, winner: 's0', amount: 7, pot: 7, out: [] });
    assert.equal(pl(m, 's0').chips, 51);
    assert.equal(pl(m, 's1').chips, 49);
    assert.equal(pl(m, 's0').numbers.length, 2);
    assert.equal(pl(m, 's0', 's1').hidden, 'back');
    assert.equal(v.hud.deadline, clock.now() + FOLD_WIN_MS);
    clock.advance(FOLD_WIN_MS);
    const v2 = m.view(null);
    assert.equal(v2.hand, 2);
    assert.equal(v2.pot, 2);
    assert.equal(v2.first, 's1', 'one seat clockwise');
    assert.equal(v2.last.winner, 's0');
  });

  test('the first player moves one seat clockwise each hand, skipping players who are out', () => {
    const win = stack(['10G', '10S', '0G', '1G'], ['2D', '3D', '4D', '5D'], ['2B', '3B', '4B', '5B']);
    const { m, clock } = setup({ n: 3, first: 2, chips: [1, 50, 50], decks: { 1: win, 2: plain(2), 3: plain(2) } });
    assert.equal(m.view(null).first, 's2');
    // cap 1: straight to the equations. s2 makes 20; s0 loses its last chip.
    for (const id of ['s2', 's0', 's1']) ok(lock(m, id, 'high', m.view(id).you.draft.a));
    assert.deepEqual(m.view(null).result.out, ['s0']);
    clock.advance(SHOWDOWN_MS);
    assert.equal(m.view(null).first, 's1', 'seat 0 is out, so seat 1');
    ok(m.act('s1', { type: 'bet', to: 2 }));
    ok(m.act('s2', { type: 'fold' }));
    clock.advance(FOLD_WIN_MS);
    assert.equal(m.view(null).first, 's2');
  });
});

// ---- equations and the showdown ----------------------------------------------------------------------------

describe('equations and the showdown', () => {
  test('90 s, everyone at once; drafts and declarations hidden; locked status public; lock-in checks', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: stack(['10G', '9S', '0S', '1S'], ['3D', '2D', '4D', '1D']) } });
    toEquations(m);
    let v = m.view('s0');
    assert.equal(v.hud.deadline, clock.now() + EQUATION_MS);
    assert.deepEqual(v.hud.waiting, ['s0', 's1']);
    assert.equal(v.hud.yourTurn, true);
    assert.equal(hud(m, 's1').yourTurn, true);
    assert.deepEqual(v.you.draft, { decl: null, a: E(['10G', '9S', '0S', '1S']), b: E(['10G', '9S', '0S', '1S']) });
    fails(lock(m, 's0', null, E(['10G', '9S', '0S', '1S'])), /High, Low or Swing/);
    fails(lock(m, 's0', 'high', E(['10G', '0S', '9S', '1S'], ['/', '+', '-'])), /divides by 0/);
    fails(lock(m, 's0', 'high', E(['10G', '9S', '0S', '1D'])), /own 4 number cards/);
    fails(lock(m, 's0', 'high', E(['10G', '9S', '0S', '1S'], ['+', 'x', '/'])), /own 3 operators/);
    fails(lock(m, 's0', 'middle', E(['10G', '9S', '0S', '1S'])), /High, Low or Swing/);
    ok(draft(m, 's0', 'swing', E(['10G', '9S', '0S', '1S']), E(['1S', '9S', '0S', '10G'])));
    assert.equal(m.view('s0').you.draft.decl, 'swing');
    const seen = JSON.stringify(m.view('s1'));
    assert.ok(!seen.includes('swing') && !seen.includes('"10G"'), "nobody else sees s0's work");
    assert.equal(pl(m, 's0', 's1').locked, false);
    ok(lock(m, 's0', 'high', E(['10G', '9S', '0S', '1S'])));
    assert.equal(pl(m, 's0', 's1').locked, true);
    assert.deepEqual(hud(m).waiting, ['s1']);
    assert.ok(!JSON.stringify(m.view('s1')).includes(':"high"'), 'the declaration stays hidden until the reveal');
    assert.ok(!JSON.stringify(m.view(null)).includes(':"high"'));
    fails(draft(m, 's0', 'low', E(['10G', '9S', '0S', '1S'])), /already locked/);
    ok(lock(m, 's1', 'low', E(['3D', '2D', '4D', '1D'])));
    // Everyone locked in: the reveal comes at once.
    v = m.view('s1');
    assert.equal(v.phase, 'showdown');
    assert.equal(pl(m, 's0', 's1').hidden, '10G');
    const e0 = v.result.entries.find((e) => e.id === 's0');
    assert.deepEqual(
      { decl: e0.decl, hidden: e0.hidden, text: e0.eqs[0].value.text, dist: e0.eqs[0].dist },
      { decl: 'high', hidden: '10G', text: '19', dist: '1' },
    );
    const e1 = v.result.entries.find((e) => e.id === 's1');
    assert.deepEqual([e1.decl, e1.eqs[0].value.text, e1.eqs[0].dist], ['low', '1', '0']);
  });

  test('both sides won: the pot splits, the odd chip to High', () => {
    const deck = stack(['10G', '9S', '2S', '1S'], ['3D', '2D', '4D', '1D'], ['5G', '5S', '5B', '5D']);
    const { m } = setup({ n: 3, decks: { 1: deck } });
    ok(m.act('s0', { type: 'check' }));
    ok(m.act('s1', { type: 'check' }));
    ok(m.act('s2', { type: 'fold' }));
    toEquations(m);
    ok(lock(m, 's0', 'high', E(['10G', '9S', '1S', '2S']))); // 18.5
    ok(lock(m, 's1', 'low', E(['3D', '2D', '4D', '1D']))); // 1
    const r = m.view(null).result;
    assert.equal(r.pot, 3);
    assert.equal(r.outcome, 'split');
    assert.deepEqual([r.high, r.low], ['s0', 's1']);
    assert.deepEqual(r.pay, { s0: 2, s1: 1 });
    assert.deepEqual(
      m.view(null).players.map((p) => p.chips),
      [51, 50, 49],
    );
    assert.equal(pl(m, 's2', 's0').hidden, 'back', 'a betting fold keeps its hidden card');
  });

  test('everyone on one side: the best equation takes the whole pot', () => {
    const { m } = setup({ n: 2, decks: { 1: stack(['10G', '9S', '0S', '1S'], ['3D', '2D', '4D', '1D']) } });
    toEquations(m);
    ok(lock(m, 's0', 'high', E(['10G', '9S', '0S', '1S']))); // 19
    ok(lock(m, 's1', 'high', E(['4D', '3D', '1D', '2D']))); // 6.5
    const r = m.view(null).result;
    assert.equal(r.outcome, 'high');
    assert.deepEqual(r.pay, { s0: 2 });
  });

  test('equal distance on High: the highest card wins (value, then suit)', () => {
    const { m } = setup({ n: 2, decks: { 1: stack(['10S', '10B', '1G', '1D'], ['10G', '10D', '2G', '2D']) } });
    toEquations(m);
    ok(lock(m, 's0', 'high', E(['10S', '10B', '1G', '1D']))); // 19
    ok(lock(m, 's1', 'high', E(['10G', '10D', '2G', '2D']))); // 19
    assert.deepEqual(m.view(null).result.pay, { s1: 2 }, '10 Gold beats 10 Silver');
  });

  test('equal distance on Low: the lowest card wins (Dirt beats Bronze beats Silver beats Gold)', () => {
    const { m } = setup({ n: 2, decks: { 1: stack(['2G', '3G', '4G', '1B'], ['2S', '3S', '4S', '1D']) } });
    toEquations(m);
    ok(lock(m, 's0', 'low', E(['2G', '3G', '4G', '1B']))); // 1
    ok(lock(m, 's1', 'low', E(['2S', '3S', '4S', '1D']))); // 1
    assert.deepEqual(m.view(null).result.pay, { s1: 2 }, '1 Dirt beats 1 Bronze');
  });

  const SWING_A = E(['10G', '10S', '1G', '1S']); // 19
  const SWING_B = E(['10G', '10S', '1G', '1S'], ['/', '+', '-']); // 1

  test('Swing that wins both sides outright takes the whole pot', () => {
    const { m } = setup({ n: 2, decks: { 1: stack(['10G', '10S', '1G', '1S'], ['2D', '3D', '4D', '5D']) } });
    toEquations(m);
    ok(lock(m, 's0', 'swing', SWING_A, SWING_B));
    ok(lock(m, 's1', 'high', E(['2D', '3D', '4D', '5D'])));
    const r = m.view(null).result;
    assert.equal(r.outcome, 'swing');
    assert.equal(r.swing, 's0');
    assert.deepEqual(r.pay, { s0: 2 });
    assert.equal(r.entries.find((e) => e.id === 's0').eqs.length, 2);
  });

  test('Swing that loses a side wins nothing; each side goes to its best non-Swing player', () => {
    const deck = stack(['10G', '10S', '1G', '1S'], ['10B', '10D', '0G', '1B'], ['2D', '3D', '4D', '6D']);
    const { m } = setup({ n: 3, decks: { 1: deck } });
    toEquations(m);
    ok(lock(m, 's0', 'swing', SWING_A, SWING_B)); // 19 and 1
    ok(lock(m, 's1', 'high', E(['10B', '10D', '0G', '1B']))); // 20
    ok(lock(m, 's2', 'low', E(['4D', '3D', '2D', '6D'], ['-', '+', '/']))); // 4/3
    const r = m.view(null).result;
    assert.deepEqual([r.bestHigh, r.bestLow], ['s1', 's0'], 's0 had the best Low but lost High');
    assert.equal(r.outcome, 'split');
    assert.deepEqual(r.pay, { s1: 2, s2: 1 });
  });

  test('Swing loses and one side has nobody left: the other side’s winner takes it all', () => {
    const { m } = setup({ n: 2, decks: { 1: stack(['10G', '10S', '1G', '1S'], ['10B', '10D', '0G', '1B']) } });
    toEquations(m);
    ok(lock(m, 's0', 'swing', SWING_A, SWING_B));
    ok(lock(m, 's1', 'high', E(['10B', '10D', '0G', '1B']))); // 20
    const r = m.view(null).result;
    assert.equal(r.outcome, 'high');
    assert.deepEqual(r.pay, { s1: 2 });
  });

  test('nobody eligible on either side: the pot carries over to the next hand', () => {
    const deck = stack(['10G', '10S', '1G', '1S'], ['0G', '2D', '3D', '4D']);
    const { m, clock } = setup({ n: 2, decks: { 1: deck, 2: plain(2) } });
    toEquations(m);
    ok(lock(m, 's0', 'swing', SWING_A, SWING_B)); // best High
    // Low 3 − 2 + 0 ÷ 4 = 1 ties s0's Low; 0 Gold is lower than 1 Silver, so s1 wins Low.
    ok(lock(m, 's1', 'swing', E(['4D', '3D', '0G', '2D']), E(['3D', '2D', '0G', '4D'], ['-', '+', '/'])));
    const r = m.view(null).result;
    assert.deepEqual([r.bestHigh, r.bestLow, r.outcome], ['s0', 's1', 'carry']);
    assert.deepEqual(r.pay, {});
    assert.deepEqual(
      m.view(null).players.map((p) => p.chips),
      [49, 49],
    );
    clock.advance(SHOWDOWN_MS);
    const v = m.view(null);
    assert.equal(v.hand, 2);
    assert.equal(v.carried, 2);
    assert.equal(v.pot, 4);
  });

  test('time runs out: a declared, valid draft is locked in; otherwise the player folds', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: stack(['10G', '9S', '0S', '1S'], ['0G', '2D', '3D', '4D']) } });
    toEquations(m);
    ok(draft(m, 's0', 'high', E(['10G', '9S', '0S', '1S'])));
    ok(draft(m, 's1', 'high', E(['2D', '0G', '3D', '4D'], ['/', '+', '-']))); // divides by 0
    clock.advance(EQUATION_MS - 1);
    assert.equal(m.view(null).phase, 'equation');
    clock.advance(1);
    const v = m.view('s0');
    assert.equal(v.phase, 'showdown');
    assert.ok(v.log.some((e) => e.k === 'locked' && e.id === 's0' && e.auto));
    assert.ok(v.log.some((e) => e.k === 'eq-fold' && e.id === 's1'));
    assert.deepEqual(v.result.pay, { s0: 2 });
    assert.equal(pl(m, 's1', 's0').hidden, '0G', 'a timed-out player still shows their hidden card');
  });

  test('everyone folds during the equations: the pot carries over', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2) } });
    toEquations(m);
    ok(draft(m, 's0', null, m.view('s0').you.draft.a)); // no declaration
    clock.advance(EQUATION_MS);
    const r = m.view(null).result;
    assert.equal(r.outcome, 'carry');
    assert.ok(r.entries.every((e) => e.fold));
  });

  test('the reveal stays up for 10 s, then the next hand starts; the last hand stays available', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2), 2: plain(2) } });
    toEquations(m);
    for (const id of ['s0', 's1']) ok(lock(m, id, 'high', m.view(id).you.draft.a));
    assert.equal(hud(m).deadline, clock.now() + SHOWDOWN_MS);
    assert.equal(hud(m).phase, 'showdown');
    clock.advance(SHOWDOWN_MS - 1);
    assert.equal(m.view(null).phase, 'showdown');
    clock.advance(1);
    const v = m.view(null);
    assert.equal(v.hand, 2);
    assert.equal(v.result, null);
    assert.equal(v.last.kind, 'showdown');
    assert.equal(v.last.hand, 1);
  });
});

// ---- the end ---------------------------------------------------------------------------------------------------

describe('going out and the end of the Main Match', () => {
  const WIN = ['10G', '10S', '0G', '1G']; // 10 + 10 − 0 ÷ 1 = 20

  test('0 chips after a hand: out. One player holding every chip ends it; same-hand outs share a place', () => {
    const { m, clock } = setup({ n: 3, chips: [1, 1, 50], decks: { 1: stack(['2D', '3D', '4D', '5D'], ['2B', '3B', '4B', '5B'], WIN) } });
    assert.equal(m.view(null).phase, 'equation');
    for (const id of ['s0', 's1', 's2']) ok(lock(m, id, 'high', m.view(id).you.draft.a));
    const v = m.view(null);
    assert.deepEqual(v.result.out, ['s0', 's1']);
    assert.equal(pl(m, 's0').out, true);
    assert.equal(m.over, false, 'the reveal shows first');
    clock.advance(SHOWDOWN_MS);
    assert.equal(m.over, true);
    assert.equal(hud(m).phase, 'over');
    const res = m.results();
    assert.deepEqual(
      res.columns.map((c) => c.key),
      ['chips', 'won', 'out'],
    );
    assert.deepEqual(
      res.rows.map((r) => [r.id, r.place, r.chips, r.out]),
      [
        ['s2', 1, 52, ''],
        ['s0', 2, 0, 'Hand 1'],
        ['s1', 2, 0, 'Hand 1'],
      ],
    );
    fails(m.act('s2', { type: 'check' }), /over/);
  });

  test('players who went out rank by when: the earliest out is last', () => {
    const lose = ['2D', '3D', '4D', '5D'];
    const { m, clock } = setup({ n: 3, chips: [1, 2, 50], decks: { 1: stack(lose, ['2B', '3B', '4B', '5B'], WIN), 2: stack(lose, WIN) } });
    for (const id of ['s0', 's1', 's2']) ok(lock(m, id, 'high', m.view(id).you.draft.a));
    clock.advance(SHOWDOWN_MS);
    assert.equal(m.view(null).hand, 2);
    assert.equal(m.view(null).cap, 1);
    fails(m.act('s0', { type: 'check' }), /out of this Main Match/);
    for (const id of ['s1', 's2']) ok(lock(m, id, 'high', m.view(id).you.draft.a));
    clock.advance(SHOWDOWN_MS);
    assert.equal(m.over, true);
    assert.deepEqual(
      m.results().rows.map((r) => [r.id, r.place]),
      [
        ['s2', 1],
        ['s1', 2],
        ['s0', 3],
      ],
    );
  });

  test('the hand limit ends it; equal chips share a place; a pot carried out of the last hand goes to nobody', () => {
    const { m, clock } = setup({ n: 2, handLimit: 1, decks: { 1: plain(2) } });
    assert.equal(hud(m).round, 'Hand 1 of 1');
    toEquations(m);
    clock.advance(EQUATION_MS); // both fold: carry-over
    clock.advance(SHOWDOWN_MS);
    assert.equal(m.over, true);
    assert.deepEqual(
      m.results().rows.map((r) => [r.place, r.chips]),
      [
        [1, 49],
        [1, 49],
      ],
    );
  });

  test('the last player standing also takes a carried-over pot', () => {
    const { m, clock } = setup({ n: 2, chips: [1, 50], decks: { 1: plain(2) } });
    clock.advance(EQUATION_MS); // nobody declared: carry-over, and s0 is at 0
    clock.advance(SHOWDOWN_MS);
    assert.equal(m.over, true);
    assert.deepEqual(
      m.results().rows.map((r) => [r.id, r.chips]),
      [
        ['s1', 51],
        ['s0', 0],
      ],
    );
  });
});

// ---- presence ----------------------------------------------------------------------------------------------------

describe('disconnects', () => {
  test('gone: timers keep running as normal', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2) } });
    m.presence('s0', 'gone');
    clock.advance(ACTION_MS - 1);
    assert.equal(hud(m).actor, 's0');
    clock.advance(1);
    assert.equal(hud(m).actor, 's1');
  });

  test('away: every betting decision is settled at once, now and later', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2) } });
    m.presence('s0', 'away');
    clock.advance(0);
    assert.ok(m.view(null).log.some((e) => e.k === 'check' && e.id === 's0' && e.auto));
    ok(m.act('s1', { type: 'check' }));
    clock.advance(0);
    assert.equal(hud(m).actor, 's1', 'round 2: s0 checked at once again');
    ok(m.act('s1', { type: 'bet', to: 2 }));
    clock.advance(0);
    assert.equal(m.view(null).phase, 'won');
    assert.equal(m.view(null).result.winner, 's1');
  });

  test('back here: the normal timer again', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2) } });
    m.presence('s0', 'away');
    m.presence('s0', 'here');
    clock.advance(ACTION_MS - 1);
    assert.equal(hud(m).actor, 's0');
  });

  test('away during a × choice: the + goes at once', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: ['5G', '6G', 'x1', '7G', '8G', '9G', '10G', '1G', '2G'] } });
    m.presence('s0', 'away');
    clock.advance(0);
    assert.deepEqual(pl(m, 's0').ops, ['-', '/', 'x']);
    assert.ok(m.view(null).log.some((e) => e.k === 'x' && e.how === 'away'));
  });

  test('away during the equations: a declared valid draft locks in at once, otherwise a fold at once', () => {
    const { m, clock } = setup({ n: 3, decks: { 1: plain(3) } });
    toEquations(m);
    ok(draft(m, 's0', 'high', m.view('s0').you.draft.a));
    m.presence('s0', 'away');
    m.presence('s1', 'away');
    clock.advance(0);
    assert.equal(pl(m, 's0').locked, true);
    assert.equal(pl(m, 's1').folded, true);
    assert.equal(m.view(null).phase, 'equation', 's2 still has time');
    ok(lock(m, 's2', 'low', m.view('s2').you.draft.a));
    assert.equal(m.view(null).phase, 'showdown');
    assert.deepEqual(m.view(null).result.pay, { s0: 2, s2: 1 });
  });

  test('away from the start (seated but disconnected when the match begins)', () => {
    const { m, clock } = setup({ n: 2, decks: { 1: plain(2) } });
    m.presence('s1', 'away');
    ok(m.act('s0', { type: 'bet', to: 3 }));
    clock.advance(0);
    assert.equal(m.view(null).phase, 'won');
  });
});

// ---- robustness --------------------------------------------------------------------------------------------------

describe('robustness', () => {
  test('bad input never throws and always says why', () => {
    const { m } = setup({ n: 2, decks: { 1: plain(2) } });
    const junk = [
      null,
      undefined,
      'bet',
      42,
      [],
      {},
      { type: 'nope' },
      { type: 'bet', to: 'lots' },
      { type: 'bet', to: Infinity },
      { type: 'raise' },
      { type: 'discard', op: {} },
      { type: 'lock', decl: 'high', a: 5, b: null },
      { type: 'draft', a: { nums: 'x' } },
      { type: 'draft', decl: {}, a: [], b: [] },
    ];
    for (const a of junk) {
      for (const who of ['s0', 's1', 'stranger', null]) {
        const res = m.act(who, a);
        assert.equal(res.ok, false, JSON.stringify(a));
        assert.equal(typeof res.error, 'string');
      }
    }
    toEquations(m);
    for (const a of junk) assert.equal(m.act('s0', a).ok, false);
  });

  test('dispose clears every timer', () => {
    for (const deck of [plain(2), ['5G', '6G', 'x1']]) {
      const { m, clock } = setup({ n: 2, decks: { 1: deck } });
      m.presence('s1', 'away');
      assert.ok(clock.pending > 0);
      m.dispose();
      assert.equal(clock.pending, 0);
    }
  });

  test('random full matches: chips are conserved, hidden cards never leak, every phase has a rulebook tab', () => {
    const phases = new Set();
    for (let seed = 1; seed <= 40; seed++) {
      const n = 2 + (seed % 7);
      const rng = mulberry32(seed * 31);
      const { m, clock } = setup({ n, seed, handLimit: 6 });
      const total = n * START_CHIPS;
      for (let guard = 0; guard < 3000 && !m.over; guard++) {
        const v = m.view(null);
        phases.add(v.hud.phase);
        assert.ok('deadline' in v.hud && 'actor' in v.hud && 'waiting' in v.hud && 'yourTurn' in v.hud && v.hud.label);
        if (!['showdown', 'won', 'over'].includes(v.phase)) {
          assert.equal(v.players.reduce((s, p) => s + p.chips, 0) + v.pot, total);
          // nobody sees anyone else's hidden card
          for (const p of v.players) {
            if (!p.inHand) continue;
            const hidden = m.view(p.id).you.hidden;
            for (const q of v.players) if (q.id !== p.id) assert.notEqual(pl(m, p.id, q.id).hidden, hidden);
          }
        }
        const h = v.hud;
        if (v.phase === 'deal') ok(m.act(h.actor, { type: 'discard', op: rng() < 0.5 ? '+' : '-' }));
        else if (h.actor) {
          const L = m.view(h.actor).you.legal;
          const r = rng();
          const range = L.bet || L.raise;
          if (r < 0.15) ok(m.act(h.actor, { type: 'fold' }));
          else if (r < 0.4 && range) ok(m.act(h.actor, { type: 'bet', to: range.min + Math.floor(rng() * (range.max - range.min + 1)) }));
          else ok(m.act(h.actor, { type: L.check ? 'check' : 'call' }));
        } else if (v.phase === 'equation') {
          for (const id of h.waiting) {
            if (rng() < 0.2) continue;
            const d = m.view(id).you.draft;
            const res = lock(m, id, ['high', 'low', 'swing'][Math.floor(rng() * 3)], d.a, d.b);
            if (!res.ok) assert.match(res.error, /divides by 0/);
          }
          clock.advance(EQUATION_MS);
        } else clock.advance(SHOWDOWN_MS);
      }
      assert.ok(m.over, `seed ${seed} finished`);
      phases.add(m.view(null).hud.phase);
      const rows = m.results().rows;
      assert.equal(rows.length, n);
      for (let i = 1; i < rows.length; i++) assert.ok(rows[i].place >= rows[i - 1].place);
      m.dispose();
      assert.equal(clock.pending, 0);
    }
    for (const p of phases) assert.ok(p in rules.phaseToTab, `phase ${p} has a rulebook tab`);
    for (const p of ['deal', 'betting-1', 'betting-2', 'equation', 'showdown', 'won', 'over']) assert.ok(phases.has(p), `saw ${p}`);
  });
});
