import { sify } from 'chinese-conv';

/**
 * Word glosses from CC-CEDICT (CC BY-SA 4.0, notice in public/licenses/cc-cedict.txt), pruned to words that
 * occur in the catalogue (data/cedict-lyrics.tsv, scripts/build-dictionary.mjs) and served as 256 small
 * shards keyed by a word's first character, so a line fetches a few KB instead of the dictionary.
 */
export const SHARDS = 256;
export const MAX_WORD = 6;
const HAN = /\p{Script=Han}/u;
export const shardOf = char => char.codePointAt(0) % SHARDS;

const MARKS = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ' };
/** CEDICT numbered pinyin ("nu:3 er2 de5 r5") to tone marks ("nǚ ér de r"). */
export function numberedToMarks(numbered) {
  return String(numbered).split(' ').map(syllable => {
    const match = syllable.replace(/u:/g, 'ü').replace(/U:/g, 'Ü').match(/^([a-zA-ZüÜ]+)([1-5])$/);
    if (!match) return syllable.replace(/u:/g, 'ü');
    const [, body, tone] = match;
    if (tone === '5') return body;
    const lower = body.toLowerCase();
    let at = lower.search(/[ae]/);
    if (at < 0) at = lower.indexOf('ou');
    if (at < 0) for (let i = lower.length - 1; i >= 0; i--) if ('iouü'.includes(lower[i])) { at = i; break; }
    if (at < 0) return body;
    const mark = MARKS[lower[at]][tone - 1];
    return body.slice(0, at) + (body[at] === lower[at] ? mark : mark.toUpperCase()) + body.slice(at + 1);
  }).join(' ');
}

/** data/cedict-lyrics.tsv (simplified, traditional, marked pinyin, senses joined by "/") to shard objects. */
export function buildShards(tsv) {
  const shards = Array.from({ length: SHARDS }, () => ({}));
  for (const line of tsv.split('\n')) {
    if (!line) continue;
    const [simp, trad, pinyin, senses] = line.split('\t');
    (shards[shardOf(simp)][simp] ||= []).push([trad === simp ? '' : trad, pinyin, senses.split('/')]);
  }
  return shards;
}

const loaded = new Map();
function loadShard(id) {
  if (!loaded.has(id)) loaded.set(id, fetch(`/dict/${id}.json`).then(response => {
    if (!response.ok) throw new Error(`dict/${id}.json ${response.status}`);
    return response.json();
  }).catch(error => { loaded.delete(id); throw error; }));
  return loaded.get(id);
}

const plain = text => String(text || '').normalize('NFC').toLowerCase().replace(/[\s'’-]/g, '');
// Tone-insensitive, so sandhi spellings (一个 yí gè) still match the dictionary's citation tones (yī gè).
const toneless = text => plain(text).normalize('NFD').replace(/\p{M}/gu, '').replace(/ü/g, 'u').normalize('NFC');

/**
 * Split a lyric line into dictionary words (greedy longest match, Simplified-folded) with entries,
 * putting the reading that matches the song's own stored pinyin first.
 * ponytail: greedy maximal matching mis-splits some phrases; a statistical segmenter if that matters.
 * `syllables`: alignSyllables output for the line (one per Han char) or null.
 */
export async function glossLine(text, syllables = null, load = loadShard) {
  const chars = [...String(text || '')];
  const simple = [...sify(chars.join(''))];
  if (simple.length !== chars.length) return [];
  const ids = [...new Set(simple.filter(char => HAN.test(char)).map(shardOf))];
  const shards = await Promise.all(ids.map(id => load(id).then(shard => [id, shard])));
  const byId = new Map(shards);
  const words = [];
  let hanIndex = 0;
  for (let i = 0; i < chars.length;) {
    if (!HAN.test(chars[i])) { i++; continue; }
    const shard = byId.get(shardOf(simple[i])) || {};
    const readingOf = n => {
      const reading = syllables ? syllables.slice(hanIndex, hanIndex + n) : null;
      return reading && reading.length === n && reading.every(Boolean) ? reading.join(' ') : null;
    };
    // A longer word only counts if the song reads it that way: "心中的" must not yield 中的 (zhòng dì,
    // "to hit the target") when the lyric says zhōng de.
    const fits = n => {
      const entries = shard[simple.slice(i, i + n).join('')];
      if (!entries || simple.slice(i, i + n).some(char => !HAN.test(char))) return false;
      const song = readingOf(n);
      return !song || entries.some(([, pinyin]) => toneless(pinyin) === toneless(song));
    };
    let n = Math.min(MAX_WORD, chars.length - i);
    while (n > 1 && !fits(n)) n--;
    const word = simple.slice(i, i + n).join('');
    const songReading = readingOf(n);
    const entries = (shard[word] || []).map(([trad, pinyin, senses]) => ({ trad, pinyin, senses, matchesSong: Boolean(songReading) && plain(pinyin) === plain(songReading) }));
    entries.sort((a, b) => b.matchesSong - a.matchesSong);
    words.push({ word, original: chars.slice(i, i + n).join(''), songReading, entries });
    i += n; hanIndex += n;
  }
  return words;
}
