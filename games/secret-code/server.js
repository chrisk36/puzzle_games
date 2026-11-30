// Secret Code server: serves the static frontend and runs the game over Socket.IO.
// All state lives in memory. Mounted by the hub (see /server.js and games/registry.js) through
// attach(); createServer() builds a standalone server around the same code for the tests.
//
// Rooms: today there is one shared room, "main". Everything below is already per room
// (Socket.IO rooms for broadcasting, one Room + deadline timer per room id), so adding room
// codes later means: let resolveRoomId() accept codes it knows, add a way to create rooms
// (e.g. a 'create' event that calls openRoom(newCode())), and have the client send its code
// in the handshake (`auth.room` in public/app.js).

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { Room } from './src/room.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, 'public');

export const DEFAULT_ROOM = 'main';

/**
 * Mount Secret Code at `basePath` on the shared http.Server.
 * Returns { handle, io, room, health(), close() }. `handle` is an Express app to mount with
 * app.use(basePath, handle). The Socket.IO endpoint is `${basePath}/socket.io`, so it never
 * shares a connection with any other game.
 */
export function attach(server, basePath = '', { room = new Room(), tickMs = 2000 } = {}) {
  const app = express();
  app.disable('x-powered-by');

  // The page, with every URL pointed under this game's prefix.
  const page = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replaceAll('%BASE_PATH%', basePath);
  app.get(['/', '/index.html'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(page);
  });

  app.use(
    express.static(PUBLIC, {
      index: false,
      setHeaders(res, filePath) {
        // Always pick up a fresh deploy; files are tiny.
        if (/\.(html|js|css)$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  const io = new Server(server, {
    path: `${basePath}/socket.io`,
    maxHttpBufferSize: 10_000,
    pingInterval: 10_000,
    pingTimeout: 8_000,
  });

  // ---- rooms ----------------------------------------------------------------

  const rooms = new Map(); // room id -> { id, room, broadcast, scheduleDeadline, close }

  function openRoom(id, roomObj = new Room()) {
    const ctx = { id, room: roomObj };

    const helloSockets = () =>
      [...(io.of('/').adapter.rooms.get(id) ?? [])]
        .map((sid) => io.of('/').sockets.get(sid))
        .filter((s) => s && s.data.hello);
    const watcherCount = () => helloSockets().filter((s) => !s.data.playerId).length;

    ctx.sendState = (socket) => {
      socket.emit('state', roomObj.viewFor(socket.data.playerId, { watchers: watcherCount() }));
    };

    let pending = false;
    ctx.broadcast = () => {
      if (pending) return;
      pending = true;
      queueMicrotask(() => {
        pending = false;
        for (const s of helloSockets()) ctx.sendState(s);
      });
    };

    // End the round exactly when the guess window closes (the regular tick is only a backstop).
    let deadlineTimer = null;
    let deadlineAt = null;
    function scheduleDeadline() {
      const at = roomObj.phase === 'round' ? roomObj.round.deadline : null;
      if (at === deadlineAt) return;
      clearTimeout(deadlineTimer);
      deadlineTimer = null;
      deadlineAt = at;
      if (at === null) return;
      deadlineTimer = setTimeout(() => {
        deadlineTimer = null;
        deadlineAt = null;
        roomObj.tick();
        scheduleDeadline(); // in case the clock said "not yet"
      }, Math.max(0, at - roomObj.now()) + 10);
      deadlineTimer.unref();
    }
    roomObj.onChange = () => {
      scheduleDeadline();
      ctx.broadcast();
    };
    ctx.close = () => clearTimeout(deadlineTimer);

    rooms.set(id, ctx);
    return ctx;
  }

  openRoom(DEFAULT_ROOM, room);

  /** Which room a connection belongs to. Only the shared room exists for now. */
  function resolveRoomId(_requested) {
    return DEFAULT_ROOM;
  }

  // ---- connections ----------------------------------------------------------

  const youOf = (p) => ({ id: p.id, name: p.name });
  const asObject = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

  io.on('connection', (socket) => {
    const ctx = rooms.get(resolveRoomId(socket.handshake.auth?.room));
    const { room } = ctx;
    const { broadcast, sendState } = ctx;
    socket.join(ctx.id);
    socket.data.playerId = null;
    socket.data.hello = false;

    function attachPlayer(player) {
      // Only one live connection per player: an older tab/socket is told it was replaced.
      if (player.socketId && player.socketId !== socket.id) {
        const old = io.of('/').sockets.get(player.socketId);
        if (old) {
          old.data.playerId = null;
          old.emit('replaced');
        }
      }
      player.socketId = socket.id;
      socket.data.playerId = player.id;
      room.setConnected(player.id, true);
      broadcast();
    }

    // Register a handler with payload/ack validation and error isolation.
    const on = (event, handler) => {
      socket.on(event, (payload, ack) => {
        if (typeof payload === 'function') [payload, ack] = [undefined, payload];
        const reply = typeof ack === 'function' ? ack : () => {};
        try {
          reply(handler(asObject(payload)) ?? { ok: true });
        } catch (err) {
          console.error(`Error handling "${event}":`, err);
          reply({ ok: false, code: 'server-error', error: 'Something went wrong. Please try again.' });
        }
      });
    };

    const me = () => (socket.data.playerId ? room.players.get(socket.data.playerId) : null);
    const needPlayer = () => ({ ok: false, code: 'not-player', error: 'Join the game first.' });

    // First message from every client. Restores an existing player if the token is valid.
    on('hello', ({ token, takeover }) => {
      socket.data.hello = true;
      const player = room.playerByToken(token);
      const previous = me();
      if (previous && previous !== player) {
        // This socket switches identity: release the one it had.
        socket.data.playerId = null;
        if (previous.socketId === socket.id) {
          previous.socketId = null;
          room.setConnected(previous.id, false);
        }
      }
      if (player) {
        const liveOther =
          player.socketId && player.socketId !== socket.id && io.of('/').sockets.get(player.socketId)?.connected;
        if (liveOther && takeover !== true) {
          // Same browser, new tab, while the original tab is still open: treat as a new visitor.
          sendState(socket);
          broadcast();
          return { ok: true, you: null, code: 'in-use', name: player.name };
        }
        attachPlayer(player);
        sendState(socket);
        return { ok: true, you: youOf(player) };
      }
      sendState(socket);
      broadcast();
      return { ok: true, you: null };
    });

    on('join', ({ name }) => {
      if (!socket.data.hello) return { ok: false, code: 'no-hello', error: 'Still connecting…' };
      if (me()) return { ok: false, code: 'already-joined', error: 'You have already joined.' };
      const res = room.addPlayer(name);
      if (!res.ok) return res;
      attachPlayer(res.player);
      return { ok: true, token: res.player.token, you: youOf(res.player) };
    });

    on('rename', ({ name }) => {
      const p = me();
      return p ? room.rename(p.id, name) : needPlayer();
    });

    on('leave', () => {
      const p = me();
      if (!p) return needPlayer();
      const res = room.removePlayer(p.id);
      if (res.ok) {
        socket.data.playerId = null;
        broadcast();
      }
      return res;
    });

    on('start', () => {
      const p = me();
      return p ? room.startRound(p.id) : needPlayer();
    });

    on('submit', ({ cards }) => {
      const p = me();
      return p ? room.submit(p.id, cards) : needPlayer();
    });

    on('endRound', () => {
      const p = me();
      return p ? room.endRound(p.id) : needPlayer();
    });

    on('resetGame', () => {
      const p = me();
      return p ? room.resetGame(p.id) : needPlayer();
    });

    socket.on('disconnect', () => {
      const p = me();
      if (p && p.socketId === socket.id) {
        p.socketId = null;
        room.setConnected(p.id, false);
      }
      broadcast();
    });
  });

  const timer = setInterval(() => {
    for (const ctx of rooms.values()) ctx.room.tick();
  }, tickMs);
  timer.unref();

  return {
    handle: app,
    io,
    room,
    health() {
      const main = rooms.get(DEFAULT_ROOM).room;
      const here = [...main.players.values()].filter((p) => p.connected).length;
      return {
        rooms: Object.fromEntries([...rooms.values()].map((c) => [c.id, { players: c.room.players.size, phase: c.room.phase }])),
        // One line for the hub's game card.
        summary: here ? `${here} in the room${main.phase === 'round' ? ' · round in progress' : ''}` : 'Room is empty',
        players: here,
      };
    },
    close() {
      clearInterval(timer);
      for (const ctx of rooms.values()) ctx.close();
      return new Promise((resolve) => io.close(() => resolve()));
    },
  };
}

/** A standalone server running only Secret Code (used by the tests). The hub uses attach(). */
export function createServer({ room = new Room(), tickMs = 2000, basePath = '' } = {}) {
  const app = express();
  app.disable('x-powered-by');
  const server = http.createServer(app);
  const game = attach(server, basePath, { room, tickMs });

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, players: room.players.size, phase: room.phase });
  });
  app.use(basePath || '/', game.handle);

  return { app, server, io: game.io, room, close: game.close };
}
