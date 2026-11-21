import { repeatsOriginal } from './multilingual.js';

/**
 * Public, shareable line anchors: `#line-14-9f3a1c` or, for a line whose text appears more than once,
 * `#line-14-9f3a1c-2-3` (this is the 2nd of 3 identical lines). The number is the 1-based position,
 * the 6-hex check is a hash of the line's text, and the ordinal/total tell repeats apart.
 * Deliberately unrelated to contribution rows or database ids.
 *
 * Resolution never guesses between repeated lyrics: if the evidence for which copy was meant is
 * contradictory, the link resolves to nothing rather than to the wrong chorus line.
 */

// FNV-1a over the trimmed text; 24 bits keeps accidental collisions rare within one song.
export function lineHash(text) {
  let hash = 0x811c9dc5;
  for (const char of String(text ?? '').trim()) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0').slice(0, 6);
}

export const lineElementId = index => `line-${index + 1}`;

const sameLines = (lines, hash) => lines.flatMap((line, i) => (line.trim() && lineHash(line) === hash ? [i] : []));

/** Anchor for `lines[index]`, with ordinal/total when that text is repeated. */
export function buildLineHash(lines, index) {
  const hash = lineHash(lines[index]);
  const same = sameLines(lines, hash);
  const base = `#line-${index + 1}-${hash}`;
  return same.length > 1 ? `${base}-${same.indexOf(index) + 1}-${same.length}` : base;
}

/** `#line-14`, `#line-14-ab12cd` or `#line-14-ab12cd-2-3` -> parsed parts, else null. */
export function parseLineHash(hash) {
  const match = /^#?line-([1-9]\d{0,4})(?:-([0-9a-f]{6})(?:-([1-9]\d?)-([2-9]|[1-9]\d))?)?$/.exec(String(hash ?? ''));
  if (!match) return null;
  const ordinal = match[3] ? Number(match[3]) : null;
  const total = match[4] ? Number(match[4]) : null;
  if (ordinal && ordinal > total) return null;
  return { line: Number(match[1]), check: match[2] ?? null, ordinal, total };
}

/**
 * Which line an anchor points at: `{ index, exact }` or null.
 *  - no check (a hand-typed `#line-5`): that position;
 *  - the text is unique now and was unique when linked: found wherever it moved to (exact);
 *  - same number of copies as when linked: the same ordinal (exact), even if lines shifted;
 *  - copy count changed: only trust the stated position if it still holds that same copy;
 *  - text not found (line edited): the stated position, flagged inexact so the UI doesn't highlight it;
 *  - anything contradictory: null.
 */
export function resolveLine(lines, parsed) {
  if (!parsed) return null;
  const at = parsed.line - 1;
  const inRange = at >= 0 && at < lines.length;
  if (!parsed.check) return inRange ? { index: at, exact: true } : null;

  const same = sameLines(lines, parsed.check);
  const linkedTotal = parsed.total ?? 1;
  if (same.length === 0) return inRange ? { index: at, exact: false } : null;
  if (same.length === 1 && linkedTotal === 1) return { index: same[0], exact: true };
  if (same.length === linkedTotal) return { index: same[(parsed.ordinal ?? 1) - 1], exact: true };
  const ordinalAtPosition = same.indexOf(at) + 1;
  return ordinalAtPosition && ordinalAtPosition === (parsed.ordinal ?? 1) ? { index: at, exact: true } : null;
}

/** Text for the clipboard. `full` adds pinyin and English as displayed; an English line that repeats the original is omitted. */
export function lineCopyText({ original, pinyin = '', english = '' }, { full = false } = {}) {
  const parts = [original.trim()];
  if (full) {
    if (pinyin.trim()) parts.push(pinyin.trim());
    if (english.trim() && !repeatsOriginal(original, english)) parts.push(english.trim());
  }
  return parts.filter(Boolean).join('\n');
}
