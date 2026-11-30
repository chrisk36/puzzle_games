// Hidden Code engine: the room system's interface (games/README.md) around the game's own Room
// (src/room.js), which is unchanged: same puzzle generator, one guess per round, a wrong guess
// locks you out, the first guess starts the 45-second countdown, anyone can end the round, and
// newcomers sit out the round in progress.
//
// What the room system adds: the Main Match starts with round 1; between rounds anyone starts
// the next one; the host ends the Main Match and the results rank players by pieces won.

import { Room } from './src/room.js';
import { generatePuzzle } from './src/puzzle.js';

const TICK_MS = 2000;

export function createMatch({ seats, clock, rng, onChange }) {
  const room = new Room({ now: clock.now, makePuzzle: () => generatePuzzle({ rng }) });
  const pid = new Map(); // seat id -> Room player id
  const sid = new Map(); // Room player id -> seat id
  const names = new Map(); // seat id -> name (to seat a player again if the Room dropped them)
  let over = false;
  let watchers = 0;

  function seat({ id, name }) {
    names.set(id, name);
    const res = room.addPlayer(name);
    if (!res.ok) return res;
    pid.set(id, res.player.id);
    sid.set(res.player.id, id);
    room.setConnected(res.player.id, true);
    return res;
  }
  const playerOf = (seatId) => {
    const p = pid.get(seatId);
    return p && room.players.has(p) ? room.players.get(p) : null;
  };

  // The round ends exactly when the guess window closes (the tick is only a backstop).
  let deadlineTimer = null;
  let deadlineAt = null;
  function scheduleDeadline() {
    const at = room.phase === 'round' ? room.round.deadline : null;
    if (at === deadlineAt) return;
    clock.clearTimeout(deadlineTimer);
    deadlineTimer = null;
    deadlineAt = at;
    if (at === null) return;
    deadlineTimer = clock.setTimeout(() => {
      deadlineTimer = null;
      deadlineAt = null;
      room.tick();
      scheduleDeadline();
    }, Math.max(0, at - clock.now()) + 10);
  }
  room.onChange = () => {
    scheduleDeadline();
    onChange();
  };
  let ticker = null;
  const loop = () => {
    ticker = clock.setTimeout(() => {
      room.tick();
      loop();
    }, TICK_MS);
  };

  for (const s of seats) seat(s);
  const first = playerOf(seats[0].id);
  if (first) room.startRound(first.id);
  loop();

  function phaseOf() {
    if (over) return { phase: 'over', label: 'Main Match over' };
    if (room.phase === 'round') {
      const round = `Round ${room.round.number}`;
      return room.round.deadline !== null ? { phase: 'countdown', round, label: 'Last call' } : { phase: 'round', round, label: 'Guessing' };
    }
    if (room.lastResult) return { phase: 'between', round: `Round ${room.lastResult.number}`, label: 'Result' };
    return { phase: 'between', label: 'Between rounds' };
  }

  return {
    get over() {
      return over;
    },

    view(seatId) {
      const me = seatId ? playerOf(seatId) : null;
      const v = room.viewFor(me ? me.id : null, { watchers });
      const ph = phaseOf();
      const out = {
        ...v,
        // Seat ids in place of the Room's own player ids, so the page can match names to seats.
        you: v.you ? { ...v.you, id: seatId } : null,
        players: v.players.map((p) => ({ ...p, id: sid.get(p.id) ?? p.id })),
        lastResult: v.lastResult && { ...v.lastResult, winnerId: sid.get(v.lastResult.winnerId) ?? v.lastResult.winnerId },
        round: v.round && { ...v.round, deadline: room.round.deadline },
      };
      const playing = room.phase === 'round' && me && room.statusOf(me) === 'playing';
      out.hud = {
        ...ph,
        deadline: room.phase === 'round' ? room.round.deadline : null,
        actor: null,
        waiting: null,
        yourTurn: !over && !!playing,
      };
      return out;
    },

    act(seatId, action) {
      if (over) return { ok: false, error: 'The Main Match is over.' };
      const p = playerOf(seatId);
      if (!p) return { ok: false, error: "You're watching this Main Match." };
      switch (action?.type) {
        case 'submit':
          return room.submit(p.id, action.cards);
        case 'start':
          return room.startRound(p.id);
        case 'endRound':
          return room.endRound(p.id);
        default:
          return { ok: false, error: 'Unknown action.' };
      }
    },

    presence(seatId, state) {
      let p = playerOf(seatId);
      if (!p && state === 'here' && names.has(seatId)) {
        // The Room let them go after a long absence between rounds: seat them again.
        if (seat({ id: seatId, name: names.get(seatId) }).ok) p = playerOf(seatId);
      }
      if (p) room.setConnected(p.id, state === 'here');
    },

    canJoin: () => !over && !room.isFull(),
    join(s) {
      seat(s);
    },
    leave(seatId) {
      const p = playerOf(seatId);
      if (!p) return true;
      return room.removePlayer(p.id).ok;
    },

    end() {
      if (room.phase === 'round') room.finishRound('ended');
      over = true;
      clock.clearTimeout(ticker);
      clock.clearTimeout(deadlineTimer);
      onChange();
      return { ok: true };
    },

    results() {
      const rows = [...room.players.values()]
        .map((p) => ({ id: sid.get(p.id), pieces: p.score }))
        .filter((r) => r.id)
        .sort((a, b) => b.pieces - a.pieces);
      rows.forEach((r, i) => (r.place = i > 0 && r.pieces === rows[i - 1].pieces ? rows[i - 1].place : i + 1));
      return { columns: [{ key: 'pieces', label: 'Pieces' }], rows };
    },

    setWatchers(n) {
      watchers = n;
    },

    dispose() {
      clock.clearTimeout(ticker);
      clock.clearTimeout(deadlineTimer);
    },
  };
}
