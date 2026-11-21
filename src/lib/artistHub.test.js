import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankPopular, collaborators, applyFilter } from './artistHub.js';

const song = (id, count = 0, extra = {}) => ({ id, created_at: `2026-01-0${id}`, song_likes: [{ count }], ...extra });

test('popular ranks by likes, then translation, then cover; ties are newest first', () => {
  const songs = [song(1), song(2, 0, { cover_url: 'c' }), song(3, 5), song(4)];
  assert.deepEqual(rankPopular(songs, new Set([1]), 4).map(s => s.id), [3, 1, 2, 4]);
  assert.equal(rankPopular(songs, new Set(), 2).length, 2);
});

test('collaborators come from song_artists links, exclude the artist, and count each song once', () => {
  const a = { id: 'x', name_en: 'Faye Wong' };
  const links = [
    { song_id: 1, artist_id: 'a1', artists: { id: 'a1', name_en: 'Eason', name_zh: '陈奕迅' } },
    { song_id: 2, artist_id: 'a1', artists: { id: 'a1', name_en: 'Eason', name_zh: '陈奕迅' } },
    { song_id: 2, artist_id: 'a1', artists: { id: 'a1', name_en: 'Eason', name_zh: '陈奕迅' } },
    { song_id: 1, artist_id: 'x', artists: a },
    { song_id: 3, artist_id: 'a2', artists: { id: 'a2', name_zh: '李荣浩' } },
    { song_id: 3, artist_id: 'a3', artists: null },
  ];
  const out = collaborators(links, 'x');
  assert.deepEqual(out.map(c => [c.name, c.count]), [['Eason', 2], ['李荣浩', 1]]);
  assert.deepEqual(collaborators([], 'x'), []);
});

test('filters', () => {
  const songs = [song(1), song(2), song(3)];
  assert.deepEqual(applyFilter(songs, 'translated', new Set([1, 3])).map(s => s.id), [3, 1]);
  assert.deepEqual(applyFilter(songs, 'newest', new Set()).map(s => s.id), [3, 2, 1]);
  assert.equal(applyFilter(songs, 'all', new Set()), songs);
});
