// The hub page: home, section tabs, season subtabs, about/credits, and 404. Every view is a real
// URL (History API); the server answers each of them with this same page (unknown URLs with a
// 404 status), so links, back/forward and refresh all work. Navigation and cards come from
// games/registry.js.

import { SITE, SECTIONS, GAMES, DEVILS_PLAN_CREDIT, DEVILS_PLAN_URL } from './registry.js';

const Kit = window.HubKit;
const $ = (id) => document.getElementById(id);

// ---- tiny escaping template --------------------------------------------------------------------
// Every interpolated value is HTML-escaped unless wrapped in raw() (used only for our own markup).

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
class Raw {
  constructor(s) {
    this.s = s;
  }
}
const raw = (s) => new Raw(s);
const join = (list) => raw(list.map((x) => (x instanceof Raw ? x.s : esc(x))).join(''));
function h(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => {
    if (Array.isArray(v)) v = join(v);
    out += (v instanceof Raw ? v.s : v == null || v === false ? '' : esc(v)) + strings[i + 1];
  });
  return raw(out);
}

// ---- routes ----------------------------------------------------------------------------------------

const clean = (p) => (p.length > 1 ? p.replace(/\/+$/, '') : p);

function resolve(pathname) {
  const p = clean(pathname);
  if (p === '/') return { view: 'home' };
  if (p === '/about') return { view: 'about' };
  for (const section of SECTIONS) {
    if (p === section.path) return { view: 'section', section };
    for (const sub of section.subsections) if (p === sub.path) return { view: 'sub', section, sub };
  }
  return { view: '404' };
}
const isHubRoute = (pathname) => resolve(pathname).view !== '404';

const gamesIn = (section, sub) =>
  GAMES.filter((g) => g.section === section.id && (!sub || g.subsection === sub.id));
const sectionOf = (g) => SECTIONS.find((s) => s.id === g.section);
const subOf = (g) => sectionOf(g)?.subsections.find((x) => x.id === g.subsection);

// ---- box art ---------------------------------------------------------------------------------------
// Each game's card is its box cover, drawn from the game's own pieces in the game's own style, so
// stepping from the hub into a game doesn't feel like a jump. A game without art gets its initials.

const SHAPES = {
  circle: '<circle cx="12" cy="12" r="9"/>',
  square: '<rect x="4" y="4" width="16" height="16"/>',
  triangle: '<polygon points="12,3 22,21 2,21"/>',
  diamond: '<polygon points="12,2 22,12 12,22 2,12"/>',
};

const ART = {
  'heavy-13': () => {
    // Three scales mid-game: one nearly broken.
    const scales = [
      ['red', 5, '5/13'],
      ['blue', 3, '3/13'],
      ['green', 11, '11/13'],
    ];
    return h`<div class="art art-h13" aria-hidden="true"><div class="h13-row">${scales.map(
      ([c, n, label]) => h`<div class="h13-scale ${n >= 9 ? 'hot' : ''}">
        <span class="h13-label">${label}</span>
        <span class="h13-pips">${raw(Array.from({ length: 13 }, (_, i) => `<i class="${i < n ? c : ''}"></i>`).join(''))}</span>
        <span class="h13-stack">${raw(Array.from({ length: Math.ceil(n / 3) }, () => `<i class="${c}"></i>`).join(''))}</span>
        <span class="h13-pan"></span><span class="h13-post"></span></div>`,
    )}</div></div>`;
  },
  'secret-code': () => {
    // Four cards picked out of the 26: a guess in progress.
    const cards = [
      ['A', 1, 'yellow', 'circle'],
      ['G', 7, 'green', 'square'],
      ['T', 20, 'blue', 'triangle'],
      ['U', 21, 'purple', 'diamond'],
    ];
    return h`<div class="art art-sc" aria-hidden="true"><div class="sc-hand">${cards.map(
      ([l, n, c, sh]) => h`<span class="sc-card c-${c}"><b>${l}</b><small>${n}</small>${raw(`<svg viewBox="0 0 24 24">${SHAPES[sh]}</svg>`)}</span>`,
    )}</div></div>`;
  },
};

const initials = (t) => t.split(/\s+/).map((w) => w[0]).join('').slice(0, 3);
const artFor = (g) => (ART[g.id] ? ART[g.id]() : h`<div class="art art-plain" aria-hidden="true"><span>${initials(g.title)}</span></div>`);

// ---- live counts -----------------------------------------------------------------------------------
// Who's playing right now, from /healthz (each game supplies a one-line summary).

let health = null;
function paintLive() {
  for (const el of document.querySelectorAll('[data-live]')) {
    const v = health?.games?.[el.dataset.live];
    el.textContent = v?.summary || '';
    el.classList.toggle('on', !!v?.players);
  }
}
async function refreshLive() {
  try {
    health = await (await fetch('/healthz', { cache: 'no-store' })).json();
  } catch {
    return;
  }
  paintLive();
}

// ---- pieces ------------------------------------------------------------------------------------------

function box(g, { from: showFrom = true } = {}) {
  const s = sectionOf(g);
  const sub = subOf(g);
  const live = g.status === 'live';
  const from = [s?.title, sub?.title].filter(Boolean).join(' · ');
  const inner = h`${artFor(g)}
    <span class="box-body">
      ${showFrom ? h`<span class="box-from">${from}</span>` : ''}
      <span class="box-title">${g.title}</span>
      <span class="box-desc">${g.description}</span>
      <span class="box-meta"><span>${g.players}</span>${live ? h`<span class="live" data-live="${g.id}"></span>` : h`<span>Coming soon</span>`}</span>
      ${live ? h`<span class="box-cta">Play ${g.title} <span aria-hidden="true">→</span></span>` : ''}
    </span>`;
  const style = g.accent ? `--game:${g.accent}` : '';
  return live
    ? h`<a class="box" href="${g.path}" style="${style}">${inner}</a>`
    : h`<div class="box off" style="${style}" aria-disabled="true">${inner}</div>`;
}

// The where-from label only on the home page; section and season pages already say it.
const shelf = (games, opts) => h`<div class="shelf">${games.map((g) => box(g, opts))}</div>`;

// An empty slot on the shelf, the same size as a game box.
const emptySlot = (text) => h`<div class="shelf"><div class="slot-empty"><p class="slot-title">${text}</p><p>New games will show up here.</p></div></div>`;
const NONE = 'Nothing here yet.';

const credit = () => h`
  <aside class="credit" aria-label="Credit">
    <p>${DEVILS_PLAN_CREDIT}</p>
    <p><a href="/about" data-nav>About &amp; credits</a> · <a href="${DEVILS_PLAN_URL}" rel="noopener" target="_blank">The Devil's Plan on Netflix ↗</a></p>
  </aside>`;

const head = (title, lede) => h`<header class="hero"><h1 tabindex="-1">${title}</h1>${lede ? h`<p class="lede">${lede}</p>` : ''}</header>`;

// ---- views -------------------------------------------------------------------------------------------

const VIEWS = {
  home() {
    const games = GAMES.filter((g) => g.status !== 'hidden');
    return {
      title: SITE.title,
      html: h`${head('Games to play with friends.', 'Pick a game, send your friends the link, and play in the browser.')}
        ${games.length ? shelf(games) : emptySlot(NONE)}`,
    };
  },

  section({ section }) {
    const subs = section.subsections;
    let body;
    if (subs.length) {
      body = subs.map((sub) => {
        const games = gamesIn(section, sub);
        return h`<section class="group" aria-labelledby="g-${sub.id}">
          <h2 id="g-${sub.id}" class="group-title"><a href="${sub.path}" data-nav>${sub.title}</a></h2>
          ${games.length ? shelf(games, { from: false }) : emptySlot(NONE)}
        </section>`;
      });
    } else {
      const games = gamesIn(section);
      body = games.length ? shelf(games, { from: false }) : emptySlot(section.empty || NONE);
    }
    return {
      title: `${section.title} · ${SITE.title}`,
      html: h`${head(section.title, section.blurb)}${section.credit ? credit() : ''}${body}`,
    };
  },

  sub({ section, sub }) {
    const games = gamesIn(section, sub);
    return {
      title: `${section.title}: ${sub.title} · ${SITE.title}`,
      html: h`${head(`${section.title}: ${sub.title}`, sub.blurb)}
        ${section.credit ? credit() : ''}
        ${games.length ? shelf(games, { from: false }) : emptySlot(NONE)}`,
    };
  },

  about() {
    return {
      title: `About & credits · ${SITE.title}`,
      html: h`
        ${head('About & credits', 'A small site for playing games with friends. Free, no accounts, no ads.')}
        <div class="prose-cols">
          <section class="prose" aria-labelledby="c-dp">
            <h2 id="c-dp">The Devil's Plan</h2>
            <p>${DEVILS_PLAN_CREDIT}</p>
            <p>The game rules come from the show. The visuals on this site are original and don't use any of the show's logos, artwork, screenshots, fonts or music.</p>
            <p><a href="${DEVILS_PLAN_URL}" rel="noopener" target="_blank">Watch The Devil's Plan on Netflix ↗</a></p>
          </section>
          <section class="prose" aria-labelledby="c-notes">
            <h2 id="c-notes">Good to know</h2>
            <ul>
              <li>Games are kept in memory, so a server restart ends any game in progress.</li>
              <li>Your name is saved in this browser and used in every game.</li>
              <li>To invite friends, copy the invite link from inside a game.</li>
            </ul>
            <h2>Christian's Games</h2>
            <p>Original games. None yet.</p>
          </section>
        </div>`,
    };
  },

  404() {
    return {
      title: `Page not found · ${SITE.title}`,
      html: h`
        ${head('Page not found', "There's no page at this address.")}
        <p><a class="btn primary" href="/" data-nav>Go to the home page</a></p>`,
    };
  },
};

// ---- render ----------------------------------------------------------------------------------------

function renderNav(r) {
  const activeSection = r.section?.id;
  $('tabs').innerHTML = h`${SECTIONS.map(
    (s) => h`<a class="tab" href="${s.path}" data-nav ${s.id === activeSection ? raw('aria-current="page"') : ''}>${s.title}</a>`,
  )}`.s;
  const subs = r.section?.subsections || [];
  $('subtabs').hidden = !subs.length;
  $('subtabs').innerHTML = subs.length
    ? h`${subs.map(
        (sub) =>
          h`<a class="subtab" href="${sub.path}" data-nav ${r.sub?.id === sub.id ? raw('aria-current="page"') : ''}>${sub.title}</a>`,
      )}`.s
    : '';
  // Keep the active tab visible on narrow screens.
  document.querySelector('.tab[aria-current], .subtab[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function render({ focus = false } = {}) {
  const r = resolve(location.pathname);
  const v = VIEWS[r.view](r);
  document.title = v.title;
  document.body.dataset.view = r.view;
  renderNav(r);
  $('main').innerHTML = v.html.s;
  paintLive();
  if (focus) $('main').querySelector('h1')?.focus({ preventScroll: true });
}

function go(href, { replace = false } = {}) {
  const url = new URL(href, location.href);
  const path = clean(url.pathname) + url.search + url.hash;
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  window.scrollTo(0, 0);
  render({ focus: true });
}

document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]');
  if (!a || a.target === '_blank') return;
  const url = new URL(a.href);
  if (url.origin !== location.origin || !isHubRoute(url.pathname)) return; // games are their own pages
  e.preventDefault();
  if (clean(url.pathname) === clean(location.pathname) && !url.hash) {
    window.scrollTo(0, 0);
    return;
  }
  go(a.href);
});
window.addEventListener('popstate', () => render({ focus: true }));

// ---- hub-wide username -------------------------------------------------------------------------

function renderWho() {
  const name = Kit.getName();
  $('who-name').textContent = name || 'Not set';
  $('who-name').classList.toggle('none', !name);
  $('who-edit').textContent = name ? 'Edit' : 'Set name';
  $('who-edit').setAttribute('aria-label', name ? `Edit your name (${name})` : 'Set your name');
}
function openNameForm() {
  $('name-form').hidden = false;
  $('who-edit').setAttribute('aria-expanded', 'true');
  $('name-input').value = Kit.getName();
  $('name-error').textContent = '';
  $('name-input').focus();
  $('name-input').select();
}
function closeNameForm() {
  $('name-form').hidden = true;
  $('who-edit').setAttribute('aria-expanded', 'false');
}
$('who-edit').addEventListener('click', () => ($('name-form').hidden ? openNameForm() : closeNameForm()));
$('name-cancel').addEventListener('click', () => {
  closeNameForm();
  $('who-edit').focus();
});
$('name-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const problem = Kit.setName($('name-input').value);
  if (problem) {
    $('name-error').textContent = problem;
    return;
  }
  renderWho();
  closeNameForm();
  $('who-edit').focus();
});
$('name-input').addEventListener('input', () => ($('name-error').textContent = ''));
$('name-form').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeNameForm();
    $('who-edit').focus();
  }
});
window.addEventListener('hub:name', renderWho);

// ---- boot ------------------------------------------------------------------------------------------

// Links shared before the hub existed: the old Heavy 13 invite format was "<site>/#ABCD".
const oldInvite = clean(location.pathname) === '/' && /^#[A-Za-z]{4}$/.test(location.hash);
const heavy = GAMES.find((g) => g.id === 'heavy-13' && g.status === 'live');
if (oldInvite && heavy) {
  location.replace(heavy.path + location.hash.toUpperCase());
} else {
  $('foot-credit').textContent = DEVILS_PLAN_CREDIT;
  renderWho();
  render();
  // If the free server is asleep, say so while it starts. The same check fills in who's playing.
  Kit.wakeWhile(refreshLive());
  setInterval(() => document.visibilityState === 'visible' && refreshLive(), 15000);
}
