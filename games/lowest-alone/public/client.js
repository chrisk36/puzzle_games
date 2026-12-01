// Lowest Alone play screen. State only: your hand (1–8: in hand, in your holding box, discarded),
// your LEFT and RIGHT trays, the count (every played card on the 1–8 line, struck or stamped), the
// round record and the players' ledger. All rule text lives in ../rules.js.
//
// The signature: when the choices turn up, a ruled line strikes through each cancelled number,
// lowest first, one after another; then a ring is stamped onto the winning card. It runs once per
// round, on the count and on the ledger together, and is instant under prefers-reduced-motion.

const NUMS = [1, 2, 3, 4, 5, 6, 7, 8];
const SIDES = ['left', 'right'];
const SIDE = { left: 'Left', right: 'Right' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const pad2 = (n) => String(n).padStart(2, '0');

// Timings of the signature, in ms after the choices turn up.
const SIG = { first: 550, gap: 380, stamp: 140, still: 4200 };
const RING_ICON = '<svg class="la-ring" viewBox="0 0 14 14" aria-hidden="true" focusable="false"><circle cx="7" cy="7" r="5.25"/></svg>';

export function mount(root, ctx) {
  const { h, raw } = ctx;
  const ui = {
    s: null,
    room: null,
    round: null,
    left: null, // local placement before Lock in
    right: null,
    picked: null, // a hand card waiting for a slot (both slots full)
    armed: null, // an empty slot waiting for a card
    last: null, // the slot a card was just dropped into by a tap on the card
    sending: false,
    choosing: null,
    flipped: null, // round whose slips have already turned over
    seen: null, // { round, t0 }: when this round's result first showed here
    sig: {},
    stampAt: null, // a re-render timed for the moment the stamp lands
  };

  root.innerHTML = h`<div class="la">
    <section class="la-main" aria-label="Table">
      <div class="la-record">
        <span class="label">Rounds</span>
        <ol class="la-track" aria-label="Rounds"></ol>
      </div>
      <div class="la-body">
      <div class="la-stage">
        <div class="la-select" hidden>
          <div class="la-trays">
            <div class="la-tray-col"><span class="label">Left</span><button type="button" class="la-tray" data-slot="left"></button></div>
            <div class="la-tray-col"><span class="label">Right</span><button type="button" class="la-tray" data-slot="right"></button></div>
          </div>
          <button type="button" class="btn primary lg la-lock">Lock in</button>
        </div>
        <div class="la-choose" role="group" aria-label="Choose your card" hidden>
          <div class="la-trays">
            <div class="la-tray-col"><span class="label">Left</span><div class="la-tray" data-side="left" aria-hidden="true"></div><button type="button" class="btn lg la-play" data-side="left"></button></div>
            <div class="la-tray-col"><span class="label">Right</span><div class="la-tray" data-side="right" aria-hidden="true"></div><button type="button" class="btn lg la-play" data-side="right"></button></div>
          </div>
        </div>
        <div class="la-count" hidden>
          <div class="la-verdict" role="status"></div>
          <ol class="la-line" aria-label="Played numbers, 1 to 8"></ol>
        </div>
      </div>
      <div class="la-hand" role="group" aria-label="Your hand, 1 to 8"></div>
      </div>
    </section>
    <section class="panel la-side" aria-label="Players">
      <div class="ledger-head la-lhead" aria-hidden="true">
        <span class="la-c-seat"></span><span class="la-c-who">Player</span><span class="la-c-dot"></span>
        <span class="la-c-slips">Placed</span><span class="la-c-box">Box</span><span class="la-c-held">Hand</span>
        <span class="la-c-tok">Tokens</span><span class="la-c-score">Score</span>
      </div>
      <ul class="ledger la-ledger"></ul>
    </section>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const handEl = $('.la-hand');
  const cardEls = NUMS.map((n) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'la-card';
    b.dataset.n = String(n);
    b.innerHTML = `<span class="la-pos"><span class="la-tile"><b>${n}</b></span><i class="la-bar" aria-hidden="true"></i></span><span class="la-cap"></span>`;
    handEl.appendChild(b);
    return b;
  });
  const slotEls = { left: $('.la-select [data-slot="left"]'), right: $('.la-select [data-slot="right"]') };
  const trayEls = { left: $('.la-choose .la-tray[data-side="left"]'), right: $('.la-choose .la-tray[data-side="right"]') };
  const playEls = { left: $('.la-play[data-side="left"]'), right: $('.la-play[data-side="right"]') };
  const lockEl = $('.la-lock');

  // ---- helpers ---------------------------------------------------------------------------------

  const you = () => ui.s?.you || null;
  const myRow = () => ui.s?.players.find((p) => p.id === ctx.you) || null;
  const canPlace = () => !!(ui.s && ui.s.phase === 'select' && you() && !you().sel && !ui.sending);
  const canChoose = () => !!(ui.s && ui.s.phase === 'choose' && you() && you().sel && !you().choice && !ui.sending);
  const statusOf = (n) => (you().hand.includes(n) ? 'hand' : myRow()?.box === n ? 'box' : 'used');
  const nameOf = (id) => (id === ctx.you ? 'You' : ctx.name(id));
  const bigTile = (n) => (n == null ? '' : h`<span class="la-tile"><b>${n}</b></span>`.s);

  function setDisabled(el, why) {
    if (why) {
      el.setAttribute('aria-disabled', 'true');
      el.dataset.reason = why;
      el.title = why;
    } else {
      el.removeAttribute('aria-disabled');
      delete el.dataset.reason;
      el.removeAttribute('title');
    }
  }
  function setHtml(key, el, html) {
    if (ui.sig[key] === html) return false;
    ui.sig[key] = html;
    el.innerHTML = html;
    return true;
  }

  /**
   * The signature's clock for this round's result: ms since it first showed here, or null once it
   * has finished (then everything renders still). Re-renders mid-way keep its place: each delay is
   * given relative to now, so a negative one picks the animation up where it was.
   */
  function sigClock(s) {
    if (s.phase !== 'result' || !s.result) return null;
    if (!ui.seen || ui.seen.round !== s.round) ui.seen = { round: s.round, t0: performance.now() };
    const t = performance.now() - ui.seen.t0;
    return t < SIG.still ? t : null;
  }
  /** When each mark lands: strikes on the cancelled numbers, lowest first; then the stamp. */
  function marks(res) {
    const order = [...res.cancelled].sort((a, b) => a - b);
    const strike = new Map(order.map((n, i) => [n, SIG.first + i * SIG.gap]));
    const stamp = SIG.first + order.length * SIG.gap + (order.length ? SIG.stamp : 0);
    return { strike, stamp };
  }
  /** Markup for the strike or the stamp on a card, animated while the signature runs. */
  function markHtml(kind, at, t) {
    const live = t != null;
    const style = live ? ` style="--d:${Math.round(at - t)}ms"` : '';
    return `<i class="la-${kind}${live ? ' go' : ''}"${style} aria-hidden="true"></i>`;
  }
  /** Class and style for something that only appears once the stamp has landed. */
  const lands = (m, t) => (t == null ? { cls: '', style: '' } : { cls: ' go', style: `--d:${Math.round(m.stamp - t)}ms` });
  /** A number the win changes: the old value stays up until the stamp lands. */
  function swapHtml(was, now, m, t) {
    if (t == null || was === now) return h`${now}`;
    const l = lands(m, t);
    return h`<span class="la-swap${l.cls}" style="${l.style}"><span class="la-was" aria-hidden="true">${was}</span><span class="la-now">${now}</span></span>`;
  }

  // ---- actions -----------------------------------------------------------------------------------

  // Placing: tapping a card fills LEFT, then RIGHT. Tapping the other (empty) tray right after
  // moves that card there ("card, then tray"); tapping an empty tray first readies it ("tray,
  // then card"). With both trays full, a tapped card waits for the tray it should replace. A
  // placed card or a filled tray, tapped again, comes back out.
  function tapCard(n) {
    if (!canPlace() || statusOf(n) !== 'hand') return;
    const inSlot = ui.left === n ? 'left' : ui.right === n ? 'right' : null;
    ui.last = null;
    if (inSlot) {
      ui[inSlot] = null;
      ui.picked = null;
    } else if (ui.picked === n) {
      ui.picked = null;
    } else {
      const target = ui.armed || (ui.left == null ? 'left' : ui.right == null ? 'right' : null);
      if (target) {
        ui[target] = n;
        if (!ui.armed) ui.last = target;
        ui.armed = null;
        ui.picked = null;
      } else ui.picked = n;
    }
    render();
  }

  function tapSlot(side) {
    if (!canPlace()) return;
    const other = side === 'left' ? 'right' : 'left';
    if (ui.picked != null) {
      ui[side] = ui.picked;
      ui.picked = null;
      ui.armed = null;
    } else if (ui.last === other && ui[side] == null) {
      ui[side] = ui[other];
      ui[other] = null;
    } else if (ui[side] != null) {
      ui[side] = null;
      ui.armed = side;
    } else {
      ui.armed = ui.armed === side ? null : side;
    }
    ui.last = null;
    render();
  }

  async function lock() {
    if (!canPlace() || ui.left == null || ui.right == null) return;
    ui.sending = true;
    render();
    await ctx.act({ type: 'select', left: ui.left, right: ui.right });
    ui.sending = false;
    render();
  }

  async function choose(side) {
    if (!canChoose()) return;
    ui.sending = true;
    ui.choosing = side;
    render();
    await ctx.act({ type: 'choose', side });
    ui.sending = false;
    ui.choosing = null;
    render();
  }

  function onClick(e) {
    const card = e.target.closest('.la-card');
    if (card) return tapCard(Number(card.dataset.n));
    const slot = e.target.closest('[data-slot]');
    if (slot) return tapSlot(slot.dataset.slot);
    if (e.target.closest('.la-lock')) return lock();
    const play = e.target.closest('[data-side]');
    if (play) return choose(play.dataset.side);
  }
  root.addEventListener('click', onClick);

  // The names under the count: when any of them is too long for its column, every column shows the
  // players' seat numbers instead (the ledger's numbers), so no name is cut short. Checked whenever
  // the count changes or the table changes width (the rulebook drawer docking beside it).
  const lineEl = $('.la-line');
  function fitNames() {
    if (!lineEl.offsetWidth) return;
    lineEl.classList.remove('by-seat');
    lineEl.classList.add('la-measure');
    const over = [...lineEl.querySelectorAll('.la-names li')].some((el) => el.scrollWidth > el.clientWidth);
    lineEl.classList.remove('la-measure');
    lineEl.classList.toggle('by-seat', over);
  }
  let lineW = 0;
  const lineWatch =
    typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => {
          if (lineEl.offsetWidth === lineW) return;
          lineW = lineEl.offsetWidth;
          fitNames();
        })
      : null;
  lineWatch?.observe(lineEl);

  // The board fills the screen under the status bar. The room page records the bar's height on each
  // update; follow it between updates too (it wraps when the rulebook drawer narrows the page).
  const hudEl = document.getElementById('hud');
  const hudWatch =
    hudEl && typeof ResizeObserver === 'function' ? new ResizeObserver(() => root.style.setProperty('--la-top', `${hudEl.offsetHeight}px`)) : null;
  hudWatch?.observe(hudEl);

  // ---- render ------------------------------------------------------------------------------------

  function render() {
    const s = ui.s;
    if (!s) return;
    const me = you();
    const t = sigClock(s);
    const m = s.phase === 'result' && s.result ? marks(s.result) : null;
    // the ledger's rows share the height under the status bar between the players (client.css)
    root.style.setProperty('--la-n', String(s.players.length));
    // The winner's ledger line takes a line of its own, so it is added only once the stamp has
    // landed (held back but laid out, it would shift their row and give the result away).
    clearTimeout(ui.stampAt);
    if (t != null && t < m.stamp) ui.stampAt = setTimeout(render, m.stamp - t + 16);
    // the stage: your trays while you place and choose; otherwise the count on the 1–8 line
    const stage = me && (s.phase === 'select' || s.phase === 'choose') ? s.phase : 'count';
    handEl.hidden = !me;
    if (me) renderHand(s, me);
    renderSelect(s, me, stage === 'select');
    renderChoose(s, me, stage === 'choose');
    renderCount(s, stage === 'count', m, t);
    renderTrack(s, m, t);
    renderLedger(s, m, t);
  }

  function renderHand(s, me) {
    const placing = canPlace();
    const shown = me.sel || (s.phase === 'select' ? { left: ui.left, right: ui.right } : null);
    const onTable = s.phase === 'select' || s.phase === 'choose' ? shown : null;
    for (const n of NUMS) {
      const el = cardEls[n - 1];
      const st = statusOf(n);
      const side = onTable ? (onTable.left === n ? 'left' : onTable.right === n ? 'right' : null) : null;
      const picked = placing && ui.picked === n;
      el.className = `la-card is-${st}${side ? ' placed' : ''}${picked ? ' picked' : ''}`;
      el.querySelector('.la-cap').textContent = side ? SIDE[side] : st === 'box' ? 'Box' : st === 'used' ? 'Used' : '';
      el.setAttribute('aria-pressed', String(!!side || picked));
      el.setAttribute('aria-label', `${n}${side ? `, ${SIDE[side].toLowerCase()} tray` : st === 'box' ? ', in your holding box' : st === 'used' ? ', discarded' : ''}`);
      if (st === 'box') setDisabled(el, 'In your holding box this round.');
      else if (st === 'used') setDisabled(el, 'Discarded until the next cycle.');
      else setDisabled(el, null);
      el.disabled = st === 'hand' && !placing;
    }
  }

  function renderSelect(s, me, on) {
    const box = $('.la-select');
    box.hidden = !on;
    if (!on) return;
    const locked = !!me.sel;
    const placing = canPlace();
    for (const side of SIDES) {
      const el = slotEls[side];
      const n = locked ? me.sel[side] : ui[side];
      setHtml(`tray-${side}`, el, bigTile(n));
      el.className = `la-tray${n == null ? ' empty' : ''}${placing && ui.armed === side ? ' armed' : ''}${locked ? ' locked' : ''}`;
      el.disabled = !placing;
      el.setAttribute('aria-label', `${SIDE[side]} tray: ${n == null ? 'empty' : n}`);
    }
    if (locked) {
      lockEl.textContent = 'Locked in';
      lockEl.classList.remove('primary');
      setDisabled(lockEl, 'Waiting for the other players.');
    } else {
      lockEl.classList.add('primary');
      lockEl.textContent = ui.sending ? 'Locking in' : 'Lock in';
      const missing = (ui.left == null) + (ui.right == null);
      setDisabled(lockEl, ui.sending ? 'Sending.' : missing ? `Place ${plural(missing, 'more card', 'more cards')}.` : null);
    }
  }

  function renderChoose(s, me, on) {
    const box = $('.la-choose');
    box.hidden = !on;
    if (!on) return;
    const open = canChoose();
    for (const side of SIDES) {
      const n = me.sel[side];
      const chosen = me.choice === side || ui.choosing === side;
      const other = !!(me.choice || ui.choosing) && !chosen;
      setHtml(`ctray-${side}`, trayEls[side], bigTile(n));
      trayEls[side].className = `la-tray${chosen ? ' chosen' : ''}${other ? ' other' : ''}${open ? ' open' : ''}`;
      const btn = playEls[side];
      btn.textContent = `${chosen ? 'Playing' : 'Play'} ${n}`;
      btn.classList.toggle('chosen', chosen);
      btn.setAttribute('aria-pressed', String(chosen));
      setDisabled(btn, open ? null : me.choice ? 'Your choice is in.' : 'Sending.');
    }
  }

  function renderCount(s, on, m, t) {
    const box = $('.la-count');
    box.hidden = !on;
    if (!on) return;
    const res = m ? s.result : null;
    const tally = new Map((res?.tally || []).map((x) => [x.number, x]));

    let verdict = '';
    if (res) {
      const l = lands(m, t);
      // a heading in display caps: no full stop
      const head = res.winner ? `${nameOf(res.winner)} ${res.winner === ctx.you ? 'win' : 'wins'}` : 'No winner';
      const sub = res.winner
        ? h`<span class="num">+${res.number}</span> ${res.number === 1 ? 'point' : 'points'}, <span class="num">+1</span> token`
        : h`Every number is cancelled.`;
      verdict = h`<div class="la-v${l.cls}" style="${l.style}"><p class="la-v-head">${head}${raw(
        ctx.hint('scoring', 'resolve', 'Resolve').s,
      )}</p><p class="la-v-sub">${sub}</p></div>`.s;
    }
    setHtml('verdict', $('.la-verdict'), verdict);

    const seatNo = new Map(s.players.map((p, i) => [p.id, i + 1]));
    const cols = NUMS.map((n) => {
      const x = tally.get(n);
      if (!x) return h`<li class="la-col" aria-label="${n}: not played"><span class="la-spot"><span class="la-print">${n}</span></span></li>`;
      const win = res.number === n;
      const k = x.ids.length;
      const label = `${n}: ${x.ids.map(nameOf).join(', ')}${x.cancelled ? `, cancelled` : win ? ', wins' : ''}`;
      // the names under a number change with its mark: greyed when struck, lit when stamped
      const markAt = x.cancelled ? m.strike.get(n) : win ? m.stamp : null;
      const nameGo = t != null && markAt != null ? ' go' : '';
      const nameStyle = nameGo ? `--d:${Math.round(markAt - t)}ms` : '';
      const under = Array.from({ length: Math.min(k, 6) - 1 }, (_, i) => h`<i class="la-under" style="--k:${i + 1}"></i>`);
      return h`<li class="la-col played${x.cancelled ? ' x' : ''}${win ? ' win' : ''}" aria-label="${label}">
        <span class="la-spot">${under}<span class="la-tile"><b>${n}</b>${raw(x.cancelled ? markHtml('strike', m.strike.get(n), t) : '')}${raw(
          win ? markHtml('stamp', m.stamp, t) : '',
        )}</span></span>
        <ol class="la-names${nameGo}" style="${nameStyle}">${x.ids.map(
          (id) => h`<li class="${id === ctx.you ? 'me' : ''}" title="${ctx.name(id)}"><span class="la-nm">${nameOf(id)}</span><span class="la-sn">${pad2(seatNo.get(id))}</span></li>`,
        )}</ol>
      </li>`;
    });
    if (setHtml('line', lineEl, h`${cols}`.s)) fitNames();
  }

  function renderTrack(s, m, t) {
    const hist = new Map(s.history.map((x) => [x.round, x]));
    const cycles = Math.ceil(s.rounds / s.cycleLength);
    const html = Array.from({ length: cycles }, (_, c) => {
      const cells = Array.from({ length: s.cycleLength }, (_, i) => {
        const r = c * s.cycleLength + i + 1;
        const x = hist.get(r);
        const now = r === s.round;
        let cls = 'future';
        let title = `Round ${r}`;
        if (x && x.winner) {
          cls = x.winner === ctx.you ? 'won mine' : 'won';
          title = `Round ${r}: ${nameOf(x.winner)} won with ${x.number}`;
        } else if (x) {
          cls = 'none';
          title = `Round ${r}: no winner`;
        } else if (now) title = `Round ${r}: now`;
        // this round's result lands with the stamp
        const l = now && m ? lands(m, t) : { cls: '', style: '' };
        const mark = x ? (x.winner ? h`<span class="la-chip${l.cls}" style="${l.style}"><b>${x.number}</b></span>` : h`<i class="la-x${l.cls}" style="${l.style}"></i>`) : '';
        return h`<li class="${cls}${now ? ' now' : ''}" title="${title}" aria-label="${title}">${mark}</li>`;
      });
      return h`<li class="la-cyc${c + 1 === s.cycle ? ' cur' : ''}"><ol>${cells}</ol></li>`;
    });
    setHtml('track', $('.la-track'), h`${html}`.s);
  }

  function renderLedger(s, m, t) {
    const flip = s.phase === 'choose' && ui.flipped !== s.round;
    const res = s.phase === 'result' ? s.result : null;
    const html = s.players.map((p, i) => rowHtml(s, p, i, flip, res, m, t)).join('');
    if (setHtml('ledger', $('.la-ledger'), html) && flip) ui.flipped = s.round;
  }

  function rowHtml(s, p, i, flip, res, m, t) {
    const seat = ctx.seat(p.id);
    const mine = p.id === ctx.you;
    const won = !!res && res.winner === p.id;
    const landed = won && (t == null || t >= m.stamp);
    const cancelled = !!res && p.played != null && res.cancelled.includes(p.played);
    const conn = seat?.left ? 'Left room' : seat && !seat.connected ? (seat.away ? 'Away' : 'Reconnecting') : '';
    const random = p.random.cards || p.random.choice;
    const l = landed ? lands(m, t) : null;
    const subs = [
      landed && h`<span class="la-lands${l.cls}" style="${l.style}">Wins <span class="num la-gain">+${res.number}</span></span>`,
      conn && h`<span>${conn}</span>`,
      random && h`<span>Random</span>`,
    ].filter(Boolean);
    const sub = subs.flatMap((x, k) => (k ? [' · ', x] : [x]));
    const done = (s.phase === 'select' || s.phase === 'choose') && p.done;

    let slips;
    let slipsLabel;
    if (s.phase === 'select') {
      slips = SIDES.map(() => h`<span class="la-slip ${p.done ? 'back' : 'none'}"></span>`);
      slipsLabel = p.done ? 'locked in' : 'not placed yet';
    } else if (p.cards) {
      slips = SIDES.map((side) => {
        const n = p.cards[side];
        let cls = flip ? 'flip' : '';
        let marksHtml = '';
        if (res) {
          if (p.choice === side) {
            cls += ' played';
            if (cancelled) marksHtml = markHtml('strike', m.strike.get(n), t);
            else if (won) marksHtml = markHtml('stamp', m.stamp, t);
          } else cls += ' other';
        } else if (mine && you()?.choice === side) cls += ' mine-pick';
        return h`<span class="la-slip ${cls}"><b>${n}</b>${raw(marksHtml)}</span>`;
      });
      slipsLabel = `left ${p.cards.left}, right ${p.cards.right}${res ? `; played ${p.played}${cancelled ? ', cancelled' : won ? ', wins' : ''}` : ''}`;
    } else {
      slips = SIDES.map(() => h`<span class="la-slip none"></span>`);
      slipsLabel = '';
    }

    const held = NUMS.map((n) => h`<i class="${p.discards.includes(n) || p.box === n ? '' : 'in'}">${n}</i>`);
    const heldLabel = NUMS.filter((n) => !p.discards.includes(n) && p.box !== n).join(', ');

    return h`<li class="${mine ? 'me' : ''}${landed ? ' won' : ''}${conn ? ' off' : ''}">
      <span class="seatno">${pad2(i + 1)}</span>
      <span class="la-who"><span class="who-name" title="${p.name}"><span class="nm">${p.name}</span>${mine ? h`<span class="you">(you)</span>` : ''}</span>${
        subs.length ? h`<span class="sub">${sub}</span>` : ''
      }</span>
      <span class="la-c-dot">${done ? h`<span class="dot" title="${s.phase === 'select' ? 'Locked in' : 'Chosen'}"></span>` : ''}</span>
      <span class="la-c-slips la-slips" aria-label="${slipsLabel}">${slips}</span>
      <span class="la-c-box" aria-label="${p.box == null ? 'Box empty' : `Box ${p.box}`}"><span class="la-boxtray${p.box == null ? ' empty' : ''}">${
        p.box == null ? '' : h`<span class="la-slip"><b>${p.box}</b></span>`
      }<i class="la-bar"></i></span></span>
      <span class="la-c-held la-held" aria-label="${heldLabel ? `In hand ${heldLabel}` : 'Hand empty'}">${held}</span>
      <span class="la-c-tok" title="${plural(p.tokens, 'victory token', 'victory tokens')}">${raw(RING_ICON)}<span class="num">${
        won ? swapHtml(p.tokens - 1, p.tokens, m, t) : p.tokens
      }</span></span>
      <span class="la-c-score score" title="${plural(p.points, 'point', 'points')} + ${plural(p.tokens, 'token', 'tokens')}">${
        won ? swapHtml(p.total - res.number - 1, p.total, m, t) : p.total
      }</span>
    </li>`.s;
  }

  return {
    update(game, room) {
      if (game.round !== ui.round) {
        ui.round = game.round;
        ui.left = ui.right = ui.picked = ui.armed = ui.last = null;
      }
      ui.s = game;
      ui.room = room;
      // A placed card that's no longer in hand (shouldn't happen) leaves its tray.
      const hand = game.you?.hand || [];
      for (const side of SIDES) if (ui[side] != null && !hand.includes(ui[side])) ui[side] = null;
      if (ui.picked != null && !hand.includes(ui.picked)) ui.picked = null;
      render();
    },
    unmount() {
      root.removeEventListener('click', onClick);
      clearTimeout(ui.stampAt);
      hudWatch?.disconnect();
      lineWatch?.disconnect();
      root.style.removeProperty('--la-top');
      root.style.removeProperty('--la-n');
      root.innerHTML = '';
    },
  };
}
