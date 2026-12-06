import { alignSyllables, generatePinyin } from '../utils/lyrics.js';

/**
 * Pinyin spellings that readers who don't know the system say wrongly (q, x, zh, c, ü, the buzzed
 * -i …), each with an English approximation. Approximations, not phonetics: they get a singer close.
 * Order: initials, then finals.
 */
export const PINYIN_TIPS = [
  { id: 'q', test: s => /^q/.test(s), tip: 'q sounds like “ch” in “cheese”.' },
  { id: 'x', test: s => /^x/.test(s), tip: 'x sounds like “sh” in “sheep”, tongue flat.' },
  { id: 'zh', test: s => /^zh/.test(s), tip: 'zh sounds like “j” in “jump”, tongue curled back.' },
  { id: 'c', test: s => /^c(?!h)/.test(s), tip: 'c sounds like “ts” in “cats”.' },
  { id: 'z', test: s => /^z(?!h)/.test(s), tip: 'z sounds like “ds” in “kids”.' },
  { id: 'r', test: s => /^r/.test(s), tip: 'r is between English “r” and the “s” in “pleasure”.' },
  { id: 'buzz-i', test: s => /^(zh|ch|sh|r|z|c|s)i$/.test(s), tip: 'i after z, c, s, zh, ch, sh or r is not “ee”: hold the consonant (shi ≈ “shr”, si ≈ “sz”).' },
  { id: 'u-umlaut', test: s => /v/.test(s) || /^[jqxy]u/.test(s), tip: 'ü (written u after j, q, x, y): say “ee” with rounded lips.' },
  { id: 'e', test: s => /^(zh|ch|sh|[bpmfdtnlgkhzcsrw])?e(ng?)?$/.test(s), tip: 'e sounds like “uh” (de ≈ “duh”); en ≈ “un” in “fun”, eng ≈ “ung” in “sung”.' },
  { id: 'ian', test: s => /^yan$|ian$/.test(s), tip: 'ian and yan sound like “yen”.' },
  { id: 'ui', test: s => /ui$/.test(s), tip: 'ui sounds like “way” (gui ≈ “gway”).' },
  { id: 'iu', test: s => /iu$/.test(s), tip: 'iu sounds like “yo” (liu ≈ “lyo”).' },
  { id: 'ao', test: s => /ao$/.test(s), tip: 'ao sounds like “ow” in “cow”.' },
  { id: 'ei', test: s => /ei$/.test(s), tip: 'ei sounds like “ay” in “day”.' },
  { id: 'ong', test: s => /ong$/.test(s), tip: 'ong sounds like “oong”, not the “ong” in “song”.' },
];

const EXAMPLES = 3;

/** Toneless, lower-case syllable with ü written as v, so the tests above can read it. */
export function plainSyllable(syllable) {
  return String(syllable || '').normalize('NFC').toLowerCase()
    .replace(/[üǖǘǚǜ]/g, 'v').normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z]/g, '');
}

/**
 * The tips this song needs, in PINYIN_TIPS order, each with up to three examples from the lyric:
 * [{ id, tip, count, examples: [{ char, syllable }] }]. Word-grouped stored pinyin ("jìhòu") doesn't
 * align per character; those lines are re-read from whole Han runs, as at ingest, so polyphones
 * keep their context reading.
 */
export async function pinyinGuide(chinese, pinyin, regenerate = generatePinyin) {
  const zhLines = String(chinese || '').split('\n');
  const pyLines = String(pinyin || '').split('\n');
  const found = new Map();
  for (const [i, line] of zhLines.entries()) {
    if (!/\p{Script=Han}/u.test(line)) continue;
    const syllables = alignSyllables(line, pyLines[i] || '') ?? alignSyllables(line, await regenerate(line));
    if (!syllables) continue;
    const chars = [...line].filter(char => /\p{Script=Han}/u.test(char));
    syllables.forEach((syllable, k) => {
      const plain = plainSyllable(syllable);
      if (!plain) return;
      for (const rule of PINYIN_TIPS) {
        if (!rule.test(plain)) continue;
        const entry = found.get(rule.id) || { count: 0, examples: [] };
        entry.count++;
        if (entry.examples.length < EXAMPLES && !entry.examples.some(example => plainSyllable(example.syllable) === plain)) entry.examples.push({ char: chars[k], syllable });
        found.set(rule.id, entry);
      }
    });
  }
  return PINYIN_TIPS.filter(rule => found.has(rule.id)).map(rule => ({ id: rule.id, tip: rule.tip, ...found.get(rule.id) }));
}
