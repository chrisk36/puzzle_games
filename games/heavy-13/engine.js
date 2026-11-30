// Overload engine (folder heavy-13): the room system's interface (games/README.md) around the
// game's rules, which are the same as before the move: constants, round flow, turn order, Hurry,
// the timeout defaults, the priority marker, scoring, who is crushed, the hidden hands and the log
// lines.
//
// What changed in the move: the transport (this API instead of the old event stream), the
// waiting room (the room system's), time and randomness (the clock and rng handed in), and
// connections (presence 'here' = connected; 'gone' or 'away' = not connected). Overload keeps its
// own disconnect behaviour: timers run their full length and Hurry counts only connected players.

import { randInt } from '../../lib/random.js';

const COLORS = ['red', 'blue', 'green'];
const TOKENS = ['red', 'blue', 'green', 'rainbow'];
const TOTAL_ROUNDS = 14;
const REDEAL_AFTER = 7;
const LIMIT = 13;
/** How long the final board stays up before the room shows the results table. */
export const FINAL_MS = 6000;

/** Timers (ms). Override with environment variables to tweak without editing code. */
export function timersFromEnv(env = process.env) {
  const s = (key, def) => 1000 * Number(env[key] || def);
  return {
    CHOOSE_MS: s('CHOOSE_SECONDS', 150), // think + lock in token and card
    REVEAL_MS: s('REVEAL_SECONDS', 10), // everything flips at once; time to read it
    STUDY_MS: s('STUDY_SECONDS', 90), // everything face-up before turns start
    HURRY_FLOOR_MS: s('HURRY_FLOOR_SECONDS', 15), // time left for holdouts after a Hurry press
    TURN_MS: s('TURN_SECONDS', 30), // a turn when you can still pass
    NO_PASS_TURN_MS: s('NO_PASS_TURN_SECONDS', 5), // a turn when your pass is used up
  };
}

/**
 * The end of the Main Match: { losers, standings } from players' { id, score, lastHit }.
 * standings: best first. losers: the bottom third (at least 1), never anyone at 0.
 */
export function standingsOf(players) {
  const n = players.length;
  const k = Math.max(1, Math.floor(n / 3));
  // Worst first: lowest score; on a tie, whoever was docked most recently is worse.
  const worst = [...players].sort((a, b) => a.score - b.score || b.lastHit - a.lastHit);
  // The bottom third loses, but nobody who finished at 0 (never docked) can be crushed.
  const losers = worst.slice(0, k).filter((p) => p.score < 0).map((p) => p.id);
  const standings = worst.reverse().map((p) => p.id);
  return { losers, standings };
}

class Refusal extends Error {}
const fail = (msg) => {
  throw new Refusal(msg);
};

/**
 * createMatch({ seats, settings, clock, rng, onChange }, { env, timers })
 * The second argument is for tests and tools: `env` replaces process.env for timersFromEnv, and
 * `timers` overrides single values (including FINAL_MS).
 */
export function createMatch({ seats, clock, rng, onChange = () => {} }, { env = process.env, timers = {} } = {}) {
  const { CHOOSE_MS, REVEAL_MS, STUDY_MS, HURRY_FLOOR_MS, TURN_MS, NO_PASS_TURN_MS, FINAL_MS: HOLD_MS } = {
    ...timersFromEnv(env),
    FINAL_MS,
    ...timers,
  };
  const rand = (n) => randInt(rng, n);

  function newPlayer({ id, name }) {
    return { id, name, score: 0, lastHit: 0, tokens: {}, cards: [], passes: 0, play: null, placed: false, passed: false, connected: true };
  }
  function deal(p) {
    p.tokens = { red: 2, blue: 2, green: 2, rainbow: 1 };
    p.cards = [0, 1, 2, 3, 4, 5, 6];
    p.passes = 1; // one pass per 7 rounds, refilled with the hand
  }
  function log(g, t, k = '') {
    g.log.push({ t, k });
    if (g.log.length > 200) g.log.shift();
  }
  const byId = (g, id) => g.players.find((p) => p.id === id);

  const g = {
    phase: 'choose',
    players: seats.map(newPlayer),
    round: 0,
    priority: 0,
    scales: { red: [], blue: [], green: [] },
    queue: [],
    passStack: [],
    current: null,
    log: [],
    losers: [],
    standings: [],
    hitSeq: 0,
    hurry: [],
    done: [],
    timer: null,
    deadline: null,
    studyStart: null,
    lastBreak: null, // for the play screen: the most recent break, { seq, scale, by, n, round }
  };
  let over = false;
  let finalTimer = null;

  function setTimer(g, ms, fn) {
    clock.clearTimeout(g.timer);
    g.deadline = clock.now() + ms;
    g.timer = clock.setTimeout(() => {
      g.timer = null;
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
      onChange();
    }, ms);
  }
  function clearTimer(g) {
    clock.clearTimeout(g.timer);
    g.timer = null;
    g.deadline = null;
  }

  // ---------- game flow ----------
  function startGame(g) {
    // Every seat plays, in seat order. (Seats that are not connected right now simply aren't.)
    for (const p of g.players) {
      p.score = 0;
      p.lastHit = 0;
      p.play = null;
      p.placed = p.passed = false;
      deal(p);
    }
    g.scales = { red: [], blue: [], green: [] };
    g.round = 1;
    g.priority = rand(g.players.length);
    g.losers = [];
    g.standings = [];
    g.hitSeq = 0;
    g.log = [];
    log(g, `The game begins. ${g.players[g.priority].name} holds the Priority marker.`, 'round');
    beginChoose(g);
  }

  function beginChoose(g) {
    for (const p of g.players) {
      p.play = null;
      p.placed = p.passed = false;
    }
    g.phase = 'choose';
    g.current = null;
    g.hurry = [];
    log(g, `Round ${g.round}`, 'round');
    // Out of time: anyone who has not locked in gets a random token and card.
    setTimer(g, CHOOSE_MS, () => {
      for (const p of g.players)
        if (!p.play) {
          const toks = Object.keys(p.tokens).filter((k) => p.tokens[k] > 0);
          p.play = { token: toks[rand(toks.length)], card: p.cards[rand(p.cards.length)] };
          log(g, `${p.name} ran out of time — fate chooses for them`);
        }
      reveal(g);
    });
  }

  function reveal(g) {
    const n = g.players.length;
    for (const p of g.players) {
      p.tokens[p.play.token]--;
      p.cards = p.cards.filter((c) => c !== p.play.card);
      p.placed = p.passed = false;
    }
    // Rainbow first, then heavier weights, then clockwise from the Priority marker.
    const order = g.players
      .map((p, i) => ({ p, d: (i - g.priority + n) % n }))
      .sort((a, b) => (b.p.play.token === 'rainbow') - (a.p.play.token === 'rainbow') || b.p.play.card - a.p.play.card || a.d - b.d)
      .map((x) => x.p.id);
    g.queue = order;
    g.passStack = [];
    g.done = [];
    // Stage 1: every token and weight flips face-up at once (10s to read). Stage 2: study time,
    // which players can hurry. Stage 3: turns begin.
    g.phase = 'reveal';
    g.current = null;
    setTimer(g, REVEAL_MS, () => {
      g.phase = 'study';
      g.hurry = [];
      g.studyStart = clock.now();
      setTimer(g, STUDY_MS, () => startTurns(g));
    });
  }

  function startTurns(g) {
    g.phase = 'resolve';
    advance(g);
  }

  // Hurry vote during the study phase. The study time shrinks in proportion to the share of
  // players hurrying (half the table hurrying = half the study time), but anyone who has not
  // hurried always keeps at least HURRY_FLOOR_MS after the latest press. Everyone hurrying
  // starts turns right away.
  function hurry(g, p) {
    if (g.hurry.includes(p.id)) fail('You already hurried.');
    g.hurry.push(p.id);
    const live = g.players.filter((x) => x.connected);
    const h = live.filter((x) => g.hurry.includes(x.id)).length;
    if (h >= live.length) {
      log(g, 'Everyone hurried. Turns begin.');
      return startTurns(g);
    }
    log(g, `${p.name} hurries (${h}/${live.length})`);
    const now = clock.now();
    const target = Math.max(g.studyStart + STUDY_MS * (1 - h / live.length), now + HURRY_FLOOR_MS);
    if (target < g.deadline) setTimer(g, target - now, () => startTurns(g));
  }

  function advance(g) {
    // Normal queue first; then passers, most recent passer first.
    g.current = g.queue.length ? g.queue.shift() : g.passStack.length ? g.passStack.pop() : null;
    if (!g.current) return endRound(g);
    const p = byId(g, g.current);
    // Out of time: the weight is dropped for them (a rainbow goes wherever hurts least).
    // Only 5 seconds when the pass is already spent, since dropping is the only option.
    setTimer(g, p.passes > 0 ? TURN_MS : NO_PASS_TURN_MS, () => {
      log(g, `${p.name} ran out of time`);
      const cost = (c) => {
        const pile = g.scales[c];
        return pile.reduce((s, x) => s + x.v, 0) + p.play.card >= LIMIT ? pile.length : 0;
      };
      place(g, p, [...COLORS].sort((a, b) => cost(a) - cost(b))[0]);
    });
  }

  function place(g, p, scale) {
    if (p.play.token !== 'rainbow') scale = p.play.token;
    if (!COLORS.includes(scale)) fail('Pick a scale.');
    const w = { v: p.play.card, by: p.id };
    const pile = g.scales[scale];
    pile.push(w);
    const total = pile.reduce((s, x) => s + x.v, 0);
    let msg = `${p.name} drops ${w.v} on ${scale.toUpperCase()} → ${total}`;
    if (total >= LIMIT) {
      const n = pile.length - 1;
      g.scales[scale] = [w];
      p.score -= n;
      p.lastHit = ++g.hitSeq;
      msg += `. THE SCALE BREAKS — ${n} weight${n === 1 ? '' : 's'} cleared, ${p.name} takes -${n}`;
      g.lastBreak = { seq: g.hitSeq, scale, by: p.id, n, round: g.round };
    }
    p.placed = true;
    g.done.push(p.id);
    log(g, msg, total >= LIMIT ? 'break' : '');
    advance(g);
  }

  function pass(g, p) {
    if (p.passed) fail('You already passed this round.');
    if (p.passes < 1) fail(g.round <= REDEAL_AFTER ? `No pass left until round ${REDEAL_AFTER + 1}.` : 'No pass left.');
    p.passes--;
    p.passed = true;
    g.passStack.push(p.id);
    log(g, `${p.name} passes`);
    advance(g);
  }

  function endRound(g) {
    if (g.round >= TOTAL_ROUNDS) return finish(g);
    if (g.round === REDEAL_AFTER) {
      g.players.forEach(deal);
      log(g, 'Halfway. Everyone receives 7 fresh tokens, 7 fresh cards and a fresh pass.', 'round');
    }
    // Priority goes to whoever was docked points most recently (stays put until someone is).
    const hit = g.players.reduce((a, p, i) => (p.lastHit > (a < 0 ? 0 : g.players[a].lastHit) ? i : a), -1);
    if (hit >= 0 && hit !== g.priority) {
      g.priority = hit;
      log(g, `${g.players[hit].name} was docked most recently and takes the Priority marker.`);
    }
    g.round++;
    beginChoose(g);
  }

  function finish(g) {
    const { losers, standings } = standingsOf(g.players);
    g.losers = losers;
    g.standings = standings;
    g.phase = 'over';
    g.current = null;
    clearTimer(g);
    log(g, 'The game is over.', 'round');
    // The final board stays up for a moment; then the room shows the results table.
    g.deadline = clock.now() + HOLD_MS;
    finalTimer = clock.setTimeout(() => {
      finalTimer = null;
      g.deadline = null;
      over = true;
      onChange();
    }, HOLD_MS);
  }

  function act(g, p, a) {
    switch (a.type) {
      case 'play': {
        if (g.phase !== 'choose') fail('Not the choosing phase.');
        const card = typeof a.card === 'number' || (typeof a.card === 'string' && a.card.trim() !== '') ? Number(a.card) : NaN;
        if (!TOKENS.includes(a.token) || !(p.tokens[a.token] > 0)) fail('You do not have that token.');
        if (!p.cards.includes(card)) fail('You do not have that card.');
        p.play = { token: a.token, card };
        if (g.players.every((x) => x.play)) reveal(g);
        return;
      }
      case 'unplay':
        if (g.phase !== 'choose') fail('Too late to change.');
        p.play = null;
        return;
      case 'place':
        if (g.phase !== 'resolve' || g.current !== p.id) fail('Not your turn.');
        return place(g, p, a.v);
      case 'hurry':
        if (g.phase !== 'study') fail('Nothing to hurry.');
        return hurry(g, p);
      case 'pass':
        if (g.phase !== 'resolve' || g.current !== p.id) fail('Not your turn.');
        return pass(g, p);
      default:
        fail('Unknown action.');
    }
  }

  // ---------- views ----------
  function hudFor(g, me) {
    const name = (id) => byId(g, id)?.name || 'Someone';
    const labels = { choose: 'Choosing', reveal: 'Revealing', study: 'Study time', over: 'Main Match over' };
    return {
      phase: g.phase,
      label: g.phase === 'resolve' ? `${name(g.current)}'s turn` : labels[g.phase],
      round: `Round ${g.round} of ${TOTAL_ROUNDS}`,
      deadline: g.deadline || null,
      actor: g.phase === 'resolve' ? g.current : null,
      waiting: g.phase === 'choose' ? g.players.filter((p) => !p.play).map((p) => p.id) : null,
      yourTurn: !!me && ((g.phase === 'choose' && !me.play) || (g.phase === 'resolve' && g.current === me.id)),
    };
  }

  function view(g, pid) {
    const cardsUp = ['reveal', 'study', 'resolve'].includes(g.phase);
    const me = byId(g, pid) || null;
    const live = g.players.filter((x) => x.connected);
    return {
      phase: g.phase,
      round: g.round,
      totalRounds: TOTAL_ROUNDS,
      redealAfter: REDEAL_AFTER,
      limit: LIMIT,
      you: me ? me.id : null,
      priority: g.players[g.priority] ? g.players[g.priority].id : null,
      scales: Object.fromEntries(COLORS.map((c) => [c, g.scales[c].map((w) => ({ v: w.v, by: w.by }))])),
      current: g.current,
      queue: cardsUp ? [...g.queue] : [],
      passStack: [...g.passStack],
      done: cardsUp ? [...g.done] : [],
      hurry: [...g.hurry],
      // Hurry counts only connected players: { hurried, of } as the engine counts them.
      hurryCount: { hurried: live.filter((x) => g.hurry.includes(x.id)).length, of: live.length },
      deadline: g.deadline || null,
      losers: [...g.losers],
      standings: [...g.standings],
      lastBreak: g.lastBreak && { ...g.lastBreak },
      log: g.log.slice(-60).map((l) => ({ ...l })),
      players: g.players.map((p) => ({
        id: p.id,
        name: p.name,
        score: p.score,
        connected: p.connected,
        // Hands are private: only you see what you have left.
        tokens: p.id === pid ? { ...p.tokens } : null,
        cards: p.id === pid ? [...p.cards] : null,
        locked: !!p.play,
        placed: p.placed,
        passed: p.passed,
        passes: p.passes,
        play: !p.play ? null : cardsUp || p.id === pid ? { ...p.play } : null,
      })),
      hud: hudFor(g, me),
    };
  }

  function results(g) {
    // The standings once the Main Match is over (best first); before that, the same order now.
    const ids = g.standings.length
      ? g.standings
      : [...g.players].sort((a, b) => b.score - a.score || a.lastHit - b.lastHit).map((p) => p.id);
    const rows = ids.map((id) => {
      const p = byId(g, id);
      return { id, score: p.score, outcome: g.losers.includes(id) ? 'Crushed' : 'Safe', hit: p.lastHit };
    });
    // Ties on score and on most recent docking (only players never docked, all at 0) share a place.
    rows.forEach((r, i) => {
      const prev = rows[i - 1];
      r.place = prev && prev.score === r.score && prev.hit === r.hit ? prev.place : i + 1;
    });
    return {
      columns: [
        { key: 'score', label: 'Score' },
        { key: 'outcome', label: 'Outcome' },
      ],
      rows: rows.map(({ id, place, score, outcome }) => ({ id, place, score, outcome })),
    };
  }

  startGame(g);

  return {
    get over() {
      return over;
    },
    view(seatId) {
      return view(g, seatId);
    },
    act(seatId, action) {
      if (over || g.phase === 'over') return { ok: false, error: 'The Main Match is over.' };
      const p = byId(g, seatId);
      if (!p) return { ok: false, error: "You're watching this Main Match." };
      if (!action || typeof action !== 'object' || typeof action.type !== 'string') return { ok: false, error: 'Unknown action.' };
      try {
        act(g, p, action);
        return { ok: true };
      } catch (e) {
        if (e instanceof Refusal) return { ok: false, error: e.message };
        console.error(e);
        return { ok: false, error: 'Something went wrong.' };
      }
    },
    presence(seatId, state) {
      const p = byId(g, seatId);
      if (p) p.connected = state === 'here';
    },
    results() {
      return results(g);
    },
    dispose() {
      clock.clearTimeout(g.timer);
      clock.clearTimeout(finalTimer);
      g.timer = finalTimer = null;
    },
  };
}
