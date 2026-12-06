import { glossLine } from './dictionary.js';
import { normalize, withoutIntentWords, isIntentWord } from './search.js';

/**
 * English searches for Chinese titles ("eason chan red roses" → 红玫瑰): only 15 songs carry an
 * English title, so the build glosses every Chinese title through CC-CEDICT into English keywords,
 * and search falls back to them when nothing matches by name. Literal glosses, so it finds titles
 * whose words mean the query ("when grapes are ripe" → 葡萄成熟时), not loose translations.
 * ponytail: no synonyms (CEDICT says "knapsack", searchers say "backpack"); add a small synonym map
 * from Search Console misses if that ever matters.
 */

// Function words and possessives: "your backpack" is 你的背包, and 你 is glossed "you", not "your".
const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'at', 'is', 'are', 'be', 'was', 'were',
  'that', 'this', 'for', 'with', 'my', 'your', 'his', 'her', 'our', 'their', 'its', 'i', 'you', 'me', 'we', 'it',
  'lit', 'fig', 'cl', 'sb', 'sth', 'etc', 'also', 'pr', 'variant', 'used', 'see', 'old', 'abbr']);

/** Lower-case English word stems: a plural "s" is dropped ("roses" → "rose"), "-ies" becomes "-y". */
export function englishStems(text) {
  return (String(text ?? '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[a-z]+/g) || [])
    .map(word => word.length > 3 && word.endsWith('ies') ? `${word.slice(0, -3)}y` : word.length > 3 && /[^su]s$/.test(word) ? word.slice(0, -1) : word)
    .filter(word => word.length > 1 && !STOP.has(word));
}

/** Space-separated English stems for a Chinese title, from the first senses of each dictionary word. */
export async function titleMeaning(title, load) {
  const words = await glossLine(title, null, load);
  const stems = new Set();
  for (const { entries } of words) {
    for (const { senses } of entries.slice(0, 2)) {
      // Parentheticals are usage notes ("(mouth)", "(of a fruit)"), not meanings.
      for (const sense of senses.slice(0, 3)) for (const stem of englishStems(sense.replace(/\([^)]*\)|\[[^\]]*\]/g, ' '))) stems.add(stem);
    }
  }
  return [...stems].join(' ');
}

/**
 * Songs whose title meaning covers the query. Every remaining query word must be in the title's
 * glosses or the artist's name, and at least one in the glosses. Most gloss words first, then
 * shorter titles (a tighter fit).
 */
export function searchByMeaning(index, meanings, query, { topic = '' } = {}) {
  const core = withoutIntentWords(query);
  if (/\p{Script=Han}/u.test(core)) return [];
  // withoutIntentWords keeps an all-intent query ("lyrics") as typed; those words never name a title.
  const words = englishStems(core.split(/\s+/).filter(word => !isIntentWord(word)).join(' '));
  if (!words.length) return [];
  const hits = [];
  for (const entry of index.entries) {
    if (topic && !(Array.isArray(entry.song.tags) && entry.song.tags.includes(topic))) continue;
    const meaning = meanings[entry.song.id];
    if (!meaning) continue;
    const glossed = new Set(meaning.split(' '));
    const artist = new Set(entry.artistWords.map(normalize));
    let fromTitle = 0;
    const covered = words.every(word => {
      if (glossed.has(word)) { fromTitle++; return true; }
      return artist.has(word);
    });
    if (covered && fromTitle) hits.push({ song: entry.song, fromTitle, length: [...String(entry.song.title_zh || '')].length });
  }
  return hits.sort((a, b) => b.fromTitle - a.fromTitle || a.length - b.length).map(hit => hit.song);
}
