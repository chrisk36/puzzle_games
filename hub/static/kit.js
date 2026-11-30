/* Hub kit: the small piece of the hub every page loads (the hub itself and each game page).
 *
 *  - HubKit.getName() / setName() / problem(): the hub-wide username, stored under one key.
 *  - <hub-back>: the "← Hub" link at the top of every game page.
 *  - HubKit.wakeWhile(promise): a "Waking up the server…" screen if the server is slow to answer.
 *
 * Everything visual renders inside Shadow DOM, so no styles leak into or out of the games.
 */
(() => {
  'use strict';

  const NAME_KEY = 'hub.username';
  // Per-game keys used before the hub existed. Returning players keep their name.
  const OLD_NAME_KEYS = ['heavy13name', 'secretCode.username'];
  const NAME_MAX = 16;

  const store = {
    get(k) {
      try {
        return localStorage.getItem(k);
      } catch {
        return null;
      }
    },
    set(k, v) {
      try {
        if (v == null) localStorage.removeItem(k);
        else localStorage.setItem(k, v);
      } catch {
        /* private mode / blocked storage: the name just isn't remembered */
      }
    },
  };

  // Same rules as the server (lib/names.js): trimmed, whitespace collapsed, 1–16 characters.
  function clean(raw) {
    return String(raw == null ? '' : raw).normalize('NFC').replace(/\s+/g, ' ').trim();
  }
  function problem(raw) {
    const name = clean(raw);
    if (!name) return 'Please enter a username.';
    if ([...name].length > NAME_MAX) return `Usernames can be at most ${NAME_MAX} characters.`;
    if (/\p{C}/u.test(name)) return 'That username contains characters that are not allowed.';
    return '';
  }

  function migrate() {
    if (store.get(NAME_KEY) != null) return;
    for (const k of OLD_NAME_KEYS) {
      const v = clean(store.get(k));
      if (v && !problem(v)) {
        store.set(NAME_KEY, v);
        return;
      }
    }
  }
  migrate();

  function getName() {
    const v = clean(store.get(NAME_KEY));
    return v && !problem(v) ? v : '';
  }
  /** Save the hub-wide name. Returns '' on success or the reason it was refused. */
  function setName(raw) {
    const p = problem(raw);
    if (p) return p;
    const name = clean(raw);
    if (name !== getName()) {
      store.set(NAME_KEY, name);
      window.dispatchEvent(new CustomEvent('hub:name', { detail: name }));
    }
    return '';
  }
  // Another tab changed it.
  window.addEventListener('storage', (e) => {
    if (e.key === NAME_KEY) window.dispatchEvent(new CustomEvent('hub:name', { detail: getName() }));
  });

  // ---- shared look (hub tokens) --------------------------------------------------------------

  const TOKENS = `
    --hk-ink:#0b0a0f; --hk-panel:#15131c; --hk-line:#2d2938; --hk-text:#ece8f4; --hk-muted:#a8a1b8; --hk-acid:#c8ff3c;
    --hk-mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;`;

  // ---- <hub-back> ------------------------------------------------------------------------------

  class HubBack extends HTMLElement {
    connectedCallback() {
      if (this.shadowRoot) return;
      const root = this.attachShadow({ mode: 'open' });
      const href = this.getAttribute('href') || '/';
      root.innerHTML = `<style>
        :host { ${TOKENS} display: block; position: relative; z-index: 50; padding: 8px 12px 0; box-sizing: border-box; }
        a { display: inline-flex; align-items: center; gap: 7px; min-height: 30px; padding: 0 12px 0 10px;
            font: 600 12px/1 var(--hk-mono); letter-spacing: .14em; text-transform: uppercase; text-decoration: none;
            color: var(--hk-acid); background: var(--hk-ink); border: 1px solid #c8ff3c66; border-radius: 999px;
            box-shadow: 0 2px 10px rgba(0,0,0,.45); }
        a:hover { border-color: var(--hk-acid); color: var(--hk-ink); background: var(--hk-acid); }
        a:focus-visible { outline: 2px solid var(--hk-acid); outline-offset: 3px; }
        .arrow { font-size: 14px; letter-spacing: 0; }
      </style><a part="link" href=""><span class="arrow" aria-hidden="true">←</span><span>Hub</span></a>`;
      const a = root.querySelector('a');
      a.href = href;
      a.setAttribute('aria-label', 'Back to the game hub');
    }
  }
  if (!customElements.get('hub-back')) customElements.define('hub-back', HubBack);

  // ---- waking up the server ----------------------------------------------------------------------

  let wakeHost = null;
  let wakeCount = 0;
  function showWake(msg) {
    if (!wakeHost) {
      wakeHost = document.createElement('div');
      const root = wakeHost.attachShadow({ mode: 'open' });
      root.innerHTML = `<style>
        :host { ${TOKENS} position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center;
                background: rgba(11,10,15,.94); color: var(--hk-text); font: 16px/1.5 system-ui, sans-serif; padding: 24px; }
        .box { max-width: 360px; text-align: center; }
        .eyebrow { font: 600 12px/1 var(--hk-mono); letter-spacing: .2em; text-transform: uppercase; color: var(--hk-acid); }
        p { margin: 14px 0 0; color: var(--hk-muted); }
        .bulb { width: 12px; height: 12px; border-radius: 50%; background: var(--hk-acid); margin: 0 auto 18px;
                box-shadow: 0 0 18px var(--hk-acid); animation: hum 1.6s ease-in-out infinite; }
        @keyframes hum { 50% { opacity: .25; box-shadow: none; } }
        @media (prefers-reduced-motion: reduce) { .bulb { animation: none; } }
      </style><div class="box" role="status" aria-live="polite"><div class="bulb"></div>
        <div class="eyebrow">Waking up the server…</div><p class="msg"></p></div>`;
    }
    wakeHost.shadowRoot.querySelector('.msg').textContent =
      msg || 'The free server naps when nobody is around. This can take up to a minute.';
    if (!wakeHost.isConnected) document.body.appendChild(wakeHost);
  }
  function hideWake() {
    if (wakeHost && wakeHost.isConnected) wakeHost.remove();
  }

  /** Show the waking screen if `promise` hasn't settled after `delay` ms. Returns the promise. */
  function wakeWhile(promise, { delay = 2500, message } = {}) {
    wakeCount++;
    const t = setTimeout(() => showWake(message), delay);
    const done = () => {
      clearTimeout(t);
      if (--wakeCount === 0) hideWake();
    };
    Promise.resolve(promise).then(done, done);
    return promise;
  }

  window.HubKit = { NAME_MAX, getName, setName, problem, clean, wakeWhile, showWake, hideWake };
})();
