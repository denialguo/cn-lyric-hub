import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicates, baseTitle } from './duplicates.js';

const row = (id, title_zh, artist_en, extra = {}) => ({ id, slug: `s${id}`, title_zh, artist_en, ...extra });
const kinds = (draft, rows) => findDuplicates(draft, rows).map(d => `${d.song.id}:${d.kind}`);

test('baseTitle ignores script, case, spacing, punctuation and bracketed version notes', () => {
  assert.equal(baseTitle('海嶼你 (Live)'), baseTitle('海屿你'));
  assert.equal(baseTitle('Hong  Kong!'), baseTitle('hong kong'));
});

test('same title and artist across Traditional/Simplified is a duplicate; a bracketed version is flagged as a version', () => {
  const rows = [row(1, '海屿你', 'Ma Ye'), row(2, '海屿你 (Live)', 'Ma Ye'), row(3, '海屿你', 'Someone Else')];
  assert.deepEqual(kinds({ titles: ['海嶼你'], artists: ['Ma Ye'] }, rows), ['1:duplicate', '2:version', '3:same-title']);
});

test('draft with a bracketed version of an existing song is a version, not a duplicate', () => {
  assert.deepEqual(kinds({ titles: ['海屿你 (Remix)'], artists: ['Ma Ye'] }, [row(1, '海屿你', 'Ma Ye')]), ['1:version']);
});

test('similar titles only count with a shared artist; unrelated songs and empty drafts match nothing', () => {
  const rows = [row(1, '海屿你的歌', 'Ma Ye'), row(2, '海屿你的歌', 'Other')];
  assert.deepEqual(kinds({ titles: ['海屿你'], artists: ['Ma Ye'] }, rows), ['1:similar']);
  assert.deepEqual(kinds({ titles: [], artists: [] }, rows), []);
  assert.deepEqual(kinds({ titles: ['完全不同'], artists: ['Ma Ye'] }, rows), []);
});

test('artist names match across English/Chinese columns and comma lists', () => {
  const rows = [row(1, '歌', 'A, B', { artist_zh: '马也' })];
  assert.deepEqual(kinds({ titles: ['歌'], artists: ['马也'] }, rows), ['1:duplicate']);
});
