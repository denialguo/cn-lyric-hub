import { sify } from 'chinese-conv';
import { recordings } from './recordings.js';

/**
 * Client-side song/artist search over a small index (titles + artists only, ~1.6k rows).
 * Handles Simplified/Traditional (everything is normalised through sify, which preserves
 * length), case/punctuation, toneless pinyin and initials, multi-word "artist title" queries,
 * and small typos. Pure: pinyin comes from an injected `romanize`.
 */

const strip = text => String(text ?? '').normalize('NFKD').replace(/\p{M}/gu, '');
/** Compact comparison key: no case, accents, punctuation or spaces; Traditional folded to Simplified. */
export const normalize = text => strip(sify(String(text ?? ''))).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const words = text => strip(sify(String(text ?? ''))).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

const HAN = /\p{Script=Han}/u;

/** Optimal-string-alignment distance (insert/delete/substitute/adjacent swap), bailing out past `max`. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    rows[i] = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      best = Math.min(best, rows[i][j]);
    }
    if (best > max) return max + 1;
  }
  return rows[a.length][b.length];
}

const toleranceFor = length => (length >= 8 ? 2 : length >= 4 ? 1 : 0);

/** Build the index. `romanize(text)` -> toneless hyphen-separated pinyin (see romanizeHan). */
export async function buildIndex(songs, romanize = async () => '') {
  const entries = [];
  const artistCounts = new Map();
  for (const song of songs) {
    if (!song.slug) continue;
    const recording = recordings[song.slug];
    const aliases = recording?.id === Number(song.id) ? recording.aliases ?? [] : [];
    const titles = [song.title_zh, song.title_en, ...aliases].filter(Boolean);
    const artists = [song.artist_en, song.artist_zh].flatMap(value => (value || '').split(/[,，、]/)).map(name => name.trim()).filter(Boolean);
    const pinyinSource = [...titles, ...artists].filter(text => HAN.test(text));
    const pinyins = await Promise.all(pinyinSource.map(text => romanize(text)));
    const titleKeys = [...new Set(titles.map(normalize).filter(Boolean))];
    const artistKeys = [...new Set(artists.map(normalize).filter(Boolean))];
    entries.push({
      song, artistNames: artists,
      titleKeys, artistKeys,
      titleWords: titles.flatMap(words), artistWords: artists.flatMap(words),
      pinyinKeys: pinyins.map(p => p.replace(/-/g, '').toLowerCase()).filter(Boolean),
      initials: pinyins.map(p => p.split('-').map(part => part[0] || '').join('').toLowerCase()).filter(Boolean),
      both: titleKeys.flatMap(title => artistKeys.flatMap(artist => [title + artist, artist + title])),
    });
    for (const name of new Set(artists)) artistCounts.set(name, (artistCounts.get(name) || 0) + 1);
  }
  // Vocabulary for "did you mean": whole names and single words.
  const vocabulary = new Set();
  for (const entry of entries) for (const word of [...entry.titleWords, ...entry.artistWords, ...entry.titleKeys, ...entry.artistKeys]) if (word.length >= 3) vocabulary.add(word);
  return { entries, artistCounts, vocabulary: [...vocabulary] };
}

// How well one query token matches one entry. 0 = no match.
function scoreToken(entry, token, fuzzy) {
  const key = normalize(token);
  if (!key) return 0;
  let best = 0;
  const consider = (value, label) => { if (value > best) { best = value; scoreToken.last = label; } };
  for (const title of entry.titleKeys) {
    if (title === key) consider(100, 'title');
    else if (title.startsWith(key)) consider(80, 'title');
    else if (title.includes(key)) consider(60, 'title');
  }
  for (const word of entry.titleWords) if (word.startsWith(key)) consider(70, 'title');
  for (const artist of entry.artistKeys) {
    if (artist === key) consider(55, 'artist');
    else if (artist.startsWith(key)) consider(45, 'artist');
    else if (artist.includes(key)) consider(35, 'artist');
  }
  for (const word of entry.artistWords) if (word.startsWith(key)) consider(40, 'artist');
  if (/^[a-z0-9]+$/.test(key)) {
    for (const py of entry.pinyinKeys) {
      if (py.startsWith(key)) consider(52, 'pinyin');
      else if (key.length >= 3 && py.includes(key)) consider(42, 'pinyin');
    }
    if (key.length >= 2) for (const initials of entry.initials) if (initials.startsWith(key)) consider(46, 'pinyin');
  }
  if (!best && fuzzy) {
    const tolerance = toleranceFor(key.length);
    if (tolerance) {
      for (const candidate of [...entry.titleWords, ...entry.artistWords, ...entry.titleKeys, ...entry.artistKeys]) {
        // Compare against same-length prefixes too, so "jay cho" still finds "chou".
        if (editDistance(candidate, key, tolerance) <= tolerance) consider(24, 'fuzzy');
      }
    }
  }
  return best;
}

function scoreEntry(entry, query, fuzzy) {
  const tokens = query.split(/\s+/).map(normalize).filter(Boolean);
  const whole = normalize(query);
  let best = { score: whole && entry.both.some(key => key.includes(whole)) ? 75 : 0, matched: 'title' };
  // Find the best adjacent grouping without enumerating 2^(n-1) combinations or dropping terms.
  const prefixes = [0];
  const labels = [''];
  const maxLength = Math.max(0, ...[...entry.titleKeys, ...entry.artistKeys, ...entry.pinyinKeys].map(key => key.length)) + (fuzzy ? 2 : 0);
  for (let start = 0; start < tokens.length; start++) {
    if (prefixes[start] === undefined) continue;
    let group = '';
    for (let end = start; end < tokens.length; end++) {
      group += tokens[end];
      if (group.length > maxLength) break;
      const score = scoreToken(entry, group, fuzzy);
      if (score && (prefixes[end + 1] === undefined || prefixes[start] + score > prefixes[end + 1])) {
        prefixes[end + 1] = prefixes[start] + score;
        labels[end + 1] = labels[start] || scoreToken.last;
      }
    }
  }
  if (prefixes[tokens.length] > best.score) best = { score: prefixes[tokens.length], matched: labels[tokens.length] };
  return best;
}

// What people add to a song search to say what they want, in the languages Search Console shows.
// ponytail: fixed list from real queries; extend from Search Console, not by guessing.
const INTENT_WORDS = new Set(['lyrics', 'lyric', 'lirik', 'lagu', 'letra', 'letras', 'paroles', 'songtext', 'pinyin', 'jyutping',
  'romanized', 'romanised', 'romanization', 'romanisation', 'romaji', 'latin', 'english', 'translation', 'translated',
  'translate', 'traduction', 'terjemahan', 'meaning', 'arti', 'pronounce', 'pronunciation', 'easy', 'chinese', 'mandarin',
  'cantonese', 'song', 'songs', 'mv', 'official', 'video', 'sub', 'with', 'and', 'dan', 'nya', 'in', 'by', 'feat', 'ft',
  'full', 'of', 'testo', 'testi', 'traduzione', '가사', 'เนื้อเพลง', 'คําอ่าน', 'คํา', 'อ่าน', 'ไทย'].map(normalize));
/** Is this word only saying what the searcher wants ("lyrics", "pinyin"), not which song? */
export const isIntentWord = word => INTENT_WORDS.has(normalize(word));
const INTENT_HAN = /歌词|歌詞|拼音|中文|英文|翻译|翻譯|粤语|粵語|国语|國語/gu;
// Try explicit result modifiers before broader cleanup: “Love Song lyrics” still names Love Song.
const STRONG_MODIFIER = /(?:^|\s)(?:lyrics?|pinyin|jyutping|lirik|paroles|translation|romanized|romanised|letra|가사)(?=$|\s)/giu;
const HAN_MODIFIER = /^(?:歌词|歌詞|拼音)|(?:歌词|歌詞|拼音)$/gu;
function withoutStrongModifiers(query) {
  return query
    .replace(/(\p{Script=Han})(?=[A-Za-z])|([A-Za-z])(?=\p{Script=Han})/gu, '$1$2 ')
    .replace(/\bpin\s+yin\b/giu, 'pinyin')
    .replace(STRONG_MODIFIER, ' ')
    .trim().replace(HAN_MODIFIER, '').trim();
}

/** The query without intent words; the original if nothing else would remain. */
export function withoutIntentWords(query) {
  const core = String(query ?? '')
    .replace(INTENT_HAN, ' ')
    .replace(/(\p{Script=Han})(?=[A-Za-z])|([A-Za-z])(?=\p{Script=Han})/gu, '$1$2 ') // "海阔天空lyrics"
    .replace(/\bpin\s+yin\b/giu, 'pinyin')
    .split(/\s+/).filter(word => word && !INTENT_WORDS.has(normalize(word))).join(' ');
  return normalize(core) ? core : String(query ?? '').trim();
}

/**
 * @returns {{ songs: {song, score, matched}[], artists: {name, count}[], fuzzy: boolean }}
 * Exact/prefix/substring/pinyin matches come first; typo tolerance only kicks in when they find nothing.
 */
export function searchIndex(index, query, { limit = 50, topic = '' } = {}) {
  const q = String(query ?? '').trim();
  if (!q) return { songs: [], artists: [], fuzzy: false };
  const entries = topic ? index.entries.filter(entry => Array.isArray(entry.song.tags) && entry.song.tags.includes(topic)) : index.entries;
  const artistCounts = topic ? new Map() : index.artistCounts;
  if (topic) for (const entry of entries) for (const name of new Set(entry.artistNames)) artistCounts.set(name, (artistCounts.get(name) || 0) + 1);
  const run = (text, fuzzy) => entries
    .map(entry => ({ song: entry.song, ...scoreEntry(entry, text, fuzzy) }))
    .filter(hit => hit.score > 0)
    .sort((a, b) => b.score - a.score || String(a.song.title_zh || a.song.title_en).localeCompare(String(b.song.title_zh || b.song.title_en)));
  // Searches arrive shaped like web searches ("hong kong lyrics pinyin", "lirik lagu …"). Only when the
  // whole query finds nothing, drop those intent words, so a title like "Love Song" still matches as typed.
  const candidates = [...new Set([q, withoutStrongModifiers(q), withoutIntentWords(q)])].filter(text => normalize(text));
  let hits = [], matchedQuery = q;
  for (const candidate of candidates) {
    hits = run(candidate, false);
    if (hits.length) { matchedQuery = candidate; break; }
  }
  let fuzzy = false;
  if (!hits.length && candidates.length) {
    matchedQuery = candidates.at(-1);
    hits = run(matchedQuery, true);
    fuzzy = hits.length > 0;
  }

  const key = normalize(matchedQuery);
  const artists = key ? [...artistCounts].filter(([name]) => {
    const n = normalize(name);
    return n.includes(key) || (fuzzy && editDistance(n, key, toleranceFor(key.length)) <= toleranceFor(key.length));
  }).map(([name, count]) => ({ name, count }))
    .sort((a, b) => (normalize(a.name).startsWith(key) ? 0 : 1) - (normalize(b.name).startsWith(key) ? 0 : 1) || b.count - a.count).slice(0, 5) : [];
  return { songs: hits.slice(0, limit), total: hits.length, artists, fuzzy };
}

/** A near-miss spelling from the catalogue vocabulary, or null. */
export function didYouMean(index, query) {
  const key = normalize(query);
  if (key.length < 4) return null;
  const tolerance = toleranceFor(key.length);
  let best = null;
  for (const word of index.vocabulary) {
    const distance = editDistance(word, key, tolerance);
    if (distance > 0 && distance <= tolerance && (!best || distance < best.distance)) best = { word, distance };
  }
  return best?.word ?? null;
}

/** Split `text` into [{ text, hit }] around the query, when it appears plainly (script-insensitive). */
export function highlight(text, query) {
  const source = String(text ?? '');
  const needle = sify(String(query ?? '').trim()).toLowerCase();
  if (!needle) return [{ text: source, hit: false }];
  const at = sify(source).toLowerCase().indexOf(needle);
  if (at < 0 || sify(source).length !== source.length) return [{ text: source, hit: false }];
  return [
    { text: source.slice(0, at), hit: false },
    { text: source.slice(at, at + needle.length), hit: true },
    { text: source.slice(at + needle.length), hit: false },
  ].filter(part => part.text);
}
