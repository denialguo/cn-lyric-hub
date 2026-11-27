import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditCatalogue } from './catalogueAudit.js';
import { applyBackfill, formatPlanLine, parseArgs, planSong, summarizePlans } from './pinyinBackfill.js';

const LEGACY = { id: 1, slug: 'a', title_zh: '苹果', artist_en: 'A', lyrics_chinese: '我爱吃苹果\n你好', lyrics_pinyin: 'wǒ ài chī píngguǒ\nnǐ hǎo' };
const HEALTHY = { id: 2, slug: 'b', title_zh: '好', artist_en: 'A', lyrics_chinese: '你好', lyrics_pinyin: 'nǐ hǎo' };

const plan = (song, tables = {}, generate) => {
  const [record] = auditCatalogue({ songs: [song], ...tables });
  return planSong(song, record, generate);
};

// A database that records every call, so tests can prove what was (not) written.
function fakeDb({ rows = {}, updateError = null } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      return {
        select(columns) { calls.push({ op: 'select', table, columns }); return { eq: (_c, id) => ({ single: async () => ({ data: rows[id] ?? null, error: rows[id] ? null : { message: 'missing' } }) }) }; },
        update(payload) {
          calls.push({ op: 'update', table, payload });
          return { eq: (_c, id) => ({ select: async () => (updateError?.id === id ? { data: null, error: { message: updateError.message } } : { data: [{ id }], error: null }) }) };
        },
      };
    },
  };
}
const rowOf = song => ({ [song.id]: { id: song.id, lyrics_chinese: song.lyrics_chinese, lyrics_pinyin: song.lyrics_pinyin } });

test('a healthy song is skipped without generating anything', async () => {
  const result = await plan(HEALTHY, {}, () => assert.fail('must not generate for healthy pinyin'));
  assert.equal(result.status, 'HEALTHY');
});

test('legacy word-grouped pinyin is regenerated into aligned pinyin (AUTO)', async () => {
  const result = await plan(LEGACY);
  assert.equal(result.status, 'AUTO');
  assert.equal(result.before, 1);
  assert.equal(result.after, 0);
  assert.equal(result.new_pinyin.split('\n').length, 2);
  assert.match(result.new_pinyin, /píng guǒ/);
  assert.equal(formatPlanLine(result), 'AUTO   #1 苹果: 1 bad lines -> 0');
});

test('candidate generation that still fails alignment is FAILED and never AUTO', async () => {
  const result = await plan(LEGACY, {}, async () => 'wǒ ài\nnǐ hǎo');
  assert.equal(result.status, 'FAILED');
  assert.equal(result.after, 1);
  assert.match(formatPlanLine(result), /^FAILED #1 苹果: 1 lines still fail alignment, 1 bad lines -> 1$/);
});

test('a line-count mismatch or empty output is FAILED', async () => {
  assert.equal((await plan(LEGACY, {}, async () => 'wǒ ài chī píng guǒ')).status, 'FAILED');
  assert.equal((await plan(LEGACY, {}, async () => '  ')).status, 'FAILED');
  const thrown = await plan(LEGACY, {}, async () => { throw new Error('boom'); });
  assert.equal(thrown.status, 'FAILED');
  assert.match(thrown.reasons[0], /boom/);
});

test('attached contributions force REVIEW', async () => {
  for (const tables of [{ lineTranslations: [{ song_id: 1 }] }, { lineComments: [{ song_id: 1 }] }, { songComments: [{ song_id: 1 }] }]) {
    const result = await plan(LEGACY, tables);
    assert.equal(result.status, 'REVIEW');
    assert.deepEqual(result.reasons, ['has contributions']);
  }
});

test('user-submitted or user-edited songs force REVIEW; updated_at alone does not', async () => {
  assert.deepEqual((await plan({ ...LEGACY, source: 'user' })).reasons, ['user-submitted']);
  const edited = await plan({ ...LEGACY, last_edited_by: 'someone' });
  assert.equal(edited.status, 'REVIEW');
  assert.match(formatPlanLine(edited), /^REVIEW #1 苹果: user-edited, 1 bad lines -> 0$/);
  assert.equal((await plan({ ...LEGACY, source: 'import', updated_at: '2026-11-01T00:00:00Z' })).status, 'AUTO');
});

test('dry run never touches the database', async () => {
  const auto = await plan(LEGACY);
  const db = { from() { throw new Error('dry run touched the database'); } };
  const result = await applyBackfill({ db, plans: [auto], write: false });
  assert.deepEqual(result, { written: [], skipped: [], error: null });
});

test('--write updates only AUTO candidates, and only the lyrics_pinyin column', async () => {
  const auto = await plan(LEGACY);
  const review = await plan({ ...LEGACY, id: 3, last_edited_by: 'x' });
  const failed = await plan({ ...LEGACY, id: 4 }, {}, async () => 'x');
  const healthy = await plan(HEALTHY);
  const db = fakeDb({ rows: rowOf(LEGACY) });
  const result = await applyBackfill({ db, plans: [auto, review, failed, healthy], write: true });
  assert.deepEqual(result.written, [1]);
  const updates = db.calls.filter(call => call.op === 'update');
  assert.equal(updates.length, 1);
  assert.deepEqual(Object.keys(updates[0].payload), ['lyrics_pinyin']);
  assert.equal(updates[0].payload.lyrics_pinyin, auto.new_pinyin);
  assert.ok(db.calls.every(call => call.table === 'songs'));
});

test('a song edited since the scan is skipped, and a database error stops the run loudly', async () => {
  const a = await plan(LEGACY);
  const b = await plan({ ...LEGACY, id: 5 });
  const c = await plan({ ...LEGACY, id: 6 });
  const changed = fakeDb({ rows: { 1: { ...rowOf(LEGACY)[1], lyrics_pinyin: 'someone else fixed it' } } });
  const skipped = await applyBackfill({ db: changed, plans: [a], write: true });
  assert.deepEqual(skipped, { written: [], skipped: [{ id: 1, reason: 'changed since the scan' }], error: null });
  assert.equal(changed.calls.filter(call => call.op === 'update').length, 0);

  const db = fakeDb({ rows: { ...rowOf(LEGACY), ...rowOf({ ...LEGACY, id: 5 }), ...rowOf({ ...LEGACY, id: 6 }) }, updateError: { id: 5, message: 'permission denied' } });
  const result = await applyBackfill({ db, plans: [a, b, c], write: true });
  assert.deepEqual(result.written, [1]);
  assert.deepEqual(result.error, { id: 5, message: 'permission denied' });
  assert.equal(db.calls.filter(call => call.op === 'update').length, 2); // song 6 was never attempted
});

test('summary totals and argument parsing', async () => {
  const plans = [await plan(HEALTHY), await plan(LEGACY), await plan({ ...LEGACY, id: 7, source: 'user' }), await plan({ ...LEGACY, id: 8 }, {}, async () => 'x')];
  assert.deepEqual(summarizePlans(plans), {
    songs_scanned: 4, healthy: 1, bad_pinyin: 3, auto: 1, review: 1, failed: 1,
    regeneration_fixes: 2, regeneration_still_fails: 1, affected_lines_before: 3, affected_lines_after: 1,
  });
  assert.deepEqual(parseArgs([]), { write: false, songs: null });
  assert.deepEqual(parseArgs(['--write', '--song', '1,2', '--song=3']), { write: true, songs: new Set([1, 2, 3]) });
  assert.throws(() => parseArgs(['--song', 'abc']), /numeric/);
  assert.throws(() => parseArgs(['--song']), /numeric/);
  assert.throws(() => parseArgs(['--writ']), /Unknown argument/);
});
