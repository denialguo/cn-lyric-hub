import { readString, removeKeys, writeJson } from './storage.js';

export const lyricFields = ['lyrics_chinese', 'lyrics_pinyin', 'lyrics_english'];
export const lyricSnapshot = song => Object.fromEntries(lyricFields.map(field => [field, song?.[field] ?? '']));
export const sameLyrics = (a, b) => lyricFields.every(field => (a?.[field] ?? '') === (b?.[field] ?? ''));

export function readEditDraft(raw) {
  if (raw === null) return null;
  try {
    const draft = JSON.parse(raw);
    if (draft?.version === 1 && [draft.base, draft.lyrics].every(snapshot =>
      snapshot && lyricFields.every(field => typeof snapshot[field] === 'string'))) {
      return { base: lyricSnapshot(draft.base), lyrics: lyricSnapshot(draft.lyrics) };
    }
  } catch { /* Keep the raw value available for download. */ }
  return null;
}

export function storeEditDraft(key, expected, draft) {
  if (readString(key, null) !== expected) return { ok: false, conflict: true };
  if (draft) {
    if (!writeJson(key, draft)) return { ok: false };
    return { ok: true, raw: JSON.stringify(draft) };
  }
  removeKeys(key);
  return readString(key, null) === null ? { ok: true, raw: null } : { ok: false };
}
