// Hold Out play screen. State only: the phase, the countdowns, the round clock, your own button,
// the tokens and the last announcement. All rule text lives in ../rules.js.
//
// The button is held while a pointer (mouse, pen, finger) is down on it or Space is down. Lifting
// the last of those, the window losing focus, or the page being hidden lets go. Letting go is final
// for the round, so the button then stays released until the next round. The server times both.

const READY_MS = 15_000;
const COUNTDOWN_MS = 5_000;
const RING_R = 152; // the ring's radius in the 320 x 320 viewBox
const RING_LEN = 2 * Math.PI * RING_R;

const tenths = (t) => `${Math.floor(t / 10)}.${t % 10}`;
const tokensText = (n) => `${n} ${n === 1 ? 'token' : 'tokens'}`;

export function mount(root, ctx) {
  const { h, raw } = ctx;
  const ui = {
    s: null,
    round: null, // the round the local state belongs to
    local: null, // null | 'holding' | 'released': what this screen has sent this round
    sources: new Map(), // what is holding the button now: 'space' or a pointer id -> pointer type
    raf: 0,
    eatClick: false, // the click that follows letting go of a real hold is not a tap on a disabled button
    shown: {}, // last painted values, to touch the DOM only on change
  };
  // The "?" by the phase opens the rulebook where that phase is explained.
  const HINT = {
    ready: ['round-flow/one-round', 'One round'],
    countdown: ['actions/let-go', 'Let go'],
    auction: ['the-button/same-tenth', 'Letting go together'],
    result: ['scoring/winning-bid', 'The winning bid'],
  };

  root.innerHTML = h`<div class="ho">
    <section class="ho-stage" aria-label="Your button">
      <div class="ho-head">
        <span class="ho-phase" data-phase=""></span>
        ${raw(ctx.hint('round-flow', 'one-round', 'One round').s)}
      </div>
      <div class="ho-readout">
        <div class="ho-big num" role="timer" aria-live="off"></div>
        <div class="ho-sub"></div>
      </div>
      <div class="ho-pad" data-state="wait">
        <svg class="ho-ring" viewBox="0 0 320 320" aria-hidden="true" focusable="false">
          <circle class="ho-track" cx="160" cy="160" r="${RING_R}"/>
          <circle class="ho-arc" cx="160" cy="160" r="${RING_R}" stroke-dasharray="${RING_LEN.toFixed(1)}" stroke-dashoffset="0"/>
        </svg>
        <div class="ho-well">
          <button class="ho-btn" type="button" aria-pressed="false"><span class="ho-btn-label"></span></button>
        </div>
      </div>
    </section>
    <aside class="ho-side">
      <section class="panel ho-ann" aria-labelledby="ho-ann-h">
        <h2 id="ho-ann-h">Last round</h2>
        <p class="ho-ann-text" role="status"></p>
      </section>
      <section class="panel ho-board" aria-labelledby="ho-board-h">
        <h2 id="ho-board-h">Tokens</h2>
        <div class="ho-rounds" aria-label="Rounds"></div>
        <ul class="ho-players"></ul>
      </section>
    </aside>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const el = {
    phase: $('.ho-phase'),
    big: $('.ho-big'),
    sub: $('.ho-sub'),
    pad: $('.ho-pad'),
    arc: $('.ho-arc'),
    btn: $('.ho-btn'),
    label: $('.ho-btn-label'),
    ann: $('.ho-ann-text'),
    rounds: $('.ho-rounds'),
    players: $('.ho-players'),
  };

  // ---- what the button shows ---------------------------------------------------------------------

  /** Your state this round, with what you've just sent layered over the last state from the server. */
  function myState() {
    const s = ui.s;
    if (!s || !s.you) return null;
    const server = s.you.state;
    if (ui.local === 'released' && (server === 'holding' || server === 'idle')) return { state: 'released', releasedIn: s.phase };
    if (ui.local === 'holding' && server === 'idle') return { state: 'holding', releasedIn: null };
    return s.you;
  }

  function canPress() {
    const me = myState();
    return !!(ui.s && ui.s.phase === 'ready' && me && (me.state === 'idle' || me.state === 'holding'));
  }

  /** [state class, button label, reason it can't be pressed or null] */
  function buttonLook() {
    const s = ui.s;
    const me = myState();
    if (!s) return ['wait', '', null];
    if (!me) return ['out', 'Watching', 'You are watching this Main Match.'];
    const st = me.state;
    if (st === 'holding') return ['holding', 'Holding', null];
    if (st === 'won') return ['won', 'Won', 'You won this round.'];
    if (st === 'released') {
      const label = me.releasedIn === 'countdown' ? 'Opted out' : 'Released';
      return ['released', label, 'You let go this round.'];
    }
    if (st === 'out') return ['out', 'Sitting out', 'This round started without you.'];
    if (s.phase === 'ready') return ['ready', 'Hold', null];
    return ['wait', 'Next round', 'The next round has not started yet.'];
  }

  // ---- holding and letting go --------------------------------------------------------------------

  function down(src, type) {
    if (!canPress()) return false;
    ui.sources.set(src, type);
    if (ui.local !== 'holding') {
      ui.local = 'holding';
      const round = ui.round;
      ctx.act({ type: 'press' }).then((res) => {
        if (!res.ok && ui.round === round && ui.local === 'holding') {
          ui.local = null;
          ui.sources.clear();
          render();
        }
      });
    }
    render();
    return true;
  }

  function up(src) {
    if (!ui.sources.delete(src)) return;
    if (ui.sources.size === 0) letGo();
  }

  function letGo() {
    ui.sources.clear();
    if (ui.local !== 'holding') return;
    const me = myState();
    ui.local = 'released';
    if (me && me.state === 'holding') ctx.act({ type: 'release' });
    render();
  }

  const isTyping = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

  const onPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    ui.eatClick = false;
    if (down(`p${e.pointerId}`, e.pointerType)) {
      ui.eatClick = true;
      try {
        el.btn.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is already gone */
      }
    } else if (e.pointerType === 'touch' && el.btn.dataset.reason) {
      // Touch gets no click here (touchstart is cancelled), so say why right away.
      ctx.toast(el.btn.dataset.reason);
    }
  };
  const onClickCapture = (e) => {
    if (ui.eatClick && el.btn.contains(e.target)) {
      e.stopPropagation();
      e.preventDefault();
    }
    ui.eatClick = false;
  };
  const onPointerUp = (e) => up(`p${e.pointerId}`);
  const onTouchStart = (e) => {
    // No scrolling, zooming or long-press menu while holding.
    e.preventDefault();
  };
  const onTouchEnd = (e) => {
    if (e.targetTouches.length) return;
    for (const [src, type] of [...ui.sources]) if (type === 'touch') up(src);
  };
  const onKeyDown = (e) => {
    if (e.code !== 'Space' && e.key !== ' ') return;
    if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!ui.s?.you) return;
    e.preventDefault(); // no page scroll, no clicking whatever has focus
    if (e.repeat) return;
    down('space', 'key');
  };
  const onKeyUp = (e) => {
    if (e.code !== 'Space' && e.key !== ' ') return;
    if (isTyping(e.target)) return;
    if (!ui.s?.you) return;
    e.preventDefault();
    up('space');
  };
  const onBlur = () => letGo();
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') letGo();
  };
  const onContextMenu = (e) => e.preventDefault();

  el.btn.addEventListener('pointerdown', onPointerDown);
  el.btn.addEventListener('pointerup', onPointerUp);
  el.btn.addEventListener('pointercancel', onPointerUp);
  el.btn.addEventListener('lostpointercapture', onPointerUp);
  el.btn.addEventListener('touchstart', onTouchStart, { passive: false });
  el.btn.addEventListener('touchend', onTouchEnd);
  el.btn.addEventListener('touchcancel', onTouchEnd);
  el.btn.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('click', onClickCapture, true);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', onBlur);
  window.addEventListener('pagehide', onBlur);
  document.addEventListener('visibilitychange', onVisibility);

  // ---- painting --------------------------------------------------------------------------------

  const set = (key, node, prop, value) => {
    if (ui.shown[key] === value) return;
    ui.shown[key] = value;
    if (prop === 'text') node.textContent = value;
    else if (prop === 'html') node.innerHTML = value;
    else node.setAttribute(prop, value);
  };

  /** The parts that move with time: the big number, its label and the ring. Runs every frame. */
  function loop() {
    paintTime();
    ui.raf = requestAnimationFrame(loop);
  }
  function paintTime() {
    const s = ui.s;
    if (!s) return;
    const now = ctx.now();
    let big = '';
    let sub = '';
    let frac = 0;
    let bigKind = 'clock';
    if (s.phase === 'ready') {
      const left = Math.max(0, s.readyEndsAt - now);
      big = String(Math.ceil(left / 1000));
      sub = 'Countdown in';
      frac = left / READY_MS;
    } else if (s.phase === 'countdown') {
      const left = Math.max(0, s.countdownEndsAt - now);
      big = String(Math.ceil(left / 1000));
      sub = 'Auction in';
      frac = left / COUNTDOWN_MS;
    } else if (s.phase === 'auction') {
      const ms = Math.max(0, now - s.auctionAt);
      big = tenths(Math.floor(ms / 100));
      sub = 'Round clock';
      frac = (ms % 1000) / 1000;
    } else if (s.phase === 'result') {
      const a = s.announcement;
      if (a && a.winnerId) {
        big = tenths(a.time);
        sub = a.winnerId === ctx.you ? 'You win' : `${ctx.name(a.winnerId)} wins`;
      } else {
        big = 'No winner';
        bigKind = 'words';
        sub = `Round ${s.round}`;
      }
      frac = 1;
    }
    set('big', el.big, 'text', big);
    set('bigKind', el.big, 'data-kind', bigKind);
    set('sub', el.sub, 'text', sub);
    const off = (RING_LEN * (1 - Math.max(0, Math.min(1, frac)))).toFixed(1);
    set('arc', el.arc, 'stroke-dashoffset', off);
  }

  /** Everything else: on every state change. */
  function render() {
    const s = ui.s;
    if (!s) return;
    const me = myState();

    // A held button whose round has ended (you won, or the bank ran out) stops sending.
    if (me && me.state !== 'holding' && ui.local === 'holding') {
      ui.local = me.state === 'idle' ? null : 'released';
      if (ui.local === 'released') ui.sources.clear();
    }

    // The auction needs full focus: the status bar and footer step back.
    if (ui.shown.dim !== (s.phase === 'auction')) {
      ui.shown.dim = s.phase === 'auction';
      ctx.dimChrome?.(ui.shown.dim);
    }

    set('phase', el.phase, 'text', { ready: 'Ready', countdown: 'Countdown', auction: 'Auction', result: 'Result', over: 'Over' }[s.phase] || '');
    set('phaseAttr', el.phase, 'data-phase', s.phase);
    const hint = root.querySelector('.ho-head .hint');
    if (hint && HINT[s.phase] && hint.dataset.rules !== HINT[s.phase][0]) {
      const [target, name] = HINT[s.phase];
      hint.dataset.rules = target;
      hint.setAttribute('aria-label', `Rules: ${name}`);
      hint.title = `Rules: ${name}`;
    }

    const [cls, label, reason] = buttonLook();
    el.pad.dataset.state = cls;
    el.pad.dataset.phase = s.phase;
    set('label', el.label, 'text', label);
    el.btn.setAttribute('aria-pressed', String(cls === 'holding'));
    if (reason && !canPress()) {
      el.btn.setAttribute('aria-disabled', 'true');
      el.btn.dataset.reason = reason;
      el.btn.title = reason;
    } else {
      el.btn.removeAttribute('aria-disabled');
      delete el.btn.dataset.reason;
      el.btn.removeAttribute('title');
    }

    // Last announcement
    const a = s.announcement;
    let ann = '';
    if (!a) ann = h`<span class="muted">None yet</span>`.s;
    else if (a.winnerId) {
      const who = a.winnerId === ctx.you ? h`You` : h`${ctx.name(a.winnerId)}`;
      ann = h`<span class="ho-ann-round">Round ${a.round}</span><span class="ho-ann-who">${who}</span><span class="ho-ann-time num">${tenths(a.time)} s</span>`.s;
    } else {
      ann = h`<span class="ho-ann-round">Round ${a.round}</span><span class="ho-ann-who">No winner</span>`.s;
    }
    set('ann', el.ann, 'html', ann);
    el.ann.parentElement.classList.toggle('fresh', s.phase === 'result');

    // Rounds: done, now, to come
    const pips = [];
    for (let i = 1; i <= s.rounds; i++) {
      const done = i < s.round || (i === s.round && s.phase === 'result');
      pips.push(h`<i class="${done ? 'done' : i === s.round ? 'now' : ''}"></i>`.s);
    }
    set('rounds', el.rounds, 'html', h`<span class="ho-rounds-text num">Round ${s.round} of ${s.rounds}</span><span class="ho-pips" aria-hidden="true">${raw(pips.join(''))}</span>`.s);
    el.rounds.setAttribute('aria-label', `Round ${s.round} of ${s.rounds}`);

    // Tokens, in seat order
    const top = Math.max(0, ...s.players.map((p) => p.tokens));
    const justWon = s.phase === 'result' && a && a.round === s.round ? a.winnerId : null;
    set(
      'players',
      el.players,
      'html',
      s.players
        .map((p) => {
          const mine = p.id === ctx.you;
          return h`<li class="${mine ? 'me' : ''} ${p.id === justWon ? 'won' : ''} ${top > 0 && p.tokens === top ? 'lead' : ''}">
            <span class="ho-pname">${p.name}${mine ? h` <span class="muted">(you)</span>` : ''}</span>
            ${p.id === justWon ? h`<span class="ho-plus num">+1</span>` : ''}
            <span class="ho-tok num" title="${tokensText(p.tokens)}"><i aria-hidden="true"></i>${p.tokens}</span>
          </li>`.s;
        })
        .join(''),
    );
  }

  ui.raf = requestAnimationFrame(loop);

  return {
    update(game) {
      if (game.round !== ui.round) {
        // A new round: a fresh press is needed, even if something is still down.
        ui.round = game.round;
        ui.local = null;
        ui.sources.clear();
      }
      ui.s = game;
      // The server has you holding but nothing here is down (another tab, a lost event): let go.
      if (game.you?.state === 'holding' && ui.local === null && ui.sources.size === 0) {
        ui.local = 'holding';
        letGo();
      }
      render();
      paintTime();
    },
    unmount() {
      cancelAnimationFrame(ui.raf);
      if (ui.shown.dim) ctx.dimChrome?.(false);
      el.btn.removeEventListener('pointerdown', onPointerDown);
      el.btn.removeEventListener('pointerup', onPointerUp);
      el.btn.removeEventListener('pointercancel', onPointerUp);
      el.btn.removeEventListener('lostpointercapture', onPointerUp);
      el.btn.removeEventListener('touchstart', onTouchStart);
      el.btn.removeEventListener('touchend', onTouchEnd);
      el.btn.removeEventListener('touchcancel', onTouchEnd);
      el.btn.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('click', onClickCapture, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      root.innerHTML = '';
    },
  };
}
