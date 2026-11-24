import { normalizeForMatch, charSimilarity } from './lyricAlign.js';

/**
 * Choose plausible LRCLIB recordings for a CN Lyrics song. Pure: callers pass the search
 * results. The final judge of a recording is the lyric alignment itself; this just keeps
 * obviously different versions (live, remix, cover, sped-up…) out of the running.
 */

const VERSION_WORDS = /\b(live|remix|cover|sped[ -]?up|slowed|reverb|nightcore|karaoke|instrumental|acoustic|demo|inst|ost)\b|现场|現場|演唱会|演唱會|翻唱|伴奏|混音|纯音乐|純音樂|加速|降调|降調|慢速|版本|remastered/i;
const BRACKETS = /[(（[【][^)）\]】]*[)）\]】]/g;

const split = value => String(value ?? '').split(/[,&/、;；]|\bfeat\.?\b|\bft\.?\b|\bx\b/i).map(x => x.trim()).filter(Boolean);

/** Normalised title spellings for a song (Chinese, English, without bracketed suffixes). */
export function titleKeys(song) {
  const keys = new Set();
  for (const title of [song.title_zh, song.title_en]) {
    if (!title) continue;
    keys.add(normalizeForMatch(title));
    keys.add(normalizeForMatch(String(title).replace(BRACKETS, ' ')));
  }
  keys.delete('');
  return [...keys];
}

export function artistKeys(song) {
  return [...new Set([...split(song.artist_en), ...split(song.artist_zh)].map(normalizeForMatch).filter(Boolean))];
}

const contains = (a, b) => a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a));
const bestSim = (value, keys) => Math.max(0, ...keys.map(key => (contains(value, key) ? 0.95 : charSimilarity(value, key))));

/** The version word in `text` (live, remix…) that none of the song's own labels share, or null. */
function foreignVersionWord(text, ownLabels) {
  const found = String(text ?? '').match(VERSION_WORDS);
  if (!found) return null;
  const word = found[0].toLowerCase();
  return ownLabels.some(label => String(label ?? '').toLowerCase().includes(word)) ? null : word;
}

/**
 * @returns candidates (best first) as `{ result, score, reasons }`. Rejected recordings are omitted.
 * `videoTitle` is the YouTube title when known: a "Live" video legitimately matches a "Live" LRCLIB entry.
 */
export function rankLrclib(song, results, { duration, videoTitle, requireSynced = true } = {}) {
  const titles = titleKeys(song);
  const artists = artistKeys(song);
  const own = [song.title_zh, song.title_en, videoTitle];
  const ranked = [];
  for (const result of Array.isArray(results) ? results : []) {
    if (!result || result.instrumental) continue;
    if (requireSynced && !String(result.syncedLyrics ?? '').trim()) continue;
    const reasons = [];
    if (foreignVersionWord(result.trackName, own) || foreignVersionWord(result.albumName, own)) continue;
    const title = bestSim(normalizeForMatch(String(result.trackName ?? '').replace(BRACKETS, ' ')), titles);
    if (title < 0.6) continue;
    const artist = bestSim(normalizeForMatch(result.artistName), artists);
    let timing = 0.5; // unknown duration is neutral
    if (Number.isFinite(duration) && Number.isFinite(result.duration)) {
      const gap = Math.abs(duration - result.duration);
      timing = gap <= 2 ? 1 : gap <= 6 ? 0.7 : gap <= 15 ? 0.3 : 0;
      if (gap > 15) reasons.push(`duration differs by ${Math.round(gap)}s`);
    }
    // A different artist spelling (Latin vs Chinese) is tolerated only for an exact title on a near-identical recording.
    if (artist < 0.6 && !(title >= 0.95 && timing >= 0.7)) continue;
    ranked.push({ result, synced: Boolean(String(result.syncedLyrics ?? '').trim()), score: Math.round((0.5 * title + 0.25 * artist + 0.15 * timing + 0.1) * 1000) / 1000, reasons });
  }
  return ranked.sort((a, b) => b.score - a.score);
}
