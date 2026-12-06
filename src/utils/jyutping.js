import { isChinese, pronunciationParts } from './lyrics.js';

/** Whole phrases resolve polyphones; unknown glyphs keep an empty aligned slot. */
export async function generateJyutping(source) {
  const { getJyutpingList } = await import('to-jyutping');
  return source.split('\n').map(line => {
    // The text formatter normalizes rare characters. Use the list API to preserve source glyphs.
    const pairs = pronunciationParts(line).flatMap((part, index) => index % 2
      ? [...part].map(char => [char, null]) : getJyutpingList(part));
    return {
      text: pairs.map(([char, reading]) => reading ? ` ${reading} ` : char).join('').replace(/[^\S\n]+/gu, ' ').trim(),
      syllables: pairs.filter(([char]) => isChinese(char)).map(([, reading]) => reading || ''),
    };
  });
}
