import { readJson, writeJson } from './storage.js';

export const SAVED_SONGS_KEY = 'saved-songs';
export const SAVED_SONGS_EVENT = 'saved-songs-changed';
export const SAVED_SONGS_MAX = 200;

function snapshot(song) {
  if (!song || !/^[1-9]\d*$/.test(String(song.id)) || typeof song.slug !== 'string' || !/^[a-z0-9-]+$/.test(song.slug) || song.slug.length > 100) return null;
  const text = key => typeof song[key] === 'string' ? song[key].slice(0, 500) : '';
  return { id: String(song.id), slug: song.slug, title_zh: text('title_zh'), title_en: text('title_en'), artist_en: text('artist_en'), artist_zh: text('artist_zh') };
}

/** Keep display metadata for instant retrieval without fetching the catalogue or storing lyrics. */
export function sanitizeSavedSongs(value) {
  const seen = new Set();
  return (Array.isArray(value) ? value : []).flatMap(song => {
    const clean = snapshot(song);
    if (!clean || seen.has(clean.id)) return [];
    seen.add(clean.id);
    return [clean];
  }).slice(0, SAVED_SONGS_MAX);
}

export const readSavedSongs = () => sanitizeSavedSongs(readJson(SAVED_SONGS_KEY, []));

export function toggleSavedSong(song) {
  const clean = snapshot(song);
  if (!clean) return { error: 'Couldn’t save this song.' };
  const list = readSavedSongs();
  const saved = list.some(item => item.id === clean.id);
  if (!saved && list.length >= SAVED_SONGS_MAX) return { error: `You can save up to ${SAVED_SONGS_MAX} songs. Remove one to make room.` };
  const next = saved ? list.filter(item => item.id !== clean.id) : [clean, ...list];
  if (!writeJson(SAVED_SONGS_KEY, next)) return { error: 'Couldn’t update saved songs. Browser storage may be full or disabled.' };
  window.dispatchEvent(new Event(SAVED_SONGS_EVENT));
  return { saved: !saved };
}
