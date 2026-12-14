import { isChinese, pronunciationParts } from './lyrics.js';

export async function generateJyutping(source, checked) {
  const { getJyutpingList } = await import('to-jyutping');
  return jyutpingLines(source, getJyutpingList, checked);
}

// The build supplies the same dictionary synchronously for static pages.
export function jyutpingLines(source, lookup, checked = {}) {
  const phrases = Object.entries(checked).map(([phrase, reading]) => ({
    characters: [...phrase], readings: reading.split(' '),
  }));
  return source.split('\n').map(line => {
    // The text formatter normalizes rare characters. Preserve each original glyph.
    const pairs = pronunciationParts(line).flatMap((part, index) => index % 2
      ? [...part].map(char => [char, null]) : lookup(part));
    for (const { characters, readings } of phrases) {
      if (characters.length !== readings.length) continue;
      for (let i = 0; i <= pairs.length - characters.length; i++) {
        if (characters.every((char, j) => pairs[i + j][0] === char)) {
          readings.forEach((reading, j) => { pairs[i + j] = [characters[j], reading]; });
        }
      }
    }
    return {
      text: pairs.map(([char, reading]) => reading ? ` ${reading} ` : char).join('').replace(/[^\S\n]+/gu, ' ').trim(),
      syllables: pairs.filter(([char]) => isChinese(char)).map(([, reading]) => reading || ''),
    };
  });
}
