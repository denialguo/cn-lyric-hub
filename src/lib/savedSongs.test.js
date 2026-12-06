import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAVED_SONGS_KEY, SAVED_SONGS_MAX, sanitizeSavedSongs, toggleSavedSong, readSavedSongs } from './savedSongs.js';

const song = { id: 1, slug: 'music-here', title_zh: '音乐', artist_en: 'Artist', lyrics_chinese: 'Do not retain lyrics' };

test('saved song snapshots reject malformed storage, deduplicate by bigint id and keep only metadata', () => {
  assert.deepEqual(sanitizeSavedSongs(null), []);
  const clean = sanitizeSavedSongs([null, { ...song, slug: '../login' }, { ...song, id: 'bad' }, song, { ...song, slug: 'new-slug' }]);
  assert.equal(clean.length, 1);
  assert.equal(clean[0].id, '1');
  assert.equal('lyrics_chinese' in clean[0], false);
  assert.equal(sanitizeSavedSongs([{ ...song, id: '9007199254740993' }])[0].id, '9007199254740993');
  assert.equal(sanitizeSavedSongs([{ ...song, title_zh: '<script>'.repeat(100) }])[0].title_zh.length, 500);
});

test('saving and removing report persistence failures and never silently evict a full list', t => {
  const entries = new Map();
  // Production writes notify mounted readers in this tab; the storage event covers other tabs.
  const originalWindow = globalThis.window, originalStorage = globalThis.localStorage;
  let events = 0;
  globalThis.window = { dispatchEvent: () => { events++; } };
  globalThis.localStorage = { getItem: key => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value), removeItem: key => entries.delete(key) };
  t.after(() => { globalThis.window = originalWindow; globalThis.localStorage = originalStorage; });
  assert.deepEqual(toggleSavedSong(song), { saved: true });
  assert.equal(readSavedSongs().length, 1);
  assert.deepEqual(toggleSavedSong({ ...song, id: '1', slug: 'new-slug' }), { saved: false });
  assert.equal(readSavedSongs().length, 0);
  assert.equal(events, 2);
  entries.set(SAVED_SONGS_KEY, JSON.stringify(Array.from({ length: SAVED_SONGS_MAX }, (_, i) => ({ ...song, id: String(i + 1) }))));
  assert.match(toggleSavedSong({ ...song, id: 999 }).error, /200 songs/);
  assert.equal(readSavedSongs().length, SAVED_SONGS_MAX);
  globalThis.localStorage.setItem = () => { throw new Error('Quota exceeded'); };
  assert.match(toggleSavedSong(song).error, /storage/);
  assert.equal(readSavedSongs().length, SAVED_SONGS_MAX, 'Failed removal keeps the existing list');
  assert.equal(events, 2, 'No success notification for a failed write');
});
