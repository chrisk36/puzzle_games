// Small DOM helpers shared by the hub pages, the room page and every game's play screen.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Escape a value for HTML text or a quoted attribute. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export class Raw {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
/** Mark a string as trusted markup (only for our own HTML). */
export const raw = (s) => new Raw(String(s));

const part = (v) => {
  if (v == null || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(part).join('');
  return v instanceof Raw ? v.s : esc(v);
};
/**
 * Tagged template: h`<p>${name}</p>` escapes every value unless it is raw(), an h`` result, or an
 * array of those. null, undefined, true and false render as nothing.
 */
export function h(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => {
    out += part(v) + strings[i + 1];
  });
  return new Raw(out);
}

/** "1:05" from milliseconds left (rounded up, never negative). */
export function fmtClock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Turn **bold** into <strong> after escaping. For rule text. */
export const fmt = (text) => esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

let toastEl = null;
let toastTimer = null;
/**
 * A brief message at the bottom of the screen. toast(msg, { kind: 'warn' }) for problems: errors
 * are shown in the warning colour with an icon, never in red.
 */
export function toast(msg, opts = {}) {
  const { ms = 3200, kind = '' } = typeof opts === 'number' ? { ms: opts } : opts;
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    toastEl.setAttribute('role', 'status');
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.className = `toast ${kind}`;
  toastEl.setAttribute('role', kind === 'warn' ? 'alert' : 'status');
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), ms);
}

/** localStorage / sessionStorage that never throws (private mode, blocked storage). */
export const store = {
  get(key, area = 'localStorage') {
    try {
      return window[area].getItem(key);
    } catch {
      return null;
    }
  },
  set(key, value, area = 'localStorage') {
    try {
      if (value == null) window[area].removeItem(key);
      else window[area].setItem(key, value);
    } catch {
      /* not remembered */
    }
  },
};
