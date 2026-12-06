import { sify } from 'chinese-conv';
import { readString, writeJson } from './storage.js';
import { buildLineHash } from './lineLinks.js';
import { studySheetLines } from './studySheet.js';
import site from './site.json' with { type: 'json' };

export const NOTEBOOK_KEY = 'lyric-notebook';
export const NOTEBOOK_EVENT = 'lyric-notebook-changed';
export const NOTEBOOK_MAX = 500;
const unreadable = 'Couldn’t read this notebook. Your data has been kept. Download a backup before making changes.';
const textLimits = { term: 500, note: 4000, original: 10000, pinyin: 10000, english: 10000, title: 500, artist: 500 };

export function validNote(note) {
  return note && typeof note.id === 'string' && /^[\w-]{1,100}$/.test(note.id)
    && Object.entries(textLimits).every(([key, limit]) => typeof note[key] === 'string' && note[key].length <= limit)
    && note.term.trim() && typeof note.slug === 'string' && (!note.slug || /^[a-z0-9-]{1,100}$/.test(note.slug))
    && typeof note.songId === 'string' && (!note.songId || /^[1-9]\d*$/.test(note.songId))
    && typeof note.anchor === 'string' && (!note.anchor || /^#line-\d+-[a-f0-9]{6}(?:-\d+-\d+)?$/.test(note.anchor))
    && (!note.anchor || note.slug) && Number.isFinite(note.createdAt) && note.createdAt >= 0;
}

export const notebookIdentity = note => JSON.stringify([note.songId, note.anchor, sify(note.term.trim()).toLowerCase()]);
export const notebookHref = note => note.slug ? `/song/${note.slug}${note.anchor}` : '';

export function parseNotebook(raw) {
  try {
    const value = JSON.parse(raw);
    if (value?.version !== 1 || !Array.isArray(value.notes) || value.notes.length > NOTEBOOK_MAX || !value.notes.every(validNote)) throw new Error();
    const ids = new Set(value.notes.map(note => note.id));
    const keys = new Set(value.notes.map(notebookIdentity));
    if (ids.size !== value.notes.length || keys.size !== value.notes.length) throw new Error();
    return { notes: value.notes, error: null };
  } catch { return { notes: [], error: unreadable }; }
}

export function readNotebook() {
  const raw = readString(NOTEBOOK_KEY, null);
  return raw === null ? { notes: [], error: null } : parseNotebook(raw);
}

export const notebookBackup = () => readString(NOTEBOOK_KEY, JSON.stringify({ version: 1, notes: [] }));

function persist(notes) {
  if (!writeJson(NOTEBOOK_KEY, { version: 1, notes })) return { error: 'Couldn’t save the notebook. Browser storage may be full or disabled.' };
  window.dispatchEvent(new Event(NOTEBOOK_EVENT));
  return { error: null };
}

export function saveNote(note, previous = null) {
  if (!validNote(note)) return { error: 'Use a word or line up to 500 characters and notes up to 4,000 characters.' };
  const state = readNotebook();
  if (state.error) return { error: state.error };
  const duplicate = state.notes.find(item => item.id !== note.id && notebookIdentity(item) === notebookIdentity(note));
  if (duplicate) return { error: 'This word or line is already saved here. Edit the existing note in your library.' };
  const existing = state.notes.find(item => item.id === note.id);
  if ((previous && !existing) || (existing && JSON.stringify(existing) !== JSON.stringify(previous))) return { error: 'This entry changed or was removed in another tab. Your notebook has been kept. Copy your edits before closing.' };
  const exists = Boolean(existing);
  if (!exists && state.notes.length >= NOTEBOOK_MAX) return { error: `Your notebook has reached ${NOTEBOOK_MAX} entries. Export a backup or remove an entry to make room.` };
  return persist(exists ? state.notes.map(item => item.id === note.id ? note : item) : [note, ...state.notes]);
}

export function removeNote(id) {
  const state = readNotebook();
  return state.error ? { error: state.error } : persist(state.notes.filter(note => note.id !== id));
}

/** Import adds new notes; a backup never overwrites notes already on this browser. */
export function importNotebook(raw) {
  const incoming = parseNotebook(raw), current = readNotebook();
  if (incoming.error) return { error: 'This backup isn’t a valid CN Lyrics notebook. No notes were changed.' };
  if (current.error) return { error: current.error };
  const ids = new Set(current.notes.map(note => note.id)), keys = new Set(current.notes.map(notebookIdentity));
  const added = incoming.notes.filter(note => !ids.has(note.id) && !keys.has(notebookIdentity(note)));
  if (current.notes.length + added.length > NOTEBOOK_MAX) return { error: `Import would exceed ${NOTEBOOK_MAX} entries. No notes were changed.` };
  if (!added.length) return { error: null, added: 0, kept: incoming.notes.length };
  const result = persist([...added, ...current.notes]);
  return { ...result, added: added.length, kept: incoming.notes.length - added.length };
}

export function noteFromLine(song, index, term, translation, pronunciation) {
  const lines = (song?.lyrics_chinese || '').split('\n');
  const hasSource = Number.isInteger(index) && index >= 0 && index < lines.length && /^[1-9]\d*$/.test(String(song?.id));
  const original = hasSource ? lines[index] : '';
  const row = studySheetLines([original], [pronunciation ?? (song?.lyrics_pinyin || '').split('\n')[index] ?? ''], [translation ?? (song?.lyrics_english || '').split('\n')[index] ?? ''])[0];
  return {
    id: crypto.randomUUID(), term: term ?? original, note: '',
    original, pinyin: hasSource ? row.pinyin : '', english: hasSource ? row.english : '',
    songId: hasSource ? String(song.id) : '', slug: hasSource ? song.slug : '',
    title: hasSource ? song.title_zh || song.title_en || 'Untitled' : '',
    artist: hasSource ? song.artist_en || song.artist_zh || '' : '',
    anchor: hasSource ? buildLineHash(lines, index) : '', createdAt: Date.now(),
  };
}

/** Quote complete UTF-8 fields, including tabs/newlines, and explicitly disable HTML in Anki. */
export function notebookTsv(notes) {
  const field = value => `"${value.replace(/"/g, '""')}"`;
  return '#separator:Tab\n#html:false\n#columns:Front\tBack\n' + notes.map(note => {
    const source = notebookHref(note);
    // Anki matches on the first field: include source context so a word in two songs stays distinct.
    const front = [note.term, note.original !== note.term ? note.original : '', source ? `${note.title} — ${note.artist}` : '', source ? `${site.origin}${source}` : ''].filter(Boolean).join('\n\n');
    const back = [note.note, note.pinyin, note.english].filter(Boolean).join('\n\n');
    return [front, back].map(field).join('\t');
  }).join('\n') + '\n';
}
