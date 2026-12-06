import { isChinese } from '../utils/lyrics.js';
import { repeatsOriginal } from './multilingual.js';

/** Keep source positions and repeated choruses; only omit pronunciation/translation duplicating sung English. */
export function studySheetLines(original, pinyin, english) {
  return Array.from({ length: Math.max(original.length, pinyin.length, english.length) }, (_, index) => {
    const text = original[index] || '';
    return {
      index, original: text,
      pinyin: [...text].some(isChinese) ? pinyin[index] || '' : '',
      english: repeatsOriginal(text, english[index]) ? '' : english[index] || '',
    };
  });
}
