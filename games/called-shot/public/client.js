// Called Shot play screen: a card table seen through a scope. State only: the board, your plates
// and hand, everyone's chips, bets and calls, the showdown. Actions are verbs: Fold, Check, Match,
// Bet, Raise, Call, Pass, Give. All rule text lives in ../rules.js.
//
// Layout: a fixed board with no scrolling. Left, the table (the board plates inside corner
// brackets, the pot beside its range ticks) above your seat and your actions, or the showdown.
// Right, the ledger: one row per seat, with that player's chips, their progress to the target and
// what they just did (a bet, a call, a pass).
//
// Signature: a call closes four corner brackets onto the named hand ("8 STRAIGHT"); at the
// showdown a called hand gets one red line through it and its plates drop to grey.

import { TYPES, TYPE_TITLES, TYPE_WORDS, CALLABLE, handLabel } from './hands.js';

const PICK_TYPES = [...TYPES].reverse(); // four of a kind first, as in the rulebook
const ORD = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
const chipsWord = (n) => `${n} chip${n === 1 ? '' : 's'}`;
const pad2 = (n) => String(n).padStart(2, '0');
/** The gauge runs past the target, so the target is a notch in the bar, not its end. */
const GAUGE_SPAN = 1.2;
/** How long a fresh call's brackets, or a fresh showdown's strike, keep their animation class. */
const LOCK_MS = 900;
const STRIKE_MS = 2400;

const CORNERS = '<i class="cs-c tl"></i><i class="cs-c tr"></i><i class="cs-c bl"></i><i class="cs-c br"></i>';

export function mount(root, ctx) {
  const { h, raw } = ctx;
  const ui = {
    s: null,
    room: null,
    actKey: null,
    amount: 0,
    pickHand: null,
    pickType: null,
    pickNum: null,
    splitKey: null,
    gifts: {},
    board: { hand: 0, n: 0 },
    busy: false,
    seen: new Map(), // `${hand}|${caller}` -> when that call was first drawn
    sdHand: 0, // the hand whose showdown is on screen, and when it first appeared
    sdAt: 0,
  };

  root.innerHTML = h`<div class="cs">
    <div class="cs-main">
      <section class="cs-scope" aria-label="Table">
        <span class="cs-arm l" aria-hidden="true"></span>
        <span class="cs-arm t" aria-hidden="true"></span>
        <div class="cs-frame">
          <div class="cs-board" aria-label="Board cards"></div>
          ${raw(CORNERS)}
        </div>
        <span class="cs-arm b" aria-hidden="true"></span>
        <span class="cs-arm r" aria-hidden="true"></span>
        <div class="cs-pot"></div>
      </section>
      <section class="panel cs-result" aria-label="Showdown" hidden></section>
      <section class="panel cs-seat" aria-label="Your seat" hidden>
        <div class="cs-seat-top"></div>
        <div class="cs-act"></div>
      </section>
    </div>
    <aside class="cs-side">
      <section class="panel cs-players-panel" aria-labelledby="cs-players-h">
        <h2 id="cs-players-h"></h2>
        <ul class="ledger cs-ledger"></ul>
      </section>
      <section class="panel cs-last" aria-labelledby="cs-last-h" hidden>
        <h2 id="cs-last-h">Last hand</h2>
        <div class="cs-last-body"></div>
      </section>
    </aside>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const el = {
    board: $('.cs-board'),
    pot: $('.cs-pot'),
    result: $('.cs-result'),
    seat: $('.cs-seat'),
    seatTop: $('.cs-seat-top'),
    act: $('.cs-act'),
    playersH: $('#cs-players-h'),
    players: $('.cs-ledger'),
    last: $('.cs-last'),
    lastH: $('#cs-last-h'),
    lastBody: $('.cs-last-body'),
  };

  /** Set markup only when it changed (keeps focus and avoids flicker). */
  const set = (node, html) => {
    const s = typeof html === 'string' ? html : html.s;
    if (node._html !== s) {
      node._html = s;
      node.innerHTML = s;
    }
  };
  const show = (node, on) => {
    if (node.hidden === on) node.hidden = !on;
  };

  const you = () => ctx.you;
  const nameOf = (id) => ui.s?.players.find((p) => p.id === id)?.name || ctx.name(id);
  /** "You" for yourself, else the player's name; whoIn() for the middle of a line. */
  const who = (id) => (id === you() ? 'You' : nameOf(id));
  const whoIn = (id) => (id === you() ? 'you' : nameOf(id));
  const list = (ids) => h`${ids.map((id, i) => h`${i ? ', ' : ''}${whoIn(id)}`)}`;

  // ---- pieces -------------------------------------------------------------------------------------

  /** A steel plate with a stamped numeral (a card), or its back. */
  const plate = (v, size = '', extra = '') => h`<span class="pc ${size} ${extra}" role="img" aria-label="${v}">${v}</span>`;
  const back = (size = '') => h`<span class="pc ${size} back" role="img" aria-label="Face down"></span>`;
  /** A machined disc: chips put in. */
  const disc = (n) => h`<span class="cs-disc" aria-label="${chipsWord(n)}">${n}</span>`;
  /** A hand or a call: the name number stamped on a small plate, then the type ("[8] straight"). */
  const hl = (x) => h`<span class="cs-hl" title="${handLabel(x)}"><span class="cs-hl-n">${x.number}</span>${TYPE_WORDS[x.type]}</span>`;
  /** A called hand: four corner brackets around it. `lock` closes them in (the signature). */
  const target = (x, { lock = false, cls = '' } = {}) => h`<span class="cs-target ${lock ? 'lock' : ''} ${cls}">${raw(CORNERS)}${hl(x)}</span>`;
  /** Progress to the target: a bar with a notch at the target, the distance left in mono. */
  const gauge = (p, T, cls = '') => {
    const safe = p.status === 'safe';
    const span = T * GAUGE_SPAN;
    const fill = safe ? 100 : Math.min(100, (p.chips / span) * 100);
    const left = Math.max(0, T - p.chips);
    const label = safe ? 'Safe' : p.status === 'bust' ? 'Bust' : `${left} to the target`;
    return h`<span class="cs-gauge ${cls} ${safe ? 'safe' : ''}" role="img" aria-label="${label}">
      <span class="cs-gauge-bar"><i style="width:${fill.toFixed(1)}%"></i><b></b></span>
      <span class="cs-gauge-n num">${safe || p.status === 'bust' ? '' : left}</span>
    </span>`;
  };
  const disabled = (why) => raw(`aria-disabled="true" data-reason="${ctx.esc(why)}" title="${ctx.esc(why)}"`);

  /** Calls drawn for the first time in the last LOCK_MS get their brackets closing in. */
  const fresh = (s, by) => {
    const k = `${s.hand.no}|${by}`;
    const t = performance.now();
    if (!ui.seen.has(k)) ui.seen.set(k, t);
    return t - ui.seen.get(k) < LOCK_MS;
  };

  // ---- table: the board and the pot ----------------------------------------------------------------

  function renderTable(s) {
    const board = s.hand.board;
    // Plates turned up since the last render flip over.
    const turned = ui.board.hand === s.hand.no ? ui.board.n : 0;
    const key = `${s.hand.no}|${board.join(',')}`;
    if (el.board._key !== key) {
      el.board._key = key;
      el.board.innerHTML = [0, 1, 2, 3].map((i) => (i < board.length ? plate(board[i], 'lg', i >= turned ? 'flip' : '').s : back('lg').s)).join('');
      ui.board = { hand: s.hand.no, n: board.length };
    }
    // The range ticks beside the pot light up to the pot's share of the target.
    const lvl = Math.min(100, (s.hand.pot / s.target) * 100);
    set(
      el.pot,
      h`<span class="cs-ladder" aria-hidden="true"><i style="height:${lvl.toFixed(1)}%"></i></span>
        <dl class="cs-pot-nums">
          <div class="cs-pot-main"><dt>Pot</dt><dd class="cs-pot-n" aria-label="${chipsWord(s.hand.pot)}">${s.hand.pot}</dd></div>
          <div class="cs-cap"><dt>Cap ${ctx.hint('actions', 'the-cap', 'The cap')}</dt><dd class="num">${s.hand.cap}</dd></div>
        </dl>`,
    );
  }

  // ---- the ledger ---------------------------------------------------------------------------------

  /** What this player did this betting round, or their call. Until the hand is over a call stays
   *  in view, even for a player the showdown has just made safe (their place and full gauge say so). */
  function status(s, p, calls, hitters) {
    const c = calls.get(p.id);
    if (c && !c.pass) {
      const hit = hitters ? hitters.has(c.by) : (s.you?.calledBy || []).includes(c.by);
      return target(c, { lock: fresh(s, c.by), cls: hit ? 'hit' : hitters ? 'miss' : '' });
    }
    if (p.status === 'safe') return h`<span class="cs-st ok">Safe</span>`;
    if (p.status === 'bust') return h`<span class="cs-st">Bust</span>`;
    if (p.folded) return h`<span class="cs-st">Folded</span>`;
    if (c) return h`<span class="cs-st">Passed</span>`;
    const x = p.said;
    if (!x) return '';
    if (x.type === 'check') return h`<span class="cs-st">Checked</span>`;
    if (x.type === 'bet') return h`<span class="cs-st">Bet</span>${disc(x.amount)}`;
    if (x.type === 'match') return h`<span class="cs-st">Matched</span>${disc(x.amount)}`;
    if (x.type === 'raise') return h`<span class="cs-st">Raised to</span>${disc(x.amount)}`;
    return '';
  }

  function renderPlayers(s) {
    const actor = s.hud.actor;
    const seatOf = (id) => ui.room?.seats.find((x) => x.id === id);
    const calls = new Map(s.hand.calls.map((c) => [c.by, c]));
    const r = s.hand.result;
    const hitters = r && r.kind === 'showdown' ? new Set(r.players.flatMap((x) => x.calledBy)) : null;
    const rows = s.players.map((p, i) => {
      const seat = seatOf(p.id);
      const off = seat && !seat.connected;
      const mine = p.id === you();
      // Two plate backs while the cards are still face down; at the showdown they are face up.
      const holding = p.inHand && p.status === 'active' && !['over', 'showdown', 'safety'].includes(s.phase);
      const score = p.status === 'safe' ? ORD(p.safeNo) : p.chips;
      // Whose turn it is. On your own turn the status bar and your controls say so already.
      const acting = actor === p.id && !mine;
      return h`<li class="cs-p ${p.status} ${p.folded ? 'folded' : ''} ${acting ? 'acting' : ''} ${mine ? 'me' : ''}">
        <span class="seatno">${pad2(i + 1)}</span>
        <span class="who-name" title="${p.name}">${p.name}${mine ? h`<span class="cs-you"> (you)</span>` : ''}</span>
        <span class="cs-marks">
          ${p.away || off ? h`<span class="cs-st away">${p.away ? 'Away' : 'Reconnecting'}</span>` : ''}
          ${p.starter && p.status === 'active' ? h`<span class="cs-button" role="img" title="Starting player" aria-label="Starting player"></span>` : ''}
          ${holding ? h`<span class="cs-held" role="img" aria-label="Holding 2 cards"><i></i><i></i></span>` : ''}
        </span>
        <span class="score" aria-label="${p.status === 'safe' ? `Safe ${score}` : chipsWord(p.chips)}">${score}</span>
        <span class="cs-p-sub">
          <span class="cs-status">${status(s, p, calls, hitters)}</span>
          ${gauge(p, s.target)}
        </span>
      </li>`;
    });
    set(el.players, h`${rows}`);
    set(el.playersH, h`<span>Players</span><span class="cs-tgt">Target <b class="num">${s.target}</b>${ctx.hint('scoring', 'getting-safe', 'Getting safe')}</span>`);
  }

  // ---- showdown -------------------------------------------------------------------------------------

  /** Safe and bust lines: one line each (a long gift list ends in an ellipsis; the full line is its title). */
  function eventLines(events) {
    return events.map((e) => {
      if (e.type === 'bust') {
        const t = e.id === you() ? 'You are bust' : `${nameOf(e.id)} is bust`;
        return h`<li class="bust" title="${t}">${t}</li>`;
      }
      const gifts = e.gifts ? Object.entries(e.gifts).filter(([, n]) => n > 0) : [];
      const giving = e.surplus > 0 ? (e.gifts ? ` · ${gifts.map(([id, n]) => `${who(id)} +${n}`).join(', ')}` : ` · giving away ${e.surplus}`) : '';
      const t = `${e.id === you() ? 'You are safe' : `${nameOf(e.id)} is safe`} with ${e.chips}${giving}`;
      return h`<li class="safe" title="${t}">${t}</li>`;
    });
  }

  /** A name inside a headline: a long one is cut short (the full name is its title). */
  const nm = (id, mid = false) => h`<span class="cs-nm" title="${who(id)}">${mid ? whoIn(id) : who(id)}</span>`;

  /** A chip count inside a headline, in the display face. */
  const chipN = (n) => h`<b class="cs-n">${n}</b>`;

  /** The result in one line (the tiles under it show each winner's share). */
  function headline(r) {
    const total = chipN(r.pot);
    if (r.kind === 'fold') return h`${nm(r.winners[0])} wins ${total}`;
    if (r.how === 'all-called') return h`Every hand called · split ${total}`;
    if (r.winners.length > 1) return h`Split ${total}`;
    const w = r.players.find((x) => x.id === r.winners[0]);
    return h`${nm(w.id)} wins ${total} with ${hl(w.hand)}`;
  }

  /** The previous hand, under the ledger: how it was won beside the heading, then who won what. */
  function lastHow(r) {
    if (r.kind === 'fold') return h`<span class="cs-last-how">Everyone else folded</span>`;
    if (r.how === 'all-called') return h`<span class="cs-last-how">Every hand called</span>`;
    const w = r.players.find((x) => x.id === r.winners[0]);
    return w ? hl(w.hand) : '';
  }
  function lastWinners(r) {
    const won = (id) => h`<b class="cs-last-won">+${r.won[id]}</b>`;
    if (r.winners.length > 2) {
      const t = r.winners.map((id) => `${who(id)} +${r.won[id]}`).join(' · ');
      return h`<p class="cs-last-many" title="${t}">${r.winners.map((id, i) => h`${i ? ' · ' : ''}${who(id)} ${won(id)}`)}</p>`;
    }
    return h`<ul class="cs-last-rows">${r.winners.map((id) => h`<li><span class="cs-nm" title="${who(id)}">${who(id)}</span>${won(id)}</li>`)}</ul>`;
  }

  const howText = {
    hole: 'Higher hole card',
    sum: 'Higher hole card total',
    'only-uncalled': 'Only hand not called',
    tie: 'Tied',
  };

  /** One revealed hand: the player's plates and hand; a called one is struck through. */
  function tiles(r) {
    let k = 0;
    return r.players.map((x) => {
      const won = r.won[x.id] || 0;
      const called = x.calledBy.length > 0;
      const by = called ? `called by ${x.calledBy.map(whoIn).join(', ')}` : '';
      return h`<li class="cs-tile ${won ? 'win' : ''} ${called ? 'called' : ''}" ${called ? raw(`style="--k:${k++}"`) : ''}>
        <span class="cs-tile-who"><b title="${who(x.id)}">${who(x.id)}</b>${called ? h`<span class="cs-tile-by" title="${by}">${by}</span>` : ''}</span>
        <span class="cs-tile-hand">
          <span class="cs-tile-plates">${x.hole ? x.hole.map((v) => plate(v, 'sm')) : ''}</span>
          ${hl(x.hand)}
          ${called ? raw('<i class="cs-strike" aria-hidden="true"></i>') : ''}
        </span>
        <span class="cs-tile-won">${won ? `+${won}` : ''}</span>
      </li>`;
    });
  }

  function renderResult(s) {
    const r = s.hand.result;
    const sd = !!r && (s.phase === 'showdown' || s.phase === 'safety');
    const splitting = !!s.split && !!s.you && s.split.id === s.you.id;
    const on = sd && !splitting;
    show(el.result, on);
    if (on) {
      const t = performance.now();
      if (ui.sdHand !== s.hand.no) {
        ui.sdHand = s.hand.no;
        ui.sdAt = t;
      }
      // The strike plays once; later redraws of the same showdown show it already drawn.
      el.result.classList.toggle('still', t - ui.sdAt > STRIKE_MS);
      set(
        el.result,
        h`<div class="cs-result-head"><h2 class="cs-headline">${headline(r)}</h2>${howText[r.how] ? h`<span class="cs-how">${howText[r.how]}</span>` : ''}</div>
          ${r.players.length ? h`<ul class="cs-tiles ${r.players.length > 6 ? 'many' : ''}">${tiles(r)}</ul>` : ''}
          ${s.hand.events.length ? h`<ul class="cs-events">${eventLines(s.hand.events)}</ul>` : ''}`,
      );
    }
    const last = s.last;
    const lastOn = !!last && !sd;
    show(el.last, lastOn);
    if (lastOn) {
      set(el.lastH, h`<span>Hand ${last.no}</span>${lastHow(last)}`);
      set(el.lastBody, lastWinners(last));
    }
  }

  // ---- your seat ------------------------------------------------------------------------------------

  function renderSeat(s) {
    const me = s.you;
    const sd = s.phase === 'showdown' || s.phase === 'safety';
    const splitting = !!s.split && !!me && s.split.id === me.id;
    // At the showdown your plates are in the reveal: the seat steps aside unless you have chips to give.
    const on = !!me && (!sd || splitting);
    show(el.seat, on);
    if (!on) {
      if (ui.actKey !== null) {
        ui.actKey = null;
        el.act.innerHTML = '';
        el.act.className = 'cs-act';
      }
      return;
    }
    const p = s.players.find((x) => x.id === me.id);
    el.seat.classList.toggle('out', me.status !== 'active' && !splitting);
    if (me.status !== 'active') {
      set(
        el.seatTop,
        h`<div class="cs-out ${me.status}"><span class="cs-out-big">${me.status === 'safe' ? `Safe · ${ORD(p.safeNo)}` : 'Bust'}</span>
          <span class="cs-out-sub">${me.status === 'safe' ? `with ${p.safeChips} on hand ${p.safeHand}` : `on hand ${p.bustHand}`}</span></div>`,
      );
    } else {
      const called = me.calledBy.length > 0;
      const lock = called && me.calledBy.some((id) => fresh(s, id));
      set(
        el.seatTop,
        h`<div class="cs-hole ${p.folded ? 'folded' : ''}">${me.hole ? me.hole.map((v) => plate(v, 'lg')) : [back('lg'), back('lg')]}</div>
          <div class="cs-mine">
            <div class="label">Your hand ${ctx.hint('hand-rankings', null, 'Hand rankings')}</div>
            <div class="cs-handname">${me.hand ? (called ? target(me.hand, { lock, cls: 'on-you' }) : hl(me.hand)) : ''}</div>
            ${called ? h`<span class="cs-note">Called by ${list(me.calledBy)}</span>` : p.folded ? h`<span class="cs-note">Folded</span>` : ''}
          </div>
          <div class="cs-stack">
            <dl class="cs-stack-nums">
              <div><dt>Chips</dt><dd class="cs-chips" aria-label="${chipsWord(p.chips)}">${p.chips}</dd></div>
              <div class="cs-inpot"><dt>In pot</dt><dd>${disc(p.commit)}</dd></div>
            </dl>
            ${gauge(p, s.target, 'wide')}
          </div>`,
      );
    }
    renderActions(s, me, p);
  }

  function renderActions(s, me, p) {
    let key;
    let html;
    const o = me.options;
    const mySplit = s.split && s.split.id === me.id ? s.split : null;
    if (o) {
      key = `bet|${s.hand.no}|${s.hand.round}|${p.commit}|${JSON.stringify(o)}`;
      if (key !== ui.actKey) {
        const range = o.bet || o.raise;
        ui.amount = range ? range.min : 0;
        html = betHtml(o);
      }
    } else if (me.canCall) {
      key = `call|${s.hand.no}|${s.hand.calls.length}`;
      if (ui.pickHand !== s.hand.no) {
        ui.pickHand = s.hand.no;
        ui.pickType = null;
        ui.pickNum = null;
      }
      if (key !== ui.actKey) html = pickHtml(s);
    } else if (mySplit) {
      key = `split|${s.hand.no}|${mySplit.surplus}|${mySplit.recipients.map((r) => r.id).join(',')}`;
      if (key !== ui.splitKey) {
        ui.splitKey = key;
        ui.gifts = { ...mySplit.suggestion };
      }
      if (key !== ui.actKey) html = splitHtml(mySplit);
    } else {
      html = waitHtml(s, me);
      key = `wait|${html.s}`;
    }
    if (key !== ui.actKey) {
      ui.actKey = key;
      el.act.innerHTML = html.s;
      el.act.classList.toggle('cs-live', !key.startsWith('wait'));
      el.act.classList.toggle('cs-said', key.startsWith('wait') && !!html.s);
    }
    if (o) syncBet(o);
    else if (me.canCall) syncPick(s);
    else if (mySplit) syncSplit(mySplit);
  }

  function waitHtml(s, me) {
    if (s.phase === 'calls' && me.status === 'active') {
      const mine = s.hand.calls.find((c) => c.by === me.id);
      if (mine) {
        return mine.pass
          ? h`<p class="cs-state"><span class="label">Your call</span><span class="cs-st">Passed</span></p>`
          : h`<p class="cs-state"><span class="label">Your call</span>${target(mine, { lock: fresh(s, me.id), cls: 'big' })}</p>`;
      }
    }
    return h``;
  }

  // Betting
  function betHtml(o) {
    const range = o.bet || o.raise;
    const verb = o.bet ? 'bet' : 'raise';
    const capWhy = `Bets are capped at ${o.cap} this hand.`;
    return h`<div class="cs-bet" role="group" aria-label="Your move">
      <div class="cs-bet-l">
        <button class="btn secondary" type="button" data-act="fold">Fold</button>
        ${o.check
          ? h`<button class="btn secondary" type="button" data-act="check">Check</button>`
          : h`<button class="btn secondary" type="button" data-act="match">Match ${o.match}</button>`}
      </div>
      ${range
        ? h`<div class="cs-bet-r">
            <div class="cs-amt" role="group" aria-label="Amount">
              <button class="btn cs-step" type="button" data-step="-1" aria-label="One less">${raw(MINUS)}</button>
              <input class="input num cs-amt-in" type="number" inputmode="numeric" min="${range.min}" max="${range.max}" value="${ui.amount}" aria-label="${verb === 'bet' ? 'Bet amount' : 'Raise to'}" />
              <button class="btn cs-step" type="button" data-step="1" aria-label="One more">${raw(PLUS)}</button>
            </div>
            <button class="btn ghost cs-mm" type="button" data-set="min">Min</button>
            <button class="btn ghost cs-mm" type="button" data-set="max">Max</button>
            <button class="btn primary cs-go" type="button" data-act="${verb}"></button>
          </div>`
        : h`<div class="cs-bet-r"><button class="btn primary cs-go" type="button" ${disabled(capWhy)}>${o.toMatch ? 'Raise' : 'Bet'}</button></div>`}
    </div>`;
  }

  function syncBet(o) {
    const range = o.bet || o.raise;
    if (!range) return;
    const input = el.act.querySelector('.cs-amt-in');
    const go = el.act.querySelector('.cs-go');
    if (!input || !go) return;
    if (document.activeElement !== input && String(ui.amount) !== input.value) input.value = ui.amount;
    const n = Number(ui.amount);
    const okAmt = Number.isInteger(n) && n >= range.min && n <= range.max;
    go.textContent = o.bet ? `Bet ${okAmt ? n : ''}`.trim() : `Raise to ${okAmt ? n : ''}`.trim();
    const why = !okAmt ? (n > range.max ? `Bets are capped at ${o.cap} this hand.` : `${o.bet ? 'Bet' : 'Raise to'} at least ${range.min}.`) : ui.busy ? 'Sending…' : '';
    if (why) {
      go.setAttribute('aria-disabled', 'true');
      go.dataset.reason = why;
      go.title = why;
    } else {
      go.removeAttribute('aria-disabled');
      delete go.dataset.reason;
      go.removeAttribute('title');
    }
    for (const b of el.act.querySelectorAll('[data-step]')) {
      const at = Number(b.dataset.step) < 0 ? n <= range.min : n >= range.max;
      b.disabled = at;
    }
  }

  // Calls: a hand type, then its name number on a plate.
  function pickHtml(s) {
    const t = ui.pickType;
    const taken = takenSet(s);
    return h`<div class="cs-pick">
      <div class="cs-types" role="group" aria-label="Hand">
        ${PICK_TYPES.map((x) => h`<button class="btn sm cs-type" type="button" data-type="${x}" aria-pressed="${x === t ? 'true' : 'false'}">${TYPE_TITLES[x]}</button>`)}
        <span class="cs-types-hint">${ctx.hint('calls', null, 'Calls')}</span>
      </div>
      <div class="cs-nums" role="group" aria-label="Name number">
        ${t
          ? CALLABLE[t].map((n) => {
              const gone = taken.has(`${t}|${n}`);
              return h`<button class="pc cs-num ${gone ? 'taken' : ''}" type="button" data-num="${n}" aria-pressed="${n === ui.pickNum ? 'true' : 'false'}" ${gone ? disabled('Already called this hand.') : ''}>${n}${gone ? '' : raw(CORNERS)}</button>`;
            })
          : CALLABLE.pair.map((n) => h`<button class="pc cs-num" type="button" ${disabled('Pick a hand first.')}>${n}</button>`)}
      </div>
      <div class="cs-pick-go">
        <button class="btn primary cs-call-go" type="button" data-act="call"></button>
        <button class="btn" type="button" data-act="pass">Pass</button>
      </div>
    </div>`;
  }

  const takenSet = (s) => new Set(s.hand.calls.filter((c) => !c.pass).map((c) => `${c.type}|${c.number}`));

  function syncPick(s) {
    const go = el.act.querySelector('.cs-call-go');
    if (!go) return;
    const taken = takenSet(s);
    const ready = ui.pickType && ui.pickNum && !taken.has(`${ui.pickType}|${ui.pickNum}`);
    go.textContent = ready ? `Call ${handLabel({ type: ui.pickType, number: ui.pickNum })}` : 'Call';
    const why = ready ? '' : ui.pickType ? 'Pick a number.' : 'Pick a hand.';
    if (why) {
      go.setAttribute('aria-disabled', 'true');
      go.dataset.reason = why;
      go.title = why;
    } else {
      go.removeAttribute('aria-disabled');
      delete go.dataset.reason;
      go.removeAttribute('title');
    }
  }

  // Surplus
  function splitHtml(sp) {
    return h`<div class="cs-split">
      <div class="cs-split-head">
        <span class="label">Surplus ${ctx.hint('actions', 'give-away-surplus', 'Give away surplus')}</span><b class="num">${sp.surplus}</b>
        <span class="label">Left</span><b class="num cs-left">0</b>
      </div>
      <ul class="cs-split-list ${sp.recipients.length > 3 ? 'two' : ''}">
        ${(sp.recipients.length > 3 ? [0, 1] : [0]).map(() => h`<li class="cs-split-cols" aria-hidden="true"><span>Player</span><span>Chips</span><span>Give</span></li>`)}
        ${sp.recipients.map(
          (r) => h`<li>
            <span class="cs-split-name" title="${nameOf(r.id)}">${nameOf(r.id)}</span>
            <span class="cs-split-stack num" aria-label="${chipsWord(r.chips)}">${r.chips}</span>
            <span class="cs-amt" role="group" aria-label="Chips for ${nameOf(r.id)}">
              <button class="btn cs-step" type="button" data-gift="${r.id}" data-d="-1" aria-label="One less for ${nameOf(r.id)}">${raw(MINUS)}</button>
              <input class="input num cs-gift-in" type="number" inputmode="numeric" min="0" max="${sp.surplus}" data-gift-in="${r.id}" value="${ui.gifts[r.id] ?? 0}" aria-label="Chips for ${nameOf(r.id)}" />
              <button class="btn cs-step" type="button" data-gift="${r.id}" data-d="1" aria-label="One more for ${nameOf(r.id)}">${raw(PLUS)}</button>
            </span>
          </li>`,
        )}
      </ul>
      <div class="cs-pick-go">
        <button class="btn primary cs-give" type="button" data-act="split">Give ${sp.surplus}</button>
        <button class="btn ghost" type="button" data-act="even">Spread evenly</button>
      </div>
    </div>`;
  }

  function splitProblem(sp) {
    let sum = 0;
    for (const r of sp.recipients) {
      const n = Number(ui.gifts[r.id] ?? 0);
      if (!Number.isInteger(n) || n < 0) return 'Give whole numbers of chips.';
      sum += n;
    }
    if (sum !== sp.surplus) return sum < sp.surplus ? `${sp.surplus - sum} left to give.` : `${sum - sp.surplus} too many.`;
    const zeros = sp.recipients.filter((r) => r.chips === 0);
    const need = Math.min(sp.surplus, zeros.length);
    if (zeros.filter((r) => Number(ui.gifts[r.id]) >= 1).length < need) {
      return sp.surplus >= zeros.length ? 'Every player at 0 chips must get at least 1.' : 'Give 1 chip each to players at 0.';
    }
    return '';
  }

  function syncSplit(sp) {
    let sum = 0;
    for (const r of sp.recipients) {
      const n = Number(ui.gifts[r.id] ?? 0);
      sum += Number.isFinite(n) ? n : 0;
      const input = el.act.querySelector(`[data-gift-in="${CSS.escape(r.id)}"]`);
      if (input && document.activeElement !== input && input.value !== String(ui.gifts[r.id] ?? 0)) input.value = ui.gifts[r.id] ?? 0;
    }
    const left = el.act.querySelector('.cs-left');
    if (left) left.textContent = String(sp.surplus - sum);
    const go = el.act.querySelector('.cs-give');
    const why = splitProblem(sp) || (ui.busy ? 'Sending…' : '');
    if (why) {
      go.setAttribute('aria-disabled', 'true');
      go.dataset.reason = why;
      go.title = why;
    } else {
      go.removeAttribute('aria-disabled');
      delete go.dataset.reason;
      go.removeAttribute('title');
    }
  }

  // ---- events -------------------------------------------------------------------------------------

  async function send(action) {
    if (ui.busy) return;
    ui.busy = true;
    try {
      await ctx.act(action);
    } finally {
      ui.busy = false;
      if (ui.s) render();
    }
  }

  function onClick(e) {
    const t = e.target;
    if (t.closest('[aria-disabled="true"]')) return;
    const s = ui.s;
    if (!s || !s.you) return;
    const o = s.you.options;

    const step = t.closest('[data-step]');
    if (step && o) {
      const range = o.bet || o.raise;
      const n = Number.isInteger(Number(ui.amount)) ? Number(ui.amount) : range.min;
      ui.amount = Math.min(range.max, Math.max(range.min, n + Number(step.dataset.step)));
      el.act.querySelector('.cs-amt-in').value = ui.amount;
      return syncBet(o);
    }
    const setTo = t.closest('[data-set]');
    if (setTo && o) {
      const range = o.bet || o.raise;
      ui.amount = setTo.dataset.set === 'max' ? range.max : range.min;
      el.act.querySelector('.cs-amt-in').value = ui.amount;
      return syncBet(o);
    }
    const type = t.closest('[data-type]');
    if (type) {
      ui.pickType = type.dataset.type;
      if (ui.pickNum && !CALLABLE[ui.pickType].includes(ui.pickNum)) ui.pickNum = null;
      if (ui.pickNum && takenSet(s).has(`${ui.pickType}|${ui.pickNum}`)) ui.pickNum = null;
      ui.actKey = null; // redraw the number row
      return render();
    }
    const num = t.closest('[data-num]');
    if (num) {
      ui.pickNum = Number(num.dataset.num);
      for (const b of el.act.querySelectorAll('[data-num]')) b.setAttribute('aria-pressed', String(Number(b.dataset.num) === ui.pickNum));
      return syncPick(s);
    }
    const gift = t.closest('[data-gift]');
    if (gift && s.split) {
      const id = gift.dataset.gift;
      const cur = Number(ui.gifts[id]) || 0;
      ui.gifts[id] = Math.max(0, Math.min(s.split.surplus, cur + Number(gift.dataset.d)));
      el.act.querySelector(`[data-gift-in="${CSS.escape(id)}"]`).value = ui.gifts[id];
      return syncSplit(s.split);
    }
    const a = t.closest('[data-act]');
    if (!a) return;
    const what = a.dataset.act;
    if (what === 'fold' || what === 'check' || what === 'match' || what === 'pass') return send({ type: what });
    if (what === 'bet' || what === 'raise') return send({ type: what, amount: Number(ui.amount) });
    if (what === 'call') return send({ type: 'call', hand: ui.pickType, number: ui.pickNum });
    if (what === 'even' && s.split) {
      ui.gifts = { ...s.split.suggestion };
      for (const r of s.split.recipients) el.act.querySelector(`[data-gift-in="${CSS.escape(r.id)}"]`).value = ui.gifts[r.id];
      return syncSplit(s.split);
    }
    if (what === 'split' && s.split) {
      const gifts = Object.fromEntries(s.split.recipients.map((r) => [r.id, Number(ui.gifts[r.id]) || 0]));
      return send({ type: 'split', gifts });
    }
  }

  function onInput(e) {
    const s = ui.s;
    if (!s?.you) return;
    if (e.target.classList.contains('cs-amt-in') && s.you.options) {
      ui.amount = e.target.value === '' ? '' : Number(e.target.value);
      return syncBet(s.you.options);
    }
    const id = e.target.dataset.giftIn;
    if (id && s.split) {
      ui.gifts[id] = e.target.value === '' ? 0 : Number(e.target.value);
      return syncSplit(s.split);
    }
  }

  function onKey(e) {
    if (e.key !== 'Enter') return;
    if (e.target.classList.contains('cs-amt-in')) {
      e.preventDefault();
      el.act.querySelector('.cs-go')?.click();
    } else if (e.target.dataset.giftIn) {
      e.preventDefault();
      el.act.querySelector('.cs-give')?.click();
    }
  }

  root.addEventListener('click', onClick);
  root.addEventListener('input', onInput);
  root.addEventListener('keydown', onKey);

  function render() {
    const s = ui.s;
    if (!s) return;
    if (ui.seenHand !== s.hand.no) {
      ui.seenHand = s.hand.no;
      ui.seen.clear();
    }
    renderTable(s);
    renderResult(s);
    renderSeat(s);
    renderPlayers(s);
  }

  return {
    update(game, room) {
      ui.s = game;
      ui.room = room;
      render();
    },
    unmount() {
      root.removeEventListener('click', onClick);
      root.removeEventListener('input', onInput);
      root.removeEventListener('keydown', onKey);
      root.innerHTML = '';
    },
  };
}

const MINUS = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 8h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const PLUS = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 8h10M8 3v10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
