import { repeatsOriginal } from './multilingual.js';

/**
 * Public, shareable line anchors: `#line-14-ab12`. The number is the 1-based line position and
 * the 4-hex check is a hash of the line's text, so a link survives lines being inserted above it
 * (the hash finds the line again) and still degrades to the plain number if the text changed.
 * Deliberately unrelated to contribution rows or database ids.
 */

// FNV-1a over the trimmed text; four hex chars is plenty to disambiguate lines within one song.
export function lineHash(text) {
  let hash = 0x811c9dc5;
  for (const char of String(text ?? '').trim()) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0').slice(0, 4);
}

export const lineElementId = index => `line-${index + 1}`;
export const buildLineHash = (index, text) => `#line-${index + 1}-${lineHash(text)}`;

/** `#line-14-ab12` or `#line-14` -> { line: 14, check: 'ab12' | null }, else null. */
export function parseLineHash(hash) {
  const match = /^#?line-([1-9]\d{0,4})(?:-([0-9a-f]{4}))?$/.exec(String(hash ?? ''));
  return match ? { line: Number(match[1]), check: match[2] ?? null } : null;
}

/**
 * Which 0-based line a parsed anchor points at in `lines`, or -1.
 * Matching hash at the stated position wins; otherwise the unique-or-first line with that hash;
 * with no hash, the stated position.
 */
export function resolveLine(lines, parsed) {
  if (!parsed) return -1;
  const at = parsed.line - 1;
  if (!parsed.check) return at < lines.length ? at : -1;
  if (at < lines.length && lineHash(lines[at]) === parsed.check) return at;
  const found = lines.findIndex(line => line.trim() && lineHash(line) === parsed.check);
  return found >= 0 ? found : (at < lines.length ? at : -1);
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
