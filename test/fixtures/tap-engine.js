// A tiny game for testing the room system: players take turns tapping; 10 s per turn, and the
// timeout default is a tap. Three laps and it's over. Away players tap at once.
export const TURN_MS = 10_000;

export function createMatch({ seats, settings, clock, onChange }) {
  const order = seats.map((s) => s.id);
  const taps = Object.fromEntries(order.map((id) => [id, 0]));
  const presence = Object.fromEntries(order.map((id) => [id, 'here']));
  const laps = settings.laps ?? 3;
  let turn = 0;
  let deadline = null;
  let timer = null;
  let over = false;
  const log = [];

  function schedule() {
    clock.clearTimeout(timer);
    if (over) return (deadline = null);
    const id = order[turn % order.length];
    if (presence[id] === 'away') {
      // Owed by someone who's away: resolve now (async, like a real engine's timer).
      deadline = clock.now();
      timer = clock.setTimeout(() => tap(id, 'away'), 0);
      return;
    }
    deadline = clock.now() + TURN_MS;
    timer = clock.setTimeout(() => tap(id, 'timeout'), TURN_MS);
  }
  function tap(id, how) {
    taps[id]++;
    log.push(`${id}:${how}`);
    turn++;
    if (turn >= order.length * laps) over = true;
    schedule();
    onChange();
  }
  schedule();

  return {
    get over() {
      return over;
    },
    log,
    view(you) {
      const actor = over ? null : order[turn % order.length];
      return { taps, hud: { phase: over ? 'over' : 'tap', label: 'Tapping', deadline, actor, waiting: null, yourTurn: actor === you } };
    },
    act(you, action) {
      if (action?.type !== 'tap') return { ok: false, error: 'Unknown action.' };
      if (over || order[turn % order.length] !== you) return { ok: false, error: 'Not your turn.' };
      tap(you, 'tap');
      return { ok: true };
    },
    presence(id, state) {
      if (!(id in presence)) return;
      presence[id] = state;
      if (state === 'away' && !over && order[turn % order.length] === id) schedule();
    },
    results() {
      return {
        columns: [{ key: 'taps', label: 'Taps' }],
        rows: order.map((id, i) => ({ id, place: i + 1, taps: taps[id] })),
      };
    },
    dispose() {
      clock.clearTimeout(timer);
    },
  };
}
