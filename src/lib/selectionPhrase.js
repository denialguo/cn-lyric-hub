import { isChinese } from '../utils/lyrics.js';

export const MAX_SELECTION = 8;

/**
 * The Han characters in selected text, or '' if the selection isn't a usable phrase (none, or longer
 * than `MAX_SELECTION`). Ruby pinyin is picked up by browsers as selected text, so only Han is kept.
 */
export function selectionPhrase(selected) {
  const han = [...String(selected ?? '')].filter(isChinese).join('');
  return [...han].length >= 1 && [...han].length <= MAX_SELECTION ? han : '';
}

/** Typed searches must be an intact Han phrase, never silently strip words or punctuation. */
export function typedPhrase(value) {
  const text = String(value ?? '').trim();
  const chars = [...text];
  return chars.length >= 1 && chars.length <= MAX_SELECTION && chars.every(isChinese) ? text : '';
}
