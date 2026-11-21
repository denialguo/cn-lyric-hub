import { sify } from 'chinese-conv';
import { buildLineHash } from './lineLinks.js';
import { repeatsOriginal } from './multilingual.js';

/**
 * Lines containing a phrase, for the stats "where else does this appear?" explorer.
 * Matching is script-insensitive: sify preserves length, so indexes in the folded text are
 * valid indexes in the original.
 */
export function phraseMatches(song, phrase, { maxPerSong = 2 } = {}) {
  const needle = sify(String(phrase ?? '').trim());
  if (!needle) return [];
  const zh = (song.lyrics_chinese || '').split('\n');
  const py = (song.lyrics_pinyin || '').split('\n');
  const en = (song.lyrics_english || '').split('\n');
  const seen = new Set();
  const out = [];
  for (let i = 0; i < zh.length && out.length < maxPerSong; i++) {
    const line = zh[i];
    const at = sify(line).indexOf(needle);
    if (at < 0 || sify(line).length !== line.length) continue;
    const key = line.trim();
    if (seen.has(key)) continue; // a repeated chorus line is one example, not three
    seen.add(key);
    out.push({
      index: i, hash: buildLineHash(i, line),
      parts: [line.slice(0, at), line.slice(at, at + needle.length), line.slice(at + needle.length)],
      pinyin: py.length === zh.length ? (py[i] || '').trim() : '',
      english: en[i] && !repeatsOriginal(line, en[i]) ? en[i].trim() : '',
    });
  }
  return out;
}

/** Songs paired with their example lines; songs with no usable line (e.g. matched in a script-length edge case) are dropped. */
export const withExamples = (songs, phrase) => songs
  .map(song => ({ song, examples: phraseMatches(song, phrase) }))
  .filter(entry => entry.examples.length);
