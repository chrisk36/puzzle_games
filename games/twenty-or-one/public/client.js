// Twenty or One play screen, laid out as one fixed board: the players' ledger across the top (each
// row holds that player's cards), your side of the table below it (your hand and what you can do
// now, or the equation builder), and the pot and log beside it. State only: every rule lives in
// ../rules.js; the maths is ./equation.js, the same file the engine uses, so the live result
// always matches the showdown.
//
// The look is a slate and chalk: number cards are slate tiles with a metal inlay band for the suit
// (and the suit's letter in it), operators are chalk marks on bare slate, equations sit on chalk
// ruling and results are written in chalk. At the showdown each result is written in, then a
// marker slides along a 1-to-20 number line from the target to the result.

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
  evaluate,
  termValue,
  toFloat,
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
// The amount stepper's marks: thin drawn strokes, as in every game's stepper.
const ICON_MINUS = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_PLUS = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 8h10M8 3v10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

// Chalk marks: each stroke drawn twice, a full line and a thinner offset one, so the edge breaks
// up like chalk on slate.
const CHALK = {
  '+': 'M4.6 12.4C8.7 11.9 14.9 12.3 19.5 11.8M12.3 4.6C11.9 9 12.3 15 11.9 19.4',
  '-': 'M4.5 12.3C9 11.8 15 12.4 19.5 11.9',
  '/': 'M4.5 12.3C9 11.8 15 12.4 19.5 11.9',
  x: 'M6.1 6.2C9.6 9.8 14.2 14.5 17.9 18M18 6.1C14.6 9.7 9.7 14.4 6.1 18',
  r: 'M3.4 13.4L6.6 12.1L10.1 19.6L14.5 4.7C16.9 4.5 19 4.6 21.1 4.4',
};
function chalkSvg(kind) {
  const d = CHALK[kind];
  const dots = kind === '/' ? '<circle cx="12.1" cy="6.5" r="1.6"/><circle cx="11.9" cy="17.6" r="1.6"/>' : '';
  return `<svg class="to-chalk-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="c1" d="${d}"/><path class="c2" d="${d}"/>${dots ? `<g class="cd">${dots}</g>` : ''}</svg>`;
}
const OP_SVG = { '+': chalkSvg('+'), '-': chalkSvg('-'), '/': chalkSvg('/'), x: chalkSvg('x') };
const ROOT_SVG = chalkSvg('r');
// A root written over a number: the radical's tick, joined to a bar drawn over the number.
const RAD_TICK = 'M0.9 12.4L3.2 11.3L5.8 18.8L9.6 1';
const RAD_SVG = `<svg class="to-chalk-mark" viewBox="0 0 10 20" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="c1" d="${RAD_TICK}"/><path class="c2" d="${RAD_TICK}"/></svg>`;
const radical = (v) => `<span class="to-rad">${RAD_SVG}</span><span class="to-rad-n">${v}</span>`;
/** A chalk underline, drawn under a result; `double` adds a second stroke for a winning result. */
const underline = (double) =>
  `<svg class="to-ul" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path pathLength="1" d="M1 4.2C24 3.1 52 5.1 99 3.6"/>${double ? '<path class="u2" pathLength="1" d="M4 8.4C30 7.4 61 8.9 97 7.8"/>' : ''}</svg>`;
// The 1-to-20 number line: an uneven chalk axis with a tick at every whole number.
const AXIS_SVG = (() => {
  let ticks = '';
  for (let i = 0; i < 20; i++) {
    const x = i * 10;
    const major = i === 0 || i === 19 || (i + 1) % 5 === 0;
    ticks += `M${x} ${major ? 3 : 6}V10`;
  }
  return `<svg class="to-nl-axis" viewBox="0 0 190 12" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path vector-effect="non-scaling-stroke" class="ax" d="M0 10.2C40 9.6 90 10.7 130 9.9S176 9.7 190 10.3"/><path vector-effect="non-scaling-stroke" class="tk" d="${ticks}"/></svg>`;
})();

const SIDES = { high: 'High', low: 'Low' };
const lastText = (l) => (!l ? '' : l.k === 'check' ? 'Check' : l.k === 'call' ? `Call ${l.amount}` : l.k === 'bet' ? `Bet ${l.to}` : l.k === 'raise' ? `Raise to ${l.to}` : l.k === 'fold' ? 'Fold' : '');
const clone = (eq) => ({ nums: [...eq.nums], ops: [...eq.ops], sqrt: [...eq.sqrt] });
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const seatNo = (i) => String(i + 1).padStart(2, '0');
/** A result as written after the equation: "= 15", or "≈22.136" alone when it is approximate
 *  (one relation sign, never two). */
const equals = (text) => (text.startsWith('≈') ? text : `= ${text}`);
/** The value of an equation as a float (for placing it on the number line), or null. */
function eqFloat(eq) {
  const root = new Set(eq.sqrt);
  const r = evaluate(
    eq.nums.map((id) => termValue(id, root.has(id))),
    eq.ops,
  );
  return r.error ? null : toFloat(r.value);
}
const REVEAL_MS = 2600; // how long the showdown's written-in reveal runs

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
    showLast: false,
    locking: false,
    sending: false,
    revealKey: null, // the showdown being revealed, and when it first appeared
    revealAt: 0,
  };

  root.innerHTML = h`<div class="to">
    <div class="to-table">
      <div class="to-cap" hidden></div>
      <section class="panel to-players" aria-label="Players">
        <div class="ledger-head to-head" aria-hidden="true"></div>
        <ul class="ledger to-ledger"></ul>
      </section>
    </div>
    <section class="to-desk" aria-label="Your hand" hidden>
      <div class="to-sum" aria-live="polite" hidden></div>
      <div class="to-hand" hidden></div>
      <div class="to-x" hidden></div>
      <div class="to-bet" hidden>
        <button class="btn to-fold" type="button" data-bet="fold">Fold</button>
        <button class="btn to-cc" type="button" data-bet="cc">Check</button>
        <div class="to-amt" role="group" aria-label="Amount">
          <div class="to-stepper">
            <button class="btn to-step" type="button" data-step="-1" aria-label="One less">${raw(ICON_MINUS)}</button>
            <input class="input num to-amt-in" type="number" inputmode="numeric" min="1" step="1" aria-label="Amount" />
            <button class="btn to-step" type="button" data-step="1" aria-label="One more">${raw(ICON_PLUS)}</button>
          </div>
          <button class="btn ghost to-mm" type="button" data-set="min">Min</button>
          <button class="btn ghost to-mm" type="button" data-set="max">Max</button>
        </div>
        <button class="btn primary to-raise" type="button" data-bet="raise">Bet</button>
      </div>
      <div class="to-eq" hidden></div>
      <p class="to-note" hidden></p>
    </section>
    <aside class="to-side">
      <section class="to-pot" aria-label="Pot"></section>
      <section class="to-log" aria-labelledby="to-log-h">
        <h2 class="label" id="to-log-h">Log</h2>
        <ol class="to-log-list"></ol>
      </section>
    </aside>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const el = {
    board: $('.to'),
    cap: $('.to-cap'),
    players: $('.to-players'),
    head: $('.to-head'),
    ledger: $('.to-ledger'),
    desk: $('.to-desk'),
    sum: $('.to-sum'),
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
    amtBox: $('.to-amt'),
    less: $('.to-step[data-step="-1"]'),
    more: $('.to-step[data-step="1"]'),
    sets: [...root.querySelectorAll('[data-set]')],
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
  /** Keyed list rows: each row is only rewritten when its own markup changed. */
  function patchRows(list, rows) {
    const old = new Map([...list.children].map((li) => [li.dataset.key, li]));
    let prev = null;
    for (const r of rows) {
      let li = old.get(r.key);
      old.delete(r.key);
      if (!li) {
        li = document.createElement('li');
        li.dataset.key = r.key;
      }
      if (li.className !== r.cls) li.className = r.cls;
      if (r.i != null) li.style.setProperty('--i', r.i);
      if (r.label) li.setAttribute('aria-label', r.label);
      patch(li, r.html);
      const want = prev ? prev.nextSibling : list.firstChild;
      if (want !== li) list.insertBefore(li, want);
      prev = li;
    }
    for (const li of old.values()) li.remove();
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

  // ---- pieces --------------------------------------------------------------------------------------

  /**
   * A card. Number cards are slate tiles: a crisp chalk numeral over a metal inlay band in the
   * suit's finish, with the suit's name (or letter) set into the band. The back is the same tile
   * with an empty band: neither number nor suit is known. An empty slot is a chalk outline.
   */
  function tile(id, { size = 'md', mine = false, fresh = false, attrs = '', tag = 'span', rooted = false, cls = '' } = {}) {
    const c = ['pc', 'to-t', `z-${size}`, cls];
    if (fresh) c.push('to-new');
    if (id === 'back') return h`<span class="${c.join(' ')} to-back" role="img" aria-label="Hidden card" title="Hidden card"><i></i></span>`;
    if (!id) return h`<span class="${c.join(' ')} to-slot" aria-hidden="true"></span>`;
    if (isNumber(id)) {
      const suit = SUIT_NAME[cardSuit(id)];
      const label = `${cardValue(id)} ${suit}${mine ? ', your hidden card' : ''}`;
      c.push(`s-${suit.toLowerCase()}`);
      if (mine) c.push('is-mine');
      const band = size === 'lg' || size === 'md' ? suit : suit[0];
      const num = rooted ? h`<b class="to-rt">${raw(radical(cardValue(id)))}</b>` : h`<b>${cardValue(id)}</b>`;
      const body = h`${num}<i>${band}</i>${mine ? raw(`<span class="to-eye">${ICON_HIDDEN}</span>`) : ''}`;
      if (tag === 'button') return h`<button type="button" class="${c.join(' ')}" ${raw(attrs)}>${body}</button>`;
      return h`<span class="${c.join(' ')}" role="img" aria-label="${label}" title="${label}">${body}</span>`;
    }
    // A special card on its own: a chalk mark.
    return isRoot(id) ? chalk('r', { cls: 'to-sp' }) : chalk('x', { cls: 'to-sp' });
  }

  /** An operator or √ card: a chalk mark on bare slate. */
  function chalk(kind, { out = false, pending = false, fresh = false, cls = '' } = {}) {
    const name = kind === 'r' ? 'square root' : OP_NAME[kind];
    const label = pending ? 'times, discard not chosen yet' : out ? `${name} (discarded)` : name;
    return h`<span class="to-op ${kind === 'r' ? 'is-root' : ''} ${kind === 'x' ? 'is-x' : ''} ${out ? 'out' : ''} ${pending ? 'pending' : ''} ${fresh ? 'to-new' : ''} ${cls}" role="img" aria-label="${label}" title="${label}">${raw(kind === 'r' ? ROOT_SVG : OP_SVG[kind])}</span>`;
  }

  /** A seat's number cards: hidden first, then face up, then empty slots still to come. */
  function numberTiles(p, size, { mine = false } = {}) {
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
      const fresh = id && id !== 'back' && !ui.seen.has(`${p.id}:${id}`);
      if (id) ui.seenNext.add(`${p.id}:${id}`);
      out.push(tile(id, { size, mine: mine && isHidden, fresh }));
    }
    return out;
  }

  /** √ cards, operators held, a × still waiting on its discard, then what was discarded. */
  function chalkRow(p) {
    const roots = p.specials.filter(isRoot).map((id) => {
      const fresh = !ui.seen.has(`${p.id}:${id}`);
      ui.seenNext.add(`${p.id}:${id}`);
      return chalk('r', { fresh });
    });
    const pending = p.specials.filter(isTimes).length - p.ops.filter((o) => o === 'x').length;
    return [
      ...roots,
      ...p.ops.map((op) => chalk(op)),
      ...Array.from({ length: Math.max(0, pending) }, () => chalk('x', { pending: true })),
      ...p.opsOut.map((op) => chalk(op, { out: true })),
      ...p.dropped.map(() => chalk('x', { out: true })),
    ];
  }

  /** High at the top, Low at the bottom; Swing lights both ends. */
  function gauge(decl) {
    const label = decl ? `Declared ${DECL_TEXT[decl]}` : 'No declaration';
    return h`<span class="to-gauge ${decl ? `d-${decl}` : ''}" role="img" aria-label="${label}" title="${label}"><i class="hi"></i><i class="lo"></i></span>`;
  }

  /** The 1-to-20 number line: the target ringed at its end, a marker at the result, the gap between. */
  function numberLine(value, side, label) {
    const pos = (x) => ((Math.max(1, Math.min(20, x)) - 1) / 19) * 100;
    const v = value == null ? pos(TARGET[side]) : pos(value);
    const t = pos(TARGET[side]);
    const off = value == null ? '' : value < 1 - 1e-9 ? 'off-lo' : value > 20 + 1e-9 ? 'off-hi' : '';
    const style = `--v:${v.toFixed(2)}%;--t:${t}%;--a:${Math.min(v, t).toFixed(2)}%;--w:${Math.abs(v - t).toFixed(2)}%`;
    return h`<span class="to-nl t-${side}" role="img" aria-label="${label}" title="${label}">
      <b class="to-nl-end lo">1</b>
      <span class="to-nl-in" style="${style}">${raw(AXIS_SVG)}<i class="to-nl-gap"></i><i class="to-nl-mark ${off}"></i></span>
      <b class="to-nl-end hi">20</b>
    </span>`;
  }

  /** A submitted equation, written in chalk: numbers in crisp mono, operators as chalk marks. */
  function eqChalk(eq) {
    const rooted = new Set(eq.sqrt);
    const parts = [];
    eq.nums.forEach((id, i) => {
      parts.push(rooted.has(id) ? h`<span class="to-tk to-rt">${raw(radical(cardValue(id)))}</span>` : h`<span class="to-tk">${cardValue(id)}</span>`);
      if (i < eq.ops.length) parts.push(h`<span class="to-tko">${raw(OP_SVG[eq.ops[i]])}</span>`);
    });
    return parts;
  }

  // ---- the pot ---------------------------------------------------------------------------------------

  /** The last hand can be looked back at while the cards are dealt and bet on. */
  const peekable = (g) => g.phase === 'deal' || g.phase.startsWith('betting');

  function renderPot() {
    const g = ui.g;
    const betting = g.phase.startsWith('betting');
    patch(
      el.pot,
      h`<div class="to-pot-main"><span class="label">Pot</span><span class="to-pot-n num">${g.result && !g.pot ? g.result.pot : g.pot}</span></div>
      <dl class="to-facts">
        <div><dt>Cap ${raw(ctx.hint('actions', 'the-cap', 'The cap').s)}</dt><dd class="num">${g.cap ?? '–'}</dd></div>
        ${betting ? h`<div><dt>To match</dt><dd class="num">${g.high}</dd></div>` : ''}
        ${g.carried ? h`<div><dt>Carried in</dt><dd class="num">${g.carried}</dd></div>` : ''}
      </dl>`.s,
    );
  }

  // ---- what happened ----------------------------------------------------------------------------------

  /** The hand's result as a heading in display caps (so no full stop). Two parts sit on one line,
   *  a dot between them, and each keeps its words together when the line runs short. */
  function summary(r) {
    const part = (x) => h`<span class="to-part">${x}</span>`;
    const two = (a, b) => h`${part(a)}<span class="sr-only">, </span>${part(b)}`;
    if (r.kind === 'fold') return part(h`${who(r.winner)} ${isMe(r.winner) ? 'take' : 'takes'} the pot <b class="to-plus num">+${r.amount}</b>`);
    const pay = (id) => h`<b class="to-plus num">+${r.pay[id]}</b>`;
    if (r.outcome === 'swing') return part(h`${who(r.swing)} ${isMe(r.swing) ? 'win' : 'wins'} both sides with Swing ${pay(r.swing)}`);
    if (r.outcome === 'split') return two(h`${who(r.high)} ${isMe(r.high) ? 'win' : 'wins'} High ${pay(r.high)}`, h`${who(r.low)} ${isMe(r.low) ? 'win' : 'wins'} Low ${pay(r.low)}`);
    if (r.outcome === 'high' || r.outcome === 'low') {
      const id = r[r.outcome];
      return part(h`${who(id)} ${isMe(id) ? 'win' : 'wins'} ${SIDES[r.outcome]} and the whole pot ${pay(id)}`);
    }
    return two('No winner', h`The pot of <span class="num">${r.pot}</span> carries over`);
  }
  const outLines = (r) => (r.out || []).map((id) => h`<span class="to-out-line">${who(id)} ${isMe(id) ? 'are' : 'is'} out of chips.</span>`);

  // ---- the ledger ---------------------------------------------------------------------------------------

  /** The result the ledger is showing: this hand's showdown, or the last one when asked for. */
  function revealed() {
    const g = ui.g;
    if (g.result?.kind === 'showdown') return g.result;
    if (ui.showLast && g.last?.kind === 'showdown') return g.last;
    return null;
  }

  function badge(text, cls = '') {
    return h`<span class="badge ${cls}">${text}</span>`;
  }
  function presence(p) {
    const s = ctx.seat(p.id);
    return s && !s.connected ? badge(s.away ? 'Away' : 'Reconnecting') : '';
  }
  /** The name (the shared ledger's name, with "(you)" on your own row), the first-to-act badge
   *  and any line under the name. */
  function whoCell(p, sub = '') {
    return h`<span class="to-who"><span class="to-name"><span class="who-name"><span class="nm">${p.name}</span>${isMe(p.id) ? h`<span class="you">(you)</span>` : ''}</span>${
      p.first && p.inHand && !p.out ? h`<span class="badge to-first" title="First to act this hand">1st</span>` : ''
    }</span>${sub ? h`<span class="sub">${sub}</span>` : ''}</span>`;
  }

  /** A row at the table: the player's cards, operators, what they did last, what they have in. */
  function tableRow(p, i) {
    const g = ui.g;
    // Whose turn it is. On your own turn the status bar and your controls say so already.
    const acting = g.hud.actor === p.id && !isMe(p.id);
    const won = g.result?.kind === 'fold' && g.result.winner === p.id;
    let act = '';
    if (p.out && !p.inHand) act = badge('Out');
    else if (won) act = h`<span class="to-won num">+${g.result.amount}</span>`;
    else if (p.folded) act = badge(p.eqFold ? 'Ran out of time' : 'Folded');
    else if (p.locked) act = h`<span class="badge to-b-locked">${raw(ICON_LOCK)}Locked</span>`;
    else if (p.last && (g.phase === 'deal' || g.phase.startsWith('betting'))) act = h`<span class="to-last">${lastText(p.last)}</span>`;
    if (p.out && p.inHand) act = h`${act}${badge('Out')}`;
    const html = h`<span class="seatno">${seatNo(i)}</span>
      ${whoCell(p)}
      <span class="to-cards">${p.inHand ? numberTiles(p, 'row', { mine: isMe(p.id) }) : ''}</span>
      <span class="to-ops">${p.inHand ? chalkRow(p) : ''}</span>
      <span class="to-act">${act}${presence(p)}</span>
      <span class="to-in num">${p.inHand && !p.out ? h`<span class="sr-only">In the pot </span>${p.committed}` : ''}</span>
      <span class="score">${p.chips}</span>`.s;
    const cls = ['to-p', acting ? 'acting' : '', isMe(p.id) ? 'me' : '', p.folded ? 'folded' : '', p.out ? 'out' : '', won ? 'winner' : ''];
    return { key: `t:${p.id}`, cls: cls.filter(Boolean).join(' '), html, label: p.name };
  }

  /** A row at the showdown: hidden card turned over, declaration, each equation and its distance. */
  function revealRow(p, i, r, anim) {
    const e = r.entries.find((x) => x.id === p.id);
    const won = e?.won || 0;
    let sub = '';
    let lines = '';
    if (!e) sub = p.out && !p.inHand ? 'Out' : 'Folded';
    else if (e.fold) sub = 'Ran out of time';
    else {
      if (e.decl === 'swing' && r.swing !== e.id) sub = 'Swing missed';
      lines = e.eqs.map((x, j) => {
        const paid = (r.outcome === 'swing' && r.swing === e.id) || r[x.side] === e.id;
        const value = eqFloat(x.eq);
        const label = `${x.value.text}, ${x.dist} from ${TARGET[x.side]}`;
        return h`<span class="to-ln ${x.side} ${paid ? 'paid' : ''}" style="--j:${j}">
          <span class="to-ln-eq">${eqChalk(x.eq)}</span>
          <span class="to-ln-res"><span class="to-res-w">${equals(x.value.text)}</span>${raw(underline(paid))}</span>
          ${numberLine(value, x.side, label)}
          <span class="to-ln-dist num" title="${x.dist} from ${TARGET[x.side]}">${x.dist}</span>
        </span>`;
      });
    }
    if (p.out && e) sub = sub ? `${sub}, out` : 'Out of chips';
    const html = h`<span class="seatno">${seatNo(i)}</span>
      ${whoCell({ ...p, first: false }, sub)}
      <span class="to-hid">${e ? tile(e.hidden, { size: 'row' }) : ''}</span>
      <span class="to-gcell">${e && !e.fold ? gauge(e.decl) : ''}</span>
      <span class="to-lines">${lines}</span>
      <span class="to-won num">${won ? `+${won}` : ''}</span>
      <span class="score">${won && anim ? h`<span class="to-sc-old">${p.chips - won}</span><span class="to-sc-new">${p.chips}</span>` : p.chips}</span>`.s;
    const cls = ['to-p', 'sd', isMe(p.id) ? 'me' : '', won ? 'winner' : '', !e || e.fold ? 'folded' : '', e?.eqs.length === 2 ? 'two' : '', anim ? 'to-anim' : ''];
    return { key: `r${r.hand}:${p.id}`, cls: cls.filter(Boolean).join(' '), html, i, label: p.name };
  }

  /** The ledger's column heads, lined up over the rows (the rows carry their own labels for
   *  screen readers, so the heads are hidden from them). */
  function headHtml(reveal) {
    const col = (text, cls = '') => h`<span class="${cls}">${text}</span>`;
    return reveal
      ? h`<span></span>${col('Player')}${col('Hidden', 'to-h-hid')}${col('Equation', 'to-h-eq')}${col('Result')}<span></span>${col('Distance', 'r')}${col('Won', 'r')}${col('Chips', 'r')}`.s
      : h`<span></span>${col('Player')}${col('Cards', 'to-h-cards')}<span></span>${col('In pot', 'r')}${col('Chips', 'r')}`.s;
  }

  function renderLedger() {
    const g = ui.g;
    const r = revealed();
    const n = g.players.length;
    el.players.dataset.n = n;
    el.players.style.setProperty('--n', n);
    el.players.classList.toggle('is-reveal', !!r);
    let anim = false;
    if (r) {
      const key = `${r.hand}`;
      if (r === g.result && ui.revealKey !== key) {
        ui.revealKey = key;
        ui.revealAt = performance.now();
      }
      anim = r === g.result && performance.now() - ui.revealAt < REVEAL_MS;
    }
    ui.revealAnim = anim;
    patch(el.head, headHtml(!!r));
    patchRows(
      el.ledger,
      g.players.map((p, i) => (r ? revealRow(p, i, r, anim) : tableRow(p, i))),
    );
    // While the next hand is dealt and bet on, the last hand's result stays in a line above the
    // ledger, and its full reveal can be brought back.
    const last = g.last && !g.result && peekable(g) ? g.last : null;
    el.cap.hidden = !last;
    patch(
      el.cap,
      last
        ? h`<span class="label">Hand ${last.hand}</span><span class="to-cap-line">${summary(last)}</span>${
            last.kind === 'showdown'
              ? h`<button class="btn sm secondary to-last-btn" type="button" data-k="last" data-last aria-expanded="${ui.showLast ? 'true' : 'false'}">${ui.showLast ? 'Back to the table' : `Show hand ${last.hand}`}</button>`
              : ''
          }`.s
        : '',
    );
  }

  // ---- your side of the table ------------------------------------------------------------------------

  function renderDesk() {
    const g = ui.g;
    const p = ctx.you ? player(ctx.you) : null;
    const you = g.you || {};
    const r = g.result;
    // Watchers see the summary only.
    el.desk.hidden = !p && !r;
    el.board.classList.toggle('no-desk', el.desk.hidden);
    el.sum.hidden = !r;
    // While the showdown is being written in, the summary waits for the last row.
    el.desk.classList.toggle('to-anim', !!ui.revealAnim && r?.kind === 'showdown');
    el.desk.style.setProperty('--n', g.players.length);
    if (r) {
      patch(el.sum, h`<p class="to-sum-line">${summary(r)}</p>${(r.out || []).length ? h`<p class="to-outs">${outLines(r)}</p>` : ''}`.s);
    } else patch(el.sum, '');
    const inBuilder = !r && g.phase === 'equation' && !!you.draft;
    // Looking back at the last showdown: the ledger needs the room, so your cards step aside
    // (your actions stay).
    const peeking = !r && !!revealed();
    const showHand = !!p && !r && p.inHand && !inBuilder && !peeking;
    el.hand.hidden = !showHand;
    if (showHand) {
      patch(
        el.hand,
        h`<span class="label to-desk-label">Your hand</span>
        <div class="to-track"><span class="to-tiles">${numberTiles(p, 'lg', { mine: true })}</span><span class="to-chalks">${chalkRow(p)}</span></div>`.s,
      );
    } else patch(el.hand, '');

    const xc = !r && you.xChoice;
    // The bet controls come out on your turn only; the status bar says whose turn it is.
    const betting = !r && g.phase.startsWith('betting') && p && p.inHand && !p.folded && !p.out && g.hud.actor === ctx.you;
    el.x.hidden = !xc;
    el.bet.hidden = !betting;
    el.eq.hidden = !inBuilder;
    if (xc) renderX(p);
    if (betting) renderBet(p, you.legal);
    if (inBuilder) renderEq(you, !you.locked);
    else patch(el.eq, '');

    let note = '';
    if (p && !r) {
      if (p.out) note = p.inHand ? '' : 'Out of chips';
      else if (!p.inHand) note = 'Sitting out this hand';
      else if (p.folded) note = p.eqFold ? 'Ran out of time' : 'Folded';
      else if (g.phase === 'deal' && !xc && g.hud.actor) note = `${nameOf(g.hud.actor)} is choosing a discard`;
    }
    el.note.hidden = !note;
    el.note.textContent = note;
    el.desk.classList.toggle('my-turn', !!g.hud.yourTurn);
    el.desk.classList.toggle('is-sum', !!r);
    el.desk.classList.toggle('is-peek', peeking);
    el.desk.classList.toggle('has-hand', showHand);
    el.desk.classList.toggle('is-folded', showHand && !!p.folded);
  }

  function renderX(p) {
    const has = (op) => p.ops.includes(op);
    patch(
      el.x,
      h`<span class="to-x-card">${chalk('x', { pending: true })}</span>
      <button class="btn to-x-btn" type="button" data-k="x+" data-x="+" ${disabledAttrs(!has('+') && 'Your + is already gone.')}>Discard +</button>
      <button class="btn to-x-btn" type="button" data-k="x-" data-x="-" ${disabledAttrs(!has('-') && 'Your − is already gone.')}>Discard ${raw('&minus;')}</button>
      ${raw(ctx.hint('round-flow', 'special-cards', 'Special cards').s)}`.s,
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
    for (const b of el.sets) disable(b, lockAmt);
    el.amtBox.hidden = !range;
    if (range) {
      el.amt.min = range.min;
      el.amt.max = range.max;
      if (document.activeElement !== el.amt) el.amt.value = Number.isInteger(amt) ? amt : '';
      // The stepper stops at the bounds, and says what they are.
      const n = Number.isInteger(amt) ? amt : range.min;
      const verb = L?.bet ? 'bet' : 'raise to';
      disable(el.less, lockAmt || (n <= range.min ? `The least you can ${verb} is ${range.min}.` : ''));
      disable(el.more, lockAmt || (n >= range.max ? `The most you can ${verb} is ${range.max}.` : ''));
    } else {
      el.amt.value = '';
      disable(el.less, lockAmt);
      disable(el.more, lockAmt);
    }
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

  /** The live result: written in chalk and underlined, with its distance from the target. */
  function resultHtml(hand, eq, side) {
    const c = checkEquation(hand, eq);
    if (!c.ok) return h`<span class="warn-box to-res-bad">${c.reason === 'div0' ? 'Divides by 0' : c.error}</span>`;
    const v = formatValue(c.value);
    const sides = side ? [side] : ['high', 'low'];
    return h`<span class="to-ln-res"><span class="to-res-w">${equals(v.text)}</span>${raw(underline(false))}</span>
      <span class="to-res-dist">${v.approx ? h`<span class="num to-res-approx">${raw('&asymp;')}${v.approx}</span>` : ''}${sides.map(
        (sd) => h`<span><b class="num">${formatDist(distance(c.value, TARGET[sd]))}</b> from ${TARGET[sd]}</span>`,
      )}</span>`;
  }

  function rowHtml(hand, row, side, editable) {
    const s = ui.eq;
    const eq = s[row];
    const rooted = new Set(eq.sqrt);
    const full = eq.sqrt.length >= hand.roots;
    const sel = s.sel && s.sel.row === row ? s.sel : null;
    const items = [];
    eq.nums.forEach((id, i) => {
      const on = rooted.has(id);
      const selN = sel && sel.kind === 'n' && sel.i === i;
      const suit = SUIT_NAME[cardSuit(id)];
      const attrs = `data-k="${row}-n-${i}" data-slot="${row}:n:${i}" aria-pressed="${selN ? 'true' : 'false'}" aria-label="${on ? 'square root of ' : ''}${cardValue(id)} ${suit}" ${editable ? '' : 'disabled'}`;
      items.push(h`<span class="to-term">
        ${hand.roots
          ? h`<button type="button" class="to-root ${on ? 'on' : ''}" data-k="${row}-r-${i}" data-root="${row}:${i}" aria-pressed="${on ? 'true' : 'false'}"
              aria-label="Square root on ${cardValue(id)}" ${editable ? disabledAttrs(!on && full && 'Every √ is already on a number.') : 'disabled'}>${raw(ROOT_SVG)}</button>`
          : ''}
        ${tile(id, { size: 'lg', tag: 'button', attrs, cls: `to-slot-n ${selN ? 'sel' : ''} ${id === hand.numbers[0] ? 'is-mine' : ''}`, rooted: on })}
      </span>`);
      if (i < eq.ops.length) {
        const op = eq.ops[i];
        const selO = sel && sel.kind === 'o' && sel.i === i;
        items.push(h`<button type="button" class="to-op to-slot-o ${op === 'x' ? 'is-x' : ''} ${selO ? 'sel' : ''}" data-k="${row}-o-${i}" data-slot="${row}:o:${i}"
          aria-pressed="${selO ? 'true' : 'false'}" aria-label="${OP_NAME[op]}" ${editable ? '' : 'disabled'}>${raw(OP_SVG[op])}</button>`);
      }
    });
    const name = side ? `${SIDES[side]} equation` : 'Equation';
    return h`<div class="to-row ${side ? `t-${side}` : ''} ${hand.roots ? 'has-roots' : ''}" data-row="${row}">
      <div class="to-row-eq to-track" role="group" aria-label="${name}">${items}</div>
      <div class="to-row-res">${resultHtml(hand, eq, side)}</div>
    </div>`;
  }

  function renderEq(you, editable) {
    const s = ui.eq;
    const hand = you.hand;
    const decl = editable ? s.decl : you.sub?.decl || s.decl;
    const why = ui.locking ? 'Locking in…' : lockReason(hand);
    const declBtn = (d) =>
      h`<button type="button" class="btn to-decl-btn d-${d}" data-k="decl-${d}" data-decl="${d}" aria-pressed="${decl === d ? 'true' : 'false'}" ${editable ? '' : 'disabled'}>${DECL_TEXT[d]}${
        d === 'swing' ? '' : h`<span class="to-decl-t num">${TARGET[d]}</span>`
      }</button>`;
    patch(
      el.eq,
      h`<div class="to-build ${decl ? `d-${decl}` : ''}">
        <div class="to-decl" role="group" aria-label="Declaration">
          <span class="to-rail" aria-hidden="true"><i class="hi"></i><i class="lo"></i></span>
          ${declBtn('high')}${declBtn('swing')}${declBtn('low')}
          ${editable
            ? h`<span class="to-lock-row"><button type="button" class="btn primary to-lock" data-k="lock" data-lock ${disabledAttrs(why)}>Lock in</button>${raw(ctx.hint('building-equations', 'declare', 'Declare').s)}</span>`
            : h`<span class="to-lock-row to-locked">${raw(ICON_LOCK)}Locked in</span>`}
        </div>
        <div class="to-rows">${rowsFor(decl).map(({ row, side }) => rowHtml(hand, row, side, editable))}</div>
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
    fitLog();
  }
  /** The log shows the newest lines that fit whole (the newest always); older ones wait out of sight. */
  function fitLog() {
    const room = el.log.clientHeight;
    let full = false;
    for (const li of el.log.children) {
      li.hidden = false;
      if (full || (li !== el.log.firstElementChild && li.offsetTop + li.offsetHeight > room)) {
        li.hidden = true;
        full = true;
      }
    }
  }
  const logSize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fitLog()) : null;
  logSize?.observe(el.log);

  // ---- render --------------------------------------------------------------------------------------------

  function render() {
    const g = ui.g;
    if (!g) return;
    if (ui.seenHand !== g.hand) {
      ui.seenHand = g.hand;
      ui.seen = new Set();
    }
    if (!g.last || !peekable(g)) ui.showLast = false;
    ui.seenNext = new Set(ui.seen);
    renderPot();
    renderLedger();
    renderDesk();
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
    if (t.dataset.step || t.dataset.set) {
      const L = ui.g?.you?.legal;
      const range = L ? L.bet || L.raise : null;
      if (!range) return;
      const cur = Number.isInteger(ui.amount) ? ui.amount : range.min;
      if (t.dataset.set) ui.amount = t.dataset.set === 'max' ? range.max : range.min;
      else ui.amount = clampAmount(cur + Number(t.dataset.step));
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
  // The reveal is written in over a couple of seconds; drop its animation classes once it's done.
  let revealTimer = null;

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
      if (game.result?.kind === 'showdown' && !revealTimer) {
        revealTimer = setTimeout(() => {
          revealTimer = null;
          render();
        }, REVEAL_MS + 50);
      }
    },
    unmount() {
      clearTimeout(revealTimer);
      logSize?.disconnect();
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onInput);
      root.removeEventListener('focusout', onBlur);
      root.removeEventListener('keydown', onKey);
      root.innerHTML = '';
    },
  };
}
