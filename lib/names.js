// Username rules shared by every game on the hub (the browser copy lives in hub/static/kit.js).
// Trimmed, inner whitespace collapsed, 1–16 characters (counted as code points so an emoji is 1),
// no control or invisible formatting characters. Uniqueness is each game's job (per room,
// case-insensitive).

export const NAME_MAX = 16;

/** Validate and normalise a username. Returns { name } or { error }. */
export function validateName(raw) {
  if (typeof raw !== 'string') return { error: 'Please enter a username.' };
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name) return { error: 'Please enter a username.' };
  if ([...name].length > NAME_MAX) return { error: `Usernames can be at most ${NAME_MAX} characters.` };
  if (/\p{C}/u.test(name)) return { error: 'That username contains characters that are not allowed.' };
  return { name };
}
