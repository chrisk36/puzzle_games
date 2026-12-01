// Hold Out play screen. State only: the round clock, your own button, the tokens and the last
// announcement. All rule text lives in ../rules.js.
//
// The room is empty: one clock, one button. The clock is thin projected light; the button sits low
// inside a single ring that fills while you hold through the auction (one turn a minute, like a
// clock's sweep), and the rounds played are concentric grooves around it. Tokens are tally marks.
//
// The signature beat: when you let go during an auction, the clock stops dead and is the only
// thing on screen for one second; when a round ends, the winning time is the only thing on screen
// for one second, then the winner's name, then everything else.
//
// The button is held while a pointer (mouse, pen, finger) is down on it or Space is down. Lifting
// the last of those, the window losing focus, or the page being hidden lets go. Letting go is final
// for the round, so the button then stays released until the next round. The server times both.

const PAUSE_MS = 5_000; // the announcement's length (engine PAUSE_MS): the result began at nextAt - this
const STOP_MS = 1_000; // the stopped clock, alone
const NAME_MS = 1_000; // the result: the winner's name joins the time
const REST_MS = 1_600; // the result: everything else comes back
const LAP_MS = 60_000; // the hold ring: one full turn a minute

// The pad's drawing, in a 480 x 480 viewBox: the button, its hold ring, then one groove per round.
const VB = 480;
const C = VB / 2;
const HOLD_R = 152;
const HOLD_LEN = 2 * Math.PI * HOLD_R;
const GROOVE_R = 166; // round 1; each later round sits one step further out
const GROOVE_STEP = 4;

const tenths = (t) => `${Math.floor(t / 10)}.${t % 10}`;
const tokensText = (n) => `${n} ${n === 1 ? 'token' : 'tokens'}`;
const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** A tally's drawn width: 19px a group of five, less the last group's gap, plus the overhang. */
const tallyWidth = (n) => (n ? Math.ceil(n / 5) * 19 + 1 : 0);

/** Tally marks, grouped in fives: four uprights and a stroke across. `fresh` marks the newest.
 * The marks sit right-aligned against the count, like a figure: the first five next to it, each
 * later group further left, so full groups line up from row to row and the tally grows leftward. */
function tally(n, fresh) {
  if (!n) return '';
  const groups = Math.ceil(n / 5);
  const w = groups * 19 - 3;
  const marks = [];
  for (let g = 0; g < groups; g++) {
    const inGroup = Math.min(5, n - g * 5);
    const x0 = (groups - 1 - g) * 19;
    for (let i = 0; i < Math.min(4, inGroup); i++) {
      const x = x0 + 1.5 + (3 - i) * 4;
      const last = fresh && g * 5 + i + 1 === n;
      marks.push(`<line${last ? ' class="new"' : ''} x1="${x}" y1="1" x2="${x}" y2="19" style="--len:18"/>`);
    }
    if (inGroup === 5) {
      const last = fresh && g * 5 + 5 === n;
      marks.push(`<line${last ? ' class="new"' : ''} x1="${x0 - 1.5}" y1="15" x2="${x0 + 15.5}" y2="5" style="--len:20"/>`);
    }
  }
  return `<svg class="ho-tally" viewBox="-2 0 ${w + 4} 20" width="${w + 4}" height="20" aria-hidden="true" focusable="false">${marks.join('')}</svg>`;
}

export function mount(root, ctx) {
  const { h, raw } = ctx;
  const ui = {
    s: null,
    round: null, // the round the local state belongs to
    local: null, // null | 'holding' | 'released': what this screen has sent this round
    sources: new Map(), // what is holding the button now: 'space' or a pointer id -> pointer type
    raf: 0,
    eatClick: false, // the click that follows letting go of a real hold is not a tap on a disabled button
    stop: null, // { text, until }: the clock stopped dead at your release
    stopTimer: 0,
    held: null, // where your hold ring stopped this round: { frac (0..1 of a lap), lapped }, or null
    grooves: null, // grooves drawn, to draw a new one in only when a round ends on screen
    shown: {}, // last painted values, to touch the DOM only on change
  };
  // The "?" by the clock opens the rulebook where this phase is explained.
  const HINT = {
    ready: ['round-flow/one-round', 'One round'],
    countdown: ['actions/let-go', 'Let go'],
    auction: ['the-button/same-tenth', 'Letting go together'],
    result: ['scoring/winning-bid', 'The winning bid'],
  };

  root.innerHTML = h`<div class="ho" data-phase="" data-state="wait" data-beat="">
    <div class="ho-clock">
      <div class="ho-big" role="timer" aria-live="off" data-tone="idle"></div>
      <div class="ho-sub"><span class="ho-sub-text"></span>${raw(ctx.hint('round-flow', 'one-round', 'One round').s)}</div>
    </div>
    <div class="ho-pad">
      <svg class="ho-ring" viewBox="0 0 ${VB} ${VB}" aria-hidden="true" focusable="false">
        <g class="ho-grooves"></g>
        <circle class="ho-track" cx="${C}" cy="${C}" r="${HOLD_R}"/>
        <circle class="ho-arc" cx="${C}" cy="${C}" r="${HOLD_R}" transform="rotate(-90 ${C} ${C})"
          stroke-dasharray="${HOLD_LEN.toFixed(2)} ${(2 * HOLD_LEN).toFixed(2)}" stroke-dashoffset="${HOLD_LEN.toFixed(2)}"/>
      </svg>
      <button class="ho-btn" type="button" aria-pressed="false"><span class="ho-btn-label"></span></button>
    </div>
    <div class="ho-info">
      <section class="ho-last" aria-label="Last round" role="status"></section>
      <section class="panel ho-side" aria-label="Players">
        <div class="ledger-head" aria-hidden="true"><span class="ho-h-seat"></span><span class="ho-h-who">Player</span><span class="ho-h-tok">Tokens</span></div>
        <ul class="ledger ho-ledger"></ul>
      </section>
    </div>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const el = {
    ho: $('.ho'),
    big: $('.ho-big'),
    sub: $('.ho-sub-text'),
    hint: $('.ho-sub .hint'),
    last: $('.ho-last'),
    pad: $('.ho-pad'),
    grooves: $('.ho-grooves'),
    arc: $('.ho-arc'),
    btn: $('.ho-btn'),
    label: $('.ho-btn-label'),
    ledger: $('.ho-ledger'),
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

  /** [state, button label, reason it can't be pressed or null] */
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
    if (me && me.state === 'holding') {
      ctx.act({ type: 'release' });
      if (ui.s?.phase === 'auction') stopClock();
    }
    render();
  }

  /** The signature: the clock stops dead where you let go, alone on screen for a second. */
  function stopClock() {
    const s = ui.s;
    const ms = Math.max(0, ctx.now() - s.auctionAt);
    ui.held = { frac: (ms % LAP_MS) / LAP_MS, lapped: ms >= LAP_MS };
    if (reducedMotion()) return;
    ui.stop = { text: tenths(Math.floor(ms / 100)), until: performance.now() + STOP_MS };
    clearTimeout(ui.stopTimer);
    ui.stopTimer = setTimeout(() => {
      ui.stop = null;
      paintTime();
    }, STOP_MS);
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

  /** Where the result's beat stands: 'cut' (the time alone), 'name' (the winner joins it), '' (all). */
  function resultBeat() {
    const s = ui.s;
    if (!s || s.phase !== 'result' || !s.nextAt || reducedMotion()) return '';
    const since = ctx.now() - (s.nextAt - PAUSE_MS);
    if (since < NAME_MS) return 'cut';
    if (since < REST_MS) return 'name';
    return '';
  }

  /** The beat on screen now: the result's, or the stopped clock after you let go, or none. */
  function beat() {
    const s = ui.s;
    if (s?.phase === 'result') return resultBeat();
    if (s?.phase === 'auction' && ui.stop && performance.now() < ui.stop.until) return 'stop';
    return '';
  }

  /** The parts that move with time: the clock, its label, the hold ring, the beat. Every frame. */
  function loop() {
    paintTime();
    ui.raf = requestAnimationFrame(loop);
  }
  function paintTime() {
    const s = ui.s;
    if (!s) return;
    const now = ctx.now();
    const me = myState();
    const b = beat();
    let big = '';
    let kind = 'clock';
    let tone = 'idle'; // idle | count | lit | watch
    let sub = '';
    let frac = 0;
    let lapped = false; // the ring has gone all the way round once: a minute held
    if (s.phase === 'ready') {
      big = '0.0';
      sub = 'Round clock';
    } else if (s.phase === 'countdown') {
      big = tenths(Math.ceil(Math.max(0, s.countdownEndsAt - now) / 100));
      tone = 'count';
      sub = 'Auction in';
    } else if (s.phase === 'auction') {
      const ms = Math.max(0, now - s.auctionAt);
      sub = 'Round clock';
      if (b === 'stop') {
        big = ui.stop.text;
        tone = 'lit';
      } else {
        big = tenths(Math.floor(ms / 100));
        tone = me?.state === 'holding' ? 'lit' : 'watch';
      }
      if (me?.state === 'holding') [frac, lapped] = [(ms % LAP_MS) / LAP_MS, ms >= LAP_MS];
      else if (ui.held) ({ frac, lapped } = ui.held);
    } else if (s.phase === 'result') {
      const a = s.announcement;
      tone = 'lit';
      if (a && a.winnerId) {
        big = tenths(a.time);
        sub = a.winnerId === ctx.you ? 'You win' : `${ctx.name(a.winnerId)} wins`;
        if (me?.state === 'won') [frac, lapped] = [((a.time * 100) % LAP_MS) / LAP_MS, a.time * 100 >= LAP_MS];
      } else {
        big = 'No winner';
        kind = 'words';
      }
      if (me?.state !== 'won' && ui.held) ({ frac, lapped } = ui.held);
    }
    set('beat', el.ho, 'data-beat', b);
    // A time is digits only (built here, never from a name); its point is drawn narrower in CSS.
    set('big', el.big, 'html', kind === 'clock' ? big.replace('.', '<span class="ho-pt">.</span>') : ctx.esc(big));
    set('kind', el.big, 'data-kind', kind);
    set('tone', el.big, 'data-tone', tone);
    set('sub', el.sub, 'text', sub);
    const off = (HOLD_LEN * (1 - Math.max(0, Math.min(1, frac)))).toFixed(2);
    set('arc', el.arc, 'stroke-dashoffset', off);
    set('lapped', el.ho, 'data-lapped', String(lapped));

    // The auction needs full focus, and so does the winning time: the status bar and footer step back.
    const dim = s.phase === 'auction' || b === 'cut' || b === 'name';
    if (ui.shown.dim !== dim) {
      ui.shown.dim = dim;
      ctx.dimChrome?.(dim);
    }
  }

  /** Everything else: on every state change. */
  function render() {
    const s = ui.s;
    if (!s) return;
    let me = myState();

    // A held button whose round has ended (you won, or the bank ran out) stops sending.
    if (me && me.state !== 'holding' && ui.local === 'holding') {
      ui.local = me.state === 'idle' ? null : 'released';
      if (ui.local === 'released') {
        ui.sources.clear();
        if (s.phase === 'auction' && me.state === 'released') stopClock();
      }
      me = myState();
    }
    if (s.phase !== 'auction') {
      clearTimeout(ui.stopTimer);
      ui.stop = null;
    }

    set('phase', el.ho, 'data-phase', s.phase);
    if (HINT[s.phase] && el.hint.dataset.rules !== HINT[s.phase][0]) {
      const [target, name] = HINT[s.phase];
      el.hint.dataset.rules = target;
      el.hint.setAttribute('aria-label', `Rules: ${name}`);
      el.hint.title = `Rules: ${name}`;
    }

    // The button
    const [state, label, reason] = buttonLook();
    set('state', el.ho, 'data-state', state);
    set('label', el.label, 'text', label);
    el.btn.setAttribute('aria-pressed', String(state === 'holding'));
    if (reason && !canPress()) {
      el.btn.setAttribute('aria-disabled', 'true');
      el.btn.dataset.reason = reason;
      el.btn.title = reason;
    } else {
      el.btn.removeAttribute('aria-disabled');
      delete el.btn.dataset.reason;
      el.btn.removeAttribute('title');
    }

    // One groove per round played. A round that ends on screen draws its groove in.
    const played = s.phase === 'result' || s.phase === 'over' ? s.round : s.round - 1;
    if (ui.grooves !== played) {
      const drawIn = ui.grooves !== null && played === ui.grooves + 1;
      ui.grooves = played;
      const rings = [];
      for (let k = 1; k <= played; k++) {
        const r = GROOVE_R + (k - 1) * GROOVE_STEP;
        const cls = k === played ? `last${drawIn ? ' new' : ''}` : '';
        rings.push(
          `<circle class="${cls}" cx="${C}" cy="${C}" r="${r}" transform="rotate(-90 ${C} ${C})" style="--len:${(2 * Math.PI * r).toFixed(1)}"/>`,
        );
      }
      el.grooves.innerHTML = rings.join('');
    }

    // The last round, beside the button (the result itself is the centre of the screen).
    const a = s.announcement;
    let last = '';
    if (a && s.phase !== 'result') {
      const who = a.winnerId ? (a.winnerId === ctx.you ? 'You' : ctx.name(a.winnerId)) : 'No winner';
      last = h`<span class="label">Round ${a.round}</span>
        <span class="ho-last-who">${who}</span>
        ${a.winnerId ? h`<span class="ho-last-time num">${tenths(a.time)}<small>s</small></span>` : ''}`.s;
    }
    set('last', el.last, 'html', last);

    // Tokens, in seat order: tally marks and the count.
    const justWon = s.phase === 'result' && a && a.round === s.round ? a.winnerId : null;
    set(
      'ledger',
      el.ledger,
      'html',
      s.players
        .map((p, i) => {
          const mine = p.id === ctx.you;
          return h`<li class="${mine ? 'me' : ''}">
            <span class="seatno">${String(i + 1).padStart(2, '0')}</span>
            <span class="who-name" title="${p.name}"><span class="nm">${p.name}</span>${mine ? h`<span class="you">(you)</span>` : ''}</span>
            <span class="ho-marks" style="--tw:${tallyWidth(p.tokens)}px">${raw(tally(p.tokens, p.id === justWon))}</span>
            <span class="score" title="${tokensText(p.tokens)}">${p.tokens}</span>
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
        ui.held = null;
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
      clearTimeout(ui.stopTimer);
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
