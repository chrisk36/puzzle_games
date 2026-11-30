// Called Shot play screen. State only: the board, your cards and hand, everyone's chips and bets,
// the calls, the showdown. Actions are verbs: Check, Bet, Match, Raise, Fold, Call, Pass, Give.
// All rule text lives in ../rules.js.

import { TYPES, TYPE_TITLES, TYPE_WORDS, CALLABLE, handLabel } from './hands.js';

const PICK_TYPES = [...TYPES].reverse(); // four of a kind first, as in the rulebook
const ORD = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
const chipsWord = (n) => `${n} chip${n === 1 ? '' : 's'}`;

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
  };

  root.innerHTML = h`<div class="cs">
    <div class="cs-main">
      <section class="panel cs-felt" aria-label="Table">
        <div class="cs-board-wrap">
          <div class="label">Board</div>
          <div class="cs-board" aria-label="Board cards"></div>
        </div>
        <dl class="cs-stats"></dl>
      </section>
      <section class="panel cs-result" aria-label="Showdown" hidden></section>
      <section class="panel cs-seat" aria-label="Your seat" hidden>
        <div class="cs-seat-top"></div>
        <div class="cs-act"></div>
      </section>
    </div>
    <aside class="cs-side">
      <section class="panel cs-players-panel" aria-labelledby="cs-players-h">
        <h2 id="cs-players-h">Players</h2>
        <ul class="cs-players"></ul>
      </section>
      <section class="panel cs-calls" aria-labelledby="cs-calls-h" hidden>
        <h2 id="cs-calls-h">Calls ${ctx.hint('calls', null, 'Calls')}</h2>
        <ol class="cs-call-list"></ol>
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
    stats: $('.cs-stats'),
    result: $('.cs-result'),
    seat: $('.cs-seat'),
    seatTop: $('.cs-seat-top'),
    act: $('.cs-act'),
    players: $('.cs-players'),
    calls: $('.cs-calls'),
    callList: $('.cs-call-list'),
    last: $('.cs-last'),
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
  /** A hand or a call: the name number boxed like a card value, then the type ("[8] straight"). */
  const hl = (x) => h`<span class="cs-hl" title="${handLabel(x)}"><span class="cs-hl-n">${x.number}</span> ${TYPE_WORDS[x.type]}</span>`;
  const card = (v, size = '', extra = '') => h`<span class="pc ${size} ${extra}" role="img" aria-label="${v}">${v}</span>`;
  const back = (size = '') => h`<span class="pc ${size} back" role="img" aria-label="Face down"></span>`;
  const disabled = (why) => raw(`aria-disabled="true" data-reason="${ctx.esc(why)}" title="${ctx.esc(why)}"`);

  // ---- table: board and numbers ----------------------------------------------------------------

  function renderTable(s) {
    const board = s.hand.board;
    // Cards turned up since the last render flip over.
    const fresh = ui.board.hand === s.hand.no ? ui.board.n : 0;
    const key = `${s.hand.no}|${board.join(',')}`;
    if (el.board._key !== key) {
      el.board._key = key;
      el.board.innerHTML = [0, 1, 2, 3].map((i) => (i < board.length ? card(board[i], 'lg', i >= fresh ? 'flip' : '').s : back('lg').s)).join('');
      ui.board = { hand: s.hand.no, n: board.length };
    }
    set(
      el.stats,
      h`<div class="cs-stat pot"><dt>Pot</dt><dd class="num">${s.hand.pot}</dd></div>
        <div class="cs-stat"><dt>Target ${ctx.hint('scoring', 'getting-safe', 'Getting safe')}</dt><dd class="num">${s.target}</dd></div>
        <div class="cs-stat"><dt>Cap ${ctx.hint('actions', 'the-cap', 'The cap')}</dt><dd class="num">${s.hand.cap}</dd></div>`,
    );
  }

  // ---- players ------------------------------------------------------------------------------------

  function said(p) {
    const x = p.said;
    if (!x) return '';
    if (x.type === 'check') return 'Checked';
    if (x.type === 'bet') return `Bet ${x.amount}`;
    if (x.type === 'match') return `Matched ${x.amount}`;
    if (x.type === 'raise') return `Raised to ${x.amount}`;
    return '';
  }

  function renderPlayers(s) {
    const actor = s.hud.actor;
    const seatOf = (id) => ui.room?.seats.find((x) => x.id === id);
    const rows = s.players.map((p) => {
      const seat = seatOf(p.id);
      const off = seat && !seat.connected;
      const mine = p.id === you();
      const pct = p.status === 'safe' ? 100 : Math.min(100, Math.round((p.chips / s.target) * 100));
      const badges = [];
      if (p.status === 'safe') badges.push(h`<span class="badge good">Safe ${ORD(p.safeNo)}</span>`);
      else if (p.status === 'bust') badges.push(h`<span class="badge bad">Bust</span>`);
      else if (p.folded) badges.push(h`<span class="badge">Folded</span>`);
      if (p.away || off) badges.push(h`<span class="badge">${p.away ? 'Away' : 'Reconnecting'}</span>`);
      const holding = p.inHand && p.status === 'active' && s.phase !== 'over';
      return h`<li class="cs-p ${p.status} ${p.folded ? 'folded' : ''} ${actor === p.id ? 'acting' : ''} ${mine ? 'me' : ''}">
        <div class="cs-p-top">
          <span class="cs-p-name">${p.name}${mine ? h` <span class="muted">(you)</span>` : ''}</span>
          ${p.starter && p.status === 'active' ? h`<span class="cs-starter" title="Starting player">Starts</span>` : ''}
          ${holding ? h`<span class="cs-mini" aria-label="Holding 2 cards"><i></i><i></i></span>` : ''}
          ${p.status === 'safe' ? '' : h`<span class="cs-p-chips num" aria-label="${chipsWord(p.chips)}">${p.chips}</span>`}
        </div>
        <div class="cs-bar" aria-hidden="true"><i style="width:${pct}%"></i></div>
        <div class="cs-p-bottom">
          ${badges}
          <span class="cs-said">${said(p)}</span>
          ${p.bet > 0 ? h`<span class="cs-bet-chip num" title="Bet this round">${p.bet}</span>` : ''}
        </div>
      </li>`;
    });
    set(el.players, h`${rows}`);
    const left = s.players.filter((p) => p.status === 'active').length;
    set($('#cs-players-h'), h`Players <span class="cs-count num">${left} at the table</span>`);
  }

  // ---- calls list ---------------------------------------------------------------------------------

  function renderCalls(s) {
    const order = s.hand.callOrder;
    const on = order.length > 0 && s.phase !== 'over';
    show(el.calls, on);
    if (!on) return;
    const made = new Map(s.hand.calls.map((c) => [c.by, c]));
    const yourHand = s.you?.hand && s.you.final ? s.you.hand : null;
    set(
      el.callList,
      h`${order.map((id) => {
        const c = made.get(id);
        const turn = s.hand.callTurn === id;
        const hitsYou = c && !c.pass && yourHand && c.type === yourHand.type && c.number === yourHand.number;
        return h`<li class="${turn ? 'cs-turn' : ''} ${c ? '' : 'pending'}">
          <span class="cs-cl-name">${who(id)}</span>
          ${c ? (c.pass ? h`<span class="cs-cl-pass">Passed</span>` : h`<span class="cs-cl-call ${hitsYou ? 'hit' : ''}">${hl(c)}</span>`) : h`<span class="cs-cl-wait">${turn ? 'Calling' : ''}</span>`}
        </li>`;
      })}`,
    );
  }

  // ---- showdown / result --------------------------------------------------------------------------

  function eventLines(events) {
    return events.map((e) => {
      if (e.type === 'bust') return h`<li class="bad">${e.id === you() ? 'You are bust' : `${nameOf(e.id)} is bust`}</li>`;
      const gifts = e.gifts ? Object.entries(e.gifts).filter(([, n]) => n > 0) : [];
      const giving = e.surplus > 0 ? (e.gifts ? h` · gave ${gifts.map(([id, n], i) => h`${i ? ', ' : ''}${whoIn(id)} ${n}`)}` : h` · giving away ${e.surplus}`) : '';
      return h`<li class="good">${e.id === you() ? 'You are safe' : `${nameOf(e.id)} is safe`} with ${e.chips}${giving}</li>`;
    });
  }

  function headline(r) {
    const total = r.pot;
    if (r.kind === 'fold') return h`${who(r.winners[0])} won ${total}`;
    if (r.how === 'all-called') return h`Every hand called · split ${total}`;
    if (r.winners.length > 1) return h`Split ${total} · ${r.winners.map((id, i) => h`${i ? ', ' : ''}${i ? whoIn(id) : who(id)} ${r.won[id]}`)}`;
    const w = r.players.find((x) => x.id === r.winners[0]);
    return h`${who(w.id)} won ${total} with ${hl(w.hand)}`;
  }

  const howText = {
    hole: 'Higher hole card',
    sum: 'Higher hole card total',
    'only-uncalled': 'Only hand not called',
    tie: 'Tied',
  };

  function resultBody(r, events, { compact = false } = {}) {
    const rows = r.players.map((x) => {
      const won = r.won[x.id] || 0;
      const called = x.calledBy.length > 0;
      return h`<li class="${won ? 'win' : ''} ${called ? 'called' : ''}">
        <span class="cs-sd-name">${who(x.id)}</span>
        <span class="cs-sd-cards">${x.hole ? x.hole.map((v) => card(v, 'sm')) : ''}</span>
        <span class="cs-sd-hand">${hl(x.hand)}</span>
        <span class="cs-sd-flag">${called ? h`<span class="badge bad cs-calledby">Called by ${x.calledBy.map((id, i) => h`${i ? ', ' : ''}${whoIn(id)}`)}</span>` : ''}</span>
        <span class="cs-sd-won num">${won ? `+${won}` : ''}</span>
      </li>`;
    });
    return h`<p class="cs-headline">${headline(r)}</p>
      ${!compact && howText[r.how] ? h`<p class="cs-how">${howText[r.how]}</p>` : ''}
      ${rows.length ? h`<ul class="cs-sd ${compact ? 'compact' : ''}">${rows}</ul>` : ''}
      ${events.length ? h`<ul class="cs-events">${eventLines(events)}</ul>` : ''}`;
  }

  function renderResult(s) {
    const r = s.hand.result;
    const on = !!r && (s.phase === 'showdown' || s.phase === 'safety');
    show(el.result, on);
    if (on) set(el.result, h`<h2>Hand ${s.hand.no}</h2>${resultBody(r, s.hand.events)}`);
    const last = s.last;
    const lastOn = !!last && !on;
    show(el.last, lastOn);
    if (lastOn) {
      $('#cs-last-h').textContent = `Hand ${last.no}`;
      set(el.lastBody, resultBody(last, last.events, { compact: true }));
    }
  }

  // ---- your seat ------------------------------------------------------------------------------------

  function renderSeat(s) {
    const me = s.you;
    show(el.seat, !!me);
    if (!me) return;
    const p = s.players.find((x) => x.id === me.id);
    if (me.status !== 'active') {
      set(
        el.seatTop,
        h`<div class="cs-out ${me.status}"><span class="cs-out-big">${me.status === 'safe' ? `Safe · ${ORD(p.safeNo)}` : 'Bust'}</span>
          <span class="muted">${me.status === 'safe' ? `with ${p.safeChips} on hand ${p.safeHand}` : `on hand ${p.bustHand}`}</span></div>`,
      );
    } else {
      const called = me.calledBy.length > 0;
      set(
        el.seatTop,
        h`<div class="cs-hole ${p.folded ? 'folded' : ''}">${me.hole ? me.hole.map((v) => card(v, 'lg')) : [back('lg'), back('lg')]}</div>
          <div class="cs-mine">
            <div class="label">Your hand ${ctx.hint('hand-rankings', null, 'Hand rankings')}</div>
            <div class="cs-handname ${called ? 'called' : ''}">${me.hand ? hl(me.hand) : ''}</div>
            ${called ? h`<span class="badge bad cs-calledby">Called by ${me.calledBy.map((id, i) => h`${i ? ', ' : ''}${whoIn(id)}`)}</span>` : ''}
            ${p.folded ? h`<span class="badge">Folded</span>` : ''}
          </div>
          <dl class="cs-mystats">
            <div><dt>Chips</dt><dd class="num big">${p.chips}</dd></div>
            <div><dt>In this hand</dt><dd class="num">${p.commit}</dd></div>
          </dl>`,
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
      html = waitHtml(s, me, p);
      key = `wait|${html.s}`;
    }
    if (key !== ui.actKey) {
      ui.actKey = key;
      el.act.innerHTML = html.s;
      el.act.classList.toggle('cs-live', !key.startsWith('wait'));
    }
    if (o) syncBet(o);
    else if (me.canCall) syncPick(s);
    else if (mySplit) syncSplit(mySplit);
  }

  function waitHtml(s, me, p) {
    if (s.phase === 'calls') {
      const mine = s.hand.calls.find((c) => c.by === me.id);
      if (mine) return h`<p class="cs-state">${mine.pass ? 'You passed' : h`Your call <b>${hl(mine)}</b>`}</p>`;
    }
    return h``;
  }

  // Betting
  function betHtml(o) {
    const range = o.bet || o.raise;
    const verb = o.bet ? 'bet' : 'raise';
    const capWhy = `Bets are capped at ${o.cap} this hand.`;
    return h`<div class="cs-bet" role="group" aria-label="Your move">
      <button class="btn danger" type="button" data-act="fold">Fold</button>
      ${o.check
        ? h`<button class="btn secondary" type="button" data-act="check">Check</button>`
        : h`<button class="btn secondary" type="button" data-act="match">Match ${o.match}</button>`}
      ${range
        ? h`<div class="cs-amt" role="group" aria-label="Amount">
            <button class="btn cs-step" type="button" data-step="-1" aria-label="One less">${raw(MINUS)}</button>
            <input class="input num cs-amt-in" type="number" inputmode="numeric" min="${range.min}" max="${range.max}" value="${ui.amount}" aria-label="${verb === 'bet' ? 'Bet amount' : 'Raise to'}" />
            <button class="btn cs-step" type="button" data-step="1" aria-label="One more">${raw(PLUS)}</button>
            <button class="btn sm ghost cs-mm" type="button" data-set="min">Min</button>
            <button class="btn sm ghost cs-mm" type="button" data-set="max">Max</button>
          </div>
          <button class="btn primary cs-go" type="button" data-act="${verb}"></button>`
        : h`<button class="btn primary" type="button" ${disabled(capWhy)}>${o.toMatch ? 'Raise' : 'Bet'}</button>`}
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

  // Calls
  function pickHtml(s) {
    const t = ui.pickType;
    const taken = takenSet(s);
    return h`<div class="cs-pick">
      <div class="cs-types" role="group" aria-label="Hand">
        ${PICK_TYPES.map((x) => h`<button class="btn sm cs-type" type="button" data-type="${x}" aria-pressed="${x === t ? 'true' : 'false'}">${TYPE_TITLES[x]}</button>`)}
      </div>
      <div class="cs-nums" role="group" aria-label="Name number">
        ${t ? CALLABLE[t].map((n) => {
          const gone = taken.has(`${t}|${n}`);
          return h`<button class="btn cs-num num ${gone ? 'taken' : ''}" type="button" data-num="${n}" aria-pressed="${n === ui.pickNum ? 'true' : 'false'}" ${gone ? disabled('Already called this hand.') : ''}>${n}</button>`;
        }) : CALLABLE.pair.map((n) => h`<button class="btn cs-num num" type="button" ${disabled('Pick a hand first.')}>${n}</button>`)}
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
    go.innerHTML = ready ? h`Call ${hl({ type: ui.pickType, number: ui.pickNum })}`.s : 'Call';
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
      <ul class="cs-split-list">
        <li class="cs-split-cols" aria-hidden="true"><span class="label">Player</span><span class="label">Chips</span><span class="label">Give</span></li>
        ${sp.recipients.map(
          (r) => h`<li>
            <span class="cs-split-name">${nameOf(r.id)}</span>
            <span class="cs-split-stack num">${r.chips}</span>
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
    renderTable(s);
    renderResult(s);
    renderSeat(s);
    renderPlayers(s);
    renderCalls(s);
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
