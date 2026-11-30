// Clocks for game engines. Engines never call Date.now() or setTimeout() themselves: they get a
// clock, so the server can pass the real one and tests can drive time with FakeClock.

/** The real clock. Timers are unref'd: the HTTP server keeps the process alive, not a game. */
export const realClock = {
  now: () => Date.now(),
  setTimeout(fn, ms) {
    const t = setTimeout(fn, Math.max(0, ms));
    t.unref?.();
    return t;
  },
  clearTimeout(t) {
    clearTimeout(t);
  },
};

/** A clock that only moves when a test calls advance(ms). Timers fire in time order. */
export class FakeClock {
  constructor(start = 1_000_000) {
    this.t = start;
    this.timers = new Map();
    this.seq = 0;
    this.now = () => this.t;
    this.setTimeout = (fn, ms) => {
      const id = ++this.seq;
      this.timers.set(id, { id, at: this.t + Math.max(0, ms), fn });
      return id;
    };
    this.clearTimeout = (id) => {
      this.timers.delete(id);
    };
  }

  /** Move time forward by `ms`, running every timer that comes due (including ones they set). */
  advance(ms) {
    const end = this.t + ms;
    for (;;) {
      let next = null;
      for (const x of this.timers.values()) {
        if (x.at <= end && (!next || x.at < next.at || (x.at === next.at && x.id < next.id))) next = x;
      }
      if (!next) break;
      this.timers.delete(next.id);
      this.t = next.at;
      next.fn();
    }
    this.t = end;
  }

  /** Number of timers still waiting. */
  get pending() {
    return this.timers.size;
  }
}
