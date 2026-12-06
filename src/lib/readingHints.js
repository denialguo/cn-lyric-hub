/** Stored preferences are untrusted; only explicit booleans override visible defaults. */
export function readingHints(value) {
  const above = value?.pinyinAbove;
  return {
    pinyin: typeof value?.pinyin === 'boolean' ? value.pinyin : true,
    english: typeof value?.english === 'boolean' ? value.english : true,
    // 0 = pronunciation over every character; 1–6 = only over characters above that HSK band.
    pinyinAbove: Number.isInteger(above) && above >= 1 && above <= 6 ? above : 0,
  };
}

/**
 * Should a character keep its pronunciation when hints are limited to "above HSK n"?
 * `charLevel` returns 1–7 or null (outside HSK, so always shown). Learners who know a character
 * gain little from its pinyin (expertise reversal), so known ones lose the ruby.
 */
export const pinyinAboveLevel = (above, charLevel) => char => (charLevel(char) ?? Infinity) > above;
