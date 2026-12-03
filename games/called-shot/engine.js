// Called Shot engine (games/README.md has the interface).
//
// A 40-card deck (1 to 10, four of each). Everyone starts with 60 chips and plays to reach the
// target T (100 with 2–5 players, floor(60N / (N - 1)) + 23 with 6 or more), set from the player
// count at the start. Each hand:
//   1. ante 1 each, fresh shuffled deck      6. betting round 2
//   2. 2 hole cards each                     7. the fourth and last board card
//   3. 2 board cards                         8. betting round 3
//   4. betting round 1                       9. calls: one call (type + name number) or pass each
//   5. a third board card                   10. showdown and payout, 11. safety check
// Betting: check / bet / match / raise / fold ("match" is what poker calls a call; "call" here
// is the hand-naming move). Min bet 1, min raise = the previous bet or raise this round, and
// nobody commits more in a hand (ante included) than the smallest stack at the start of it.
// A hand that matches any call is "called": it ranks below every uncalled hand, no fallback.
// After payout, anyone at T or more is safe: T leaves play, and they give away the rest.
//
// Assumptions (also in rules.js, where players can read them):
// - Raising to exactly the cap is always allowed, even when it is less than a full raise.
// - A betting round where everyone still in has already put in the cap is skipped.
// - Rounds 2 and 3 and the calls start with the starting player, or the next player still in.
// - A skipped betting round still turns its board card, so a showdown always has all 4.
// - Folding is allowed even when checking is.
// - Hole cards are shown at a showdown for the players in it; folded hands are never shown.
// - Equal stacks reaching T together: the first clockwise from the starting player goes first.
// - Default surplus split: equal shares, the leftovers to the lowest stack (ties: first
//   clockwise from the safe player). When the equal share is 0, players at 0 first get 1 each.
// - With only one other player left, the surplus goes to them at once.
// - Players who go bust on the same hand share a place.

import { shuffle, randInt } from '../../lib/random.js';
import { bestHand, compareHands, isCallable, hits, handLabel, VALUES, COPIES } from './public/hands.js';

export const START_CHIPS = 60;
export const ACTION_MS = 30_000; // a betting decision
export const CALL_MS = 30_000; // a call or pass
export const SPLIT_MS = 20_000; // a safe player's surplus split
export const SHOWDOWN_MS = 7_000; // the showdown stays up this long before the next hand
export const FOLDED_MS = 4_000; // a hand won because everyone else folded
/** Board cards face up in betting rounds 1, 2 and 3: 2, then 1 more, then the last. */
export const SHOWN = [2, 3, 4];
const ROUNDS = SHOWN.length;

/** The target for a table of `n` players at the start: 100 for 2–5, then 95, 93 and 91 for 6, 7 and 8. */
export const targetFor = (n) => (n <= 5 ? 100 : Math.floor((60 * n) / (n - 1)) + 23);

const OK = Object.freeze({ ok: true });
const no = (error) => ({ ok: false, error });
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/**
 * @param {object} o
 * @param {{id: string, name: string}[]} o.seats
 * @param {object} o.clock
 * @param {() => number} o.rng
 * @param {() => void} o.onChange
 * @param {(hand: number, ids: string[]) => ({ starter?, hole?, board? } | null)} [o.rig] tests only:
 *   fix the starting player of hand 1 and some cards ({ hole: { id: [a, b] }, board: [a, b, c, d] }).
 * @param {Record<string, number>} [o.chips] tests only: starting stacks.
 * @param {number} [o.target] tests only: the target, in place of targetFor(player count).
 */
export function createMatch({ seats, clock, rng, onChange = () => {}, rig = null, chips = null, target = null }) {
  const order = seats.map((s) => s.id); // clockwise
  const names = new Map(seats.map((s) => [s.id, s.name]));
  const T = target ?? targetFor(order.length);
  const P = new Map(
    order.map((id) => [
      id,
      { id, chips: chips?.[id] ?? START_CHIPS, status: 'active', away: false, safeNo: 0, safeHand: 0, safeChips: 0, bustHand: 0 },
    ]),
  );
  let safeCount = 0;
  let handNo = 0;
  let starter = null;
  let hand = null;
  let phase = 'betting-1'; // betting-1 | betting-2 | betting-3 | calls | safety | showdown | over
  let split = null; // { id, surplus, recipients, event } while a safe player gives away surplus
  let last = null; // the previous hand, summed up
  let over = false;
  let deadline = null;
  let timer = null;
  let armed = null; // { actor, fn } for the decision the timer is running down

  const name = (id) => names.get(id) || 'Player';
  const isActive = (id) => P.get(id)?.status === 'active';
  /** Seat ids clockwise, starting with `id`. */
  const from = (id) => {
    const i = order.indexOf(id);
    return [...order.slice(i), ...order.slice(0, i)];
  };
  /** Seat ids clockwise, starting with the one after `id` (and `id` last). */
  const after = (id) => {
    const i = order.indexOf(id);
    return [...order.slice(i + 1), ...order.slice(0, i + 1)];
  };
  const inHand = (id) => !!hand && hand.dealt.has(id) && !hand.folded.has(id);
  const live = () => from(hand.starter).filter(inHand);
  const pot = () => [...hand.commit.values()].reduce((a, b) => a + b, 0);
  const betting = () => phase.startsWith('betting-');

  // ---- timers -------------------------------------------------------------------------------

  /** Run `fn` after `ms` (at once if `actor` is away), then broadcast. */
  function arm(ms, actor, fn) {
    clock.clearTimeout(timer);
    const instant = !!actor && P.get(actor).away;
    armed = { actor, fn };
    deadline = clock.now() + (instant ? 0 : ms);
    timer = clock.setTimeout(
      () => {
        timer = null;
        armed = null;
        // A timer runs outside any request: an error here must never take the server down.
        try {
          fn();
        } catch (err) {
          console.error(err);
        }
        onChange();
      },
      instant ? 0 : ms,
    );
  }
  function disarm() {
    clock.clearTimeout(timer);
    timer = null;
    armed = null;
    deadline = null;
  }

  /** Who owes the current decision, if anyone. */
  function owedBy() {
    if (over || !hand) return null;
    if (betting()) return hand.toAct;
    if (phase === 'calls') return hand.callTurn;
    if (phase === 'safety') return split?.id ?? null;
    return null;
  }

  // ---- a hand ---------------------------------------------------------------------------------

  function startHand() {
    if (hand) last = summary();
    handNo++;
    const ids = order.filter(isActive);
    const fix = rig?.(handNo, ids) || {};
    if (handNo === 1) starter = fix.starter && ids.includes(fix.starter) ? fix.starter : ids[randInt(rng, ids.length)];
    else starter = after(starter).find(isActive);

    const deck = [];
    for (const v of VALUES) for (let k = 0; k < COPIES; k++) deck.push(v);
    shuffle(deck, rng);
    const take = (v) => {
      const i = deck.indexOf(v);
      if (i < 0) throw new Error(`rig: no ${v} left in the deck`);
      return deck.splice(i, 1)[0];
    };
    const fixedHole = new Map();
    for (const id of ids) if (fix.hole?.[id]) fixedHole.set(id, fix.hole[id].map(take));
    const fixedBoard = fix.board ? fix.board.map(take) : [];

    const dealt = from(starter).filter(isActive);
    const hole = new Map();
    for (const id of dealt) hole.set(id, fixedHole.get(id) || [deck.shift(), deck.shift()]);
    const board = [...fixedBoard];
    while (board.length < 4) board.push(deck.shift());

    hand = {
      no: handNo,
      starter,
      cap: Math.min(...dealt.map((id) => P.get(id).chips)),
      dealt: new Set(dealt),
      hole,
      board,
      shown: 2,
      folded: new Set(),
      commit: new Map(),
      round: 1,
      base: 0, // what every player still in had put in when this betting round began
      high: 0, // the most anyone has put in this hand
      lastRaise: 0, // size of the last bet or raise this round
      acted: new Set(),
      said: new Map(), // id -> { type, amount } this betting round
      toAct: null,
      calls: [], // { by, type, number } or { by, pass: true }, in the order made
      callOrder: [],
      callTurn: null,
      result: null,
      events: [], // safety check: { type: 'safe' | 'bust', ... }
    };
    // 1. Ante.
    for (const id of dealt) {
      P.get(id).chips -= 1;
      hand.commit.set(id, 1);
    }
    openRound(1);
  }

  function openRound(r) {
    hand.round = r;
    hand.shown = SHOWN[r - 1];
    phase = `betting-${r}`;
    hand.base = hand.commit.get(live()[0]);
    hand.high = hand.base;
    hand.lastRaise = 0;
    hand.acted = new Set();
    hand.said = new Map();
    hand.toAct = null;
    // Everyone still in has put in the cap: nobody can bet, so there is nothing to decide.
    if (hand.base >= hand.cap) return closeRound();
    hand.toAct = live()[0];
    armTurn();
  }

  function armTurn() {
    const id = hand.toAct;
    arm(ACTION_MS, id, () => (hand.commit.get(id) === hand.high ? bet(id, 'check') : bet(id, 'fold')));
  }

  function put(id, level) {
    P.get(id).chips -= level - hand.commit.get(id);
    hand.commit.set(id, level);
  }

  /** A betting action, already validated. */
  function bet(id, type, amount = 0) {
    const { base } = hand;
    if (type === 'check') {
      hand.acted.add(id);
      hand.said.set(id, { type });
    } else if (type === 'bet') {
      put(id, base + amount);
      hand.high = base + amount;
      hand.lastRaise = amount;
      hand.acted = new Set([id]);
      hand.said.set(id, { type, amount });
    } else if (type === 'match') {
      put(id, hand.high);
      hand.acted.add(id);
      hand.said.set(id, { type, amount: hand.high - base });
    } else if (type === 'raise') {
      const level = base + amount;
      hand.lastRaise = Math.max(hand.lastRaise, level - hand.high);
      hand.high = level;
      put(id, level);
      hand.acted = new Set([id]);
      hand.said.set(id, { type, amount });
    } else if (type === 'fold') {
      hand.folded.add(id);
      hand.said.set(id, { type });
    }
    afterBet();
  }

  function afterBet() {
    const still = live();
    if (still.length === 1) return foldWin(still[0]);
    const done = (id) => hand.acted.has(id) && hand.commit.get(id) === hand.high;
    if (still.every(done)) return closeRound();
    hand.toAct = after(hand.toAct).find((id) => inHand(id) && !done(id));
    armTurn();
  }

  function closeRound() {
    hand.toAct = null;
    if (hand.round < ROUNDS) openRound(hand.round + 1);
    else openCalls();
  }

  /** What the player to act may do (round amounts: "bet 3", "raise to 8"). */
  function options(id) {
    const c = hand.commit.get(id);
    const { base, high, cap } = hand;
    const opened = high > base;
    const room = cap - base; // the most anyone can have in this round
    return {
      check: c === high,
      match: c < high ? high - c : 0,
      bet: !opened && room >= 1 ? { min: 1, max: room } : null,
      raise: opened && high < cap ? { min: Math.min(cap, high + hand.lastRaise) - base, max: room } : null,
      fold: true,
      toMatch: high - base,
      cap,
      capped: high >= cap,
    };
  }

  // ---- calls ----------------------------------------------------------------------------------

  function openCalls() {
    phase = 'calls';
    hand.toAct = null;
    hand.callOrder = live();
    hand.callTurn = hand.callOrder[0];
    armCall();
  }

  function armCall() {
    const id = hand.callTurn;
    arm(CALL_MS, id, () => callOrPass(id, null));
  }

  function callOrPass(id, call) {
    hand.calls.push(call ? { by: id, type: call.type, number: call.number } : { by: id, pass: true });
    const i = hand.callOrder.indexOf(id) + 1;
    if (i < hand.callOrder.length) {
      hand.callTurn = hand.callOrder[i];
      armCall();
    } else {
      hand.callTurn = null;
      showdown();
    }
  }

  // ---- showdown and payout --------------------------------------------------------------------

  /** Higher first: type, name number, higher hole card, hole card total. */
  const rankRows = (a, b) => compareHands(b.hand, a.hand) || b.high - a.high || b.sum - a.sum;

  function showdown() {
    const total = pot();
    const rows = live().map((id) => {
      const hole = hand.hole.get(id);
      const h = bestHand([...hole, ...hand.board]);
      const calledBy = hand.calls.filter((c) => hits(c, h)).map((c) => c.by);
      return { id, hole: [...hole], hand: h, calledBy, high: Math.max(...hole), sum: hole[0] + hole[1] };
    });
    const open = rows.filter((r) => !r.calledBy.length).sort(rankRows);
    let winners;
    let how;
    if (!open.length) {
      winners = rows.map((r) => r.id);
      how = 'all-called';
    } else {
      winners = open.filter((r) => rankRows(r, open[0]) === 0).map((r) => r.id);
      if (winners.length > 1) how = 'tie';
      else if (open.length === 1) how = rows.length > 1 ? 'only-uncalled' : 'best';
      else {
        const [a, b] = open;
        how = compareHands(a.hand, b.hand) ? 'hand' : a.high !== b.high ? 'hole' : 'sum';
      }
    }
    const won = payout(winners, total);
    hand.result = {
      kind: 'showdown',
      pot: total,
      winners,
      won,
      how,
      players: rows.map((r) => ({ id: r.id, hole: r.hole, hand: r.hand, calledBy: r.calledBy })),
    };
    safety();
  }

  function foldWin(id) {
    hand.toAct = null;
    const total = pot();
    const won = payout([id], total);
    hand.result = { kind: 'fold', pot: total, winners: [id], won, how: 'fold', players: [] };
    safety();
  }

  /** Split `total` evenly; odd chips one at a time from the starting player, clockwise. */
  function payout(winners, total) {
    const each = Math.floor(total / winners.length);
    let odd = total - each * winners.length;
    const won = Object.fromEntries(winners.map((id) => [id, each]));
    for (const id of from(hand.starter)) {
      if (!odd) break;
      if (id in won) {
        won[id]++;
        odd--;
      }
    }
    for (const [id, n] of Object.entries(won)) P.get(id).chips += n;
    return won;
  }

  // ---- safety check -----------------------------------------------------------------------------

  function safety() {
    hand.toAct = null;
    for (;;) {
      const reached = order.filter((id) => isActive(id) && P.get(id).chips >= T);
      if (!reached.length) break;
      const seat = from(hand.starter);
      reached.sort((a, b) => P.get(b).chips - P.get(a).chips || seat.indexOf(a) - seat.indexOf(b));
      const id = reached[0];
      const p = P.get(id);
      p.status = 'safe';
      p.safeNo = ++safeCount;
      p.safeHand = handNo;
      p.safeChips = p.chips;
      const surplus = p.chips - T;
      p.chips = 0; // T leaves play; the surplus is theirs to give away
      const recipients = after(id).filter(isActive);
      const event = { type: 'safe', id, chips: p.safeChips, surplus, gifts: null };
      hand.events.push(event);
      if (surplus > 0 && recipients.length > 1) {
        split = { id, surplus, recipients, event };
        phase = 'safety';
        arm(SPLIT_MS, id, () => give(defaultSplit()));
        return;
      }
      if (surplus > 0 && recipients.length === 1) give1({ [recipients[0]]: surplus }, event);
    }
    for (const id of order) {
      const p = P.get(id);
      if (p.status === 'active' && p.chips === 0) {
        p.status = 'bust';
        p.bustHand = handNo;
        hand.events.push({ type: 'bust', id });
      }
    }
    phase = 'showdown';
    const done = order.filter(isActive).length <= 1;
    const quiet = hand.result.kind === 'fold' && !hand.events.length;
    arm(quiet ? FOLDED_MS : SHOWDOWN_MS, null, () => (done ? finish() : startHand()));
  }

  function give1(gifts, event) {
    for (const [id, n] of Object.entries(gifts)) P.get(id).chips += n;
    event.gifts = gifts;
  }

  function give(gifts) {
    const { event } = split;
    split = null;
    give1(gifts, event);
    safety();
  }

  /** Equal shares; leftovers to the lowest stack (if the share is 0: first 1 each to players at 0). */
  function defaultSplit() {
    const { surplus, recipients } = split;
    const each = Math.floor(surplus / recipients.length);
    let left = surplus - each * recipients.length;
    const g = Object.fromEntries(recipients.map((id) => [id, each]));
    const stack = (id) => P.get(id).chips + g[id];
    for (const id of recipients) {
      if (!left) break;
      if (stack(id) === 0) {
        g[id]++;
        left--;
      }
    }
    if (left) g[recipients.reduce((a, b) => (stack(b) < stack(a) ? b : a))] += left;
    return g;
  }

  /** null if `gifts` is a valid split of the pending surplus, else why not. */
  function checkSplit(gifts) {
    if (!isObj(gifts)) return 'Choose how many chips each player gets.';
    const { surplus, recipients } = split;
    const out = Object.fromEntries(recipients.map((id) => [id, 0]));
    for (const [id, n] of Object.entries(gifts)) {
      // Own keys only: "toString" or "__proto__" must not pass for a player.
      if (!Object.hasOwn(out, id)) return 'You can only give chips to players still at the table.';
      if (!Number.isInteger(n) || n < 0) return 'Give whole numbers of chips.';
      out[id] = n;
    }
    const sum = Object.values(out).reduce((a, b) => a + b, 0);
    if (sum !== surplus) return `Give away exactly ${surplus} chip${surplus === 1 ? '' : 's'}.`;
    const zeros = recipients.filter((id) => P.get(id).chips === 0);
    const need = Math.min(surplus, zeros.length);
    if (zeros.filter((id) => out[id] >= 1).length < need) {
      return surplus >= zeros.length ? 'Every player at 0 chips must get at least 1.' : 'Give 1 chip each to players at 0.';
    }
    return { gifts: out };
  }

  function finish() {
    over = true;
    phase = 'over';
    disarm();
  }

  /** The hand just played, for the "last hand" line. */
  function summary() {
    return hand.result ? { no: hand.no, ...hand.result, board: [...hand.board.slice(0, hand.shown)], events: hand.events } : null;
  }

  // ---- views ------------------------------------------------------------------------------------

  function hudLabel() {
    if (over) return 'Main Match over';
    if (betting()) return `Betting round ${hand.round}`;
    if (phase === 'calls') return 'Calls';
    if (phase === 'safety') return `${name(split.id)} is safe`;
    return hand.result?.kind === 'fold' ? 'Everyone else folded' : 'Showdown';
  }

  function view(seatId) {
    const me = seatId && P.has(seatId) ? seatId : null;
    const showdownIds = new Set(hand.result?.kind === 'showdown' ? hand.result.players.map((r) => r.id) : []);
    const board = hand.board.slice(0, hand.shown);
    const players = order.map((id) => {
      const p = P.get(id);
      const dealt = hand.dealt.has(id);
      return {
        id,
        name: name(id),
        chips: p.chips,
        status: p.status, // active | safe | bust
        safeNo: p.safeNo || null,
        safeHand: p.safeHand || null,
        safeChips: p.safeChips || null,
        bustHand: p.bustHand || null,
        dealt,
        folded: dealt && hand.folded.has(id),
        inHand: inHand(id),
        commit: dealt ? hand.commit.get(id) : 0,
        bet: dealt && betting() ? hand.commit.get(id) - hand.base : 0,
        said: betting() ? hand.said.get(id) || null : null,
        starter: id === hand.starter,
        away: p.away,
      };
    });

    let you = null;
    if (me) {
      const hole = hand.dealt.has(me) ? [...hand.hole.get(me)] : null;
      const best = hole ? bestHand([...hole, ...board]) : null;
      you = {
        id: me,
        status: P.get(me).status,
        hole,
        hand: best,
        final: hand.shown === 4,
        calledBy: best && hand.shown === 4 ? hand.calls.filter((c) => hits(c, best)).map((c) => c.by) : [],
        options: betting() && hand.toAct === me ? options(me) : null,
        canCall: phase === 'calls' && hand.callTurn === me,
      };
    }

    const owe = owedBy();
    return {
      target: T,
      startChips: START_CHIPS,
      handNo,
      phase: over ? 'over' : phase,
      hand: {
        no: hand.no,
        starter: hand.starter,
        cap: hand.cap,
        pot: hand.result ? hand.result.pot : pot(),
        board,
        round: hand.round,
        toAct: hand.toAct,
        toMatch: betting() ? hand.high - hand.base : 0,
        calls: hand.calls.map((c) => ({ ...c })),
        callOrder: phase === 'calls' || hand.calls.length ? [...hand.callOrder] : [],
        callTurn: hand.callTurn,
        result: hand.result && {
          ...hand.result,
          players: hand.result.players.map((r) => ({ ...r, hole: showdownIds.has(r.id) ? [...r.hole] : null })),
        },
        events: hand.events.map((e) => ({ ...e })),
      },
      players,
      you,
      split: split && {
        id: split.id,
        surplus: split.surplus,
        recipients: split.recipients.map((id) => ({ id, chips: P.get(id).chips })),
        suggestion: defaultSplit(),
        deadline,
      },
      last,
      hud: {
        phase: over ? 'over' : phase,
        label: hudLabel(),
        round: `Hand ${handNo}`,
        deadline: over ? null : deadline,
        actor: owe,
        waiting: null,
        yourTurn: !!me && owe === me,
      },
    };
  }

  // ---- actions ----------------------------------------------------------------------------------

  function act(seatId, action) {
    if (over) return no('The Main Match is over.');
    if (!P.has(seatId)) return no("You're watching this Main Match.");
    if (!isObj(action) || typeof action.type !== 'string') return no('Unknown action.');
    switch (action.type) {
      case 'check':
      case 'bet':
      case 'match':
      case 'raise':
      case 'fold':
        return betAct(seatId, action);
      case 'call':
      case 'pass':
        return callAct(seatId, action);
      case 'split':
        return splitAct(seatId, action);
      default:
        return no('Unknown action.');
    }
  }

  function betAct(id, { type, amount }) {
    if (!betting()) return no('There is no betting right now.');
    if (!hand.dealt.has(id)) return no("You're not in this hand.");
    if (hand.folded.has(id)) return no('You have folded this hand.');
    if (hand.toAct !== id) return no("It's not your turn.");
    const o = options(id);
    if (type === 'check' && !o.check) return no('There is a bet to match.');
    if (type === 'match' && !o.match) return no('There is no bet to match.');
    if (type === 'bet' || type === 'raise') {
      const range = o[type];
      if (!range) {
        if (type === 'bet' && o.toMatch > 0) return no('There is already a bet: raise instead.');
        if (type === 'raise' && o.toMatch === 0) return no('There is no bet to raise: bet instead.');
        return no(`Bets are capped at ${o.cap} this hand.`);
      }
      if (!Number.isInteger(amount)) return no('Choose a whole number of chips.');
      if (amount < range.min) return no(type === 'bet' ? `Bet at least ${range.min}.` : `Raise to at least ${range.min}.`);
      if (amount > range.max) return no(`Bets are capped at ${o.cap} this hand.`);
    }
    bet(id, type, amount);
    return OK;
  }

  function callAct(id, action) {
    if (phase !== 'calls') return no('Calls are not open right now.');
    if (!hand.callOrder.includes(id)) return no("You're not in this hand.");
    if (hand.callTurn !== id) return no(hand.calls.some((c) => c.by === id) ? 'You have already had your call.' : "It's not your turn.");
    if (action.type === 'pass') {
      callOrPass(id, null);
      return OK;
    }
    const { hand: type, number } = action;
    if (!isCallable(type, number)) return no('No 6 cards make that hand, so it cannot be called.');
    if (hand.calls.some((c) => !c.pass && c.type === type && c.number === number)) {
      return no(`${handLabel({ type, number })} has already been called.`);
    }
    callOrPass(id, { type, number });
    return OK;
  }

  function splitAct(id, action) {
    if (phase !== 'safety' || !split) return no('There is no surplus to give away.');
    if (split.id !== id) return no(`${name(split.id)} gives this surplus away.`);
    const res = checkSplit(action.gifts);
    if (typeof res === 'string') return no(res);
    give(res.gifts);
    return OK;
  }

  // ---- results ------------------------------------------------------------------------------------

  function results() {
    const rows = [];
    const safe = order.filter((id) => P.get(id).status === 'safe').sort((a, b) => P.get(a).safeNo - P.get(b).safeNo);
    for (const id of safe) {
      const p = P.get(id);
      rows.push({ id, place: rows.length + 1, finish: 'Safe', hand: p.safeHand, chips: p.safeChips });
    }
    const still = order.filter(isActive).sort((a, b) => P.get(b).chips - P.get(a).chips);
    const placeStill = rows.length + 1;
    for (const id of still) {
      rows.push({ id, place: placeStill, finish: 'Last in', hand: '', chips: P.get(id).chips });
    }
    const bust = order.filter((id) => P.get(id).status === 'bust').sort((a, b) => P.get(b).bustHand - P.get(a).bustHand);
    bust.forEach((id, i) => {
      const prev = rows[rows.length - 1];
      const same = i > 0 && P.get(bust[i - 1]).bustHand === P.get(id).bustHand;
      rows.push({ id, place: same ? prev.place : rows.length + 1, finish: 'Bust', hand: P.get(id).bustHand, chips: 0 });
    });
    return {
      columns: [
        { key: 'finish', label: 'Finish', align: 'left' },
        { key: 'hand', label: 'Hand' },
        { key: 'chips', label: 'Chips' },
      ],
      rows,
    };
  }

  startHand();

  return {
    get over() {
      return over;
    },
    view,
    act(seatId, action) {
      try {
        return act(seatId, action);
      } catch (err) {
        console.error(err);
        return no('Something went wrong. Try again.');
      }
    },
    presence(seatId, state) {
      const p = P.get(seatId);
      if (!p) return;
      const was = p.away;
      p.away = state === 'away';
      // Away: whatever they owe now resolves at once with its timeout default.
      if (p.away && !was && armed && armed.actor === seatId) arm(0, seatId, armed.fn);
    },
    results,
    dispose() {
      disarm();
    },
  };
}
