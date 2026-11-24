import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOffset, lineStatus, nextReviewLine, reviewCounts, parseDraft, draftToJson, buildTimingRow, rowToPlayback, markManual, stampLine, nudgeLine, activeLine, clampOffset } from './timing.js';

const lines = ['一', '', '二', '三', '四'];
const cues = [{ time: 10, line: 0 }, { time: 20, line: 2 }, { time: 30, line: 3 }];
const meta = { 0: { confidence: 1, match: 'exact' }, 2: { confidence: 0.6, match: 'fuzzy' }, 3: { confidence: 0.99, match: 'exact' } };

test('applyOffset shifts every cue, never below zero, and leaves 0 untouched', () => {
  assert.equal(applyOffset(cues, 0), cues);
  assert.deepEqual(applyOffset(cues, -800).map(c => c.time), [9.2, 19.2, 29.2]);
  assert.deepEqual(applyOffset([{ time: 0.3, line: 0 }], -1000), [{ time: 0, line: 0 }]);
  assert.equal(activeLine(applyOffset(cues, 500), 10.4), -1);
  assert.equal(activeLine(applyOffset(cues, 500), 10.5), 0);
});

test('lineStatus: ok / uncertain / none, and a manual touch clears doubt', () => {
  assert.equal(lineStatus(cues, meta, 0), 'ok');
  assert.equal(lineStatus(cues, meta, 2), 'uncertain');
  assert.equal(lineStatus(cues, meta, 4), 'none');
  assert.equal(lineStatus(cues, markManual(meta, 2), 2), 'ok');
  assert.equal(lineStatus(cues, {}, 2), 'ok'); // no metadata = hand-made timing
});

test('nextReviewLine finds uncertain and unstamped lines, skips blanks, wraps, and ends at -1', () => {
  assert.equal(nextReviewLine(cues, meta, lines, -1), 2);
  assert.equal(nextReviewLine(cues, meta, lines, 2), 4);
  assert.equal(nextReviewLine(cues, meta, lines, 4), 2);
  assert.equal(nextReviewLine(cues, markManual(meta, 2), lines, 4), 4);
  const done = [...cues, { time: 40, line: 4 }];
  assert.equal(nextReviewLine(done, markManual(meta, 2), lines, 0), -1);
});

test('reviewCounts', () => assert.deepEqual(reviewCounts(cues, meta, lines), { uncertain: 1, none: 1 }));

test('parseDraft reads a generated draft, with confidences, offset and source', () => {
  const draft = JSON.stringify({ song_id: 7, youtube_video_id: 'AAAAAAAAAAA', source: 'lrclib', source_ref: '123', offset_ms: -800, confidence: 0.9,
    cues: [{ line: 0, time: 10, confidence: 0.99, match: 'exact' }, { line: 2, time: 20, confidence: 0.61, match: 'fuzzy' }] });
  const out = parseDraft(draft, 5, { songId: 7, videoId: 'AAAAAAAAAAA' });
  assert.ok(out.ok);
  assert.deepEqual(out.cues, [{ time: 10, line: 0 }, { time: 20, line: 2 }]);
  assert.equal(out.meta[2].confidence, 0.61);
  assert.equal(out.offsetMs, -800);
  assert.equal(out.source, 'lrclib');
  assert.deepEqual(out.warnings, []);
});

test('parseDraft accepts the old plain cue list and rejects wrong-song, empty and junk input', () => {
  assert.ok(parseDraft('[{"time":1,"line":0}]', 5).ok);
  assert.equal(parseDraft('{"song_id":9,"cues":[{"time":1,"line":0}]}', 5, { songId: 7 }).ok, false);
  assert.equal(parseDraft('[]', 5).ok, false);
  assert.equal(parseDraft('{"cues":[{"time":1,"line":99}]}', 5).ok, false);
  assert.equal(parseDraft('not json', 5).ok, false);
  assert.equal(parseDraft('null', 5).ok, false);
});

test('parseDraft warns about another recording and skipped cues, and clamps hostile values', () => {
  const out = parseDraft(JSON.stringify({ youtube_video_id: 'BBBBBBBBBBB', offset_ms: 9e9, source: 'evil', cues: [{ line: 0, time: 1, confidence: 5 }, { line: 50, time: 2 }] }), 5, { videoId: 'AAAAAAAAAAA' });
  assert.ok(out.ok);
  assert.equal(out.warnings.length, 2);
  assert.equal(out.offsetMs, 120000);
  assert.equal(out.source, 'manual');
  assert.equal(out.meta[0].confidence, 1);
});

test('a draft survives download -> load unchanged', () => {
  const text = draftToJson({ songId: 7, slug: 's', videoId: 'AAAAAAAAAAA', cues, meta, offsetMs: 300, source: 'lrclib', sourceRef: '1', confidence: 0.8 });
  const back = parseDraft(text, 5, { songId: 7, videoId: 'AAAAAAAAAAA' });
  assert.deepEqual(back.cues, cues);
  assert.deepEqual(back.meta, meta);
  assert.equal(back.offsetMs, 300);
});

test('stamping and nudging keep working on raw cues (offset is applied on top)', () => {
  const raw = stampLine([], 0, 5);
  assert.deepEqual(applyOffset(nudgeLine(raw, 0, 0.1), 1000), [{ time: 6.1, line: 0 }]);
});

test('buildTimingRow produces a clean, bounded payload or null', () => {
  const row = buildTimingRow({ songId: 7, videoId: 'AAAAAAAAAAA', cues: [{ time: 1, line: 0, confidence: 0.2 }, { time: 2, line: 99 }], offsetMs: 5e9, source: 'lrclib', sourceRef: '9', confidence: 0.91, lineCount: 5 });
  assert.deepEqual(row, { song_id: 7, youtube_video_id: 'AAAAAAAAAAA', cues: [{ time: 1, line: 0 }], source: 'lrclib', source_ref: '9', offset_ms: 120000, confidence: 0.91, verified: true });
  assert.equal(buildTimingRow({ songId: 7, videoId: 'short', cues, lineCount: 5 }), null);
  assert.equal(buildTimingRow({ songId: 7, videoId: 'AAAAAAAAAAA', cues: [], lineCount: 5 }), null);
  assert.equal(buildTimingRow({ songId: 7, videoId: 'AAAAAAAAAAA', cues, source: 'x', verified: false, lineCount: 5 }).source, 'manual');
});

test('rowToPlayback ignores junk rows', () => {
  assert.deepEqual(rowToPlayback(null, 5), { cues: [], offsetMs: 0 });
  assert.deepEqual(rowToPlayback({ cues: 'x', offset_ms: 'y' }, 5), { cues: [], offsetMs: 0 });
  assert.equal(clampOffset(NaN), 0);
});
