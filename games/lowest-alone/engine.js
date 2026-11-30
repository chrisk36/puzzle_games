// Lowest Alone engine (3–8 players, 18 rounds in three cycles of 6).
//
// A round: everyone secretly places two cards from their hand (1–8) in a LEFT and a RIGHT slot
// (30 s); all slots turn face up together; everyone secretly picks LEFT or RIGHT (20 s); all
// choices turn up together. Numbers played by two or more players cancel; the lowest number left
// wins its value in points plus a victory token. Cleanup: the played card is discarded for the
// cycle, the holding-box card returns to hand, the unplayed card goes into the holding box. After
// rounds 6 and 12 everyone gets a fresh hand and an empty box. The result stays up for RESULT_MS.
//
// Hidden until their reveal: each player's hand (only ever sent to its owner), their two placed
// cards (until everyone's are revealed) and their LEFT/RIGHT choice (until all are revealed).
// Public at all times: points, tokens, discards and holding-box cards.

import { shuffle, randInt } from '../../lib/random.js';

export const ROUNDS = 18;
export const CYCLE = 6;
export const SELECT_MS = 30_000;
export const CHOOSE_MS = 20_000;
export const RESULT_MS = 8_000;
const FULL_HAND = [1, 2, 3, 4, 5, 6, 7, 8];
const SIDES = ['left', 'right'];

const asc = (a, b) => a - b;
const err = (error) => ({ ok: false, error });

/**
 * Resolve one round. `plays`: [{ id, card }]. Numbers played by 2+ players cancel; the lowest
 * number left wins. Returns { winner, number, cancelled, tally } (tally: every played number,
 * lowest first, with who played it).
 */
export function resolvePlays(plays) {
  const by = new Map();
  for (const p of plays) {
    if (!by.has(p.card)) by.set(p.card, []);
    by.get(p.card).push(p.id);
  }
  const tally = [...by.keys()].sort(asc).map((number) => ({ number, ids: by.get(number), cancelled: by.get(number).length >= 2 }));
  const cancelled = tally.filter((t) => t.cancelled).map((t) => t.number);
  const win = tally.find((t) => !t.cancelled) || null;
  return { winner: win ? win.ids[0] : null, number: win ? win.number : null, cancelled, tally };
}

/**
 * Final ranking. `list`: [{ id, points, tokens, lastWin }] (lastWin: the last round they won, or
 * null). Final score = points + tokens; ties go to more tokens, then the most recent round win;
 * still tied (only possible when nobody involved ever won) = a shared place.
 */
export function rankRows(list) {
  const rows = list.map((p) => ({ ...p, total: p.points + p.tokens }));
  const cmp = (a, b) => b.total - a.total || b.tokens - a.tokens || (b.lastWin ?? 0) - (a.lastWin ?? 0);
  rows.sort(cmp);
  rows.forEach((r, i) => (r.place = i > 0 && cmp(rows[i - 1], r) === 0 ? rows[i - 1].place : i + 1));
  return rows;
}

export function createMatch({ seats, clock, rng, onChange }) {
  const order = seats.map((s, seat) => ({
    id: s.id,
    name: s.name,
    seat,
    points: 0,
    tokens: 0,
    lastWin: null,
    hand: new Set(),
    box: null,
    discards: [],
    sel: null, // { left, right } once locked in this round
    selBy: null, // 'player' | 'forced' | 'timeout' | 'away'
    choice: null, // 'left' | 'right' once chosen this round
    choiceBy: null,
    played: null,
    presence: 'here',
  }));
  const byId = new Map(order.map((p) => [p.id, p]));

  let round = 0;
  let phase = 'select'; // 'select' | 'choose' | 'result' | 'over'
  let deadline = null;
  let timer = null;
  let awayTimer = null;
  let over = false;
  let result = null; // the round just resolved (shown during 'result')
  const history = []; // every resolved round: { round, winner, number, cancelled }

  const cycleOf = (r) => Math.ceil(r / CYCLE);
  const owes = (p) => (phase === 'select' ? !p.sel : phase === 'choose' ? !p.choice : false);
  const waiting = () => order.filter(owes);

  function setTimer(ms, fn) {
    clock.clearTimeout(timer);
    deadline = clock.now() + ms;
    timer = clock.setTimeout(() => {
      timer = null;
      fn();
      onChange();
    }, ms);
  }

  // ---- defaults ------------------------------------------------------------------------------

  function randomSel(p, how) {
    const [a, b] = shuffle([...p.hand].sort(asc), rng);
    p.sel = { left: a, right: b };
    p.selBy = how;
  }
  function randomChoice(p, how) {
    p.choice = SIDES[randInt(rng, 2)];
    p.choiceBy = how;
  }

  /** Players who are away owe nothing: their decisions resolve at once (on the next tick). */
  function scheduleAway() {
    if (awayTimer !== null || over) return;
    if (!order.some((p) => p.presence === 'away' && owes(p))) return;
    awayTimer = clock.setTimeout(() => {
      awayTimer = null;
      if (settleAway()) onChange();
    }, 0);
  }
  function settleAway() {
    let changed = false;
    for (const p of order) {
      if (p.presence !== 'away' || !owes(p)) continue;
      if (phase === 'select') randomSel(p, 'away');
      else randomChoice(p, 'away');
      changed = true;
    }
    if (changed) advanceIfDone();
    return changed;
  }

  // ---- the round -----------------------------------------------------------------------------

  function startRound() {
    round++;
    if ((round - 1) % CYCLE === 0) {
      for (const p of order) {
        p.hand = new Set(FULL_HAND);
        p.box = null;
        p.discards = [];
      }
    }
    for (const p of order) {
      p.sel = null;
      p.selBy = null;
      p.choice = null;
      p.choiceBy = null;
      p.played = null;
      // Last round of a cycle: exactly 2 cards left, so both are forced (lower one LEFT).
      if (p.hand.size === 2) {
        const [a, b] = [...p.hand].sort(asc);
        p.sel = { left: a, right: b };
        p.selBy = 'forced';
      }
    }
    result = null;
    phase = 'select';
    setTimer(SELECT_MS, selectTimeout);
    advanceIfDone();
    scheduleAway();
  }

  function selectTimeout() {
    for (const p of order) if (!p.sel) randomSel(p, 'timeout');
    startChoose();
  }

  function startChoose() {
    phase = 'choose';
    setTimer(CHOOSE_MS, chooseTimeout);
    scheduleAway();
  }

  function chooseTimeout() {
    for (const p of order) if (!p.choice) randomChoice(p, 'timeout');
    resolveRound();
  }

  /** Everyone has acted: move on without waiting for the timer. */
  function advanceIfDone() {
    if (waiting().length) return;
    if (phase === 'select') startChoose();
    else if (phase === 'choose') resolveRound();
  }

  function resolveRound() {
    for (const p of order) p.played = p.sel[p.choice];
    const r = resolvePlays(order.map((p) => ({ id: p.id, card: p.played })));
    if (r.winner) {
      const w = byId.get(r.winner);
      w.points += r.number;
      w.tokens += 1;
      w.lastWin = round;
    }
    // Cleanup: played card discarded, boxed card back to hand, unplayed card into the box.
    for (const p of order) {
      const other = p.sel[p.choice === 'left' ? 'right' : 'left'];
      p.hand.delete(p.played);
      p.hand.delete(other);
      p.discards.push(p.played);
      if (p.box !== null) p.hand.add(p.box);
      p.box = other;
    }
    result = { round, winner: r.winner, number: r.number, cancelled: r.cancelled, tally: r.tally };
    history.push({ round, winner: r.winner, number: r.number, cancelled: r.cancelled });
    phase = 'result';
    setTimer(RESULT_MS, afterResult);
  }

  function afterResult() {
    if (round >= ROUNDS) {
      over = true;
      phase = 'over';
      deadline = null;
      clock.clearTimeout(timer);
      clock.clearTimeout(awayTimer);
      timer = awayTimer = null;
      return;
    }
    startRound();
  }

  startRound();

  // ---- the interface -------------------------------------------------------------------------

  function hudFor(me) {
    const owed = waiting();
    const labels = {
      select: 'Select two cards',
      choose: 'Choose a card',
      result: `Round ${round} result`,
      over: 'Main Match over',
    };
    return {
      phase,
      label: labels[phase],
      round: `Round ${round} of ${ROUNDS} · Cycle ${cycleOf(round)}`,
      deadline: over ? null : deadline,
      actor: null,
      waiting: phase === 'select' || phase === 'choose' ? owed.map((p) => p.id) : null,
      yourTurn: !!me && owes(me),
    };
  }

  return {
    get over() {
      return over;
    },

    view(seatId) {
      const me = byId.get(seatId) || null;
      const cardsShown = phase !== 'select';
      const choicesShown = phase === 'result' || phase === 'over';
      const auto = (how) => how === 'timeout' || how === 'away';
      return {
        round,
        rounds: ROUNDS,
        cycle: cycleOf(round),
        cycleRound: ((round - 1) % CYCLE) + 1,
        cycleLength: CYCLE,
        phase,
        deadline: over ? null : deadline,
        players: order.map((p) => ({
          id: p.id,
          name: p.name,
          points: p.points,
          tokens: p.tokens,
          total: p.points + p.tokens,
          lastWin: p.lastWin,
          box: p.box,
          discards: [...p.discards].sort(asc),
          done: phase === 'select' ? !!p.sel : phase === 'choose' ? !!p.choice : null,
          cards: cardsShown && p.sel ? { ...p.sel } : null,
          choice: choicesShown ? p.choice : null,
          played: choicesShown ? p.played : null,
          random: { cards: cardsShown && auto(p.selBy), choice: choicesShown && auto(p.choiceBy) },
        })),
        you: me
          ? {
              id: me.id,
              hand: [...me.hand].sort(asc),
              sel: me.sel ? { ...me.sel } : null,
              forced: me.selBy === 'forced',
              choice: me.choice,
            }
          : null,
        result: choicesShown && result ? { ...result, tally: result.tally.map((t) => ({ ...t, ids: [...t.ids] })) } : null,
        history: history.map((x) => ({ ...x, cancelled: [...x.cancelled] })),
        hud: hudFor(me),
      };
    },

    act(seatId, action) {
      const p = byId.get(seatId);
      if (!p) return err("You're watching this Main Match.");
      if (over) return err('The Main Match is over.');
      if (!action || typeof action !== 'object') return err('Unknown action.');
      if (action.type === 'select') {
        if (phase !== 'select') return err('It is not time to place cards.');
        if (p.sel) return err('Your cards are already locked in.');
        const { left, right } = action;
        if (!Number.isInteger(left) || !Number.isInteger(right)) return err('Pick two cards.');
        if (left === right) return err('Pick two different cards.');
        for (const n of [left, right]) {
          if (p.box === n) return err(`Your ${n} is in your holding box this round.`);
          if (p.discards.includes(n)) return err(`Your ${n} is already discarded this cycle.`);
          if (!p.hand.has(n)) return err('Pick two cards from your hand.');
        }
        p.sel = { left, right };
        p.selBy = 'player';
        advanceIfDone();
        return { ok: true };
      }
      if (action.type === 'choose') {
        if (phase !== 'choose') return err('It is not time to choose.');
        if (p.choice) return err('You have already chosen.');
        if (!SIDES.includes(action.side)) return err('Choose left or right.');
        p.choice = action.side;
        p.choiceBy = 'player';
        advanceIfDone();
        return { ok: true };
      }
      return err('Unknown action.');
    },

    presence(seatId, state) {
      const p = byId.get(seatId);
      if (!p || !['here', 'gone', 'away'].includes(state)) return;
      p.presence = state;
      if (state === 'away') scheduleAway();
    },

    results() {
      const rows = rankRows(order.map((p) => ({ id: p.id, points: p.points, tokens: p.tokens, lastWin: p.lastWin }))).map((r) => ({
        id: r.id,
        place: r.place,
        total: r.total,
        points: r.points,
        tokens: r.tokens,
        lastWin: r.lastWin ? `Round ${r.lastWin}` : '–',
      }));
      return {
        columns: [
          { key: 'total', label: 'Final score' },
          { key: 'points', label: 'Points' },
          { key: 'tokens', label: 'Tokens' },
          { key: 'lastWin', label: 'Last win' },
        ],
        rows,
      };
    },

    dispose() {
      clock.clearTimeout(timer);
      clock.clearTimeout(awayTimer);
      timer = awayTimer = null;
    },
  };
}
