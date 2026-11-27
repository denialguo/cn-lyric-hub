import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isConfirmedMissing, songBreadcrumbs } from './seo.js';

test('only a successful empty result is noindexed — a failed fetch never is', () => {
  assert.equal(isConfirmedMissing({ loading: false, error: false, found: null }), true);
  assert.equal(isConfirmedMissing({ loading: false, error: false, found: 0 }), true);
  // Network failure is not evidence of a missing song.
  assert.equal(isConfirmedMissing({ loading: false, error: true, found: null }), false);
  assert.equal(isConfirmedMissing({ loading: true, error: false, found: null }), false);
  assert.equal(isConfirmedMissing({ loading: false, error: false, found: { slug: 'x' } }), false);
  assert.equal(isConfirmedMissing({ loading: false, error: false, found: 3 }), false);
});

test('breadcrumbs omit missing or unrenderable artist hubs and keep contiguous positions', () => {
  for (const artist_en of ['', 'Unknown/Artist']) {
    const items = songBreadcrumbs({ slug: 'song', title_en: 'Title', artist_en }, 'https://cnlyrics.app').itemListElement;
    assert.deepEqual(items.map(item => item.position), [1, 2]);
    assert.equal(items[1].item, 'https://cnlyrics.app/song/song');
  }
  assert.equal(songBreadcrumbs({ slug: 'song', artist_zh: '王菲, 邓丽君' }, 'https://cnlyrics.app').itemListElement[1].item,
    'https://cnlyrics.app/artist/%E7%8E%8B%E8%8F%B2');
});
