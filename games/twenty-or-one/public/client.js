// Twenty or One play screen. State only: the cards, operators, chips, pot and bets, the betting
// controls, the equation builder and the reveal. Every rule lives in ../rules.js; the maths is
// ./equation.js, the same file the engine uses, so the live result always matches the showdown.

import {
  isNumber,
  isRoot,
  isTimes,
  cardValue,
  cardSuit,
  SUIT_NAME,
  OP_TEXT,
  OP_NAME,
  checkEquation,
  distance,
  formatValue,
  formatDist,
  TARGET,
  DECL_TEXT,
} from './equation.js';

const ICON_HIDDEN =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M1.5 8s2.4-4.2 6.5-4.2S14.5 8 14.5 8s-2.4 4.2-6.5 4.2S1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="1.9" fill="currentColor"/><path d="M2.5 13.5l11-11" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const ICON_LOCK =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="3" y="7" width="10" height="7.5" rx="1.2" fill="currentColor"/><path d="M5.2 7V5.2a2.8 2.8 0 015.6 0V7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const SIDES = { high: 'High', low: 'Low' };
const lastText = (l) => (!l ? '' : l.k === 'check' ? 'Check' : l.k === 'call' ? `Call ${l.amount}` : l.k === 'bet' ? `Bet ${l.to}` : l.k === 'raise' ? `Raise to ${l.to}` : l.k === 'fold' ? 'Fold' : '');
const clone = (eq) => ({ nums: [...eq.nums], ops: [...eq.ops], sqrt: [...eq.sqrt] });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function mount(root, ctx) {
  const { h, raw } = ctx;
  const ui = {
    g: null,
    room: null,
    eq: null, // the builder: { key, decl, a, b, bTouched, sel }
    amount: null,
    amountKey: null,
    seen: new Set(), // card ids already drawn on the table this hand (new ones slide in)
    seenHand: null,
    shownHidden: new Set(), // players whose hidden card has been turned over
    showLast: false,
    locking: false,
    sending: false,
  };

  root.innerHTML = h`<div class="to">
    <div class="to-main">
      <section class="to-result panel" aria-live="polite" hidden></section>
      <section class="to-seats" aria-label="Other players"></section>
      <section class="to-me panel" aria-label="Your hand" hidden>
        <div class="to-me-head"></div>
        <div class="to-hand"></div>
        <div class="to-zone">
          <div class="to-x" hidden></div>
          <div class="to-bet" hidden>
            <button class="btn to-fold" type="button" data-bet="fold">Fold</button>
            <button class="btn to-cc" type="button" data-bet="cc">Check</button>
            <div class="to-amt" role="group" aria-label="Amount">
              <button class="btn to-step" type="button" data-step="-1" aria-label="One less">${raw('&minus;')}</button>
              <input class="input num to-amt-in" type="number" inputmode="numeric" min="1" step="1" aria-label="Amount" />
              <button class="btn to-step" type="button" data-step="1" aria-label="One more">+</button>
              <button class="btn ghost sm to-max" type="button" data-step="max">Max</button>
            </div>
            <button class="btn primary to-raise" type="button" data-bet="raise">Bet</button>
            <span class="to-range num"></span>
          </div>
          <div class="to-eq" hidden></div>
          <p class="to-note" hidden></p>
        </div>
      </section>
    </div>
    <aside class="to-side">
      <section class="to-pot panel" aria-label="Pot"></section>
      <section class="to-log panel" aria-labelledby="to-log-h">
        <h2 id="to-log-h">Table</h2>
        <ol class="to-log-list"></ol>
      </section>
    </aside>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const el = {
    result: $('.to-result'),
    seats: $('.to-seats'),
    me: $('.to-me'),
    meHead: $('.to-me-head'),
    hand: $('.to-hand'),
    x: $('.to-x'),
    bet: $('.to-bet'),
    eq: $('.to-eq'),
    note: $('.to-note'),
    pot: $('.to-pot'),
    log: $('.to-log-list'),
    fold: $('.to-fold'),
    cc: $('.to-cc'),
    raise: $('.to-raise'),
    amt: $('.to-amt-in'),
    steps: [...root.querySelectorAll('[data-step]')],
    range: $('.to-range'),
  };

  /** Replace a container's markup only when it changed, keeping keyboard focus on the same control. */
  function patch(node, html) {
    if (node._html === html) return;
    const a = document.activeElement;
    const key = a && node.contains(a) ? a.dataset.k : null;
    node.innerHTML = html;
    node._html = html;
    if (key) node.querySelector(`[data-k="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  }
  function disable(btn, why) {
    if (why) {
      btn.setAttribute('aria-disabled', 'true');
      btn.dataset.reason = why;
      btn.title = why;
    } else {
      btn.removeAttribute('aria-disabled');
      delete btn.dataset.reason;
      btn.removeAttribute('title');
    }
  }
  const disabledAttrs = (why) => (why ? raw(`aria-disabled="true" data-reason="${ctx.esc(why)}" title="${ctx.esc(why)}"`) : '');

  // ---- names and players ------------------------------------------------------------------------

  const player = (id) => ui.g?.players.find((p) => p.id === id) || null;
  const nameOf = (id) => player(id)?.name ?? ctx.name(id);
  const isMe = (id) => !!ctx.you && id === ctx.you;
  /** "You" for yourself, else the name. */
  const who = (id) => (isMe(id) ? 'You' : nameOf(id));

  // ---- cards ---------------------------------------------------------------------------------------

  /** A card: a number tile (value, suit label, suit bar), a special, a back or an empty slot. */
  function card(id, { size = 'md', mine = false, fresh = false, flip = false, k = null } = {}) {
    const cls = ['pc', 'to-pc', size];
    if (fresh) cls.push('to-new');
    if (flip) cls.push('flip');
    if (id === 'back') return h`<span class="${cls.join(' ')} back" role="img" aria-label="Hidden card" title="Hidden card"></span>`;
    if (!id) return h`<span class="${cls.join(' ')} ghost" aria-hidden="true"></span>`;
    if (isNumber(id)) {
      const suit = SUIT_NAME[cardSuit(id)];
      const label = `${cardValue(id)} ${suit}${mine ? ', your hidden card' : ''}`;
      return h`<span class="${cls.join(' ')} to-num s-${suit.toLowerCase()} ${mine ? 'is-hidden' : ''}" role="img" aria-label="${label}" title="${label}" ${k ? raw(`data-k="${k}"`) : ''}>
        <b>${cardValue(id)}</b><i>${size === 'xs' ? '' : size === 'sm' ? suit[0] : suit}</i>${mine ? raw(`<span class="to-eye">${ICON_HIDDEN}</span>`) : ''}</span>`;
    }
    const sym = isRoot(id) ? '√' : '×';
    const label = isRoot(id) ? 'Square root card' : 'Multiply card';
    return h`<span class="${cls.join(' ')} to-sp" role="img" aria-label="${label}" title="${label}">${sym}</span>`;
  }

  function opToken(op, { out = false, x = false } = {}) {
    const name = out ? `${OP_NAME[op] || op} (discarded)` : OP_NAME[op] || op;
    return h`<span class="to-op ${out ? 'out' : ''} ${x ? 'is-x' : ''}" role="img" aria-label="${name}" title="${name}">${OP_TEXT[op]}</span>`;
  }

  /** The number cards of a seat: hidden first, then face up, then empty slots still to come. */
  function numberRow(p, size, { mine = false } = {}) {
    const g = ui.g;
    const ids = [];
    if (p.hidden) ids.push(p.hidden);
    ids.push(...p.numbers);
    const dealing = !p.folded && ['deal', 'betting-1', 'betting-2'].includes(g.phase);
    const slots = dealing ? Math.max(ids.length, 4) : ids.length;
    const out = [];
    for (let i = 0; i < slots; i++) {
      const id = ids[i] || null;
      const isHidden = i === 0 && !!p.hidden;
      const flip = isHidden && id !== 'back' && !mine && ui.flipNow?.has(p.id);
      const fresh = id && id !== 'back' && !ui.seen.has(`${p.id}:${id}`) && !flip;
      if (id) ui.seenNext.add(`${p.id}:${id}`);
      out.push(card(id, { size, mine: mine && isHidden, fresh, flip }));
    }
    return out;
  }

  function extrasRow(p, size) {
    const roots = p.specials.filter(isRoot).map((id) => {
      const fresh = !ui.seen.has(`${p.id}:${id}`);
      ui.seenNext.add(`${p.id}:${id}`);
      return card(id, { size, fresh });
    });
    return roots;
  }

  /** √ cards as small chalk marks, for the compact seats. */
  function rootTokens(p) {
    return p.specials.filter(isRoot).map((id) => {
      const fresh = !ui.seen.has(`${p.id}:${id}`);
      ui.seenNext.add(`${p.id}:${id}`);
      return h`<span class="to-op to-op-root ${fresh ? 'to-new' : ''}" role="img" aria-label="Square root card" title="Square root card">√</span>`;
    });
  }

  function opsRow(p) {
    // A × whose owner is still choosing a discard is already face up: show it, waiting.
    const pending = p.specials.filter(isTimes).length - p.ops.filter((o) => o === 'x').length;
    return [
      ...p.ops.map((op) => opToken(op, { x: op === 'x' })),
      ...Array.from({ length: Math.max(0, pending) }, () => h`<span class="to-op is-x pending" role="img" aria-label="Multiply card, discard not chosen yet" title="Multiply card, discard not chosen yet">×</span>`),
      ...p.opsOut.map((op) => opToken(op, { out: true })),
      ...p.dropped.map(() => opToken('x', { out: true, x: true })),
    ];
  }

  // ---- the pot ---------------------------------------------------------------------------------------

  function renderPot() {
    const g = ui.g;
    const prevResult = g.last;
    const betting = g.phase.startsWith('betting');
    patch(
      el.pot,
      h`<div class="to-pot-main"><span class="label">Pot</span><span class="to-pot-n num">${g.result && !g.pot ? g.result.pot : g.pot}</span></div>
      <dl class="to-facts">
        <div><dt>Cap ${raw(ctx.hint('actions', 'the-cap', 'The cap').s)}</dt><dd class="num">${g.cap ?? '–'}</dd></div>
        ${betting ? h`<div><dt>To match</dt><dd class="num">${g.high}</dd></div>` : ''}
        ${g.carried ? h`<div><dt>Carried in</dt><dd class="num">${g.carried}</dd></div>` : ''}
      </dl>
      ${prevResult && !g.result ? h`<button class="btn sm secondary to-last-btn" type="button" data-k="last" data-last aria-expanded="${ui.showLast ? 'true' : 'false'}">${ui.showLast ? 'Hide last hand' : `Hand ${prevResult.hand} result`}</button>` : ''}`.s,
    );
  }

  // ---- the reveal -------------------------------------------------------------------------------------

  /** A revealed equation in chalk: each number underlined in its suit's metal. */
  function eqHtml(eq) {
    const root = new Set(eq.sqrt);
    const parts = [];
    eq.nums.forEach((id, i) => {
      const suit = SUIT_NAME[cardSuit(id)];
      parts.push(
        h`<span class="to-tok s-${suit.toLowerCase()}" title="${root.has(id) ? 'square root of ' : ''}${cardValue(id)} ${suit}">${root.has(id) ? '√' : ''}${cardValue(id)}</span>`,
      );
      if (i < eq.ops.length) parts.push(h`<span class="to-eop">${OP_TEXT[eq.ops[i]]}</span>`);
    });
    return parts;
  }

  function summary(r) {
    if (r.kind === 'fold') return h`${who(r.winner)} ${isMe(r.winner) ? 'take' : 'takes'} the pot <b class="to-plus num">+${r.amount}</b>`;
    const pay = (id) => h`<b class="to-plus num">+${r.pay[id]}</b>`;
    if (r.outcome === 'swing') return h`${who(r.swing)} ${isMe(r.swing) ? 'win' : 'wins'} both sides with Swing ${pay(r.swing)}`;
    if (r.outcome === 'split') return h`${who(r.high)} ${isMe(r.high) ? 'win' : 'wins'} High ${pay(r.high)} <span class="to-dot" aria-hidden="true"></span> ${who(r.low)} ${isMe(r.low) ? 'win' : 'wins'} Low ${pay(r.low)}`;
    if (r.outcome === 'high' || r.outcome === 'low') {
      const id = r[r.outcome];
      return h`${who(id)} ${isMe(id) ? 'win' : 'wins'} ${SIDES[r.outcome]} and the whole pot ${pay(id)}`;
    }
    return h`No winner. The pot of <span class="num">${r.pot}</span> carries over`;
  }

  function renderResult() {
    const g = ui.g;
    const r = g.result || (ui.showLast ? g.last : null);
    el.result.hidden = !r;
    if (!r) return patch(el.result, '');
    const old = r !== g.result;
    const outs = (r.out || []).map((id) => h`<p class="to-out-line">${who(id)} ${isMe(id) ? 'are' : 'is'} out of chips.</p>`);
    if (r.kind === 'fold') {
      patch(
        el.result,
        h`<header class="to-res-head"><h2>${old ? `Hand ${r.hand}` : 'Pot won'} ${raw(ctx.hint('round-flow', 'everyone-else-folds', 'Everyone else folds').s)}</h2><span class="to-res-pot">Pot <b class="num">${r.pot}</b></span></header>
        <p class="to-res-sum">${summary(r)}</p>${outs}`.s,
      );
      return;
    }
    const order = [...r.entries].sort((a, b) => b.won - a.won);
    const entries = order.map((e) => {
      const lines = e.fold
        ? h`<p class="to-entry-fold">Ran out of time</p>`
        : e.eqs.map((x) => {
            const paid = (r.outcome === 'swing' && r.swing === e.id) || r[x.side] === e.id;
            const best = (x.side === 'high' ? r.bestHigh : r.bestLow) === e.id;
            return h`<div class="to-line ${paid ? 'won' : ''}">
              <span class="to-line-side">${SIDES[x.side]}</span>
              <span class="to-eqs">${eqHtml(x.eq)}</span>
              <span class="to-eqres">= ${x.value.text}</span>
              <span class="to-eqdist"><b class="num">${x.dist}</b> from ${TARGET[x.side]}</span>
              ${paid ? h`<span class="badge to-badge-win">Won</span>` : best ? h`<span class="badge">Closest</span>` : ''}
            </div>`;
          });
      const swingMiss = e.decl === 'swing' && r.swing !== e.id;
      return h`<li class="to-entry ${e.won ? 'winner' : ''} ${isMe(e.id) ? 'me' : ''}">
        <div class="to-entry-head">
          ${card(e.hidden, { size: 'sm' })}
          <span class="to-entry-who"><span class="to-entry-name">${who(e.id)}</span>
            <span class="to-entry-tags">${e.decl ? h`<span class="tag">${DECL_TEXT[e.decl]}</span>` : ''}${swingMiss ? h`<span class="badge to-badge-miss">Swing missed</span>` : ''}</span></span>
          <span class="to-entry-won num">${e.won ? `+${e.won}` : ''}</span>
        </div>
        <div class="to-lines">${lines}</div>
      </li>`;
    });
    patch(
      el.result,
      h`<header class="to-res-head"><h2>${old ? `Hand ${r.hand} showdown` : 'Showdown'} ${raw(ctx.hint('scoring', null, 'Scoring').s)}</h2><span class="to-res-pot">Pot <b class="num">${r.pot}</b></span></header>
      <p class="to-res-sum">${summary(r)}</p>${outs}
      <ul class="to-entries">${entries}</ul>`.s,
    );
  }

  // ---- other players ----------------------------------------------------------------------------------

  function seatHtml(p) {
    const g = ui.g;
    const acting = g.hud.actor === p.id;
    const status = p.out
      ? h`<span class="badge to-b-out">Out</span>`
      : p.folded
        ? h`<span class="badge">Folded</span>`
        : p.locked
          ? h`<span class="badge to-b-locked">${raw(ICON_LOCK)}Locked</span>`
          : '';
    const away = ctx.seat(p.id);
    const gone = away && !away.connected ? h`<span class="badge">${away.away ? 'Away' : 'Reconnecting'}</span>` : '';
    // Dealt into this hand: a player who went out in it keeps their cards on view until the next hand.
    const inHand = p.inHand;
    return h`<article class="to-seat ${acting ? 'acting' : ''} ${p.folded ? 'folded' : ''} ${p.out ? 'out' : ''}" aria-label="${p.name}">
      <header class="to-seat-head">
        <span class="to-seat-name">${p.name}</span>
        ${p.first && inHand ? h`<span class="to-first" title="First to act this hand" aria-label="First to act this hand">1st</span>` : ''}
        ${status}${gone}
        <span class="to-chips num" title="${plural(p.chips, 'chip')}">${p.chips}</span>
      </header>
      ${inHand
        ? h`<div class="to-seat-cards">${numberRow(p, 'sm')}</div>
          <div class="to-seat-foot"><span class="to-ops">${rootTokens(p)}${opsRow(p)}</span>
            <span class="to-seat-bet">${p.last && !p.folded ? h`<span class="to-last">${lastText(p.last)}</span>` : ''}<span class="to-in">In <b class="num">${p.committed}</b></span></span></div>`
        : ''}
    </article>`;
  }

  function renderSeats() {
    const g = ui.g;
    const n = g.players.length;
    const mine = g.players.findIndex((p) => isMe(p.id));
    const others = mine < 0 ? g.players : Array.from({ length: n - 1 }, (_, k) => g.players[(mine + 1 + k) % n]);
    patch(el.seats, h`${others.map(seatHtml)}`.s);
  }

  // ---- you ------------------------------------------------------------------------------------------------

  function renderMe() {
    const g = ui.g;
    const p = ctx.you ? player(ctx.you) : null;
    el.me.hidden = !p;
    if (!p) return;
    const you = g.you || {};
    el.me.classList.toggle('my-turn', !!g.hud.yourTurn);
    patch(
      el.meHead,
      h`<h2 class="to-me-title">Your hand</h2>
      ${p.first && p.inHand && !p.out ? h`<span class="to-first" title="First to act this hand">1st</span>` : ''}
      ${p.out ? h`<span class="badge to-b-out">Out</span>` : p.folded ? h`<span class="badge">Folded</span>` : ''}
      <span class="to-me-stats">${p.inHand && !p.out ? h`<span class="to-in">In <b class="num">${p.committed}</b></span>` : ''}<span class="to-chips num" title="${plural(p.chips, 'chip')}">${p.chips}</span></span>`.s,
    );
    const inBuilder = g.phase === 'equation' && !!you.draft;
    if (p.inHand && !inBuilder) {
      patch(
        el.hand,
        h`<div class="to-hand-group"><span class="label">Numbers</span><div class="to-hand-cards">${numberRow(p, 'md', { mine: true })}</div></div>
        ${p.specials.some(isRoot) ? h`<div class="to-hand-group"><span class="label">Roots</span><div class="to-hand-cards">${extrasRow(p, 'md')}</div></div>` : ''}
        <div class="to-hand-group"><span class="label">Operators</span><div class="to-hand-ops">${opsRow(p)}</div></div>`.s,
      );
    } else patch(el.hand, '');

    // What you can do now.
    const xc = you.xChoice;
    const betting = g.phase.startsWith('betting') && p.inHand && !p.folded && !p.out;
    const building = g.phase === 'equation' && you.draft && !you.locked;
    el.x.hidden = !xc;
    el.bet.hidden = !betting;
    el.eq.hidden = !(g.phase === 'equation' && you.draft);
    if (xc) renderX(p);
    if (betting) renderBet(p, you.legal);
    if (g.phase === 'equation' && you.draft) renderEq(you, building);
    else patch(el.eq, '');

    let note = '';
    if (p.out) note = p.inHand ? '' : 'Out of chips';
    else if (!p.inHand) note = 'Sitting out this hand';
    else if (p.folded && !['showdown', 'won'].includes(g.phase)) note = p.eqFold ? 'Ran out of time' : 'Folded';
    else if (g.phase === 'deal' && !xc && g.hud.actor) note = `${nameOf(g.hud.actor)} is choosing a discard`;
    el.note.hidden = !note;
    el.note.textContent = note;
  }

  function renderX(p) {
    const has = (op) => p.ops.includes(op);
    patch(
      el.x,
      h`<div class="to-x-head">${card('x1', { size: 'sm' })}<span class="to-x-title">You drew a × ${raw(ctx.hint('round-flow', 'special-cards', 'Special cards').s)}</span></div>
      <div class="to-x-btns">
        <button class="btn primary lg" type="button" data-k="x+" data-x="+" ${disabledAttrs(!has('+') && 'Your + is already gone.')}>Discard +</button>
        <button class="btn primary lg" type="button" data-k="x-" data-x="-" ${disabledAttrs(!has('-') && 'Your − is already gone.')}>Discard ${raw('&minus;')}</button>
      </div>`.s,
    );
  }

  function renderBet(p, L) {
    const g = ui.g;
    const myTurn = g.hud.actor === ctx.you;
    const notYet = myTurn ? '' : `It’s ${nameOf(g.hud.actor)}’s turn.`;
    const range = L ? L.bet || L.raise : null;
    const key = `${g.hand}:${g.round}:${g.high}:${range ? `${range.min}-${range.max}` : 'none'}`;
    if (key !== ui.amountKey) {
      ui.amountKey = key;
      ui.amount = range ? range.min : null;
    }
    disable(el.fold, notYet);
    el.cc.textContent = L?.check ? 'Check' : `Call ${L?.call ?? ''}`;
    el.cc.dataset.bet = L?.check ? 'check' : 'call';
    disable(el.cc, notYet);
    const capped = !range ? `Bets are capped at ${g.cap} this hand.` : '';
    const amt = ui.amount;
    const bad = range && (!Number.isInteger(amt) || amt < range.min || amt > range.max);
    const why = notYet || capped || (bad ? (range.min === range.max ? `Only ${range.max} is possible.` : `Choose ${range.min} to ${range.max}.`) : '');
    el.raise.textContent = L?.bet || !range ? `Bet ${range && Number.isInteger(amt) ? amt : ''}`.trim() : `Raise to ${Number.isInteger(amt) ? amt : ''}`.trim();
    if (!range && L?.raise === null && g.high > 0) el.raise.textContent = 'Raise';
    disable(el.raise, why);
    const lockAmt = notYet || capped;
    el.amt.disabled = !!lockAmt;
    for (const b of el.steps) disable(b, lockAmt);
    root.querySelector('.to-amt').hidden = !range;
    if (range) {
      el.amt.min = range.min;
      el.amt.max = range.max;
      if (document.activeElement !== el.amt) el.amt.value = Number.isInteger(amt) ? amt : '';
      el.range.textContent = range.min === range.max ? `${range.max}` : `${range.min}–${range.max}`;
    } else {
      el.amt.value = '';
      el.range.textContent = '';
    }
    el.range.title = range ? 'Amount you can bet now' : '';
  }

  // ---- the equation builder ------------------------------------------------------------------------------

  function initEq(you, key) {
    const d = you.draft;
    ui.eq = { key, decl: d.decl, a: clone(d.a), b: clone(d.b), bTouched: false, sel: null };
  }

  function rowsFor(decl) {
    if (decl === 'high') return [{ row: 'a', side: 'high' }];
    if (decl === 'low') return [{ row: 'a', side: 'low' }];
    if (decl === 'swing') return [
      { row: 'a', side: 'high' },
      { row: 'b', side: 'low' },
    ];
    return [{ row: 'a', side: null }];
  }

  /** Why Lock in is off, or ''. */
  function lockReason(hand) {
    const s = ui.eq;
    if (!s.decl) return 'Choose High, Low or Swing.';
    for (const { row, side } of rowsFor(s.decl)) {
      const c = checkEquation(hand, s[row]);
      if (!c.ok) return s.decl === 'swing' ? `${SIDES[side]}: ${c.error}` : c.error;
    }
    return '';
  }

  function resultHtml(hand, eq, side) {
    const c = checkEquation(hand, eq);
    if (!c.ok) return h`<span class="to-res-bad">${c.reason === 'div0' ? 'Divides by 0' : c.error}</span>`;
    const v = formatValue(c.value);
    const sides = side ? [side] : ['high', 'low'];
    return h`<span class="to-res-val">= ${v.text}</span>${v.approx ? h`<span class="to-res-approx num">${raw('&asymp;')}${v.approx}</span>` : ''}
      <span class="to-res-dist">${sides.map((sd) => h`<span><b class="num">${formatDist(distance(c.value, TARGET[sd]))}</b> from ${TARGET[sd]}</span>`)}</span>`;
  }

  function rowHtml(hand, row, side, editable) {
    const s = ui.eq;
    const eq = s[row];
    const root = new Set(eq.sqrt);
    const full = eq.sqrt.length >= hand.roots;
    const sel = s.sel && s.sel.row === row ? s.sel : null;
    const items = [];
    eq.nums.forEach((id, i) => {
      const on = root.has(id);
      const selN = sel && sel.kind === 'n' && sel.i === i;
      const suit = SUIT_NAME[cardSuit(id)];
      items.push(h`<div class="to-term-col">
        <button type="button" class="pc to-pc md to-num s-${suit.toLowerCase()} to-slot-n ${selN ? 'sel' : ''} ${id === hand.numbers[0] ? 'is-hidden' : ''}" data-k="${row}-n-${i}" data-slot="${row}:n:${i}"
          aria-pressed="${selN ? 'true' : 'false'}" aria-label="${on ? 'square root of ' : ''}${cardValue(id)} ${suit}" ${editable ? '' : 'disabled'}>
          ${on ? h`<span class="to-rt-in">√</span>` : ''}<b>${cardValue(id)}</b><i>${suit}</i></button>
        ${hand.roots
          ? h`<button type="button" class="to-root ${on ? 'on' : ''}" data-k="${row}-r-${i}" data-root="${row}:${i}" aria-pressed="${on ? 'true' : 'false'}"
              aria-label="Square root on ${cardValue(id)}" ${editable ? disabledAttrs(!on && full && 'Every √ is already on a number.') : 'disabled'}>√</button>`
          : ''}
      </div>`);
      if (i < eq.ops.length) {
        const op = eq.ops[i];
        const selO = sel && sel.kind === 'o' && sel.i === i;
        items.push(h`<button type="button" class="to-op to-slot-o ${op === 'x' ? 'is-x' : ''} ${selO ? 'sel' : ''}" data-k="${row}-o-${i}" data-slot="${row}:o:${i}"
          aria-pressed="${selO ? 'true' : 'false'}" aria-label="${OP_NAME[op]}" ${editable ? '' : 'disabled'}>${OP_TEXT[op]}</button>`);
      }
    });
    return h`<div class="to-row" data-row="${row}">
      <div class="to-row-head"><span class="to-row-side">${side ? `${SIDES[side]} · ${TARGET[side]}` : 'Your equation'}</span><span class="to-row-res">${resultHtml(hand, eq, side)}</span></div>
      <div class="to-row-eq" role="group" aria-label="${side ? `${SIDES[side]} equation` : 'Equation'}">${items}</div>
    </div>`;
  }

  function renderEq(you, editable) {
    const s = ui.eq;
    const hand = you.hand;
    if (!editable) {
      // Locked in: what you submitted, read-only.
      const decl = you.sub?.decl || s.decl;
      patch(
        el.eq,
        h`<div class="to-locked"><span class="to-locked-tag">${raw(ICON_LOCK)}Locked in</span><span class="tag">${DECL_TEXT[decl]}</span></div>
        <div class="to-rows">${rowsFor(decl).map(({ row, side }) => rowHtml(hand, row, side, false))}</div>`.s,
      );
      return;
    }
    const why = ui.locking ? 'Locking in…' : lockReason(hand);
    patch(
      el.eq,
      h`<div class="to-decl" role="group" aria-label="Declaration">
        <span class="label">Declare</span>
        ${['high', 'low', 'swing'].map(
          (d) => h`<button type="button" class="btn to-decl-btn" data-k="decl-${d}" data-decl="${d}" aria-pressed="${s.decl === d ? 'true' : 'false'}">${DECL_TEXT[d]}<span class="to-decl-t num">${d === 'swing' ? '20 + 1' : TARGET[d]}</span></button>`,
        )}
        ${raw(ctx.hint('building-equations', 'declare', 'Declare').s)}
      </div>
      <div class="to-rows">${rowsFor(s.decl).map(({ row, side }) => rowHtml(hand, row, side, true))}</div>
      <div class="to-lock-row">
        <button type="button" class="btn primary lg to-lock" data-k="lock" data-lock ${disabledAttrs(why)}>Lock in</button>
        ${raw(ctx.hint('building-equations', 'building-and-locking-in', 'Building and locking in').s)}
      </div>`.s,
    );
  }

  /** One-shot actions (bet, fold, discard…): ignore repeat clicks while one is on its way. */
  async function send(action) {
    if (ui.sending) return;
    ui.sending = true;
    try {
      await ctx.act(action);
    } finally {
      ui.sending = false;
    }
  }

  function sendDraft() {
    const s = ui.eq;
    ctx.act({ type: 'draft', decl: s.decl, a: s.a, b: s.b });
  }

  function onSlot(row, kind, i) {
    const s = ui.eq;
    const sel = s.sel;
    if (sel && sel.row === row && sel.kind === kind) {
      if (sel.i !== i) {
        const eq = s[row];
        const list = kind === 'n' ? eq.nums : eq.ops;
        [list[sel.i], list[i]] = [list[i], list[sel.i]];
        if (row === 'b') s.bTouched = true;
        s.sel = null;
        sendDraft();
      } else s.sel = null;
    } else s.sel = { row, kind, i };
    render();
  }

  function onRoot(row, i) {
    const s = ui.eq;
    const eq = s[row];
    const id = eq.nums[i];
    const hand = ui.g.you.hand;
    if (eq.sqrt.includes(id)) eq.sqrt = eq.sqrt.filter((x) => x !== id);
    else if (eq.sqrt.length < hand.roots) eq.sqrt = [...eq.sqrt, id];
    else return;
    if (row === 'b') s.bTouched = true;
    sendDraft();
    render();
  }

  async function onLock() {
    const s = ui.eq;
    if (ui.locking || lockReason(ui.g.you.hand)) return;
    ui.locking = true;
    render();
    await ctx.act({ type: 'lock', decl: s.decl, a: s.a, b: s.b });
    ui.locking = false;
    render();
  }

  // ---- the log ------------------------------------------------------------------------------------------

  function logLine(e) {
    const n = (id) => who(id);
    const auto = (x) => (x ? ' (auto)' : '');
    switch (e.k) {
      case 'hand':
        return h`<b>Hand ${e.n}</b>: pot ${e.pot}${e.carried ? ` with ${e.carried} carried in` : ''}, cap ${e.cap}`;
      case 'redraw':
        return h`${isRoot(e.card) ? '√' : '×'} came up for ${isMe(e.id) ? 'your' : `${n(e.id)}’s`} hidden card and was shuffled back`;
      case 'root':
        return h`${n(e.id)} drew a √`;
      case 'x':
        return h`${n(e.id)} drew a ×, discarded ${OP_TEXT[e.op]}${e.how === 'timeout' || e.how === 'away' ? ' (auto)' : ''}`;
      case 'x-dropped':
        return h`${n(e.id)} drew a × with no + or − left; the × was discarded`;
      case 'capped':
        return h`Everyone is at the cap: no betting round ${e.round}`;
      case 'check':
        return h`${n(e.id)} checked${auto(e.auto)}`;
      case 'call':
        return h`${n(e.id)} called ${e.amount}`;
      case 'bet':
        return h`${n(e.id)} bet ${e.to}`;
      case 'raise':
        return h`${n(e.id)} raised to ${e.to}`;
      case 'fold':
        return h`${n(e.id)} folded${auto(e.auto)}`;
      case 'fourth':
        return h`Fourth card`;
      case 'equations':
        return h`Equations`;
      case 'locked':
        return h`${n(e.id)} locked in${auto(e.auto)}`;
      case 'eq-fold':
        return h`${n(e.id)} ran out of time and folded`;
      case 'takes':
        return h`${n(e.id)} took the pot: +${e.amount}`;
      case 'showdown': {
        const won = Object.entries(e.pay);
        return won.length ? h`Showdown: ${won.map(([id, amt], i) => h`${i ? ', ' : ''}${n(id)} +${amt}`)}` : h`Showdown: the pot of ${e.pot} carries over`;
      }
      case 'out':
        return h`${n(e.id)} ${isMe(e.id) ? 'are' : 'is'} out`;
      default:
        return '';
    }
  }

  function renderLog() {
    const items = [...ui.g.log].reverse().map((e) => h`<li class="${e.k === 'hand' ? 'to-log-hand' : ''}">${logLine(e)}</li>`);
    patch(el.log, h`${items}`.s);
  }

  // ---- render --------------------------------------------------------------------------------------------

  function render() {
    const g = ui.g;
    if (!g) return;
    if (ui.seenHand !== g.hand) {
      ui.seenHand = g.hand;
      ui.seen = new Set();
      ui.shownHidden = new Set();
    }
    // Hidden cards turning over at the showdown flip once.
    ui.flipNow = new Set();
    for (const p of g.players) {
      if (p.hidden && p.hidden !== 'back' && !isMe(p.id) && !ui.shownHidden.has(p.id)) {
        ui.shownHidden.add(p.id);
        ui.flipNow.add(p.id);
      }
    }
    ui.seenNext = new Set(ui.seen);
    renderPot();
    renderResult();
    renderSeats();
    renderMe();
    renderLog();
    ui.seen = ui.seenNext;
  }

  // ---- events ----------------------------------------------------------------------------------------------

  function clampAmount(v) {
    const L = ui.g?.you?.legal;
    const range = L ? L.bet || L.raise : null;
    if (!range) return v;
    return Math.max(range.min, Math.min(range.max, v));
  }

  function onClick(e) {
    const t = e.target.closest('button');
    if (!t || !root.contains(t) || t.getAttribute('aria-disabled') === 'true' || t.disabled) return;
    if (t.dataset.slot) {
      const [row, kind, i] = t.dataset.slot.split(':');
      return onSlot(row, kind, Number(i));
    }
    if (t.dataset.root) {
      const [row, i] = t.dataset.root.split(':');
      return onRoot(row, Number(i));
    }
    if (t.dataset.decl) {
      const s = ui.eq;
      s.decl = t.dataset.decl;
      if (s.decl === 'swing' && !s.bTouched) s.b = clone(s.a);
      s.sel = null;
      sendDraft();
      return render();
    }
    if (t.hasAttribute('data-lock')) return onLock();
    if (t.dataset.x) return send({ type: 'discard', op: t.dataset.x });
    if (t.hasAttribute('data-last')) {
      ui.showLast = !ui.showLast;
      return render();
    }
    if (t.dataset.step) {
      const L = ui.g?.you?.legal;
      const range = L ? L.bet || L.raise : null;
      if (!range) return;
      const cur = Number.isInteger(ui.amount) ? ui.amount : range.min;
      ui.amount = t.dataset.step === 'max' ? range.max : clampAmount(cur + Number(t.dataset.step));
      el.amt.value = ui.amount;
      return render();
    }
    if (t.dataset.bet) {
      const what = t.dataset.bet;
      if (what === 'raise') return send({ type: 'bet', to: ui.amount });
      return send({ type: what });
    }
  }

  function onInput(e) {
    if (e.target !== el.amt) return;
    const v = Number(el.amt.value);
    ui.amount = el.amt.value === '' || !Number.isFinite(v) ? null : v;
    render();
  }
  function onBlur(e) {
    if (e.target !== el.amt || !Number.isInteger(ui.amount)) return;
    ui.amount = clampAmount(ui.amount);
    el.amt.value = ui.amount;
    render();
  }
  function onKey(e) {
    if (e.key === 'Escape' && ui.eq?.sel) {
      ui.eq.sel = null;
      render();
    }
    if (e.key === 'Enter' && e.target === el.amt) {
      e.preventDefault();
      if (el.raise.getAttribute('aria-disabled') !== 'true') send({ type: 'bet', to: ui.amount });
    }
  }

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('focusout', onBlur);
  root.addEventListener('keydown', onKey);

  return {
    update(game, room) {
      ui.g = game;
      ui.room = room;
      if (game.phase === 'equation' && game.you?.draft) {
        const key = `${game.hand}`;
        if (ui.eq?.key !== key) initEq(game.you, key);
      } else if (ui.eq && game.phase !== 'equation') ui.eq = null;
      if (game.result) ui.showLast = false;
      render();
    },
    unmount() {
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onInput);
      root.removeEventListener('focusout', onBlur);
      root.removeEventListener('keydown', onKey);
      root.innerHTML = '';
    },
  };
}
