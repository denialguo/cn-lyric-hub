/** Pure helpers for artist hub pages. Relationships come from song_artists rows, never from name strings. */

const likes = song => song.song_likes?.[0]?.count ?? 0;

/** Likes dominate; a real translation and a cover break ties. `translated` is a Set of song ids. */
export const popularityScore = (song, translated) => likes(song) * 3 + (translated.has(song.id) ? 2 : 0) + (song.cover_url ? 1 : 0);

export function rankPopular(songs, translated, limit = 6) {
  return [...songs]
    .sort((a, b) => popularityScore(b, translated) - popularityScore(a, translated)
      || (b.created_at || '').localeCompare(a.created_at || '') || String(a.id).localeCompare(String(b.id)))
    .slice(0, limit);
}

export const newestFirst = songs => [...songs].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '') || String(b.id).localeCompare(String(a.id)));

/** Artists sharing songs with `artistId`: [{ id, name_en, name_zh, name, count }], most shared first. */
export function collaborators(links, artistId, limit = 8) {
  const counts = new Map();
  const seen = new Set();
  for (const link of links) {
    if (link.artist_id === artistId || !link.artists) continue;
    const key = `${link.song_id}:${link.artist_id}`;
    if (seen.has(key)) continue; // a song counts once per collaborator
    seen.add(key);
    const entry = counts.get(link.artist_id) || { ...link.artists, count: 0 };
    entry.count++;
    counts.set(link.artist_id, entry);
  }
  return [...counts.values()]
    .map(entry => ({ ...entry, name: entry.name_en || entry.name_zh }))
    .filter(entry => entry.name)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}

export const FILTERS = ['all', 'translated', 'popular', 'newest'];
export function applyFilter(songs, filter, translated) {
  if (filter === 'translated') return newestFirst(songs.filter(song => translated.has(song.id)));
  if (filter === 'popular') return rankPopular(songs, translated, songs.length);
  if (filter === 'newest') return newestFirst(songs);
  return songs;
}
