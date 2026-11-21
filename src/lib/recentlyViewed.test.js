import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addViewed, sanitizeViewed } from './recentlyViewed.js';

const s = n => ({ id: n, slug: `s${n}`, lyrics_chinese: 'never stored' });

test('newest first, deduped by slug, capped, and only id+slug are kept', () => {
  let list = [];
  for (const n of [1, 2, 3, 1]) list = addViewed(list, s(n), 3);
  assert.deepEqual(list, [{ id: 1, slug: 's1' }, { id: 3, slug: 's3' }, { id: 2, slug: 's2' }]);
  assert.equal(addViewed(list, s(4), 3).length, 3);
  assert.deepEqual(addViewed(list, null), list);
});

test('corrupt stored data is cleaned', () => {
  assert.deepEqual(sanitizeViewed('x'), []);
  assert.deepEqual(sanitizeViewed([null, { slug: 'a' }, { id: 1, slug: 'a', junk: 1 }]), [{ id: 1, slug: 'a' }]);
});
