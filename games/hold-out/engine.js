// Hold Out engine. Every round: Ready (press and hold), Countdown (let go to opt out for free),
// Auction (the round clock counts up; every bidder pays the time they held), then the
// announcement. 19 rounds; most tokens wins, then most time left.
//
// Time is measured here, on the server, from clock.now() when an action arrives: network delay
// counts against the player. Banks are tenths of a second as integers (6000 = 600.0 s). Rounds are
// split into 0.1 s ticks counted from the start of the auction (tick k = [k*100, (k+1)*100) ms);
// releases in the same tick are simultaneous.
//
// Hidden information: no view ever carries a bank (not even your own), a bid, anyone else's
// holding state or how many are holding. A view carries only the phase and its server-time
// deadlines, the auction's start time (for the round clock), your own state, the tokens, and the
// last announcement (winner and winning time, or no winner). The banks appear in results() once
// the Main Match is over.
//
// Timing works as a small event queue: every pending event (phase end, a bank running out, the
// end-of-tick decision) has an exact server time. One timer wakes us for the earliest; actions
// and presence changes first run anything already due, so a late timer never reorders events.

export const START_BANK = 6000; // tenths of a second
export const ROUNDS = 19;
export const READY_MS = 15_000;
export const COUNTDOWN_MS = 5_000;
export const PAUSE_MS = 5_000;
export const TICK_MS = 100;

const LABEL = { ready: 'Ready', countdown: 'Countdown', auction: 'Auction', result: 'Result', over: 'Main Match over' };

/** "412.7 s" from tenths. */
export const fmtTenths = (t) => `${Math.floor(t / 10)}.${t % 10} s`;

export function createMatch({ seats, clock, onChange = () => {} }) {
  const order = seats.map((s) => s.id);
  const players = new Map(
    seats.map((s) => [
      s.id,
      {
        id: s.id,
        name: s.name,
        bank: START_BANK,
        tokens: 0,
        here: true,
        // this round
        state: 'idle', // idle | holding | released | out | won
        releasedIn: null, // ready | countdown | auction
        bidder: false,
        releaseAt: null,
        bid: 0,
      },
    ]),
  );
  const rounds = ROUNDS;

  let round = 0;
  let phase = 'ready';
  let over = false;
  let phaseEndsAt = null; // ready / countdown / result
  let auctionAt = null; // T0: the auction's start (server ms)
  let decideAt = null; // end of the tick in which the bidders dropped to one or none
  let decideTick = null;
  let announcement = null; // { round, winnerId, time } (time in tenths; null when no winner)
  let timer = null;
  const log = []; // full record of every round, for tests only (never in a view)

  const P = (id) => players.get(id) || null;
  const all = () => order.map(P);
  const holders = () => all().filter((p) => p.state === 'holding');
  const tickOf = (at) => Math.floor((at - auctionAt) / TICK_MS);

  // ---- phases ----------------------------------------------------------------------------------

  function startRound(at) {
    round++;
    phase = 'ready';
    phaseEndsAt = at + READY_MS;
    auctionAt = null;
    decideAt = null;
    decideTick = null;
    for (const p of all()) {
      p.state = 'idle';
      p.releasedIn = null;
      p.bidder = false;
      p.releaseAt = null;
      p.bid = 0;
    }
  }

  /** Ready ends: anyone not holding sits the round out. */
  function startCountdown(at) {
    phase = 'countdown';
    phaseEndsAt = at + COUNTDOWN_MS;
    for (const p of all()) if (p.state === 'idle') p.state = 'out';
  }

  /** The countdown ends: everyone still holding is a bidder, and the round clock starts at 0.0. */
  function startAuction(at) {
    phase = 'auction';
    phaseEndsAt = null;
    auctionAt = at;
    const bidders = holders();
    for (const p of bidders) p.bidder = true;
    if (bidders.length === 0) return finish(at, null);
    if (bidders.length === 1) return finish(at, bidders[0], 0);
    // Banks at 0.0 run out at this instant: the event queue releases them right away.
  }

  /** Ready can end early: every connected player is holding (or has already let go this round). */
  function checkReadyEarly(at) {
    if (phase !== 'ready') return;
    const here = all().filter((p) => p.here);
    if (!here.length) return;
    if (here.every((p) => p.state === 'holding' || p.state === 'released')) startCountdown(at);
  }

  function release(p, at) {
    if (p.state !== 'holding') return;
    p.state = 'released';
    p.releasedIn = phase;
    p.releaseAt = at;
    if (phase === 'ready') return checkReadyEarly(at);
    if (phase !== 'auction') return; // countdown: opting out costs nothing
    // Never past the instant the bank ran out (that release would already have happened).
    const t = Math.min(at, auctionAt + p.bank * TICK_MS);
    p.releaseAt = t;
    p.bid = Math.min(p.bank, tickOf(t));
    p.bank -= p.bid;
    if (decideAt === null && holders().length <= 1) {
      // Releases in the same tick are simultaneous: decide once this tick is over.
      decideTick = tickOf(t);
      decideAt = auctionAt + (decideTick + 1) * TICK_MS;
    }
  }

  /** End of the tick that left one bidder (or none) holding. */
  function decide(at) {
    const left = holders();
    if (left.length === 1) {
      const w = left[0];
      const bid = Math.min(w.bank, decideTick);
      return finish(at, w, bid);
    }
    return finish(at, null); // the last bidders let go together: a tie
  }

  /** The round is over: pay the winner's bid, give the token, announce. */
  function finish(at, winner, bid = 0) {
    phase = 'result';
    phaseEndsAt = at + PAUSE_MS;
    decideAt = null;
    if (winner) {
      winner.bid = bid;
      winner.bank -= bid;
      winner.tokens++;
      winner.state = 'won';
    }
    announcement = { round, winnerId: winner ? winner.id : null, time: winner ? bid : null };
    log.push({
      round,
      winnerId: announcement.winnerId,
      time: announcement.time,
      bidders: all()
        .filter((p) => p.bidder)
        .map((p) => ({ id: p.id, bid: p.bid, releaseAt: p.releaseAt })),
    });
  }

  function endPause(at) {
    if (round >= rounds) {
      over = true;
      phase = 'over';
      phaseEndsAt = null;
      return;
    }
    startRound(at);
  }

  // ---- the event queue -------------------------------------------------------------------------

  /** The earliest pending event: { at, run }. At the same instant a decision goes first. */
  function nextEvent() {
    if (over) return null;
    if (phase === 'ready') return { at: phaseEndsAt, run: startCountdown };
    if (phase === 'countdown') return { at: phaseEndsAt, run: startAuction };
    if (phase === 'result') return { at: phaseEndsAt, run: endPause };
    // auction
    let best = decideAt !== null ? { at: decideAt, run: decide } : null;
    for (const p of holders()) {
      const at = auctionAt + p.bank * TICK_MS;
      if (!best || at < best.at) best = { at, run: (t) => release(p, t) };
    }
    return best;
  }

  /** Run every event that is due, in time order, each at its own exact time. */
  function catchUp() {
    let ran = false;
    for (let guard = 0; guard < 10_000; guard++) {
      const ev = nextEvent();
      if (!ev || ev.at > clock.now()) break;
      ev.run(ev.at);
      ran = true;
    }
    return ran;
  }

  function schedule() {
    clock.clearTimeout(timer);
    timer = null;
    const ev = nextEvent();
    if (!ev) return;
    timer = clock.setTimeout(wake, Math.max(0, ev.at - clock.now()));
  }

  function wake() {
    timer = null;
    catchUp();
    schedule();
    onChange();
  }

  startRound(clock.now());
  schedule();

  // ---- views -----------------------------------------------------------------------------------

  function youView(p) {
    if (!p) return null;
    return { state: p.state, releasedIn: p.releasedIn };
  }

  function hud(p) {
    const deadline = phase === 'ready' || phase === 'countdown' || phase === 'result' ? phaseEndsAt : null;
    return {
      phase,
      label: LABEL[phase],
      round: over ? `${rounds} rounds` : `Round ${round} of ${rounds}`,
      deadline,
      actor: null,
      waiting: null, // who is still to press would reveal who is holding
      yourTurn: !over && phase === 'ready' && !!p && p.here && p.state === 'idle',
    };
  }

  return {
    get over() {
      return over;
    },

    view(seatId) {
      const p = P(seatId);
      return {
        round,
        rounds,
        phase,
        readyEndsAt: phase === 'ready' ? phaseEndsAt : null,
        countdownEndsAt: phase === 'countdown' ? phaseEndsAt : null,
        auctionAt: phase === 'auction' ? auctionAt : null,
        nextAt: phase === 'result' ? phaseEndsAt : null,
        you: youView(p),
        players: order.map((id) => ({ id, name: P(id).name, tokens: P(id).tokens })),
        announcement: announcement && { ...announcement },
        hud: hud(p),
      };
    },

    act(seatId, action) {
      const p = P(seatId);
      if (!p) return { ok: false, error: "You're watching this Main Match." };
      if (!action || typeof action !== 'object') return { ok: false, error: 'Unknown action.' };
      // Run anything already due first (a late timer may not have fired yet), so the action meets
      // the state it really arrived in, including a Main Match that has just ended.
      catchUp();
      const now = clock.now();
      let res;
      if (over) res = { ok: false, error: 'The Main Match is over.' };
      else switch (action.type) {
        case 'press':
          if (p.state === 'holding') res = { ok: true }; // already holding: a repeat changes nothing
          else if (phase === 'countdown' || phase === 'auction') res = { ok: false, error: 'This round has started without you.' };
          else if (phase !== 'ready') res = { ok: false, error: 'The next round has not started yet.' };
          else if (p.state !== 'idle') res = { ok: false, error: 'You already let go this round.' };
          else {
            p.here = true;
            p.state = 'holding';
            checkReadyEarly(now);
            res = { ok: true };
          }
          break;
        case 'release':
          // Letting go is always safe: when you aren't holding it changes nothing.
          release(p, now);
          res = { ok: true };
          break;
        default:
          res = { ok: false, error: 'Unknown action.' };
      }
      catchUp();
      schedule();
      onChange();
      return res;
    },

    presence(seatId, state) {
      const p = P(seatId);
      if (!p) return;
      catchUp();
      p.here = state === 'here';
      // Disconnecting lets go of the button at once (not after 30 s).
      if (!p.here) release(p, clock.now());
      checkReadyEarly(clock.now());
      catchUp();
      schedule();
      onChange();
    },

    results() {
      const rows = all()
        .map((p, seat) => ({ id: p.id, seat, tokens: p.tokens, bank: p.bank, timeLeft: fmtTenths(p.bank) }))
        .sort((a, b) => b.tokens - a.tokens || b.bank - a.bank || a.seat - b.seat);
      rows.forEach((r, i) => {
        const prev = rows[i - 1];
        r.place = prev && prev.tokens === r.tokens && prev.bank === r.bank ? prev.place : i + 1;
      });
      return {
        columns: [
          { key: 'tokens', label: 'Tokens' },
          { key: 'timeLeft', label: 'Time left' },
        ],
        rows: rows.map(({ id, place, tokens, bank, timeLeft }) => ({ id, place, tokens, bank, timeLeft })),
      };
    },

    dispose() {
      clock.clearTimeout(timer);
      timer = null;
    },

    /** Tests only: the full internal state (never sent to anyone). */
    _debug() {
      return {
        round,
        phase,
        auctionAt,
        decideAt,
        players: Object.fromEntries(all().map((p) => [p.id, { ...p }])),
        log: log.map((r) => ({ ...r, bidders: r.bidders.map((b) => ({ ...b })) })),
      };
    },
  };
}
