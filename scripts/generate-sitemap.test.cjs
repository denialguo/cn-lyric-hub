const { test } = require('node:test');
const assert = require('node:assert/strict');
const { contentLastmod, latestRevisionBySong } = require('./generate-sitemap.cjs');

test('sitemap lastmod is the last content revision, else when the song was added', () => {
  const latest = latestRevisionBySong([
    { song_id: 1, revised_at: '2026-11-19T07:00:00Z' },
    { song_id: 1, revised_at: '2026-11-27T00:48:30Z' },
    { song_id: 1, revised_at: '2026-11-23T06:00:00Z' },
  ]);
  assert.equal(contentLastmod({ id: 1, created_at: '2026-02-12T03:41:52Z' }, latest.get(1)), '2026-11-27T00:48:30.000Z');
  // Never edited: created_at, even if updated_at moved for a cover/year backfill.
  assert.equal(contentLastmod({ id: 2, created_at: '2026-11-21T10:00:00Z', updated_at: '2026-11-26T00:00:00Z' }, latest.get(2)), '2026-11-21T10:00:00.000Z');
  assert.equal(contentLastmod({ id: 3, created_at: null }, undefined), undefined);
});
