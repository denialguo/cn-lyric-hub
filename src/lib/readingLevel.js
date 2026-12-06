import { sify } from 'chinese-conv';
import { HSK_BANDS } from './hskChars.js';
import { alignSyllables, isChinese } from '../utils/lyrics.js';

const LEVEL = new Map(HSK_BANDS.flatMap((band, i) => [...band].map(char => [char, i + 1])));
const HAN = /\p{Script=Han}/u;
const BEYOND = 8;
// ponytail: 95% running-character coverage, borrowed from vocabulary-coverage research on reading
// comprehension (Hu & Nation 2000). Characters, not words, so it's a guide, not a reading test.
export const COVERAGE = 0.95;
export const MIN_CHARACTERS = 20;

/** Reading level of a lyric: the lowest HSK band whose characters cover ≥95% of its running Han text. */
export function readingLevel(text) {
  // Simplify first so traditional lyrics aren't penalised for variants the list doesn't name.
  const chars = [...sify(String(text || ''))].filter(char => HAN.test(char));
  if (chars.length < MIN_CHARACTERS) return null;
  const counts = Array(BEYOND + 1).fill(0);
  for (const char of chars) counts[LEVEL.get(char) || BEYOND]++;
  let covered = 0, level = BEYOND;
  for (let n = 1; n < BEYOND; n++) {
    covered += counts[n];
    if (covered / chars.length >= COVERAGE) { level = n; break; }
  }
  const atLevel = chars.filter(char => (LEVEL.get(char) || BEYOND) <= level).length;
  const frequency = new Map();
  for (const char of chars) if ((LEVEL.get(char) || BEYOND) > level) frequency.set(char, (frequency.get(char) || 0) + 1);
  const harder = [...frequency].sort((a, b) => b[1] - a[1]).map(([char]) => char);
  return { level, coverage: atLevel / chars.length, total: chars.length, harder };
}

/** Homepage filter bands; HSK 1–2 hold too few songs to browse on their own. */
export const READING_LEVELS = [3, 4, 5, 6];
export const browseLevel = level => Math.max(READING_LEVELS[0], level);
export const levelLabel = level => level <= 6 ? `HSK ${level}` : level === 7 ? 'HSK 7–9' : 'Beyond HSK';
export const charLevel = char => LEVEL.get(char) || null;

/**
 * Each wanted (simplified) character as first written in the lyric, with its reading from the song's
 * stored pinyin on that line, so polyphones keep their in-context reading. pinyin is null when the
 * line's stored pinyin doesn't align; callers fall back to per-character generation.
 */
export function harderCharacterReadings(chinese, pinyin, wanted) {
  const pending = new Set(wanted);
  const found = new Map();
  const pinyinLines = String(pinyin || '').split('\n');
  String(chinese || '').split('\n').forEach((line, index) => {
    if (!pending.size) return;
    const han = [...line].filter(isChinese);
    let syllables;
    han.forEach((char, position) => {
      const key = sify(char);
      if (!pending.has(key)) return;
      pending.delete(key);
      if (syllables === undefined) syllables = alignSyllables(line, pinyinLines[index] || '');
      found.set(key, { char: key, original: char, pinyin: syllables?.[position] || null });
    });
  });
  return wanted.filter(char => found.has(char)).map(char => found.get(char));
}
