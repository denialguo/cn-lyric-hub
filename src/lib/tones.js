import { alignSyllables } from '../utils/lyrics.js';
import { numberedToMarks } from './dictionary.js';

const TONE_MARKS = { '̄': 1, '́': 2, '̌': 3, '̀': 4 };
/** 1-4 from a tone-marked syllable, 0 for neutral or unmarked. */
export function toneOf(syllable) {
  for (const char of String(syllable).normalize('NFD')) if (TONE_MARKS[char]) return TONE_MARKS[char];
  return 0;
}
/** The syllable without its tone mark, keeping ü. */
export const baseSyllable = syllable => String(syllable).normalize('NFD').replace(/[̀́̌̄]/g, '').normalize('NFC').toLowerCase();
export const withTone = (base, tone) => numberedToMarks(`${base}${tone}`);

// 一 and 不 change tone with what follows; isolated, a voice says the citation tone, not the lyric's.
const SANDHI = new Set(['一', '不']);
export function safeIsolatedReading(char, syllable, readingsOf) {
  if (!syllable || SANDHI.has(char)) return false;
  const normalize = reading => reading.normalize('NFC').toLowerCase();
  const found = new Set(readingsOf(char).map(normalize));
  return found.size === 1 && found.has(normalize(syllable));
}

/**
 * Practice items from a song: distinct characters with a toned stored reading. `readingsOf(char)` lists a
 * character's possible readings; characters with more than one are skipped, because a voice reading one
 * character alone can't know which the lyric uses (长 cháng vs zhǎng).
 */
export function toneItems(chinese, pinyin, readingsOf) {
  const items = new Map();
  const pinyinLines = String(pinyin || '').split('\n');
  String(chinese || '').split('\n').forEach((line, index) => {
    const syllables = alignSyllables(line, pinyinLines[index] || '');
    if (!syllables) return;
    [...line].filter(char => /\p{Script=Han}/u.test(char)).forEach((char, position) => {
      const syllable = syllables[position];
      const tone = toneOf(syllable || '');
      if (!tone || items.has(char) || !safeIsolatedReading(char, syllable, readingsOf)) return;
      items.set(char, { char, syllable: syllable.toLowerCase(), tone, base: baseSyllable(syllable) });
    });
  });
  return [...items.values()];
}

/** Up to `count` items, spread across the four tones as evenly as the song allows. */
export function pickRound(items, count = 10, random = Math.random) {
  const shuffle = list => { const copy = [...list]; for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; } return copy; };
  const buckets = [1, 2, 3, 4].map(tone => shuffle(items.filter(item => item.tone === tone)));
  const round = [];
  while (round.length < count && buckets.some(bucket => bucket.length)) for (const bucket of shuffle(buckets)) if (bucket.length && round.length < count) round.push(bucket.pop());
  return shuffle(round);
}
