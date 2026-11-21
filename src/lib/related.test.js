import { test } from 'node:test';
import assert from 'node:assert/strict';
import { artistNames, moreByArtist, relatedSongs } from './related.js';

const song = (id, extra = {}) => ({ id, slug: `s${id}`, artist_en: 'A', cover_url: 'c', created_at: `2026-01-0${id}`, ...extra });

test('artistNames splits both columns and dedupes', () => {
  assert.deepEqual(artistNames({ artist_en: 'Jay, Faye', artist_zh: '周杰伦, Faye' }), ['Jay', 'Faye', '周杰伦']);
});

test('moreByArtist never includes the current song or duplicates, and prefers translated songs', () => {
  const current = song(1);
  const out = moreByArtist(current, [song(1), song(2), song(2), song(3, { hasTranslation: true }), { id: 9 }], { limit: 5 });
  assert.deepEqual(out.map(s => s.id), [3, 2]);
});

test('moreByArtist copes with an artist who has only the current song', () => {
  assert.deepEqual(moreByArtist(song(1), [song(1)]), []);
});

test('relatedSongs ranks collaborators and shared tags above popularity, skips same primary artist and excluded ids', () => {
  const current = song(1, { artist_en: 'A, B', tags: ['rock'] });
  const pool = [
    song(2, { artist_en: 'A' }),                                   // same primary artist -> not here
    song(3, { artist_en: 'C', song_likes: [{ count: 500 }] }),     // popular only
    song(4, { artist_en: 'B' }),                                   // collaborator
    song(5, { artist_en: 'D', tags: ['Rock'] }),                   // shared tag
    song(6, { artist_en: 'E' }),                                   // excluded
  ];
  const out = relatedSongs(current, pool, { exclude: [6] });
  assert.deepEqual(out.map(s => s.id), [4, 5, 3]);
});

test('relatedSongs respects limit', () => {
  const pool = Array.from({ length: 9 }, (_, i) => song(i + 2, { artist_en: `X${i}` }));
  assert.equal(relatedSongs(song(1), pool, { limit: 4 }).length, 4);
});
