// Twenty or One engine: the whole game on the server. Every shuffle, every timer and every hidden
// card lives here; view(seat) hands each player only what they may see.
//
// A hand: ante, one hidden card each, two face-up cards each (√ and × bring an extra card; a ×
// makes its owner discard + or −, which pauses the deal for them), betting round 1, a fourth
// face-up card, betting round 2, then everyone builds an equation at once and the pot is paid
// out at the showdown. The equation maths is public/equation.js, shared with the play screen.

import { shuffle, randInt } from '../../lib/random.js';
import {
  makeDeck,
  isNumber,
  isTimes,
  isRoot,
  cardRank,
  highestCard,
  lowestCard,
  checkEquation,
  defaultEquation,
  cleanEquation,
  distance,
  compareDist,
  formatValue,
  formatDist,
  equationsFor,
  DECLS,
  TARGET,
  BASE_OPS,
} from './public/equation.js';

export const START_CHIPS = 50;
export const ANTE = 1;
export const X_CHOICE_MS = 15_000; // discard + or − after drawing a ×
export const ACTION_MS = 30_000; // one betting action
export const EQUATION_MS = 90_000; // building equations, everyone at once
export const SHOWDOWN_MS = 10_000; // the reveal stays up this long before the next hand
export const FOLD_WIN_MS = 5_000; // "takes the pot" stays up this long
const LOG_MAX = 60;

/**
 * `test` is for the test suite only (the room system never passes it): `deck(hand)` returns the
 * cards to draw first that hand, in order; `chips` sets each seat's starting stack.
 */
export function createMatch({ seats, settings, clock, rng, onChange, test = null }) {
  const handLimit = Math.max(1, Math.min(50, Math.floor(Number(settings?.handLimit)) || 15));
  const order = seats.map((s) => s.id);
  const P = new Map(
    seats.map((s, i) => [s.id, { id: s.id, name: s.name, seat: i, chips: test?.chips?.[i] ?? START_CHIPS, out: false, outHand: null, away: false, won: 0 }]),
  );

  let handNo = 0;
  let firstSeat = null; // seat index of the current hand's first player
  let carry = 0; // pot carried into the next hand
  let H = null; // the hand in progress
  let phase = 'deal';
  let over = false;
  let deadline = null;
  let timer = null;
  let nudge = null; // resolves decisions owed by away players
  let log = [];
  let lastResult = null; // the previous hand's showdown or fold win, for "Last hand"

  const say = (e) => {
    log.push({ hand: handNo, ...e });
    if (log.length > LOG_MAX) log = log.slice(-LOG_MAX);
  };
  const alive = () => order.filter((id) => !P.get(id).out);
  const hp = (id) => (H ? H.hp.get(id) : null);
  /** Players still in the hand, in seat order. */
  const live = () => (H ? H.ids.filter((id) => !H.hp.get(id).folded) : []);
  /** Hand players clockwise starting at seat index `from` (inclusive). */
  const clockwise = (ids, from) => {
    const seatOf = (id) => P.get(id).seat;
    return [...ids].sort((a, b) => ((seatOf(a) - from + order.length) % order.length) - ((seatOf(b) - from + order.length) % order.length));
  };

  function setTimer(ms, fn) {
    clock.clearTimeout(timer);
    deadline = ms == null ? null : clock.now() + ms;
    timer = ms == null ? null : clock.setTimeout(() => {
      timer = null;
      fn();
      onChange();
    }, ms);
  }

  // ---- a hand ------------------------------------------------------------------------------------

  function startHand() {
    handNo++;
    const ids = alive();
    if (firstSeat == null) firstSeat = P.get(ids[randInt(rng, ids.length)]).seat;
    else {
      // One seat clockwise, skipping players who are out.
      for (let k = 1; k <= order.length; k++) {
        const s = (firstSeat + k) % order.length;
        if (!P.get(order[s]).out) {
          firstSeat = s;
          break;
        }
      }
    }
    const cap = Math.min(...ids.map((id) => P.get(id).chips));
    H = {
      n: handNo,
      ids: clockwise(ids, firstSeat),
      first: order[firstSeat],
      cap,
      carried: carry,
      pot: carry,
      deck: freshDeck(),
      hp: new Map(),
      queue: [],
      stage: 'open', // 'open' (hidden + two face-up) | 'fourth'
      xWait: null,
      round: 0,
      high: 0,
      lastRaise: 0,
      maxTo: 0,
      actor: null,
      result: null,
    };
    carry = 0;
    for (const id of H.ids) {
      const p = P.get(id);
      p.chips -= ANTE;
      H.pot += ANTE;
      H.hp.set(id, {
        hidden: null,
        numbers: [], // face-up number cards, in deal order
        specials: [], // × and √ cards kept, in deal order
        dropped: [], // × cards discarded for want of + or −
        ops: [...BASE_OPS], // operators held now
        opsOut: [], // + or − discarded for a ×
        folded: false,
        committed: ANTE,
        bet: 0,
        acted: false,
        last: null,
        eqIn: false,
        draft: null,
        locked: false,
        sub: null,
        eqFold: false,
      });
    }
    say({ k: 'hand', n: handNo, pot: H.pot, carried: H.carried, cap });
    for (const id of H.ids) H.queue.push({ k: 'hidden', id });
    for (let i = 0; i < 2; i++) for (const id of H.ids) H.queue.push({ k: 'up', id });
    phase = 'deal';
    runDeal();
  }

  /** A freshly shuffled deck; pop() draws the next card. */
  function freshDeck() {
    const top = test?.deck?.(handNo);
    if (!top) return shuffle(makeDeck(), rng);
    const rest = shuffle(makeDeck().filter((c) => !top.includes(c)), rng);
    return [...top, ...rest].reverse();
  }

  function draw() {
    return H.deck.pop();
  }

  /** Deal from the queue until it's empty or a player must choose a discard for a ×. */
  function runDeal() {
    while (H.queue.length) {
      const t = H.queue.shift();
      if (t.k === 'hidden') dealHidden(t.id);
      else if (dealUp(t.id)) return waitX();
    }
    if (H.stage === 'open') startBetting(1);
    else startBetting(2);
  }

  function dealHidden(id) {
    for (;;) {
      const card = draw();
      if (isNumber(card)) {
        hp(id).hidden = card;
        return;
      }
      // A special can't be the hidden card: shown to everyone, shuffled back, draw again.
      say({ k: 'redraw', id, card });
      H.deck.push(card);
      shuffle(H.deck, rng);
    }
  }

  /** Deal one face-up card. Returns true when the deal must wait for this player's × choice. */
  function dealUp(id) {
    const h = hp(id);
    const card = draw();
    if (isNumber(card)) {
      h.numbers.push(card);
      return false;
    }
    // Every special brings one more face-up card, dealt straight after.
    H.queue.unshift({ k: 'up', id });
    if (isRoot(card)) {
      h.specials.push(card);
      say({ k: 'root', id, card });
      return false;
    }
    const hasPlus = h.ops.includes('+');
    const hasMinus = h.ops.includes('-');
    if (hasPlus && hasMinus) {
      h.specials.push(card);
      H.xWait = { id, card };
      return true;
    }
    if (hasPlus || hasMinus) {
      // Only one of them left: that one goes, no choice to make.
      h.specials.push(card);
      discardFor(id, hasPlus ? '+' : '-', card, 'forced');
      return false;
    }
    h.dropped.push(card);
    say({ k: 'x-dropped', id, card });
    return false;
  }

  function discardFor(id, op, card, how) {
    const h = hp(id);
    h.ops.splice(h.ops.indexOf(op), 1);
    h.ops.push('x');
    h.opsOut.push(op);
    say({ k: 'x', id, card, op, how });
  }

  function waitX() {
    phase = 'deal';
    H.actor = null;
    setTimer(X_CHOICE_MS, () => chooseX(H.xWait.id, '+', 'timeout'));
    checkAway();
  }

  function chooseX(id, op, how) {
    const w = H.xWait;
    H.xWait = null;
    discardFor(id, op, w.card, how);
    setTimer(null);
    runDeal();
  }

  // ---- betting -----------------------------------------------------------------------------------

  function startBetting(round) {
    H.round = round;
    phase = `betting-${round}`;
    const ids = live();
    for (const id of ids) {
      const h = hp(id);
      h.bet = 0;
      h.acted = false;
      h.last = null;
    }
    H.high = 0;
    H.lastRaise = 0;
    H.maxTo = H.cap - hp(ids[0]).committed;
    if (H.maxTo <= 0) {
      // Everyone still in is at the cap: nothing left to bet.
      say({ k: 'capped', round });
      return endBetting();
    }
    const firstUp = clockwise(ids, firstSeat)[0];
    setTurn(firstUp);
  }

  function setTurn(id) {
    H.actor = id;
    setTimer(ACTION_MS, () => {
      const h = hp(H.actor);
      if (h.bet === H.high) doCheck(H.actor, true);
      else doFold(H.actor, true);
    });
    checkAway();
  }

  function legalFor(id) {
    const h = hp(id);
    if (!h || h.folded || !phase.startsWith('betting')) return null;
    const toCall = H.high - h.bet;
    const room = H.maxTo > H.high;
    return {
      check: toCall === 0,
      call: toCall > 0 ? toCall : 0,
      bet: H.high === 0 && room ? { min: 1, max: H.maxTo } : null,
      raise: H.high > 0 && room ? { min: Math.min(H.high + Math.max(H.lastRaise, 1), H.maxTo), max: H.maxTo } : null,
      fold: true,
    };
  }

  function put(id, to) {
    const h = hp(id);
    const add = to - h.bet;
    P.get(id).chips -= add;
    h.committed += add;
    h.bet = to;
    H.pot += add;
  }

  function doCheck(id, auto = false) {
    const h = hp(id);
    h.acted = true;
    h.last = { k: 'check' };
    say({ k: 'check', id, auto });
    afterAction(id);
  }
  function doCall(id) {
    const h = hp(id);
    const amount = H.high - h.bet;
    put(id, H.high);
    h.acted = true;
    h.last = { k: 'call', amount };
    say({ k: 'call', id, amount });
    afterAction(id);
  }
  function doBet(id, to) {
    const h = hp(id);
    const kind = H.high === 0 ? 'bet' : 'raise';
    H.lastRaise = Math.max(H.lastRaise, to - H.high);
    H.high = to;
    put(id, to);
    for (const other of live()) hp(other).acted = false;
    h.acted = true;
    h.last = { k: kind, to };
    say({ k: kind, id, to, cap: to === H.maxTo });
    afterAction(id);
  }
  function doFold(id, auto = false) {
    const h = hp(id);
    h.folded = true;
    h.last = { k: 'fold' };
    say({ k: 'fold', id, auto });
    afterAction(id);
  }

  function afterAction(id) {
    const ids = live();
    if (ids.length === 1) return foldWin(ids[0]);
    if (ids.every((x) => hp(x).acted && hp(x).bet === H.high)) return endBetting();
    // Next player clockwise who is still in.
    const next = clockwise(ids, (P.get(id).seat + 1) % order.length)[0];
    setTurn(next);
  }

  function endBetting() {
    H.actor = null;
    setTimer(null);
    if (H.round === 1) {
      H.stage = 'fourth';
      say({ k: 'fourth' });
      for (const id of clockwise(live(), firstSeat)) H.queue.push({ k: 'up', id });
      phase = 'deal';
      return runDeal();
    }
    startEquations();
  }

  function foldWin(id) {
    H.actor = null;
    const amount = H.pot;
    P.get(id).chips += amount;
    P.get(id).won++;
    H.pot = 0;
    H.result = { kind: 'fold', hand: handNo, winner: id, amount, pot: amount };
    say({ k: 'takes', id, amount });
    finishHand(FOLD_WIN_MS);
  }

  // ---- equations ---------------------------------------------------------------------------------

  const handOf = (id) => {
    const h = hp(id);
    return { numbers: [h.hidden, ...h.numbers], ops: [...h.ops], roots: h.specials.filter(isRoot).length };
  };

  function startEquations() {
    phase = 'equation';
    for (const id of live()) {
      const h = hp(id);
      h.eqIn = true;
      const eq = defaultEquation(handOf(id));
      h.draft = { decl: null, a: eq, b: cleanEquation(eq) };
    }
    say({ k: 'equations' });
    setTimer(EQUATION_MS, () => {
      for (const id of live()) if (!hp(id).locked) settleEquation(id, 'timeout');
      reveal();
    });
    checkAway();
  }

  /** The equations a draft would submit, or { error } (also for an unchosen declaration). */
  function judge(id, draft) {
    if (!draft || !DECLS.includes(draft.decl)) return { error: 'Choose High, Low or Swing.' };
    const hand = handOf(id);
    const eqs = [];
    for (const { side, eq } of equationsFor(draft.decl, draft.a, draft.b)) {
      const c = checkEquation(hand, eq);
      if (!c.ok) return { error: c.error };
      eqs.push({ side, eq: cleanEquation(eq), value: c.value, dist: distance(c.value, TARGET[side]) });
    }
    return { eqs };
  }

  function lockIn(id, draft, how) {
    const h = hp(id);
    const j = judge(id, draft);
    h.locked = true;
    h.sub = { decl: draft.decl, eqs: j.eqs };
    say({ k: 'locked', id, auto: how !== 'lock' });
  }

  /** Time ran out (or the player is away): lock in a valid declared draft, otherwise fold. */
  function settleEquation(id, how) {
    const h = hp(id);
    if (!judge(id, h.draft).error) return lockIn(id, h.draft, how);
    h.folded = true;
    h.eqFold = true;
    h.last = { k: 'fold' };
    say({ k: 'eq-fold', id });
  }

  function maybeReveal() {
    if (phase === 'equation' && live().every((id) => hp(id).locked)) reveal();
  }

  /** Best entry on one side: smallest distance; ties go to the highest card (High) or lowest (Low). */
  function best(entries, side) {
    let top = null;
    for (const e of entries) {
      if (!top) {
        top = e;
        continue;
      }
      const c = compareDist(e.by[side].dist, top.by[side].dist);
      if (c < 0) top = e;
      else if (c === 0) {
        const better = side === 'high' ? cardRank(e.high) > cardRank(top.high) : cardRank(e.low) < cardRank(top.low);
        if (better) top = e;
      }
    }
    return top;
  }

  function reveal() {
    setTimer(null);
    phase = 'showdown';
    const entries = H.ids
      .filter((id) => hp(id).eqIn)
      .map((id) => {
        const h = hp(id);
        const nums = [h.hidden, ...h.numbers];
        const e = { id, hidden: h.hidden, fold: h.eqFold, decl: h.sub?.decl ?? null, high: highestCard(nums), low: lowestCard(nums), by: {}, eqs: [] };
        for (const x of h.sub?.eqs ?? []) {
          e.by[x.side] = x;
          e.eqs.push({ side: x.side, eq: x.eq, value: formatValue(x.value), dist: formatDist(x.dist) });
        }
        return e;
      });
    const sub = entries.filter((e) => !e.fold);
    const highSide = sub.filter((e) => e.decl === 'high' || e.decl === 'swing');
    const lowSide = sub.filter((e) => e.decl === 'low' || e.decl === 'swing');
    const topHigh = best(highSide, 'high');
    const topLow = best(lowSide, 'low');
    const pot = H.pot;
    const pay = {};
    let outcome;
    let hi = null;
    let lo = null;
    let swing = null;
    if (topHigh && topHigh === topLow && topHigh.decl === 'swing') {
      swing = topHigh.id;
      pay[swing] = pot;
      outcome = 'swing';
    } else {
      // Swing players who didn't win both sides are out of it; each side goes to its best other player.
      hi = best(highSide.filter((e) => e.decl === 'high'), 'high')?.id ?? null;
      lo = best(lowSide.filter((e) => e.decl === 'low'), 'low')?.id ?? null;
      if (hi && lo) {
        pay[hi] = Math.ceil(pot / 2);
        pay[lo] = Math.floor(pot / 2);
        outcome = 'split';
      } else if (hi || lo) {
        pay[hi || lo] = pot;
        outcome = hi ? 'high' : 'low';
      } else outcome = 'carry';
    }
    for (const [id, amount] of Object.entries(pay)) {
      P.get(id).chips += amount;
      P.get(id).won++;
    }
    if (outcome === 'carry') carry = pot;
    H.pot = 0;
    H.result = {
      kind: 'showdown',
      hand: handNo,
      pot,
      outcome,
      high: hi,
      low: lo,
      swing,
      bestHigh: topHigh?.id ?? null,
      bestLow: topLow?.id ?? null,
      pay,
      entries: entries.map(({ id, hidden, fold, decl, eqs }) => ({ id, hidden, fold, decl, eqs, won: pay[id] || 0 })),
    };
    say({ k: 'showdown', outcome, pay, pot });
    finishHand(SHOWDOWN_MS);
  }

  /** Payouts are done: players at 0 are out; the result stays up for `ms`, then the next hand. */
  function finishHand(ms) {
    const outNow = H.ids.filter((id) => P.get(id).chips === 0);
    for (const id of outNow) {
      P.get(id).out = true;
      P.get(id).outHand = handNo;
      say({ k: 'out', id });
    }
    H.result.out = outNow;
    phase = H.result.kind === 'fold' ? 'won' : 'showdown';
    lastResult = H.result;
    setTimer(ms, nextHand);
  }

  function nextHand() {
    const left = alive();
    if (left.length <= 1 || handNo >= handLimit) {
      // One player left takes any carried-over pot; after the last hand it goes to nobody.
      if (left.length === 1 && carry) P.get(left[0]).chips += carry;
      carry = 0;
      return endMatch();
    }
    startHand();
  }

  function endMatch() {
    over = true;
    phase = 'over';
    if (H) H.actor = null;
    setTimer(null);
    clock.clearTimeout(nudge);
    nudge = null;
  }

  // ---- away players: every decision they owe is settled at once ---------------------------------

  function owedByAway() {
    if (over || !H) return false;
    const away = (id) => P.get(id).away;
    if (phase === 'deal' && H.xWait) return away(H.xWait.id);
    if (phase.startsWith('betting')) return !!H.actor && away(H.actor);
    if (phase === 'equation') return live().some((id) => away(id) && !hp(id).locked);
    return false;
  }

  function checkAway() {
    if (nudge || !owedByAway()) return;
    nudge = clock.setTimeout(() => {
      nudge = null;
      settleAway();
      onChange();
    }, 0);
  }

  function settleAway() {
    if (!owedByAway()) return;
    const away = (id) => P.get(id).away;
    if (phase === 'deal') chooseX(H.xWait.id, '+', 'away');
    else if (phase.startsWith('betting')) {
      const h = hp(H.actor);
      if (h.bet === H.high) doCheck(H.actor, true);
      else doFold(H.actor, true);
    } else if (phase === 'equation') {
      for (const id of live()) if (away(id) && !hp(id).locked) settleEquation(id, 'away');
      maybeReveal();
    }
    checkAway();
  }

  // ---- actions -------------------------------------------------------------------------------------

  const no = (error) => ({ ok: false, error });
  const whole = (n) => Number.isInteger(n);

  function act(id, a) {
    if (over) return no('The Main Match is over.');
    const p = P.get(id);
    if (!p) return no("You're watching this Main Match.");
    if (!a || typeof a !== 'object') return no('Unknown action.');
    if (p.out) return no("You're out of this Main Match.");
    const h = hp(id);
    switch (a.type) {
      case 'discard': {
        if (phase !== 'deal' || !H.xWait || H.xWait.id !== id) return no('There is nothing to discard right now.');
        if (a.op !== '+' && a.op !== '-') return no('Discard your + or your −.');
        chooseX(id, a.op, 'choice');
        return { ok: true };
      }
      case 'check':
      case 'call':
      case 'bet':
      case 'raise':
      case 'fold': {
        if (!phase.startsWith('betting')) return no('There is no betting right now.');
        if (!h || h.folded) return no("You're not in this hand.");
        if (H.actor !== id) return no("It's not your turn.");
        const legal = legalFor(id);
        if (a.type === 'check') {
          if (!legal.check) return no(`You need to call ${legal.call} or fold.`);
          doCheck(id);
        } else if (a.type === 'call') {
          if (!legal.call) return no('There is nothing to call. Check instead.');
          doCall(id);
        } else if (a.type === 'fold') doFold(id);
        else {
          const to = Number(a.to ?? a.amount);
          const range = legal.bet || legal.raise;
          if (!range) return no(H.maxTo <= H.high ? `Bets are capped at ${H.cap} this hand.` : 'You can’t bet right now.');
          if (!whole(to)) return no('Bet a whole number of chips.');
          if (to < range.min || to > range.max) {
            return no(range.min === range.max ? `You can only ${legal.bet ? 'bet' : 'raise to'} ${range.max}.` : `${legal.bet ? 'Bet' : 'Raise to'} ${range.min} to ${range.max}.`);
          }
          doBet(id, to);
        }
        return { ok: true };
      }
      case 'draft':
      case 'lock': {
        if (phase !== 'equation') return no('It is not time to build equations.');
        if (!h || h.folded || !h.eqIn) return no("You're not in this hand.");
        if (h.locked) return no('Your equation is already locked in.');
        const decl = a.decl == null ? null : a.decl;
        if (decl !== null && !DECLS.includes(decl)) return no('Choose High, Low or Swing.');
        const hand = handOf(id);
        for (const eq of [a.a, a.b]) {
          const c = checkEquation(hand, eq);
          if (c.malformed) return no(c.error);
        }
        const draft = { decl, a: cleanEquation(a.a), b: cleanEquation(a.b) };
        if (a.type === 'draft') {
          h.draft = draft;
          return { ok: true };
        }
        const j = judge(id, draft);
        if (j.error) return no(j.error);
        h.draft = draft;
        lockIn(id, draft, 'lock');
        maybeReveal();
        return { ok: true };
      }
      default:
        return no('Unknown action.');
    }
  }

  // ---- views ---------------------------------------------------------------------------------------

  const LABEL = {
    deal: () => (H?.stage === 'fourth' ? 'Fourth card' : 'Dealing'),
    'betting-1': () => 'Betting round 1',
    'betting-2': () => 'Betting round 2',
    equation: () => 'Equations',
    showdown: () => 'Showdown',
    won: () => 'Pot won',
    over: () => 'Main Match over',
  };

  function seatView(id, me) {
    const p = P.get(id);
    const h = hp(id);
    const base = { id, name: p.name, chips: p.chips, out: p.out, outHand: p.outHand, away: p.away, won: p.won };
    if (!h) return { ...base, inHand: false };
    const shown = id === me || (h.eqIn && (phase === 'showdown' || phase === 'over'));
    return {
      ...base,
      inHand: true,
      first: id === H.first,
      hidden: h.hidden ? (shown ? h.hidden : 'back') : null,
      numbers: [...h.numbers],
      specials: [...h.specials],
      dropped: [...h.dropped],
      ops: [...h.ops],
      opsOut: [...h.opsOut],
      folded: h.folded,
      eqFold: h.eqFold,
      committed: h.committed,
      bet: h.bet,
      last: h.last,
      locked: phase === 'equation' ? h.locked : false,
      deciding: phase === 'equation' && h.eqIn && !h.folded && !h.locked,
    };
  }

  function hud(me) {
    if (over) return { phase: 'over', label: LABEL.over(), round: `Hand ${handNo} of ${handLimit}`, deadline: null, actor: null, waiting: null, yourTurn: false };
    const actor = phase === 'deal' ? H.xWait?.id ?? null : phase.startsWith('betting') ? H.actor : null;
    const waiting = phase === 'equation' ? live().filter((id) => !hp(id).locked) : null;
    return {
      phase,
      label: LABEL[phase](),
      round: `Hand ${handNo} of ${handLimit}`,
      deadline,
      actor,
      waiting,
      yourTurn: !!me && (actor === me || (waiting || []).includes(me)),
    };
  }

  function view(seatId) {
    const me = seatId && P.has(seatId) ? seatId : null;
    const h = me ? hp(me) : null;
    let you = null;
    if (me) {
      you = { id: me, out: P.get(me).out, inHand: !!h };
      if (h) {
        you.hidden = h.hidden;
        you.hand = h.hidden ? handOf(me) : null;
        you.xChoice = phase === 'deal' && H.xWait?.id === me ? { card: H.xWait.card } : null;
        you.legal = phase.startsWith('betting') ? legalFor(me) : null;
        if (phase === 'equation' && h.eqIn && !h.folded) {
          you.draft = h.draft;
          you.locked = h.locked;
          you.sub = h.locked ? { decl: h.sub.decl } : null;
        }
      }
    }
    return {
      hand: handNo,
      handLimit,
      phase: over ? 'over' : phase,
      stage: H?.stage ?? null,
      pot: H ? H.pot : 0,
      carried: H ? H.carried : 0,
      cap: H?.cap ?? null,
      round: H?.round ?? 0,
      high: H?.high ?? 0,
      maxTo: H?.maxTo ?? 0,
      first: H?.first ?? null,
      deadline,
      players: order.map((id) => seatView(id, me)),
      you,
      result: H?.result ?? null,
      last: lastResult && lastResult !== H?.result ? lastResult : null,
      log: log.slice(-40),
      hud: hud(me),
    };
  }

  // ---- results -------------------------------------------------------------------------------------

  function results() {
    const ins = order.filter((id) => !P.get(id).out).sort((a, b) => P.get(b).chips - P.get(a).chips);
    const outs = order.filter((id) => P.get(id).out).sort((a, b) => P.get(b).outHand - P.get(a).outHand);
    const rows = [];
    ins.forEach((id, i) => {
      const prev = rows[i - 1];
      const place = prev && P.get(ins[i - 1]).chips === P.get(id).chips ? prev.place : i + 1;
      rows.push({ id, place, chips: P.get(id).chips, won: P.get(id).won, out: '' });
    });
    outs.forEach((id, i) => {
      const prevId = outs[i - 1];
      const place = prevId && P.get(prevId).outHand === P.get(id).outHand ? rows[rows.length - 1].place : rows.length + 1;
      rows.push({ id, place, chips: 0, won: P.get(id).won, out: `Hand ${P.get(id).outHand}` });
    });
    const columns = [
      { key: 'chips', label: 'Chips' },
      { key: 'won', label: 'Pots won' },
    ];
    if (outs.length) columns.push({ key: 'out', label: 'Out' });
    return { columns, rows };
  }

  startHand();

  return {
    get over() {
      return over;
    },
    view,
    act(id, action) {
      try {
        return act(id, action);
      } catch (err) {
        // Bad input must never take the match down.
        console.error(err);
        return no('That move could not be made.');
      }
    },
    presence(id, state) {
      const p = P.get(id);
      if (!p) return;
      p.away = state === 'away';
      if (p.away) checkAway();
    },
    results,
    dispose() {
      clock.clearTimeout(timer);
      clock.clearTimeout(nudge);
      timer = null;
      nudge = null;
    },
  };
}
