import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issuesOf, rankWork, issueCounts } from './contentPriority.js';

const rec = (id, flags = [], extra = {}) => ({
  id, title: `歌${id}`, artist: 'A', flags,
  contributions: { line_translations: 0, line_comments: 0, song_comments: 0 },
  provenance: { created_at: '2020-01-01' }, ...extra,
});

test('issuesOf maps flags, treats alignment failures as fine, and spots version titles', () => {
  assert.deepEqual(issuesOf(rec(1, ['missing_translation', 'missing_youtube', 'pinyin_alignment_failure', 'word_grouped_pinyin'])), ['translation', 'video']);
  assert.deepEqual(issuesOf(rec(2, ['no_linked_artist', 'chinese_html_markup'])), ['data']);
  assert.deepEqual(issuesOf(rec(3, [], { title: '海屿你 (Live)' })), ['version']);
  assert.deepEqual(issuesOf(rec(4)), []);
});

test('complete songs are excluded; likes and a bigger gap raise priority', () => {
  const rows = rankWork([
    rec(1), rec(2, ['missing_translation']), rec(3, ['missing_translation']), rec(4, ['missing_bio']),
  ], { likes: new Map([[3, 10]]), now: Date.parse('2026-01-01') });
  assert.deepEqual(rows.map(r => r.id), [3, 2, 4]);
  assert.equal(rows[0].likes, 10);
});

test('artist prominence and recency add value; no signals still ranks deterministically', () => {
  const rows = rankWork([
    rec(1, ['missing_cover'], { artist: 'Solo' }),
    rec(2, ['missing_cover'], { artist: 'Big' }), rec(3), rec(4, [], { artist: 'Big' }), rec(5, [], { artist: 'Big' }),
    rec(6, ['missing_cover'], { artist: 'Solo', provenance: { created_at: '2025-12-20' } }),
  ], { now: Date.parse('2026-01-01') });
  assert.deepEqual(rows.map(r => r.id), [6, 2, 1]);
  assert.deepEqual(issueCounts(rows).cover, 3);
});
