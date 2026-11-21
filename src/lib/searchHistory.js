import { readJson, writeJson, removeKeys } from './storage.js';
import { normalize } from './search.js';

/** Recent searches and zero-result searches, both local to this browser. */
export const RECENT_SEARCHES_KEY = 'recent_searches';
export const MISSING_SEARCHES_KEY = 'missing_searches';

export function addRecent(list, query, max = 6) {
  const q = String(query ?? '').trim();
  if (q.length < 2) return list;
  return [q, ...list.filter(item => normalize(item) !== normalize(q))].slice(0, max);
}

/** [{ q, count, last }] by normalised query, most-searched first, capped. */
export function addMissing(list, query, now = Date.now(), max = 50) {
  const q = String(query ?? '').trim();
  const key = normalize(q);
  if (q.length < 2 || !key) return list;
  const existing = list.find(item => normalize(item.q) === key);
  const next = existing ? list.map(item => item === existing ? { ...item, count: item.count + 1, last: now } : item) : [...list, { q, count: 1, last: now }];
  return next.sort((a, b) => b.count - a.count || b.last - a.last).slice(0, max);
}

/** Plain text for pasting into a catalogue-planning note. */
export const formatMissing = list => list.map(item => `${item.q}\t${item.count}`).join('\n');

const strings = value => (Array.isArray(value) ? value.filter(item => typeof item === 'string') : []);
const missing = value => (Array.isArray(value) ? value.filter(item => item && typeof item.q === 'string' && Number.isFinite(item.count) && Number.isFinite(item.last)) : []);

export const readRecent = () => strings(readJson(RECENT_SEARCHES_KEY, []));
export const saveRecent = query => writeJson(RECENT_SEARCHES_KEY, addRecent(readRecent(), query));
export const clearRecent = () => removeKeys(RECENT_SEARCHES_KEY);
export const readMissing = () => missing(readJson(MISSING_SEARCHES_KEY, []));
export const saveMissing = query => writeJson(MISSING_SEARCHES_KEY, addMissing(readMissing(), query));
