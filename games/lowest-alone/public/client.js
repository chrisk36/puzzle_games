// Lowest Alone play screen. State only: your hand (1–8: in hand, in your box, discarded), your
// LEFT and RIGHT slots, everyone's revealed cards, the round result and the public table. All
// rule text lives in ../rules.js.

const NUMS = [1, 2, 3, 4, 5, 6, 7, 8];
const SIDES = ['left', 'right'];
const SIDE = { left: 'Left', right: 'Right' };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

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
    flipped: null, // round whose reveal has already animated
    sig: {},
  };

  root.innerHTML = h`<div class="la">
    <section class="panel la-you" aria-label="Your cards">
      <div class="la-hand-box">
        <h2 class="panel-title la-h">Your hand</h2>
        <div class="la-hand" role="group" aria-label="Your hand, 1 to 8"></div>
      </div>
      <div class="la-act">
        <div class="la-select" hidden>
          <div class="la-slots">
            <div class="la-slot-col"><span class="label">Left</span><button type="button" class="pc lg ghost la-slot" data-slot="left"></button></div>
            <div class="la-slot-col"><span class="label">Right</span><button type="button" class="pc lg ghost la-slot" data-slot="right"></button></div>
          </div>
          <button type="button" class="btn primary lg la-lock">Lock in</button>
        </div>
        <div class="la-choose" role="group" aria-label="Choose your card" hidden>
          <button type="button" class="la-play" data-side="left"></button>
          <button type="button" class="la-play" data-side="right"></button>
        </div>
        <div class="la-sum" role="status" hidden></div>
      </div>
    </section>
    <section class="panel la-board" aria-labelledby="la-board-h">
      <div class="la-board-head">
        <h2 class="panel-title" id="la-board-h">Table</h2>
        <div class="la-track" aria-label="Rounds"></div>
      </div>
      <div class="la-grid" role="table" aria-label="Players">
        <div class="la-row la-head" role="row">
          <span role="columnheader" class="c-name">Player</span>
          <span role="columnheader" class="c-cards">Placed</span>
          <span role="columnheader" class="c-box">Box ${raw(ctx.hint('holding-box', null, 'Holding box').s)}</span>
          <span role="columnheader" class="c-used">Discards</span>
          <span role="columnheader" class="c-num">Points</span>
          <span role="columnheader" class="c-num">Tokens</span>
          <span role="columnheader" class="c-num">Total</span>
        </div>
        <div class="la-rows" role="rowgroup"></div>
      </div>
    </section>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const handEl = $('.la-hand');
  const cardEls = NUMS.map((n) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pc la-card';
    b.dataset.n = String(n);
    b.innerHTML = `<span class="la-n">${n}</span><span class="pc-sub"></span>`;
    handEl.appendChild(b);
    return b;
  });
  const slotEls = { left: $('[data-slot="left"]'), right: $('[data-slot="right"]') };
  const playEls = { left: $('[data-side="left"]'), right: $('[data-side="right"]') };
  const lockEl = $('.la-lock');

  // ---- helpers ---------------------------------------------------------------------------------

  const you = () => ui.s?.you || null;
  const myRow = () => ui.s?.players.find((p) => p.id === ctx.you) || null;
  const canPlace = () => !!(ui.s && ui.s.phase === 'select' && you() && !you().sel && !ui.sending);
  const canChoose = () => !!(ui.s && ui.s.phase === 'choose' && you() && you().sel && !you().choice && !ui.sending);
  const statusOf = (n) => (you().hand.includes(n) ? 'hand' : myRow()?.box === n ? 'box' : 'used');
  const nameOf = (id) => (id === ctx.you ? 'You' : ctx.name(id));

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

  // ---- actions -----------------------------------------------------------------------------------

  // Placing: tapping a card fills LEFT, then RIGHT. Tapping the other (empty) slot right after
  // moves that card there ("card, then slot"); tapping an empty slot first readies it ("slot,
  // then card"). With both slots full, a tapped card waits for the slot it should replace. A
  // placed card or a filled slot, tapped again, comes back out.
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

  // ---- render ------------------------------------------------------------------------------------

  function render() {
    const s = ui.s;
    if (!s) return;
    const me = you();
    const phase = s.phase;

    $('.la-hand-box').hidden = !me;
    $('.la-you').hidden = !me && phase !== 'result';
    if (me) renderHand(s, me);
    renderSelect(s, me);
    renderChoose(s, me);
    renderSummary(s, me);
    renderTrack(s);
    renderRows(s);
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
      el.className = `pc la-card is-${st}${side ? ' placed' : ''}${picked ? ' picked' : ''}`;
      el.querySelector('.pc-sub').textContent = side ? SIDE[side] : st === 'box' ? 'Box' : st === 'used' ? 'Used' : '';
      el.setAttribute('aria-pressed', String(!!side || picked));
      el.setAttribute('aria-label', `${n}${side ? `, ${SIDE[side].toLowerCase()} slot` : st === 'box' ? ', in your holding box' : st === 'used' ? ', discarded' : ''}`);
      if (st === 'box') setDisabled(el, 'In your holding box this round.');
      else if (st === 'used') setDisabled(el, 'Discarded until the next cycle.');
      else setDisabled(el, null);
      el.disabled = st === 'hand' && !placing;
    }
  }

  function renderSelect(s, me) {
    const box = $('.la-select');
    box.hidden = !(me && s.phase === 'select');
    if (box.hidden) return;
    const locked = !!me.sel;
    const placing = canPlace();
    for (const side of SIDES) {
      const el = slotEls[side];
      const n = locked ? me.sel[side] : ui[side];
      el.textContent = n == null ? '' : String(n);
      el.className = `pc lg la-slot${n == null ? ' ghost' : ''}${placing && ui.armed === side ? ' armed' : ''}${locked ? ' locked' : ''}`;
      el.disabled = !placing;
      el.setAttribute('aria-label', `${SIDE[side]} slot: ${n == null ? 'empty' : n}`);
    }
    if (locked) {
      lockEl.textContent = 'Locked in';
      lockEl.classList.add('done');
      lockEl.classList.remove('primary');
      setDisabled(lockEl, 'Waiting for the other players.');
    } else {
      lockEl.classList.remove('done');
      lockEl.classList.add('primary');
      lockEl.textContent = ui.sending ? 'Locking in…' : 'Lock in';
      const missing = (ui.left == null) + (ui.right == null);
      setDisabled(lockEl, ui.sending ? 'Sending.' : missing ? `Place ${plural(missing, 'more card', 'more cards')}.` : null);
    }
  }

  function renderChoose(s, me) {
    const box = $('.la-choose');
    box.hidden = !(me && s.phase === 'choose' && me.sel);
    if (box.hidden) return;
    const open = canChoose();
    for (const side of SIDES) {
      const el = playEls[side];
      const n = me.sel[side];
      const chosen = me.choice === side || ui.choosing === side;
      setHtml(`play-${side}`, el, h`<span class="label">${SIDE[side]}</span><span class="pc">${n}</span><span class="la-verb">${chosen ? 'Playing' : 'Play'} ${n}</span>`.s);
      el.classList.toggle('chosen', chosen);
      el.classList.toggle('other', !!me.choice && !chosen);
      el.setAttribute('aria-pressed', String(chosen));
      setDisabled(el, open ? null : me.choice ? 'Your choice is in.' : 'Sending.');
    }
  }

  function renderSummary(s, me) {
    const el = $('.la-sum');
    const res = s.result;
    el.hidden = !(s.phase === 'result' && res);
    if (el.hidden) return setHtml('sum', el, '');
    const mine = me && s.players.find((p) => p.id === me.id);
    const head = res.winner ? h`${nameOf(res.winner)} ${res.winner === ctx.you ? 'win' : 'wins'} with <b class="num">${res.number}</b>` : h`No winner`;
    const gain = res.winner ? `+${plural(res.number, 'point', 'points')} · +1 token` : 'Every number cancelled';
    let line = '';
    if (mine && mine.played != null && res.winner !== me.id) {
      line = res.cancelled.includes(mine.played) ? `You played ${mine.played} · cancelled` : `You played ${mine.played}`;
    }
    setHtml(
      'sum',
      el,
      h`<p class="la-sum-head ${res.winner === ctx.you ? 'me' : ''}"><span>${head}</span>${raw(ctx.hint('scoring', 'resolve', 'Resolve').s)}</p>
      <p class="la-sum-gain">${gain}</p>
      <ol class="la-tally" aria-label="Played numbers">${res.tally.map(
        (t) => h`<li class="${t.cancelled ? 'x' : t.number === res.number ? 'win' : ''}" aria-label="${t.number}: ${t.cancelled ? `played ${t.ids.length} times, cancelled` : t.number === res.number ? 'winner' : 'played once'}">
          <span class="pc sm">${t.number}</span>${t.ids.length > 1 ? h`<span class="la-count">×${t.ids.length}</span>` : ''}</li>`,
      )}</ol>
      ${line ? h`<p class="la-sum-me">${line}</p>` : ''}`.s,
    );
  }

  function renderTrack(s) {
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
          cls = x.winner === ctx.you ? 'mine' : 'won';
          title = `Round ${r}: ${nameOf(x.winner)} won with ${x.number}`;
        } else if (x) {
          cls = 'none';
          title = `Round ${r}: no winner`;
        } else if (now) title = `Round ${r}: now`;
        return h`<li class="${cls}${now ? ' now' : ''}" title="${title}" aria-label="${title}">${x ? (x.winner ? x.number : '–') : ''}</li>`;
      });
      return h`<div class="la-cyc ${c + 1 === s.cycle ? 'cur' : ''}"><span class="la-cyc-l">Cycle ${c + 1}</span><ol>${cells}</ol></div>`;
    });
    setHtml('track', $('.la-track'), h`${html}`.s);
  }

  function renderRows(s) {
    const key = s.round;
    const flip = s.phase === 'choose' && ui.flipped !== key;
    const html = s.players.map((p) => rowHtml(s, p, flip)).join('');
    if (setHtml('rows', $('.la-rows'), html) && flip) ui.flipped = key;
  }

  function rowHtml(s, p, flip) {
    const seat = ctx.seat(p.id);
    const mine = p.id === ctx.you;
    const res = s.phase === 'result' ? s.result : null;
    const won = !!res && res.winner === p.id;
    const cancelled = !!res && p.played != null && res.cancelled.includes(p.played);

    let status = '';
    let tone = '';
    if (s.phase === 'select') [status, tone] = p.done ? ['Locked in', 'good'] : ['Placing', ''];
    else if (s.phase === 'choose') [status, tone] = p.done ? ['Chosen', 'good'] : ['Choosing', ''];
    else if (res) [status, tone] = won ? [`Wins +${res.number}`, 'win'] : cancelled ? ['Cancelled', 'bad'] : ['', ''];
    const conn = seat?.left ? 'Left room' : seat && !seat.connected ? (seat.away ? 'Away' : 'Reconnecting') : '';
    const random = p.random.cards || p.random.choice;

    let cards;
    if (s.phase === 'select') {
      cards = SIDES.map(() => h`<span class="pc sm ${p.done ? 'back' : 'ghost'}" aria-hidden="true"></span>`);
    } else if (p.cards) {
      cards = SIDES.map((side) => {
        const n = p.cards[side];
        let cls = flip ? 'la-flip' : '';
        if (res) {
          if (p.choice === side) cls += ` played${won ? ' win' : ''}${cancelled ? ' x' : ''}`;
          else cls += ' other';
        } else if (mine && you()?.choice === side) cls += ' mine-pick';
        return h`<span class="pc sm ${cls}">${n}</span>`;
      });
    } else cards = SIDES.map(() => h`<span class="pc sm ghost" aria-hidden="true"></span>`);

    const cardsLabel =
      s.phase === 'select'
        ? p.done
          ? 'locked in'
          : 'not placed yet'
        : p.cards
          ? `left ${p.cards.left}, right ${p.cards.right}${res ? `; played ${p.played}${cancelled ? ', cancelled' : won ? ', wins' : ''}` : ''}`
          : '';

    return h`<div class="la-row ${mine ? 'me' : ''} ${won ? 'won' : ''} ${conn ? 'off' : ''}" role="row">
      <span class="c-name" role="cell">
        <span class="la-who"><span class="la-pname">${p.name}</span>${mine ? h`<span class="muted"> (you)</span>` : ''}</span>
        <span class="la-st">${status ? h`<span class="la-tag ${tone}">${status}</span>` : ''}${random ? h`<span class="la-tag">Random</span>` : ''}${conn ? h`<span class="la-tag bad">${conn}</span>` : ''}</span>
      </span>
      <span class="c-cards" role="cell" aria-label="${cardsLabel}">${cards}</span>
      <span class="c-box" role="cell" aria-label="${p.box == null ? 'box empty' : `box ${p.box}`}">${p.box == null ? h`<span class="pc sm ghost"></span>` : h`<span class="pc sm la-boxcard">${p.box}</span>`}</span>
      <span class="c-used" role="cell" aria-label="${p.discards.length ? `discarded ${p.discards.join(', ')}` : 'no discards'}"><span class="la-strip" aria-hidden="true">${NUMS.map(
        (n) => h`<i class="${p.discards.includes(n) ? 'used' : p.box === n ? 'box' : ''}">${n}</i>`,
      )}</span></span>
      <span class="c-num" role="cell" data-l="Points">${p.points}</span>
      <span class="c-num" role="cell" data-l="Tokens">${p.tokens}</span>
      <span class="c-num c-total" role="cell" data-l="Total">${p.total}</span>
    </div>`.s;
  }

  return {
    update(game, room) {
      if (game.round !== ui.round) {
        ui.round = game.round;
        ui.left = ui.right = ui.picked = ui.armed = ui.last = null;
      }
      ui.s = game;
      ui.room = room;
      // A placed card that's no longer in hand (shouldn't happen) leaves its slot.
      const hand = game.you?.hand || [];
      for (const side of SIDES) if (ui[side] != null && !hand.includes(ui[side])) ui[side] = null;
      if (ui.picked != null && !hand.includes(ui.picked)) ui.picked = null;
      render();
    },
    unmount() {
      root.removeEventListener('click', onClick);
      root.innerHTML = '';
    },
  };
}
