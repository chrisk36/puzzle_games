// Overload play screen. State only: the three scales, the turn order, the table, your hand, what
// you can do now and what just happened. All rule text lives in ../rules.js.
// Every class here starts with h13- (the site has global classes such as .live).

const COLORS = ['red', 'blue', 'green'];
const TOKENS = ['red', 'blue', 'green', 'rainbow'];
const WEIGHTS = [0, 1, 2, 3, 4, 5, 6];
const NAME = { red: 'Red', blue: 'Blue', green: 'Green', rainbow: 'Rainbow' };
const MINUS = '−';
const NBSP = ' ';
const signed = (n) => (n < 0 ? `${MINUS}${-n}` : String(n));
const sum = (pile) => pile.reduce((t, w) => t + w.v, 0);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;

const RAINBOW_SVG =
  '<svg viewBox="0 0 3 3" preserveAspectRatio="none" aria-hidden="true" focusable="false"><rect class="h13-s-r" x="0" y="0" width="1.02" height="3"/><rect class="h13-s-g" x="1" y="0" width="1.02" height="3"/><rect class="h13-s-b" x="2" y="0" width="1" height="3"/></svg>';
const DIAMOND_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M6 .6 11.4 6 6 11.4 .6 6Z"/></svg>';
const CHECK_SVG =
  '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const NOW_SVG = '<svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M3 1.5v9l7.5-4.5z"/></svg>';

export function mount(root, ctx) {
  const { h, raw } = ctx;
  const ui = {
    s: null,
    key: null,
    selTok: null,
    selCard: null,
    preview: null,
    busy: false,
    seenBreak: undefined,
    flash: null,
    flashTimer: null,
  };
  const hint = (tab, section, label) => raw(ctx.hint(tab, section, label).s);
  const reason = (why) => (why ? raw(h`aria-disabled="true" data-reason="${why}" title="${why}"`.s) : '');
  const tok = (t, cls = '') =>
    h`<span class="h13-tok h13-t-${t} ${cls}" role="img" aria-label="${NAME[t]} token" title="${NAME[t]} token">${t === 'rainbow' ? raw(RAINBOW_SVG) : ''}</span>`;
  const wt = (n, cls = '') => h`<span class="h13-wt ${cls}" role="img" aria-label="Weight ${n}" title="Weight ${n}">${n}</span>`;
  const playChip = (play) => (play ? h`<span class="h13-play">${tok(play.token)}${wt(play.card)}</span>` : '');
  const mine = (play) =>
    h`<div class="h13-mine">${tok(play.token, 'h13-lg')}${wt(play.card, 'h13-lg')}<span class="h13-mine-t">${NAME[play.token]} · ${play.card}</span></div>`;
  const mark = () => raw(`<span class="h13-mark" role="img" aria-label="Priority marker" title="Priority marker">${DIAMOND_SVG}</span>`);

  root.innerHTML = h`<div class="h13">
    <div class="h13-main">
      <p class="h13-last" role="status" aria-live="polite" hidden><span class="h13-last-t"></span></p>
      <section class="h13-scales" aria-label="Scales"></section>
      <section class="panel h13-order" aria-labelledby="h13-order-h" hidden>
        <h2 id="h13-order-h">Turn order ${hint('turn-order', 'order-of-turns', 'Turn order')}</h2>
        <div class="h13-order-body"></div>
      </section>
      <section class="panel h13-table" aria-labelledby="h13-table-h">
        <h2 id="h13-table-h">The table ${hint('turn-order', 'the-priority-marker', 'Priority marker')}</h2>
        <div class="h13-table-body"></div>
      </section>
    </div>
    <aside class="h13-side">
      <section class="panel h13-act" aria-label="Your move"></section>
      <section class="panel h13-hand" aria-labelledby="h13-hand-h" hidden>
        <h2 id="h13-hand-h">Your hand</h2>
        <div class="h13-hand-body"></div>
      </section>
      <section class="panel h13-log" aria-labelledby="h13-log-h">
        <h2 id="h13-log-h">Log</h2>
        <ol class="h13-log-list"></ol>
      </section>
    </aside>
  </div>`.s;

  const $ = (sel) => root.querySelector(sel);
  const el = {
    last: $('.h13-last'),
    lastText: $('.h13-last-t'),
    scales: $('.h13-scales'),
    order: $('.h13-order'),
    orderBody: $('.h13-order-body'),
    tableBody: $('.h13-table-body'),
    act: $('.h13-act'),
    hand: $('.h13-hand'),
    handBody: $('.h13-hand-body'),
    log: $('.h13-log-list'),
  };

  /** Replace a region only when its markup changed, keeping keyboard focus on the same control. */
  function put(node, markup) {
    const html = typeof markup === 'string' ? markup : markup.s;
    if (node._html === html) return;
    const a = document.activeElement;
    const k = a && node.contains(a) ? a.dataset.k : null;
    node.innerHTML = html;
    node._html = html;
    if (k) node.querySelector(`[data-k="${k}"]`)?.focus({ preventScroll: true });
  }

  const player = (id) => ui.s.players.find((p) => p.id === id) || { id, name: ctx.name(id), play: null };
  const me = () => (ui.s.you ? ui.s.players.find((p) => p.id === ui.s.you) : null);
  const cardsUp = () => ['reveal', 'study', 'resolve'].includes(ui.s.phase);
  const youTag = (id) => (id === ui.s.you ? h` <span class="muted h13-you">(you)</span>` : '');

  /** The real turn order once plays are face-up: placed, current, waiting, then passers. */
  function orderIds() {
    const s = ui.s;
    return [...s.done, s.current, ...s.queue, ...[...s.passStack].reverse()].filter(Boolean);
  }

  // ---- the scales ------------------------------------------------------------------------------

  function scaleHtml(c, you) {
    const s = ui.s;
    const limit = s.limit;
    const pile = s.scales[c];
    const total = sum(pile);
    const myTurn = s.phase === 'resolve' && s.current === s.you && you && you.play;
    const can = !!myTurn && (you.play.token === 'rainbow' || you.play.token === c);
    const after = can ? total + you.play.card : total;
    const breaks = after >= limit;
    const need = limit - total;
    // No-break spaces keep "a 5+" and "costs −3" whole when a narrow scale wraps the line.
    const risk = need <= 6 ? `a${NBSP}${need}+ breaks it · costs${NBSP}${MINUS}${pile.length}` : `safe · ${need}${NBSP}more to break`;
    const flash = ui.flash && ui.flash.scale === c ? ui.flash : null;
    const pips = [];
    for (let i = 0; i < limit; i++) pips.push(i < total ? 'h13-on' : i < after ? 'h13-gp' : '');
    // While it's your turn, the preview parts are always in place (hidden), and the note line has a
    // fixed height: showing a preview or a break never moves anything.
    return h`<div class="h13-scale h13-${c} ${can ? 'h13-live' : ''} ${breaks ? 'h13-brk' : ''} ${flash ? 'h13-flash' : ''}" data-c="${c}">
      <div class="h13-scale-head">
        <h3 class="h13-scale-name">${NAME[c]}</h3>
        <span class="h13-total num" aria-label="${NAME[c]}: ${total} of ${limit}"><b>${total}</b><span class="h13-of">/${limit}</span></span>
      </div>
      <div class="h13-meter" aria-hidden="true">${pips.map((k) => h`<i class="${k}"></i>`)}</div>
      <p class="h13-risk ${need <= 6 ? 'h13-hot' : ''}">${risk}</p>
      <p class="h13-note">${
        can
          ? h`<span class="h13-note-pv ${breaks ? 'h13-hot' : ''}" aria-hidden="true">${breaks ? `Breaks · ${MINUS}${pile.length}` : `→ ${after}/${limit}`}</span>`
          : ''
      }${flash ? h`<span class="h13-note-flash h13-hot">Broke: <span class="h13-nm">${player(flash.by).name}</span> ${MINUS}${flash.n}</span>` : ''}</p>
      <div class="h13-pile">
        ${pile.map((w) => h`<div class="h13-blk h13-v${w.v}"><b>${w.v}</b><span>${player(w.by).name}</span></div>`)}
        ${can ? h`<div class="h13-blk h13-v${you.play.card} h13-ghost" aria-hidden="true"><b>${you.play.card}</b><span>You</span></div>` : ''}
      </div>
      <div class="h13-stand" aria-hidden="true"><span class="h13-pan"></span><span class="h13-post"></span><span class="h13-base"></span></div>
      <p class="h13-count">${plural(pile.length, 'weight', 'weights')}</p>
    </div>`;
  }

  function applyPreview() {
    for (const sc of el.scales.querySelectorAll('.h13-scale')) {
      sc.classList.toggle('h13-pv', sc.dataset.c === ui.preview && sc.classList.contains('h13-live'));
    }
  }
  function setPreview(v) {
    if (v === ui.preview) return;
    ui.preview = v;
    applyPreview();
  }

  // ---- turn order -----------------------------------------------------------------------------

  function orderHtml() {
    const s = ui.s;
    const seq = orderIds();
    const groups = [];
    for (const id of seq.filter((x) => !player(x).passed)) {
      const p = player(id);
      if (!p.play) continue;
      const key = p.play.token === 'rainbow' ? 'Rainbow' : `Weight ${p.play.card}`;
      const last = groups[groups.length - 1];
      if (last && last.key === key) last.ids.push(id);
      else groups.push({ key, ids: [id], rainbow: p.play.token === 'rainbow' });
    }
    const passed = seq.filter((x) => player(x).passed);
    if (passed.length) groups.push({ key: 'Passed', ids: passed, passed: true });
    const one = (id) => {
      const p = player(id);
      const now = id === s.current;
      const n = seq.indexOf(id) + 1;
      const pos = now ? raw(NOW_SVG) : p.placed ? raw(CHECK_SVG) : n;
      return h`<li class="h13-q ${now ? 'h13-now' : p.placed ? 'h13-done' : ''} ${id === s.you ? 'h13-me' : ''}">
        <span class="h13-pos num" aria-label="${now ? 'Now' : p.placed ? 'Placed' : ordinal(n)}">${pos}</span>
        <span class="h13-nm">${p.name}</span>${youTag(id)}${playChip(p.play)}</li>`;
    };
    return h`${groups.map(
      (g) => h`<div class="h13-qrow ${g.passed ? 'h13-passers' : ''}">
        <span class="h13-qk">${g.rainbow ? tok('rainbow', 'h13-sm') : ''}${g.key}</span>
        <ol class="h13-qs">${g.ids.map(one)}</ol></div>`,
    )}`;
  }

  // ---- the table --------------------------------------------------------------------------------

  function statusHtml(p) {
    const s = ui.s;
    const parts = [];
    const st = (text, cls = '') => h`<span class="h13-stt ${cls}">${text}</span>`;
    if (s.phase === 'choose') parts.push(p.locked ? st('Locked in', 'h13-ok') : st('Choosing'));
    else if (cardsUp()) {
      parts.push(playChip(p.play));
      if (s.phase === 'study' && s.hurry.includes(p.id)) parts.push(st('Hurried'));
      if (s.phase === 'resolve') {
        if (p.id === s.current) parts.push(st('Turn', 'h13-now'));
        else if (p.placed) parts.push(st('Placed'));
        else if (p.passed) parts.push(st('Passed'));
      }
    } else if (s.phase === 'over') {
      parts.push(s.losers.includes(p.id) ? st('Crushed', 'h13-hot') : st('Safe', 'h13-ok'));
    }
    if (!p.connected) parts.push(h`<span class="badge">Offline</span>`);
    return parts;
  }

  function tableHtml() {
    const s = ui.s;
    return h`<table class="table h13-seats">
      <thead><tr><th class="h13-c-pri" scope="col"><span class="sr-only">Priority</span></th><th scope="col">Player</th><th scope="col" class="h13-c-st">Status</th><th scope="col" class="h13-c-pass">Pass</th><th scope="col" class="h13-c-sc r">Score</th></tr></thead>
      <tbody>${s.players.map(
        (p) => h`<tr class="${p.id === s.current ? 'h13-cur' : ''} ${p.id === s.you ? 'me' : ''} ${p.connected ? '' : 'h13-off'}">
          <td class="h13-c-pri">${p.id === s.priority ? mark() : ''}</td>
          <td class="h13-c-nm"><span class="h13-nm">${p.name}</span>${youTag(p.id)}</td>
          <td class="h13-c-st"><span class="h13-st">${statusHtml(p)}</span></td>
          <td class="h13-c-pass">${p.passes ? h`<span>Left</span>` : h`<span class="muted">Used</span>`}</td>
          <td class="h13-c-sc r ${p.score < 0 ? 'h13-neg' : ''}">${signed(p.score)}</td></tr>`,
      )}</tbody></table>`;
  }

  // ---- your move ----------------------------------------------------------------------------------

  function chooseHtml(you) {
    const s = ui.s;
    if (you.locked && you.play) {
      const locked = s.players.filter((p) => p.locked).length;
      return h`<h2>Locked in</h2>${mine(you.play)}
        <p class="h13-line">${locked} of ${s.players.length} locked in</p>
        <button class="btn secondary block" type="button" data-act="unplay" data-k="unplay">Change</button>`;
    }
    const ready = ui.selTok && ui.selCard !== null;
    const lockWhy = ready ? '' : ui.selTok ? 'Pick a weight.' : ui.selCard !== null ? 'Pick a token.' : 'Pick a token and a weight.';
    return h`<h2>Your play ${hint('actions', 'lock-in', 'Lock in')}</h2>
      <p class="label" id="h13-tok-l">Token</p>
      <div class="h13-toks" role="group" aria-labelledby="h13-tok-l">${TOKENS.map((t) => {
        const left = you.tokens[t] || 0;
        const sel = ui.selTok === t;
        return h`<button type="button" class="h13-tokbtn ${sel ? 'h13-sel' : ''}" data-act="tok" data-v="${t}" data-k="tok-${t}" aria-pressed="${sel ? 'true' : 'false'}"
          ${reason(left ? '' : `No ${NAME[t].toLowerCase()} token left.`)}>${tok(t)}<span class="h13-nm">${NAME[t]}</span><span class="h13-ct num">×${left}</span></button>`;
      })}</div>
      <p class="label" id="h13-wt-l">Weight</p>
      <div class="h13-wts" role="group" aria-labelledby="h13-wt-l">${WEIGHTS.map((n) => {
        const has = you.cards.includes(n);
        const sel = ui.selCard === n;
        return h`<button type="button" class="h13-wtbtn num ${sel ? 'h13-sel' : ''} ${has ? '' : 'h13-used'}" data-act="card" data-v="${n}" data-k="wt-${n}" aria-pressed="${sel ? 'true' : 'false'}"
          ${reason(has ? '' : `Weight ${n} is used.`)}>${n}</button>`;
      })}</div>
      <button type="button" class="btn primary lg block" data-act="lock" data-k="lock" ${reason(lockWhy)}>Lock in</button>`;
  }

  function resolveHtml(you) {
    const s = ui.s;
    if (s.current === you.id) {
      const opts = COLORS.filter((c) => you.play.token === 'rainbow' || c === you.play.token);
      const moves = opts.map((c) => {
        const pile = s.scales[c];
        const after = sum(pile) + you.play.card;
        return after >= s.limit
          ? h`<button type="button" class="h13-move h13-brk h13-${c}" data-act="place" data-v="${c}" data-k="place-${c}"><span class="h13-sw" aria-hidden="true"></span><span class="h13-what">Break ${c}</span><span class="h13-val num">${MINUS}${pile.length}</span></button>`
          : h`<button type="button" class="h13-move h13-${c}" data-act="place" data-v="${c}" data-k="place-${c}"><span class="h13-sw" aria-hidden="true"></span><span class="h13-what">Drop on ${c}</span><span class="h13-val num">${after}/${s.limit}</span></button>`;
      });
      let passWhy = '';
      if (you.passed) passWhy = 'You passed already this round.';
      else if (!you.passes) passWhy = s.round <= s.redealAfter ? `No pass left until round ${s.redealAfter + 1}.` : 'No pass left.';
      return h`<h2>Your turn</h2>${mine(you.play)}
        <div class="h13-moves">${moves}</div>
        <button type="button" class="btn secondary block" data-act="pass" data-k="pass" ${reason(passWhy)}>Pass</button>`;
    }
    const ahead = [...s.queue, ...[...s.passStack].reverse()].indexOf(you.id);
    const where = you.placed ? 'Placed' : ahead === 0 ? 'Up next' : ahead > 0 ? `${plural(ahead, 'player', 'players')} ahead of you` : '';
    return h`<h2>Your play</h2>${mine(you.play)}
      ${where ? h`<p class="h13-line ${ahead === 0 ? 'h13-next' : ''}">${where}</p>` : ''}`;
  }

  function actHtml() {
    const s = ui.s;
    const you = me();
    if (!you) return h`<h2>Watching</h2><p class="h13-line">${plural(s.players.length, 'player', 'players')}</p>`;
    if (s.phase === 'choose') return chooseHtml(you);
    if (s.phase === 'over') {
      const crushed = s.losers.includes(you.id);
      return h`<h2>Final score</h2>
        <p class="h13-final num ${you.score < 0 ? 'h13-neg' : ''}">${signed(you.score)}</p>
        <p class="h13-line ${crushed ? 'h13-hot' : 'h13-ok'}">${crushed ? 'Crushed' : 'Safe'}</p>`;
    }
    if (!you.play) return h`<h2>Your play</h2>`;
    if (s.phase === 'reveal' || s.phase === 'study') {
      const hc = s.hurryCount || { hurried: s.hurry.length, of: s.players.length };
      const hurried = s.hurry.includes(you.id);
      const seq = orderIds();
      return h`<h2>Your play</h2>${mine(you.play)}
        <p class="h13-line">Goes ${ordinal(seq.indexOf(you.id) + 1)} of ${seq.length}</p>
        ${s.phase === 'study'
          ? h`<div class="h13-hurry">
              <button type="button" class="btn ${hurried ? 'secondary' : 'primary'} block" data-act="hurry" data-k="hurry"
                ${hurried ? raw('aria-disabled="true" data-reason="You hurried." title="You hurried."') : ''}>${hurried ? 'Hurried' : 'Hurry'}</button>
              <span class="h13-hurry-n num">${hc.hurried}/${hc.of} hurrying</span>${hint('actions', 'hurry', 'Hurry')}
            </div>`
          : ''}`;
    }
    return resolveHtml(you);
  }

  function handHtml(you) {
    return h`<div class="h13-hrow"><span class="label">Tokens</span><span class="h13-hset">${TOKENS.map(
      (t) => h`<span class="h13-hk ${you.tokens[t] ? '' : 'h13-gone'}">${tok(t)}<span class="num">×${you.tokens[t] || 0}</span></span>`,
    )}</span></div>
      <div class="h13-hrow"><span class="label">Weights</span><span class="h13-hset">${WEIGHTS.map((n) => wt(n, you.cards.includes(n) ? '' : 'h13-used'))}</span></div>
      <div class="h13-hrow"><span class="label">Pass</span><span>${you.passes ? 'Left' : h`<span class="muted">Used</span>`}</span></div>`;
  }

  // ---- what happened ------------------------------------------------------------------------------

  const isRoundMark = (l) => l.k === 'round' && /^Round \d+$/.test(l.t);

  function logHtml() {
    const items = ui.s.log.slice(-18).reverse();
    return h`${items.map((l) =>
      isRoundMark(l)
        ? h`<li class="h13-lg-round">${l.t}</li>`
        : h`<li class="${l.k === 'break' ? 'h13-brk' : l.k === 'round' ? 'h13-lg-key' : ''}">${l.t}</li>`,
    )}`;
  }

  // ---- render -------------------------------------------------------------------------------------

  function render() {
    const s = ui.s;
    if (!s) return;
    const you = me();

    const last = [...s.log].reverse().find((l) => !isRoundMark(l));
    el.last.hidden = !last;
    if (last) {
      el.last.className = `h13-last ${last.k === 'break' ? 'h13-brk' : ''}`;
      el.last.title = last.t;
      if (el.lastText.textContent !== last.t) el.lastText.textContent = last.t;
    }

    put(el.scales, h`${COLORS.map((c) => scaleHtml(c, you))}`);
    applyPreview();

    const up = cardsUp();
    el.order.hidden = !up;
    if (up) put(el.orderBody, orderHtml());

    put(el.tableBody, tableHtml());

    el.act.classList.toggle('emph', !!s.hud?.yourTurn);
    put(el.act, actHtml());

    const showHand = !!you && !!you.tokens && s.phase !== 'choose';
    el.hand.hidden = !showHand;
    if (showHand) put(el.handBody, handHtml(you));

    put(el.log, logHtml());
  }

  // ---- input --------------------------------------------------------------------------------------

  async function send(action) {
    if (ui.busy) return;
    ui.busy = true;
    try {
      await ctx.act(action);
    } finally {
      ui.busy = false;
    }
  }

  function onClick(e) {
    const b = e.target.closest('[data-act]');
    if (!b || !root.contains(b) || b.getAttribute('aria-disabled') === 'true') return;
    const a = b.dataset.act;
    const v = b.dataset.v;
    if (a === 'tok') {
      ui.selTok = v;
      return render();
    }
    if (a === 'card') {
      ui.selCard = Number(v);
      return render();
    }
    if (a === 'lock') {
      if (!ui.selTok || ui.selCard === null) return;
      return send({ type: 'play', token: ui.selTok, card: ui.selCard });
    }
    if (a === 'unplay') return send({ type: 'unplay' });
    if (a === 'hurry') return send({ type: 'hurry' });
    if (a === 'place') return send({ type: 'place', v });
    if (a === 'pass') return send({ type: 'pass' });
  }
  // Which scale's drop button the pointer (or keyboard focus) is on: drives the preview.
  function onOver(e) {
    const b = e.target.closest && e.target.closest('[data-act="place"]');
    setPreview(b ? b.dataset.v : null);
  }
  const onLeave = () => setPreview(null);

  root.addEventListener('click', onClick);
  root.addEventListener('mouseover', onOver);
  root.addEventListener('focusin', onOver);
  root.addEventListener('mouseleave', onLeave);

  return {
    update(game) {
      const key = `${game.phase}:${game.round}`;
      if (key !== ui.key) {
        ui.key = key;
        ui.selTok = ui.selCard = null;
        ui.preview = null;
      }
      // A scale that just broke is marked for a few seconds.
      const seq = game.lastBreak ? game.lastBreak.seq : null;
      if (ui.seenBreak === undefined) ui.seenBreak = seq;
      else if (seq !== ui.seenBreak) {
        ui.seenBreak = seq;
        if (game.lastBreak) {
          ui.flash = game.lastBreak;
          clearTimeout(ui.flashTimer);
          ui.flashTimer = setTimeout(() => {
            ui.flash = null;
            render();
          }, 4000);
        }
      }
      ui.s = game;
      render();
    },
    unmount() {
      clearTimeout(ui.flashTimer);
      root.removeEventListener('click', onClick);
      root.removeEventListener('mouseover', onOver);
      root.removeEventListener('focusin', onOver);
      root.removeEventListener('mouseleave', onLeave);
      root.innerHTML = '';
    },
  };
}
