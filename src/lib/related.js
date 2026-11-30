/**
 * Related-song selection. Pure and deterministic — no network, no randomness — so the
 * browser (SongPage) and the build (prerender.cjs) pick from the same rules.
 *
 * Callers pass candidate rows shaped like CARD_COLUMNS (plus an optional
 * `hasTranslation` boolean they computed however they can: the build has lyrics,
 * the browser asks `translatedSongIds`).
 */

export const RELATED_LIMIT = 6;

/** Every artist name on a song, English and Chinese columns, trimmed and de-duplicated. */
export const artistNames = song => [...new Set([song.artist_en, song.artist_zh]
  .flatMap(value => (value || '').split(',')).map(name => name.trim()).filter(Boolean))];

// Credits that stand for "no known artist" (the editorial audit's placeholder, the form default).
const PLACEHOLDER_CREDITS = new Set(['unknown', 'unverified performer']);

/**
 * Artist pages are files named after the raw name, so a name that can't be a path segment has
 * none, and a placeholder credit is not an artist: no thin "Unverified performer" page.
 */
export const hasArtistPage = name => Boolean(name) && !/[/\\:*?"<>|]/.test(name) && !PLACEHOLDER_CREDITS.has(name.toLowerCase());

/** Whether a song is credited to any of `names`, by the same rule that generates artist pages. */
export const creditedTo = (song, names) => artistNames(song).some(name => names.has(name));

/** The first credited artist, preferring English (matches how SongPage links artists). */
export const primaryArtistName = song =>
  (song.artist_en || song.artist_zh || '').split(',')[0].trim();

const likeCount = song => song.song_likes?.[0]?.count ?? 0;

// Quality nudges: translated, covered and liked songs make better "next" clicks.
const quality = song =>
  (song.hasTranslation ? 1 : 0) + (song.cover_url ? 0.5 : 0) + Math.min(1, Math.log10(1 + likeCount(song)) / 2);

const byScore = (a, b) =>
  b.score - a.score || (b.song.created_at || '').localeCompare(a.song.created_at || '') || String(a.song.id).localeCompare(String(b.song.id));

function eligible(song, candidates, exclude) {
  const seen = new Set([song.id, ...exclude]);
  return candidates.filter(candidate => {
    if (!candidate?.slug || seen.has(candidate.id)) return false;
    seen.add(candidate.id);
    return true;
  });
}

/** Other songs by one artist, best first. Never includes `song`. */
export function moreByArtist(song, candidates, { limit = RELATED_LIMIT } = {}) {
  return eligible(song, candidates, [])
    .map(candidate => ({ song: candidate, score: quality(candidate) }))
    .sort(byScore).slice(0, limit).map(entry => entry.song);
}

/**
 * Plausible next songs from *other* paths than "more by this artist": collaborators,
 * shared tags, then well-liked/translated songs. `exclude` is the set of ids already
 * shown elsewhere on the page.
 */
export function relatedSongs(song, candidates, { limit = RELATED_LIMIT, exclude = [] } = {}) {
  const mine = new Set(artistNames(song));
  const tags = new Set((song.tags || []).map(tag => String(tag).toLowerCase()));
  const primary = primaryArtistName(song);
  return eligible(song, candidates, exclude)
    // Same primary artist is the job of moreByArtist; keep this list about discovery.
    .filter(candidate => !primary || primaryArtistName(candidate) !== primary)
    .map(candidate => {
      const sharedArtists = artistNames(candidate).filter(name => mine.has(name)).length;
      const sharedTags = (candidate.tags || []).filter(tag => tags.has(String(tag).toLowerCase())).length;
      return { song: candidate, score: sharedArtists * 4 + sharedTags * 2 + quality(candidate) };
    })
    .sort(byScore).slice(0, limit).map(entry => entry.song);
}
