/** Stored preferences are untrusted; only explicit booleans override visible defaults. */
export function readingHints(value) {
  return {
    pinyin: typeof value?.pinyin === 'boolean' ? value.pinyin : true,
    english: typeof value?.english === 'boolean' ? value.english : true,
  };
}
