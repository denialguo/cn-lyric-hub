import { fetchAllRows, searchSongs, songsByIds } from './queries';
import { buildIndex, searchIndex, didYouMean, withoutIntentWords } from './search';

let indexPromise;

/** Titles + artists for the whole catalogue, built once per page load. Null if it can't be loaded. */
export function getSearchIndex() {
  indexPromise ??= (async () => {
    const rows = await fetchAllRows('songs', 'id, slug, title_zh, title_en, artist_en, artist_zh, tags', { strict: true });
    const { romanizeHan } = await import('../utils/lyrics');
    return buildIndex(rows, romanizeHan);
  })().catch(error => { console.error('Search index unavailable:', error?.message); indexPromise = undefined; return null; });
  return indexPromise;
}

let meaningsPromise;
/** { songId: "english gloss stems" } for Chinese titles, written by the prerender. Null if unavailable. */
function titleMeanings() {
  meaningsPromise ??= fetch('/title-meanings.json')
    .then(response => { if (!response.ok) throw new Error(`title-meanings.json ${response.status}`); return response.json(); })
    .catch(error => { console.error('Title meanings unavailable:', error?.message); meaningsPromise = undefined; return null; });
  return meaningsPromise;
}

/**
 * Ranked search for the homepage. Falls back to the old server-side ilike search if the index
 * is unavailable. Returns { songs, hasMore, artists, suggestion, fuzzy }.
 */
export async function searchCatalogue(query, { page = 0, pageSize = 36, topic = '' } = {}) {
  const index = await getSearchIndex();
  if (!index) return { ...(await searchSongs(query, { page, pageSize, topic })), artists: [], suggestion: null, fuzzy: false };
  const found = searchIndex(index, query, { limit: (page + 1) * pageSize + 1, topic });
  // English words for a Chinese title ("red roses" → 红玫瑰) beat typo guesses, but never a name match.
  if ((!found.songs.length || found.fuzzy) && /[a-z]/i.test(query)) {
    const meanings = await titleMeanings();
    const { searchByMeaning } = await import('./titleMeaning');
    const byMeaning = meanings ? searchByMeaning(index, meanings, query, { topic }) : [];
    if (byMeaning.length) {
      const wanted = byMeaning.slice(0, (page + 1) * pageSize).map(song => song.id);
      return { songs: await songsByIds(wanted), hasMore: byMeaning.length > wanted.length, artists: found.artists, fuzzy: false, meaning: true, suggestion: null };
    }
  }
  const wanted = found.songs.slice(0, (page + 1) * pageSize).map(hit => hit.song.id);
  const songs = await songsByIds(wanted);
  return {
    songs, hasMore: found.songs.length > wanted.length, artists: found.artists,
    fuzzy: found.fuzzy, suggestion: found.songs.length ? null : didYouMean(index, withoutIntentWords(query)),
  };
}
