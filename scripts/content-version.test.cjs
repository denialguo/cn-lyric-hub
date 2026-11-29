const { test } = require('node:test');
const assert = require('node:assert/strict');
const { contentVersion, publishDecision } = require('./content-version.cjs');

test('fingerprint is the song count and newest update', () => {
  assert.deepEqual(contentVersion([{ updated_at: '2026-11-24T06:00:00Z' }, { updated_at: '2026-11-27T00:48:30Z' }, { updated_at: null }]),
    { songs: 3, latestSongUpdate: '2026-11-27T00:48:30.000Z' });
  assert.deepEqual(contentVersion([]), { songs: 0, latestSongUpdate: null });
});

test('publishes a stale snapshot only after edits go quiet (batched, not one deploy per edit)', () => {
  const live = { songs: 1618, latestSongUpdate: '2026-11-27T00:48:30.000Z' };
  const now = Date.parse('2026-11-27T12:00:00Z');
  assert.equal(publishDecision({ live, db: { ...live }, now }), 'current');
  assert.equal(publishDecision({ live, db: { songs: 1619, latestSongUpdate: '2026-11-27T11:50:00Z' }, now }), 'wait');
  assert.equal(publishDecision({ live, db: { songs: 1619, latestSongUpdate: '2026-11-27T11:30:00Z' }, now }), 'publish');
  // A deletion changes the count without a newer timestamp.
  assert.equal(publishDecision({ live, db: { songs: 1617, latestSongUpdate: live.latestSongUpdate }, now }), 'publish');
  // No build-info yet (first run after this ships): treat as stale.
  assert.equal(publishDecision({ live: null, db: live, now }), 'publish');
});


test('artist membership and same-count catalogue replacements trigger publishing', () => {
  assert.equal(publishDecision({ live: { songs: 2, catalogueFingerprint: 'old' }, db: { songs: 2, catalogueFingerprint: 'new' } }), 'publish');
});
