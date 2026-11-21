import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickTrending, resolveCurated } from './trending.js';

const s = (id, cover = 'c') => ({ id, slug: `s${id}`, cover_url: cover });

test('curated songs lead in config order, then recent songs with covers, no duplicates', () => {
  const all = [s(1), s(2), s(3, ''), s(4), s(5)];
  const out = pickTrending({ curated: resolveCurated(all, ['s4', 'nope', 's1']), recent: all, limit: 4 });
  assert.deepEqual(out.map(x => x.id), [4, 1, 2, 5]);
});

test('empty config falls back to recent activity; nothing at all yields an empty list', () => {
  assert.deepEqual(pickTrending({ recent: [s(1), s(2)] }).map(x => x.id), [1, 2]);
  assert.deepEqual(pickTrending(), []);
});
