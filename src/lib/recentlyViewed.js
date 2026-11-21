import { readJson, writeJson, removeKeys } from './storage.js';

/** Recently viewed songs, kept in localStorage: newest first, one entry per song, capped. */
export const RECENT_KEY = 'recently_viewed';
export const RECENT_MAX = 8;

/** Only what is needed to find the song again; lyrics never go into storage. */
const slim = song => ({ id: song.id, slug: song.slug });

export function addViewed(list, song, max = RECENT_MAX) {
  if (!song?.slug || song.id == null) return list;
  return [slim(song), ...list.filter(entry => entry.slug !== song.slug)].slice(0, max);
}

/** Stored data could be anything. */
export const sanitizeViewed = value => (Array.isArray(value) ? value : [])
  .filter(entry => entry && typeof entry.slug === 'string' && entry.id != null)
  .map(slim).slice(0, RECENT_MAX);

export const readViewed = () => sanitizeViewed(readJson(RECENT_KEY, []));
export const recordView = song => writeJson(RECENT_KEY, addViewed(readViewed(), song));
export const clearViewed = () => removeKeys(RECENT_KEY);
