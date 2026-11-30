// Rooms: the shared lobby for every game.
//
// A room is a 4-letter code (unique across all games), its seats, its host, its waiting-room
// settings and, once the host starts, one Main Match run by the game's engine. Every room uses
// one Socket.IO endpoint (/socket.io); the code in the handshake picks the room, and each room
// is a Socket.IO room, so nobody ever receives another room's messages.
//
// Engines (games/<id>/engine.js) export createMatch({ seats, settings, clock, rng, onChange }),
// which returns a match:
//   view(seatId | null)      what one seat (or a watcher) may see; includes `hud` (see README)
//   act(seatId, action)      { ok: true } | { ok: false, error }
//   presence(seatId, state)  'here' | 'gone' (disconnected, < 30 s) | 'away' (30 s or more)
//   over                     true once the Main Match has finished
//   results()                { columns: [{ key, label }], rows: [{ id, place, ...cells }] }
//   dispose()                stop timers
// and optionally canJoin() / join(seat) (late joiners), leave(seatId) -> true if the engine let
// the seat go, end() (host ends an endable match).

import crypto from 'node:crypto';
import express from 'express';
import { Server } from 'socket.io';
import { validateName } from './names.js';
import { realClock } from './clock.js';
import { cryptoRandom } from './random.js';

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O: they read like 1 and 0
export const REJOIN_MS = 30_000; // a dropped player has this long before timeout defaults take over
export const LOBBY_DROP_MS = 90_000; // waiting room: a seat whose player is gone this long is freed
export const EMPTY_ROOM_MS = 10 * 60_000; // a room with nobody connected closes after this
export const MAX_ROOMS = 1000;

export const normCode = (raw) =>
  String(raw ?? '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4);

const fail = (code, error) => ({ ok: false, code, error });
const asObject = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

/**
 * @param {object} o
 * @param {import('node:http').Server} o.server
 * @param {Map<string, {meta: object, createMatch: Function}>} o.games  id -> registry entry + engine
 */
export function createRooms({ server, games, clock = realClock, rng = cryptoRandom, timing = {} }) {
  const T = { rejoin: REJOIN_MS, lobbyDrop: LOBBY_DROP_MS, empty: EMPTY_ROOM_MS, ...timing };
  const rooms = new Map(); // code -> room
  const io = new Server(server, {
    path: '/socket.io',
    maxHttpBufferSize: 20_000,
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });

  // ---- rooms and seats ----------------------------------------------------------------------

  function newCode() {
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(c)) return c;
    }
  }

  function defaultSettings(meta) {
    return Object.fromEntries((meta.settings || []).map((s) => [s.id, s.default]));
  }

  function openRoom(gameId) {
    const g = games.get(gameId);
    if (!g) return null;
    const room = {
      code: newCode(),
      game: gameId,
      meta: g.meta,
      engine: g,
      status: 'lobby', // 'lobby' | 'playing' | 'over'
      seats: [],
      hostId: null,
      settings: defaultSettings(g.meta),
      match: null,
      matchNo: 0,
      results: null,
      createdAt: clock.now(),
      emptySince: clock.now(),
      pending: false,
    };
    rooms.set(room.code, room);
    return room;
  }

  function closeRoom(room) {
    disposeMatch(room);
    for (const s of room.seats) clock.clearTimeout(s.awayTimer);
    io.to(room.code).emit('gone');
    io.in(room.code).disconnectSockets(true);
    rooms.delete(room.code);
  }

  const activeSeats = (room) => room.seats.filter((s) => !s.left);
  const seatById = (room, id) => (id ? room.seats.find((s) => s.id === id) || null : null);
  const isAway = (s) => !s.connected && clock.now() - s.since >= T.rejoin;

  /** Validate a name and add a seat. Handles full rooms, taken names and matches in progress. */
  function addSeat(room, rawName) {
    const v = validateName(rawName);
    if (v.error) return fail('name-invalid', v.error);
    const lower = v.name.toLowerCase();
    const same = activeSeats(room).find((s) => s.name.toLowerCase() === lower);
    if (same) {
      // Nobody is sitting in it: the same name takes it back (e.g. after switching device).
      if (!same.connected) return { ok: true, seat: same, reclaimed: true };
      return fail('name-taken', `“${v.name}” is already taken in this room. Pick another name.`);
    }
    if (activeSeats(room).length >= room.meta.maxPlayers) {
      return fail('full', `This room is full (${room.meta.maxPlayers} players).`);
    }
    if (room.status === 'playing') {
      const canJoin = room.meta.lateJoin && room.match?.canJoin?.();
      if (!canJoin) return fail('started', 'This Main Match has already started.');
    }
    const seat = {
      id: crypto.randomBytes(5).toString('hex'),
      token: crypto.randomUUID(),
      name: v.name,
      ready: false,
      connected: false,
      socketId: null,
      since: clock.now(),
      awayTimer: null,
      left: false,
    };
    room.seats.push(seat);
    if (!seatById(room, room.hostId)) room.hostId = seat.id;
    if (room.status === 'playing') room.match.join?.({ id: seat.id, name: seat.name });
    return { ok: true, seat };
  }

  function removeSeat(room, seat) {
    clock.clearTimeout(seat.awayTimer);
    room.seats = room.seats.filter((s) => s !== seat);
    if (room.hostId === seat.id) room.hostId = null;
    ensureHost(room);
  }

  /** The host is gone (left, or away 30 s+): hosting passes to the next seat that's here. */
  function ensureHost(room) {
    const host = seatById(room, room.hostId);
    if (host && !host.left && !isAway(host)) return;
    const next = activeSeats(room).find((s) => s !== host && s.connected) || (host && !host.left ? host : activeSeats(room)[0]);
    room.hostId = next ? next.id : null;
  }

  function setConnected(room, seat, on) {
    clock.clearTimeout(seat.awayTimer);
    seat.awayTimer = null;
    if (on) {
      const was = seat.connected;
      seat.connected = true;
      if (!was) safe(() => room.match?.presence?.(seat.id, 'here'));
    } else {
      seat.connected = false;
      seat.since = clock.now();
      safe(() => room.match?.presence?.(seat.id, 'gone'));
      seat.awayTimer = clock.setTimeout(() => {
        seat.awayTimer = null;
        if (seat.connected || !rooms.has(room.code)) return;
        safe(() => room.match?.presence?.(seat.id, 'away'));
        ensureHost(room);
        changed(room);
      }, T.rejoin);
    }
    changed(room);
  }

  // ---- Main Match -----------------------------------------------------------------------------

  function safe(fn, fallback) {
    try {
      return fn();
    } catch (err) {
      console.error(err);
      return fallback;
    }
  }

  function startMatch(room) {
    const seats = activeSeats(room).map((s) => ({ id: s.id, name: s.name }));
    room.match = room.engine.createMatch({
      seats,
      settings: { ...room.settings },
      clock,
      rng,
      onChange: () => changed(room),
    });
    room.status = 'playing';
    room.matchNo++;
    room.results = null;
    for (const s of activeSeats(room)) {
      if (!s.connected) safe(() => room.match.presence?.(s.id, isAway(s) ? 'away' : 'gone'));
    }
    changed(room);
  }

  function disposeMatch(room) {
    if (room.match) safe(() => room.match.dispose?.());
    room.match = null;
  }

  /** Called on every change: once the engine says it's over, freeze the results. */
  function checkOver(room) {
    if (room.status !== 'playing' || !room.match?.over) return;
    const res = safe(() => room.match.results(), { columns: [], rows: [] });
    const names = Object.fromEntries(room.seats.map((s) => [s.id, s.name]));
    room.results = { ...res, names };
    room.status = 'over';
  }

  // ---- views and broadcasting -----------------------------------------------------------------

  function roomView(room, seat) {
    return {
      code: room.code,
      game: room.game,
      status: room.status,
      matchNo: room.matchNo,
      hostId: room.hostId,
      you: seat ? seat.id : null,
      min: room.meta.minPlayers,
      max: room.meta.maxPlayers,
      settings: room.settings,
      canJoin:
        room.status !== 'playing' ? activeSeats(room).length < room.meta.maxPlayers : !!(room.meta.lateJoin && safe(() => room.match?.canJoin?.(), false)),
      // Everyone in the room, plus anyone who left a Main Match that still has their seat.
      // During play, games where a disconnect is itself a move (hidePresence) show everyone as here.
      seats: room.seats.map((s) => {
        const hide = room.meta.hidePresence && room.status === 'playing';
        return {
          id: s.id,
          name: s.name,
          ready: s.ready,
          connected: hide ? true : s.connected,
          away: hide ? false : isAway(s),
          left: hide ? false : s.left,
        };
      }),
      watchers: watchers(room).length,
      results: room.results,
    };
  }

  function sockets(room) {
    return [...(io.of('/').adapter.rooms.get(room.code) ?? [])].map((id) => io.of('/').sockets.get(id)).filter(Boolean);
  }
  const watchers = (room) => sockets(room).filter((s) => s.data.hello && !s.data.seatId);

  function stateFor(room, socket) {
    const seat = seatById(room, socket.data.seatId);
    const game = room.match ? safe(() => room.match.view(seat ? seat.id : null), null) : null;
    return { now: clock.now(), room: roomView(room, seat), game };
  }

  function changed(room) {
    if (room.pending) return;
    room.pending = true;
    queueMicrotask(() => {
      room.pending = false;
      if (!rooms.has(room.code)) return;
      checkOver(room);
      // Only to sockets whose view actually changed: an update nobody can see must not reach
      // anyone, or its timing alone would leak hidden moves (e.g. who let go in Hold Out).
      for (const s of sockets(room)) {
        if (!s.data.hello) continue;
        const st = stateFor(room, s);
        const key = JSON.stringify([st.room, st.game]);
        if (key === s.data.lastSent) continue;
        s.data.lastSent = key;
        s.emit('state', st);
      }
    });
  }

  // ---- connections --------------------------------------------------------------------------------

  io.on('connection', (socket) => {
    const room = rooms.get(normCode(socket.handshake.auth?.code));
    if (!room) {
      socket.emit('gone');
      socket.disconnect(true);
      return;
    }
    socket.join(room.code);
    socket.data.seatId = null;
    socket.data.hello = false;
    room.emptySince = null;

    const on = (event, handler) => {
      socket.on(event, (payload, ack) => {
        if (typeof payload === 'function') [payload, ack] = [undefined, payload];
        const reply = typeof ack === 'function' ? ack : () => {};
        if (!rooms.has(room.code)) return reply(fail('gone', 'This room no longer exists.'));
        try {
          reply(handler(asObject(payload)) ?? { ok: true });
        } catch (err) {
          console.error(`Error handling "${event}":`, err);
          reply(fail('server-error', 'Something went wrong. Please try again.'));
        }
      });
    };

    const mySeat = () => seatById(room, socket.data.seatId);
    const needSeat = () => fail('not-seated', 'Join the room first.');
    const needHost = () => fail('not-host', 'Only the host can do that.');

    function attach(seat) {
      if (seat.socketId && seat.socketId !== socket.id) {
        const old = io.of('/').sockets.get(seat.socketId);
        if (old) {
          old.data.seatId = null;
          old.emit('replaced');
        }
      }
      seat.socketId = socket.id;
      socket.data.seatId = seat.id;
      setConnected(room, seat, true);
    }

    function release() {
      const seat = mySeat();
      socket.data.seatId = null;
      if (seat && seat.socketId === socket.id) {
        seat.socketId = null;
        setConnected(room, seat, false);
      }
    }

    // First message: claim a seat with the token this browser saved, or watch.
    on('hello', ({ token, takeover }) => {
      socket.data.hello = true;
      const seat = typeof token === 'string' ? activeSeats(room).find((s) => s.token === token) : null;
      if (mySeat() && mySeat() !== seat) release();
      if (seat) {
        const other = seat.socketId && seat.socketId !== socket.id && io.of('/').sockets.get(seat.socketId)?.connected;
        if (other && takeover !== true) {
          changed(room);
          return { ok: true, you: null, code: 'in-use', name: seat.name };
        }
        attach(seat);
        return { ok: true, you: seat.id, name: seat.name };
      }
      changed(room);
      return { ok: true, you: null, known: false };
    });

    on('join', ({ name }) => {
      if (!socket.data.hello) return fail('no-hello', 'Still connecting…');
      if (mySeat()) return fail('already', 'You are already in this room.');
      const res = addSeat(room, name);
      if (!res.ok) return res;
      attach(res.seat);
      return { ok: true, token: res.seat.token, you: res.seat.id, name: res.seat.name };
    });

    on('ready', ({ ready }) => {
      const seat = mySeat();
      if (!seat) return needSeat();
      if (room.status !== 'lobby') return fail('not-lobby', 'The Main Match has started.');
      seat.ready = !!ready;
      changed(room);
    });

    on('settings', (values) => {
      const seat = mySeat();
      if (!seat) return needSeat();
      if (seat.id !== room.hostId) return needHost();
      if (room.status !== 'lobby') return fail('not-lobby', 'Settings are locked once the Main Match starts.');
      for (const def of room.meta.settings || []) {
        if (!(def.id in values)) continue;
        const n = Number(values[def.id]);
        if (!Number.isInteger(n) || n < def.min || n > def.max) {
          return fail('bad-setting', `${def.label} must be a whole number from ${def.min} to ${def.max}.`);
        }
        room.settings[def.id] = n;
      }
      changed(room);
    });

    on('start', () => {
      const seat = mySeat();
      if (!seat) return needSeat();
      if (seat.id !== room.hostId) return needHost();
      if (room.status !== 'lobby') return fail('not-lobby', 'The Main Match has already started.');
      const n = activeSeats(room).length;
      if (n < room.meta.minPlayers) return fail('too-few', `Needs at least ${room.meta.minPlayers} players.`);
      startMatch(room);
    });

    on('act', (action) => {
      const seat = mySeat();
      if (!seat) return needSeat();
      if (room.status !== 'playing' || !room.match) return fail('not-playing', 'There is no Main Match in progress.');
      const res = room.match.act(seat.id, action) ?? { ok: true };
      changed(room);
      return res;
    });

    on('end', () => {
      const seat = mySeat();
      if (!seat) return needSeat();
      if (seat.id !== room.hostId) return needHost();
      if (!room.meta.endable || room.status !== 'playing') return fail('not-endable', 'This Main Match ends by itself.');
      const res = room.match.end?.() ?? { ok: true };
      changed(room);
      return res;
    });

    on('again', () => {
      const seat = mySeat();
      if (!seat) return needSeat();
      if (seat.id !== room.hostId) return needHost();
      if (room.status !== 'over') return fail('not-over', 'The Main Match is still going.');
      disposeMatch(room);
      for (const s of [...room.seats]) if (s.left) removeSeat(room, s);
      for (const s of room.seats) s.ready = false;
      room.status = 'lobby';
      room.results = null;
      changed(room);
    });

    on('leave', () => {
      const seat = mySeat();
      if (!seat) return needSeat();
      socket.data.seatId = null;
      seat.socketId = null;
      if (room.status === 'playing' && !safe(() => room.match.leave?.(seat.id), false)) {
        // The Main Match keeps the seat: from now on it plays on the timeout defaults.
        seat.left = true;
        seat.connected = false;
        seat.since = clock.now() - T.rejoin;
        clock.clearTimeout(seat.awayTimer);
        safe(() => room.match.presence?.(seat.id, 'away'));
        if (room.hostId === seat.id) room.hostId = null;
        ensureHost(room);
      } else {
        removeSeat(room, seat);
      }
      changed(room);
    });

    socket.on('disconnect', () => {
      if (!rooms.has(room.code)) return;
      release();
      if (!sockets(room).length) room.emptySince = clock.now();
      changed(room);
    });
  });

  // ---- housekeeping ---------------------------------------------------------------------------

  /** Free stale waiting-room seats, move hosting off absent hosts, close empty rooms. */
  function sweep() {
    const now = clock.now();
    for (const room of [...rooms.values()]) {
      const before = room.seats.length;
      if (room.status !== 'playing') {
        for (const s of [...room.seats]) if (!s.connected && now - s.since >= T.lobbyDrop) removeSeat(room, s);
      }
      const host = room.hostId;
      ensureHost(room);
      if (host !== room.hostId || before !== room.seats.length) changed(room);
      if (sockets(room).length || room.seats.some((s) => s.connected)) room.emptySince = null;
      else if (room.emptySince == null) room.emptySince = now;
      else if (now - room.emptySince >= T.empty) closeRoom(room);
    }
  }
  const sweeper = setInterval(sweep, 5_000);
  sweeper.unref();

  // ---- HTTP: create a room, look one up, list open rooms ----------------------------------------

  const api = express.Router();
  api.use(express.json({ limit: '4kb' }));
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  function summary(room) {
    const host = seatById(room, room.hostId);
    return {
      code: room.code,
      game: room.game,
      status: room.status,
      host: host ? host.name : null,
      players: activeSeats(room).length,
      max: room.meta.maxPlayers,
      canJoin: roomView(room, null).canJoin,
    };
  }

  api.get('/rooms', (_req, res) => {
    const open = [...rooms.values()]
      .filter((r) => r.status === 'lobby' && r.seats.some((s) => s.connected) && activeSeats(r).length < r.meta.maxPlayers)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30)
      .map(summary);
    res.json({ rooms: open });
  });

  api.get('/rooms/:code', (req, res) => {
    const room = rooms.get(normCode(req.params.code));
    if (!room) return res.status(404).json({ error: 'No room with that code.' });
    res.json(summary(room));
  });

  api.post('/rooms', (req, res) => {
    const { game, name } = asObject(req.body);
    if (!games.has(game)) return res.status(400).json({ error: 'Unknown game.' });
    const v = validateName(name);
    if (v.error) return res.status(400).json({ error: v.error });
    if (rooms.size >= MAX_ROOMS) {
      sweep();
      if (rooms.size >= MAX_ROOMS) return res.status(503).json({ error: 'Too many rooms are open right now. Try again soon.' });
    }
    const room = openRoom(game);
    const { seat } = addSeat(room, v.name);
    res.json({ code: room.code, token: seat.token, you: seat.id });
  });

  api.use((_req, res) => res.status(404).json({ error: 'Not found' }));

  // ---- health ------------------------------------------------------------------------------------

  function health() {
    const out = {};
    for (const id of games.keys()) out[id] = { rooms: 0, players: 0 };
    for (const room of rooms.values()) {
      const h = out[room.game];
      const here = room.seats.filter((s) => s.connected).length;
      if (!here) continue;
      h.rooms++;
      h.players += here;
    }
    for (const h of Object.values(out)) {
      h.summary = h.players ? `${h.players} playing in ${h.rooms} room${h.rooms === 1 ? '' : 's'}` : 'Nobody playing right now';
    }
    return { rooms: rooms.size, games: out };
  }

  return {
    io,
    api,
    rooms,
    sweep,
    health,
    /** Test helper: open a room directly. */
    openRoom,
    close() {
      clearInterval(sweeper);
      for (const room of [...rooms.values()]) {
        disposeMatch(room);
        for (const s of room.seats) clock.clearTimeout(s.awayTimer);
      }
      rooms.clear();
      return new Promise((resolve) => io.close(() => resolve()));
    },
  };
}
