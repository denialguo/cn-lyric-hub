import { sify } from 'chinese-conv';

// \p{Script=Han} covers every CJK block including Ext-B and beyond, which the
// old hand-rolled BMP ranges missed. It excludes kana, hangul, bopomofo and
// fullwidth punctuation, which is exactly what we want.
const HAN_CHAR = /\p{Script=Han}/u;
const HAN_RUN = /\p{Script=Han}+/u;

// Anything that can sit between two syllables in a generated pinyin line.
// Splitting on these (rather than whitespace alone) is what stops "nǎ，shān"
// from being read as a single syllable.
const SYLLABLE_SEP = /[\s,.!?;:'"~·\-—…/\\*()[\]{}，。！？、；：（）「」『』《》【】“”‘’]+/u;

// Bopomofo (+ extended) with 一 only when touching it, so ordinary 一 (一个) is untouched.
const ZHUYIN_SPAN = /([\u3100-\u312F\u31A0-\u31BF]+(?:一[\u3100-\u312F\u31A0-\u31BF]*)*|一[\u3100-\u312F\u31A0-\u31BF]+)/u;

// Odd parts are literal Zhuyin spans, including solfège written with Han 一.
export const pronunciationParts = text => text.split(ZHUYIN_SPAN);

export const isChinese = (char) => HAN_CHAR.test(char);
export const pronouncedHan = text => pronunciationParts(text).flatMap((part, index) => index % 2 ? [] : [...part].filter(isChinese));

// sify merges characters that read differently: 幹 (gàn) and 乾 (gān, qián in 乾坤/乾隆) both become 干,
// and 著 (zhù in 著名, 顯著 …) becomes 着 (zhe/zháo). Keep those originals; pinyin-pro reads them right.
const KEEP_TRADITIONAL = /幹|乾(?=[坤隆])|著(?=[名作稱称述者])|(?<=[顯显名原巨昭論论編编專专])著/gu;

function contextualHan(text) {
  const original = [...text], simple = [...sify(text)];
  if (simple.length !== original.length || !simple.every(isChinese)) return text;
  for (const match of text.matchAll(KEEP_TRADITIONAL)) {
    const at = [...text.slice(0, match.index)].length;
    simple[at] = original[at];
  }
  return simple.join('');
}

export async function generatePinyin(lyricsText) {
  if (!lyricsText) return '';
  const { pinyin } = await import('pinyin-pro');
  return lyricsText.split('\n').map((line) => {
    if (!line.trim()) return '';
    const cleanLine = line
      .replace(/，/g, ',').replace(/。/g, '.').replace(/！/g, '!')
      .replace(/？/g, '?').replace(/\u3000/g, ' ').replace(/\s+/g, ' ').trim();
    // Keep the separators (capture group) and only romanize the Han runs, so
    // Latin words and numbers pass through untouched. Passing a whole run —
    // not single characters — is what lets pinyin-pro resolve polyphones by
    // word context: 音乐 -> "yīn yuè", never "yīn lè".
    // Zhuyin solfège (ㄒ一ㄌㄚ) uses Han 一 as the vowel ㄧ; keep those spans verbatim.
    return pronunciationParts(cleanLine).map((part, i) => {
      if (i % 2) return part;
      return part.split(/(\p{Script=Han}+)/gu).map(segment =>
        HAN_CHAR.test(segment) ? pinyin(contextualHan(segment), { toneType: 'symbol' }) : segment).join('');
    }).join('');
  }).join('\n');
}

/**
 * Map a stored pinyin line onto the Han characters of its lyric line.
 * Returns one syllable per Han character, or null when they can't be matched
 * and the caller should fall back to per-character generation.
 */
export function alignSyllables(originalText, pinyinLine) {
  if (!originalText || !pinyinLine) return null;

  const parts = pronunciationParts(originalText);
  const hanziCount = pronouncedHan(originalText).length;
  if (!hanziCount) return null;

  // Remove literal Zhuyin spans and other copied non-Han text before tokenizing.
  let rest = pinyinLine;
  for (const [i, part] of parts.entries()) {
    const literals = i % 2 ? [part] : part.split(HAN_RUN);
    for (const run of literals) {
      const literal = run.trim();
      if (literal) rest = rest.replace(literal, ' ');
    }
  }

  const syllables = rest.split(SYLLABLE_SEP).filter(Boolean);
  if (syllables.length !== hanziCount) return null;
  let position = 0;
  return parts.flatMap((part, i) => [...part].filter(isChinese).map(() => i % 2 ? '' : syllables[position++]));
}

/** Rendering fallback keeps phrase context and the original code-point alignment. */
export async function generateLinePinyin(text) {
  const { pinyin } = await import('pinyin-pro');
  return pronunciationParts(text).flatMap((part, i) => {
    if (i % 2) return [...part].filter(isChinese).map(() => '');
    return (part.match(/\p{Script=Han}+/gu) || []).flatMap(run => {
      const chars = [...run];
      const readings = pinyin(contextualHan(run), { type: 'array', toneType: 'symbol' });
      if (readings.length !== chars.length) return chars.map(() => '');
      return readings.map(reading => isChinese(reading) ? '' : reading);
    });
  });
}

// Isolated citation readings for tools that intentionally work with individual characters.
export async function generateCharacterPinyin(text) {
  const { pinyin } = await import('pinyin-pro');
  return [...text].filter(isChinese).map(char => pinyin(char, { toneType: 'symbol' }));
}

// Toneless, hyphen-separated pinyin of a title, for URL slugs (src/lib/slugs.js).
export async function romanizeHan(text) {
  const { pinyin } = await import('pinyin-pro');
  return pinyin(text, { toneType: 'none', nonZh: 'consecutive', separator: '-' });
}
