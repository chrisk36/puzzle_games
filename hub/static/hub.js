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

// ---- pieces ------------------------------------------------------------------------------------------

function card(g) {
  const s = sectionOf(g);
  const sub = subOf(g);
  const live = g.status === 'live';
  const where = [s?.title, sub?.title].filter(Boolean).join(' · ');
  const inner = h`
    <span class="card-where">${where}</span>
    <span class="card-title">${g.title}</span>
    <span class="card-desc">${g.description}</span>
    <span class="card-foot">
      <span class="chip">${g.players}</span>
      ${live ? h`<span class="card-go" aria-hidden="true">Play →</span>` : h`<span class="chip">Coming soon</span>`}
    </span>`;
  return live
    ? h`<a class="card" href="${g.path}" aria-label="${g.title}: ${g.description}">${inner}</a>`
    : h`<div class="card off" aria-disabled="true">${inner}</div>`;
}

const grid = (games) => h`<div class="cards">${games.map(card)}</div>`;

const credit = () => h`
  <aside class="credit" aria-label="Credit">
    <p>${DEVILS_PLAN_CREDIT}</p>
    <p><a href="/about" data-nav>About &amp; credits</a> · <a href="${DEVILS_PLAN_URL}" rel="noopener" target="_blank">The Devil's Plan on Netflix ↗</a></p>
  </aside>`;

const empty = (text) => h`<div class="empty"><p>${text}</p></div>`;
const NONE = 'Nothing here yet.';

const head = (title, lede) => h`<section class="hero"><h1 tabindex="-1">${title}</h1>${lede ? h`<p class="lede">${lede}</p>` : ''}</section>`;

// ---- views -------------------------------------------------------------------------------------------

const VIEWS = {
  home() {
    const games = GAMES.filter((g) => g.status !== 'hidden');
    return {
      title: SITE.title,
      html: h`
        ${head(SITE.title, SITE.welcome)}
        <section aria-labelledby="all-games">
          <h2 id="all-games" class="sec-title">Games</h2>
          ${games.length ? grid(games) : empty(NONE)}
        </section>`,
    };
  },

  section({ section }) {
    const subs = section.subsections;
    let body;
    if (subs.length) {
      body = subs.map((sub) => {
        const games = gamesIn(section, sub);
        return h`<section aria-labelledby="g-${sub.id}">
          <h2 id="g-${sub.id}" class="sec-title"><a href="${sub.path}" data-nav>${sub.title}</a></h2>
          ${games.length ? grid(games) : empty(NONE)}
        </section>`;
      });
    } else {
      const games = gamesIn(section);
      body = games.length ? grid(games) : empty(section.empty || NONE);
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
      html: h`
        ${head(`${section.title}: ${sub.title}`, sub.blurb)}
        ${section.credit ? credit() : ''}
        ${games.length ? grid(games) : empty(NONE)}`,
    };
  },

  about() {
    return {
      title: `About & credits · ${SITE.title}`,
      html: h`
        ${head('About & credits', 'A small site for playing games with friends. Free, no accounts, no ads.')}
        <section class="prose" aria-labelledby="c-dp">
          <h2 id="c-dp">The Devil's Plan</h2>
          <p>${DEVILS_PLAN_CREDIT}</p>
          <p>The game rules come from the show. The visuals on this site are original and don't use any of the show's logos, artwork, screenshots, fonts or music.</p>
          <p><a href="${DEVILS_PLAN_URL}" rel="noopener" target="_blank">Watch The Devil's Plan on Netflix ↗</a></p>
        </section>
        <section class="prose" aria-labelledby="c-cg">
          <h2 id="c-cg">Christian's Games</h2>
          <p>Original games. None yet.</p>
        </section>
        <section class="prose" aria-labelledby="c-notes">
          <h2 id="c-notes">Good to know</h2>
          <ul>
            <li>Games are kept in memory, so a server restart ends any game in progress.</li>
            <li>Your name is saved in this browser and used in every game.</li>
            <li>To invite friends, copy the invite link from inside a game.</li>
          </ul>
        </section>`,
    };
  },

  404() {
    return {
      title: `Page not found · ${SITE.title}`,
      html: h`
        ${head('Page not found', "This page doesn't exist.")}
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
  // If the free server is asleep, say so while it starts.
  Kit.wakeWhile(fetch('/healthz', { cache: 'no-store' }).catch(() => {}));
}
