// Overload: adversarial checks on top of engine.test.js. Hidden information scanned at every step
// of whole matches, a seeded fuzz of garbage actions with invariants, presence, dispose at every
// phase, and the rules the main suite only touches in passing.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock } from '../../../lib/clock.js';
import { mulberry32, randInt } from '../../../lib/random.js';
import { createMatch, standingsOf } from '../engine.js';
import rules from '../rules.js';

const CHOOSE = 150_000;
const REVEAL = 10_000;
const STUDY = 90_000;
const TURN = 30_000;
const SHORT_TURN = 5_000;
const COLORS = ['red', 'blue', 'green'];

function scripted(values, seed = 7) {
  const rest = mulberry32(seed);
  let i = 0;
  return () => (i < values.length ? values[i++] : rest());
}
const pick = (k, n) => (k + 0.5) / n;

function setup(n = 3, { priority = 0, seed = 1, rng, env = {}, timers = {} } = {}) {
  const clock = new FakeClock();
  const seats = Array.from({ length: n }, (_, i) => ({ id: `s${i}`, name: `P${i}` }));
  let changes = 0;
  const m = createMatch(
    { seats, settings: {}, clock, rng: rng || scripted([pick(priority, n)], seed), onChange: () => changes++ },
    { env, timers },
  );
  return { m, clock, seats, ids: seats.map((s) => s.id), changes: () => changes };
}
const ok = (res) => assert.deepEqual(res, { ok: true });
const v = (t, id = null) => t.m.view(id);
const P = (view, id) => view.players.find((p) => p.id === id);
const logs = (t) => v(t).log.map((l) => l.t);
function lockAll(t, plays) {
  for (const [id, [token, card]] of Object.entries(plays)) ok(t.m.act(id, { type: 'play', token, card }));
}
function toTurns(t) {
  t.clock.advance(REVEAL);
  t.clock.advance(STUDY);
  assert.equal(v(t).phase, 'resolve');
}
function playRound(t, plays, { drop = {} } = {}) {
  lockAll(t, plays);
  toTurns(t);
  while (v(t).phase === 'resolve') {
    const cur = v(t).current;
    ok(t.m.act(cur, { type: 'place', v: drop[cur] || plays[cur][0] }));
  }
}

/**
 * A seat's view, with its own private fields swapped for what a watcher sees, must equal the
 * watcher's view exactly (apart from `you` and hud.yourTurn). So nothing private leaks anywhere
 * else in the view, and a watcher sees only public information.
 */
function assertNoLeak(t) {
  const pub = v(t);
  const cardsUp = ['reveal', 'study', 'resolve'].includes(pub.phase);
  for (const p of pub.players) {
    assert.equal(p.tokens, null, 'a watcher never sees tokens');
    assert.equal(p.cards, null, 'a watcher never sees cards');
    if (!cardsUp) assert.equal(p.play, null, `a watcher never sees a play before the reveal (${pub.phase})`);
  }
  if (!cardsUp) {
    assert.deepEqual(pub.queue, []);
    assert.deepEqual(pub.done, []);
  }
  for (const id of t.ids) {
    const mine = v(t, id);
    assert.equal(mine.you, id);
    for (const p of mine.players) {
      if (p.id === id) continue;
      assert.equal(p.tokens, null, `${id} sees ${p.id}'s tokens`);
      assert.equal(p.cards, null, `${id} sees ${p.id}'s cards`);
      if (!cardsUp) assert.equal(p.play, null, `${id} sees ${p.id}'s play during ${mine.phase}`);
    }
    const me = P(mine, id);
    assert.ok(me.tokens && Array.isArray(me.cards), 'you always see your own hand');
    const stripped = structuredClone(mine);
    stripped.you = null;
    stripped.hud.yourTurn = pub.hud.yourTurn;
    const sp = P(stripped, id);
    sp.tokens = null;
    sp.cards = null;
    if (!cardsUp) sp.play = null;
    assert.deepEqual(stripped, pub, `${id}'s view differs from the watcher's beyond their own hand`);
  }
  // An id that is not a seat is a watcher too.
  assert.deepEqual(v(t, 'not-a-seat'), pub);
}

/** Every structural invariant of the game state, from the watcher's view plus each private hand. */
function assertInvariants(t, placedSoFar) {
  const s = v(t);
  const n = s.players.length;
  for (const c of COLORS) {
    const total = s.scales[c].reduce((a, w) => a + w.v, 0);
    assert.ok(total <= 12, `${c} stands at ${total}: a scale at 13+ must have broken`);
    for (const w of s.scales[c]) assert.ok(Number.isInteger(w.v) && w.v >= 0 && w.v <= 6 && t.ids.includes(w.by));
  }
  // Every weight ever dropped is either still on a scale or was cleared (and cost someone 1).
  const onScales = COLORS.reduce((a, c) => a + s.scales[c].length, 0);
  const cleared = -s.players.reduce((a, p) => a + p.score, 0);
  assert.equal(onScales + cleared, placedSoFar(), 'weights are conserved');
  for (const p of s.players) assert.ok(p.score <= 0 && Number.isInteger(p.score));
  if (s.phase === 'resolve') {
    const all = [...s.done, s.current, ...s.queue, ...s.passStack];
    assert.equal(all.length, n, 'everyone is exactly once in done, current, queue or the pass stack');
    assert.deepEqual([...all].sort(), [...t.ids].sort());
  }
  for (const id of t.ids) {
    const me = P(v(t, id), id);
    const half = s.round <= 7 ? s.round : s.round - 7;
    const played = ['choose', 'over'].includes(s.phase) && s.phase !== 'over' ? half - 1 : half;
    const toks = Object.values(me.tokens);
    assert.ok(toks.every((x) => Number.isInteger(x) && x >= 0));
    assert.equal(toks.reduce((a, b) => a + b, 0), 7 - played, `tokens left in round ${s.round} (${s.phase})`);
    assert.equal(me.cards.length, 7 - played);
    assert.equal(new Set(me.cards).size, me.cards.length);
    assert.ok(me.cards.every((c) => Number.isInteger(c) && c >= 0 && c <= 6));
    assert.ok(me.tokens.red <= 2 && me.tokens.blue <= 2 && me.tokens.green <= 2 && me.tokens.rainbow <= 1);
    assert.ok(me.passes === 0 || me.passes === 1);
  }
}

describe('hidden information, scanned at every step', () => {
  for (const seed of [3, 4, 5]) {
    test(`a whole match (seed ${seed}) never shows anyone else's hand or an early play`, () => {
      const n = 3 + seed;
      const t = setup(n, { seed, rng: mulberry32(seed) });
      const drv = mulberry32(seed * 31);
      const r = (k) => randInt(drv, k);
      const seen = new Set();
      let guard = 0;
      while (v(t).phase !== 'over') {
        assertNoLeak(t);
        const s = v(t);
        seen.add(s.phase);
        if (s.phase === 'choose') {
          // Some lock in, one changes their mind; the rest time out.
          for (const id of t.ids.slice(0, n - 1)) {
            const me = P(v(t, id), id);
            const tk = Object.keys(me.tokens).filter((k) => me.tokens[k] > 0);
            ok(t.m.act(id, { type: 'play', token: tk[r(tk.length)], card: me.cards[r(me.cards.length)] }));
            assertNoLeak(t);
          }
          ok(t.m.act(t.ids[0], { type: 'unplay' }));
          assertNoLeak(t);
          t.clock.advance(CHOOSE);
        } else if (s.phase === 'study') {
          ok(t.m.act(t.ids[r(n)], { type: 'hurry' }));
          assertNoLeak(t);
          t.clock.advance(s.deadline - t.clock.now());
        } else if (s.phase === 'resolve') {
          const me = P(v(t, s.current), s.current);
          if (me.passes && !me.passed && r(3) === 0) ok(t.m.act(s.current, { type: 'pass' }));
          else ok(t.m.act(s.current, { type: 'place', v: COLORS[r(3)] }));
        } else t.clock.advance(s.deadline - t.clock.now());
        assert.ok(++guard < 5000);
      }
      assertNoLeak(t);
      assert.deepEqual([...seen].sort(), ['choose', 'resolve', 'reveal', 'study']);
    });
  }

  test('during choose nothing anywhere in a seat view or the watcher view names what another seat locked in', () => {
    const t = setup(2, { priority: 0 });
    ok(t.m.act('s0', { type: 'play', token: 'rainbow', card: 6 }));
    for (const id of [null, 's1']) {
      const view = v(t, id);
      const own = id && P(view, id);
      if (own) own.tokens = null; // your own hand names every token kind
      const json = JSON.stringify(view);
      assert.ok(!json.includes('rainbow'), `${id} can tell s0 played a rainbow`);
      assert.ok(!/"card":6|"v":6/.test(json), `${id} can tell s0 played a 6`);
      assert.equal(P(view, 's0').locked, true);
    }
  });
});

describe('fuzz: garbage from anyone at any time', () => {
  const junk = [
    null, undefined, 0, 1, 'play', [], {}, { type: 1 }, { type: null }, { type: '' }, { type: 'PLAY' },
    { type: '__proto__' }, { type: 'constructor' }, { type: 'toString' }, { type: 'start' }, { type: 'lobby' },
    { type: 'play' }, { type: 'play', token: 'red' }, { type: 'play', card: 3 },
    { type: 'play', token: 'red', card: null }, { type: 'play', token: 'red', card: '' }, { type: 'play', token: 'red', card: true },
    { type: 'play', token: 'red', card: [3] }, { type: 'play', token: 'red', card: { valueOf: 3 } }, { type: 'play', token: 'red', card: 7 },
    { type: 'play', token: 'red', card: -1 }, { type: 'play', token: 'red', card: 2.5 }, { type: 'play', token: 'red', card: NaN },
    { type: 'play', token: 'red', card: Infinity }, { type: 'play', token: '__proto__', card: 1 }, { type: 'play', token: 'constructor', card: 1 },
    { type: 'play', token: 'hasOwnProperty', card: 1 }, { type: 'play', token: ['red'], card: 1 }, { type: 'play', token: 'RED', card: 1 },
    { type: 'place' }, { type: 'place', v: null }, { type: 'place', v: 'rainbow' }, { type: 'place', v: '__proto__' }, { type: 'place', v: ['red'] },
    { type: 'place', v: 'toString' }, { type: 'pass', extra: 1 }, { type: 'hurry' }, { type: 'unplay' },
  ];
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    test(`seed ${seed}: thousands of random and garbage actions never throw and keep every invariant`, () => {
      const drv = mulberry32(1000 + seed);
      const r = (k) => randInt(drv, k);
      const n = 2 + r(11);
      const t = setup(n, { seed, rng: mulberry32(seed) });
      // Weights dropped so far: every finished round, plus this round's drops.
      const countPlaced = () => {
        const s = v(t);
        if (s.phase === 'over') return 14 * n;
        return (s.round - 1) * n + (s.phase === 'resolve' ? s.done.length : 0);
      };
      for (let step = 0; step < 3000; step++) {
        const op = r(10);
        if (op < 6) {
          const who = r(12) === 0 ? 'stranger' : t.ids[r(n)];
          let a = junk[r(junk.length)];
          const s = v(t);
          if (r(2)) {
            // A sensible move half the time, so the match goes somewhere.
            const id = s.phase === 'resolve' ? s.current : who;
            const me = P(v(t, id), id);
            if (s.phase === 'choose' && me) {
              const tk = Object.keys(me.tokens).filter((k) => me.tokens[k] > 0);
              a = { type: 'play', token: tk[r(tk.length)], card: me.cards[r(me.cards.length)] };
            } else if (s.phase === 'resolve') a = r(4) ? { type: 'place', v: COLORS[r(3)] } : { type: 'pass' };
            else if (s.phase === 'study') a = { type: 'hurry' };
            const res = t.m.act(id, a);
            assert.equal(typeof res.ok, 'boolean');
          } else {
            let res;
            assert.doesNotThrow(() => (res = t.m.act(who, a)));
            assert.equal(typeof res.ok, 'boolean');
            if (!res.ok) assert.match(res.error, /^\S.*\.$/, 'a refusal is one sentence');
          }
        } else if (op < 8) {
          t.m.presence(t.ids[r(n)], ['here', 'gone', 'away', 'bogus'][r(4)]);
          t.m.presence('stranger', 'here');
        } else {
          const s = v(t);
          t.clock.advance(r(3) === 0 && s.deadline ? s.deadline - t.clock.now() : r(4000));
        }
        const s = v(t);
        assert.ok(Object.keys(rules.phaseToTab).includes(s.hud.phase), `phase ${s.hud.phase} has a rulebook tab`);
        if (s.phase !== 'over') {
          assert.ok(s.hud.deadline > t.clock.now() || (s.hud.deadline === t.clock.now() && t.clock.pending > 0), 'a live countdown');
          assertInvariants(t, countPlaced);
        }
        if (step % 50 === 0) assertNoLeak(t);
        if (t.m.over) break;
      }
      // Everyone goes away: the timers alone finish the Main Match.
      for (const id of t.ids) t.m.presence(id, 'away');
      let guard = 0;
      while (!t.m.over) {
        const s = v(t);
        t.clock.advance(Math.max(1, (s.deadline || t.clock.now() + 1) - t.clock.now()));
        if (s.phase !== 'over') assertInvariants(t, countPlaced);
        assert.ok(++guard < 10_000, 'the match ends');
      }
      const end = v(t);
      assert.equal(end.round, 14);
      const onScales = COLORS.reduce((a, c) => a + end.scales[c].length, 0);
      assert.equal(onScales - end.players.reduce((a, p) => a + p.score, 0), 14 * n, 'every player dropped exactly once a round');
      const res = t.m.results();
      assert.deepEqual(res.rows.map((x) => x.id), end.standings);
      assert.equal(res.rows.length, n);
      t.m.dispose();
      assert.equal(t.clock.pending, 0);
    });
  }
});

describe('turns: passing and timing out', () => {
  test('running out of time never passes, even with the pass unused', () => {
    const t = setup(2, { priority: 0 });
    lockAll(t, { s0: ['blue', 6], s1: ['rainbow', 2] });
    toTurns(t);
    assert.equal(v(t).current, 's1', 'the rainbow goes first');
    assert.equal(v(t).deadline, t.clock.now() + TURN);
    t.clock.advance(TURN);
    assert.equal(P(v(t), 's1').passes, 1, 'the pass is still there');
    assert.equal(P(v(t), 's1').passed, false);
    assert.deepEqual(v(t).scales.red, [{ v: 2, by: 's1' }], 'nothing breaks anywhere, so red, the first scale');
    assert.equal(v(t).current, 's0');
    t.clock.advance(TURN);
    assert.deepEqual(v(t).scales.blue, [{ v: 6, by: 's0' }], 'a blue token always goes on blue');
    assert.equal(v(t).phase, 'choose');
  });

  test('a passer who runs out of time on the way back is dropped for, after 5 s', () => {
    const t = setup(2, { priority: 0 });
    lockAll(t, { s0: ['red', 6], s1: ['red', 5] });
    toTurns(t);
    ok(t.m.act('s0', { type: 'pass' }));
    ok(t.m.act('s1', { type: 'place', v: 'red' }));
    assert.equal(v(t).current, 's0');
    assert.equal(v(t).deadline, t.clock.now() + SHORT_TURN);
    t.clock.advance(SHORT_TURN);
    assert.deepEqual(
      v(t).scales.red.map((w) => w.v),
      [5, 6],
    );
    assert.equal(v(t).phase, 'choose');
  });

  test('only the current player can drop or pass', () => {
    const t = setup(3, { priority: 0 });
    lockAll(t, { s0: ['red', 6], s1: ['blue', 5], s2: ['green', 4] });
    assert.deepEqual(t.m.act('s0', { type: 'place', v: 'red' }), { ok: false, error: 'Not your turn.' });
    assert.deepEqual(t.m.act('s0', { type: 'pass' }), { ok: false, error: 'Not your turn.' });
    toTurns(t);
    assert.deepEqual(t.m.act('s1', { type: 'place', v: 'blue' }), { ok: false, error: 'Not your turn.' });
    assert.deepEqual(t.m.act('s2', { type: 'pass' }), { ok: false, error: 'Not your turn.' });
    assert.deepEqual(t.m.act('s0', { type: 'unplay' }), { ok: false, error: 'Too late to change.' });
    assert.deepEqual(t.m.act('s0', { type: 'play', token: 'red', card: 1 }), { ok: false, error: 'Not the choosing phase.' });
    assert.deepEqual(t.m.act('s0', { type: 'hurry' }), { ok: false, error: 'Nothing to hurry.' });
  });

  test('three passers come back in reverse order of passing', () => {
    const t = setup(4, { priority: 0 });
    lockAll(t, { s0: ['red', 6], s1: ['blue', 5], s2: ['green', 4], s3: ['red', 0] });
    toTurns(t);
    ok(t.m.act('s0', { type: 'pass' }));
    ok(t.m.act('s1', { type: 'pass' }));
    ok(t.m.act('s2', { type: 'pass' }));
    assert.equal(v(t).current, 's3');
    ok(t.m.act('s3', { type: 'place', v: 'red' }));
    const order = [];
    while (v(t).phase === 'resolve') {
      const cur = v(t).current;
      order.push(cur);
      ok(t.m.act(cur, { type: 'place', v: 'x' }));
    }
    assert.deepEqual(order, ['s2', 's1', 's0']);
  });

  test('an unused pass does not carry into round 8: still exactly 1, and a used one comes back', () => {
    const t = setup(2, { priority: 0, seed: 9 });
    // s0 never passes; s1 passes in round 1.
    lockAll(t, { s0: ['red', 0], s1: ['blue', 0] });
    toTurns(t);
    ok(t.m.act('s0', { type: 'place', v: 'red' }));
    ok(t.m.act('s1', { type: 'pass' }));
    ok(t.m.act('s1', { type: 'place', v: 'blue' }));
    for (let r = 2; r <= 7; r++) {
      // Let the clock choose for everyone: plays are random but legal.
      t.clock.advance(CHOOSE);
      toTurns(t);
      while (v(t).phase === 'resolve') t.clock.advance(v(t).deadline - t.clock.now());
    }
    assert.equal(v(t).round, 8);
    assert.equal(P(v(t, 's0'), 's0').passes, 1);
    assert.equal(P(v(t, 's1'), 's1').passes, 1);
    assert.deepEqual(P(v(t, 's0'), 's0').tokens, { red: 2, blue: 2, green: 2, rainbow: 1 });
    assert.deepEqual(P(v(t, 's1'), 's1').cards, [0, 1, 2, 3, 4, 5, 6]);
    assert.ok(logs(t).includes('Halfway. Everyone receives 7 fresh tokens, 7 fresh cards and a fresh pass.'));
  });

  test('no pass left: the refusal names round 8 in the first half and nothing after', () => {
    const t = setup(2, { priority: 0, seed: 4 });
    lockAll(t, { s0: ['red', 0], s1: ['blue', 0] });
    toTurns(t);
    ok(t.m.act('s0', { type: 'pass' }));
    ok(t.m.act('s1', { type: 'place', v: 'blue' }));
    ok(t.m.act('s0', { type: 'place', v: 'red' }));
    while (v(t).round < 9) t.clock.advance(Math.max(1, v(t).deadline - t.clock.now()));
    // Round 9: spend the fresh pass, then try again in round 10.
    const any = (id) => {
      const me = P(v(t, id), id);
      return [Object.keys(me.tokens).find((k) => me.tokens[k] > 0), me.cards[0]];
    };
    lockAll(t, { s0: any('s0'), s1: any('s1') });
    toTurns(t);
    const first = v(t).current;
    ok(t.m.act(first, { type: 'pass' }));
    while (v(t).phase === 'resolve') ok(t.m.act(v(t).current, { type: 'place', v: 'red' }));
    lockAll(t, { s0: any('s0'), s1: any('s1') });
    toTurns(t);
    while (v(t).current !== first) ok(t.m.act(v(t).current, { type: 'place', v: 'green' }));
    assert.deepEqual(t.m.act(first, { type: 'pass' }), { ok: false, error: 'No pass left.' });
  });
});

describe('choosing', () => {
  test('out of time: the random pick is always from what is left (round 7 has one card left)', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const t = setup(3, { seed, rng: mulberry32(seed) });
      for (let round = 1; round <= 14; round++) {
        const before = Object.fromEntries(t.ids.map((id) => [id, P(v(t, id), id)]));
        t.clock.advance(CHOOSE);
        assert.equal(v(t).phase, 'reveal');
        for (const id of t.ids) {
          const play = P(v(t), id).play;
          assert.ok(before[id].tokens[play.token] > 0, `round ${round}: ${play.token} was left`);
          assert.ok(before[id].cards.includes(play.card), `round ${round}: ${play.card} was left`);
        }
        while (v(t).phase !== 'choose' && v(t).phase !== 'over') t.clock.advance(Math.max(1, v(t).deadline - t.clock.now()));
      }
      assert.equal(v(t).phase, 'over');
    }
  });

  test('those who locked in keep their play when the clock runs out; only the rest are chosen for', () => {
    const t = setup(3, { priority: 0 });
    ok(t.m.act('s0', { type: 'play', token: 'green', card: 4 }));
    t.clock.advance(CHOOSE);
    assert.deepEqual(P(v(t), 's0').play, { token: 'green', card: 4 });
    const fate = logs(t).filter((l) => /a random token and weight are played/.test(l));
    assert.deepEqual(fate, ['P1 is out of time: a random token and weight are played.', 'P2 is out of time: a random token and weight are played.']);
  });

  test('locking in twice replaces the play; the last lock-in starts the reveal at once', () => {
    const t = setup(2, { priority: 0 });
    ok(t.m.act('s0', { type: 'play', token: 'red', card: 1 }));
    ok(t.m.act('s0', { type: 'play', token: 'blue', card: '2' }));
    assert.deepEqual(P(v(t, 's0'), 's0').play, { token: 'blue', card: 2 });
    ok(t.m.act('s1', { type: 'play', token: 'rainbow', card: 0 }));
    const s = v(t, 's0');
    assert.equal(s.phase, 'reveal');
    assert.equal(s.hud.deadline, t.clock.now() + REVEAL);
    assert.deepEqual(P(v(t, 's0'), 's0').tokens, { red: 2, blue: 1, green: 2, rainbow: 1 });
    assert.deepEqual(P(v(t, 's0'), 's0').cards, [0, 1, 3, 4, 5, 6]);
  });

  test('an away or gone player still gets the full choosing time (this game keeps its own rule)', () => {
    const t = setup(3, { priority: 0 });
    t.m.presence('s1', 'gone');
    t.m.presence('s2', 'away');
    ok(t.m.act('s0', { type: 'play', token: 'red', card: 3 }));
    t.clock.advance(CHOOSE - 1);
    assert.equal(v(t).phase, 'choose');
    assert.deepEqual(v(t).hud.waiting, ['s1', 's2']);
    t.clock.advance(1);
    assert.equal(v(t).phase, 'reveal');
  });

  test('an away player still gets their full turn before the drop is made for them', () => {
    const t = setup(2, { priority: 0 });
    lockAll(t, { s0: ['red', 6], s1: ['blue', 1] });
    t.m.presence('s0', 'away');
    toTurns(t);
    assert.equal(v(t).current, 's0');
    t.clock.advance(TURN - 1);
    assert.equal(v(t).current, 's0');
    t.clock.advance(1);
    assert.equal(v(t).current, 's1');
  });
});

describe('hurry, counted at each press', () => {
  function toStudy(n) {
    const t = setup(n, { priority: 0 });
    lockAll(t, Object.fromEntries(t.ids.map((id, i) => [id, ['red', i]])));
    t.clock.advance(REVEAL);
    assert.equal(v(t).phase, 'study');
    return t;
  }

  test('the last holdout dropping out does not start turns by itself; the clock still runs', () => {
    const t = toStudy(3);
    const start = t.clock.now();
    ok(t.m.act('s0', { type: 'hurry' }));
    ok(t.m.act('s1', { type: 'hurry' }));
    const d = v(t).deadline;
    assert.equal(d, start + 30_000, '2 of 3: a third of 90 s');
    t.m.presence('s2', 'gone');
    assert.equal(v(t).phase, 'study');
    assert.deepEqual(v(t).hurryCount, { hurried: 2, of: 2 });
    t.clock.advance(d - t.clock.now());
    assert.equal(v(t).phase, 'resolve');
  });

  test('a player who comes back counts again at the next press', () => {
    const t = toStudy(4);
    t.m.presence('s3', 'away');
    ok(t.m.act('s0', { type: 'hurry' }));
    assert.match(logs(t).at(-1), /\(1\/3\)\.$/);
    t.m.presence('s3', 'here');
    ok(t.m.act('s1', { type: 'hurry' }));
    assert.match(logs(t).at(-1), /\(2\/4\)\.$/);
    ok(t.m.act('s2', { type: 'hurry' }));
    assert.equal(v(t).phase, 'study', 's3 is back and has not hurried');
    ok(t.m.act('s3', { type: 'hurry' }));
    assert.equal(v(t).phase, 'resolve');
  });

  test('hud: study waits on nobody and is nobody’s turn; Hurry is optional', () => {
    const t = toStudy(3);
    for (const id of [null, ...t.ids]) {
      const hud = v(t, id).hud;
      assert.equal(hud.phase, 'study');
      assert.equal(hud.label, 'Study time');
      assert.equal(hud.actor, null);
      assert.equal(hud.waiting, null);
      assert.equal(hud.yourTurn, false);
      assert.equal(hud.round, 'Round 1 of 14');
    }
  });
});

describe('the priority marker', () => {
  test('a docking mid-round moves ◆ only at the end of the round; the order already set stands', () => {
    const t = setup(3, { priority: 0 });
    playRound(t, { s0: ['red', 6], s1: ['red', 6], s2: ['blue', 0] });
    // s2 breaks red early in the round; the ties later in the round still count from s0.
    lockAll(t, { s0: ['green', 3], s1: ['green', 3], s2: ['rainbow', 1] });
    toTurns(t);
    assert.deepEqual([v(t).current, ...v(t).queue], ['s2', 's0', 's1']);
    ok(t.m.act('s2', { type: 'place', v: 'red' }));
    assert.equal(P(v(t), 's2').score, -2);
    assert.equal(v(t).priority, 's0', 'not yet');
    assert.equal(v(t).current, 's0');
    ok(t.m.act('s0', { type: 'place', v: 'green' }));
    ok(t.m.act('s1', { type: 'place', v: 'green' }));
    assert.equal(v(t).priority, 's2');
  });

  test('two dockings in one round: the later one takes ◆', () => {
    const t = setup(3, { priority: 0 });
    playRound(t, { s0: ['red', 6], s1: ['red', 5], s2: ['blue', 6] });
    playRound(t, { s0: ['blue', 5], s1: ['green', 0], s2: ['green', 1] });
    // red 11 (2 weights), blue 11 (2 weights)
    lockAll(t, { s0: ['red', 2], s1: ['blue', 2], s2: ['green', 0] });
    toTurns(t);
    assert.deepEqual([v(t).current, ...v(t).queue], ['s0', 's1', 's2']);
    ok(t.m.act('s0', { type: 'place' }));
    ok(t.m.act('s1', { type: 'place' }));
    ok(t.m.act('s2', { type: 'place' }));
    assert.equal(P(v(t), 's0').score, -2);
    assert.equal(P(v(t), 's1').score, -2);
    assert.equal(v(t).priority, 's1');
  });

  test('the marker stays with a holder who is docked again, with no log line', () => {
    const t = setup(2, { priority: 0 });
    playRound(t, { s0: ['red', 6], s1: ['red', 6] });
    const before = logs(t).length;
    playRound(t, { s0: ['red', 1], s1: ['blue', 0] });
    assert.equal(P(v(t), 's0').score, -2);
    assert.equal(v(t).priority, 's0');
    assert.ok(!logs(t).slice(before).some((l) => /Priority marker/.test(l)));
  });
});

describe('the end', () => {
  test('crushed counts for every table size, and 0 is always safe', () => {
    for (let n = 2; n <= 12; n++) {
      const k = Math.max(1, Math.floor(n / 3));
      const everyone = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, score: -2 - i, lastHit: i + 1 }));
      assert.equal(standingsOf(everyone).losers.length, k, `${n} players`);
      const zeros = Array.from({ length: n }, (_, i) => ({ id: `p${i}`, score: 0, lastHit: 0 }));
      assert.deepEqual(standingsOf(zeros).losers, [], `${n} players all at 0`);
      // Only one player docked: only they can be crushed, whatever k is.
      const one = zeros.map((p, i) => (i === 1 ? { ...p, score: -2, lastHit: 1 } : p));
      assert.deepEqual(standingsOf(one).losers, ['p1']);
    }
  });

  test('a tie on score goes against whoever was docked more recently', () => {
    const r = standingsOf([
      { id: 'a', score: -4, lastHit: 3 },
      { id: 'b', score: -4, lastHit: 7 },
      { id: 'c', score: -1 - 1, lastHit: 1 },
    ]);
    assert.deepEqual(r.losers, ['b']);
    assert.deepEqual(r.standings, ['c', 'a', 'b']);
  });

  test('results: shared places only for players never docked; columns Score and Outcome', () => {
    const t = setup(4, { priority: 0, timers: { FINAL_MS: 10 } });
    playRound(t, { s0: ['red', 6], s1: ['red', 6], s2: ['blue', 0], s3: ['green', 0] });
    playRound(t, { s0: ['blue', 0], s1: ['green', 0], s2: ['red', 1], s3: ['blue', 1] });
    // s2 at -2; everyone else 0. Finish on timers.
    for (const id of t.ids) t.m.presence(id, 'away');
    while (!t.m.over) t.clock.advance(Math.max(1, v(t).deadline - t.clock.now()));
    const res = t.m.results();
    assert.deepEqual(res.columns.map((c) => c.label), ['Score', 'Outcome']);
    const scores = Object.fromEntries(v(t).players.map((p) => [p.id, p.score]));
    for (const row of res.rows) assert.equal(row.score, scores[row.id]);
    // Places are 1-based, never decrease, and are shared exactly when score and docking tie.
    let prev = null;
    res.rows.forEach((row, i) => {
      if (prev && prev.score === 0 && row.score === 0) assert.equal(row.place, prev.place, 'players at 0 share a place');
      assert.ok(row.place >= 1 && row.place <= i + 1);
      if (prev) assert.ok(row.place >= prev.place);
      if (prev && row.score < 0) assert.equal(row.place, i + 1, 'a docked player never shares a place');
      prev = row;
    });
    const crushed = res.rows.filter((r) => r.outcome === 'Crushed').map((r) => r.id);
    assert.deepEqual(crushed, v(t).losers);
  });
});

describe('timers and housekeeping', () => {
  test('every deadline is absolute server time and matches the timer that is set', () => {
    const t = setup(2, { priority: 0 });
    assert.equal(v(t).hud.deadline, t.clock.now() + CHOOSE);
    t.clock.advance(1234);
    assert.equal(v(t).hud.deadline, t.clock.now() - 1234 + CHOOSE, 'it does not move as time passes');
    lockAll(t, { s0: ['red', 1], s1: ['blue', 2] });
    assert.equal(v(t).hud.deadline, t.clock.now() + REVEAL);
    t.clock.advance(REVEAL);
    assert.equal(v(t).hud.deadline, t.clock.now() + STUDY);
    t.clock.advance(STUDY);
    assert.equal(v(t).hud.deadline, t.clock.now() + TURN);
    assert.equal(t.clock.pending, 1, 'one timer at a time');
  });

  test('dispose clears every timer in every phase', () => {
    for (const stop of ['choose', 'reveal', 'study', 'resolve', 'over']) {
      const t = setup(2, { priority: 0 });
      while (v(t).phase !== stop) {
        const s = v(t);
        if (s.phase === 'choose') lockAll(t, { s0: [Object.entries(P(v(t, 's0'), 's0').tokens).find(([, c]) => c > 0)[0], P(v(t, 's0'), 's0').cards[0]], s1: [Object.entries(P(v(t, 's1'), 's1').tokens).find(([, c]) => c > 0)[0], P(v(t, 's1'), 's1').cards[0]] });
        else t.clock.advance(Math.max(1, s.deadline - t.clock.now()));
      }
      assert.ok(t.clock.pending > 0, stop);
      t.m.dispose();
      assert.equal(t.clock.pending, 0, `${stop}: dispose left a timer`);
    }
  });

  test('timers report every change they make', () => {
    const t = setup(2, { priority: 0 });
    let c = t.changes();
    t.clock.advance(CHOOSE);
    assert.ok(t.changes() > c, 'choose ran out');
    c = t.changes();
    t.clock.advance(REVEAL);
    assert.ok(t.changes() > c, 'reveal to study');
    c = t.changes();
    t.clock.advance(STUDY);
    assert.ok(t.changes() > c, 'study to turns');
    c = t.changes();
    t.clock.advance(v(t).deadline - t.clock.now());
    assert.ok(t.changes() > c, 'a turn ran out');
  });

  test('presence never acts by itself: no immediate defaults, no change to the clock', () => {
    const t = setup(3, { priority: 0 });
    const d = v(t).deadline;
    for (const st of ['gone', 'away', 'here', 'away']) for (const id of t.ids) t.m.presence(id, st);
    assert.equal(v(t).phase, 'choose');
    assert.equal(v(t).deadline, d);
    assert.equal(t.clock.pending, 1);
    assert.deepEqual(
      v(t).players.map((p) => p.connected),
      [false, false, false],
    );
  });
});

describe('rules text agrees with the engine', () => {
  const text = JSON.stringify(rules);
  test('every timer default and number in the rulebook is the engine’s', () => {
    for (const s of ['2:30', '0:10', '1:30', '0:30', '0:05', '15 seconds', '14 rounds', 'After round 7', '13 or more']) {
      assert.ok(text.includes(s), s);
    }
  });
  test('phaseToTab covers lobby and every phase the engine emits, and only real tabs', () => {
    const tabs = new Set(rules.tabs.map((x) => x.id));
    for (const ph of ['lobby', 'choose', 'reveal', 'study', 'resolve', 'over']) assert.ok(tabs.has(rules.phaseToTab[ph]), ph);
  });
});
