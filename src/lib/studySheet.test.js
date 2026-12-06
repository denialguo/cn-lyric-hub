import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studySheetLines } from './studySheet.js';

test('study sheets preserve blank lines, repeated choruses, source indices, script and pronunciation', () => {
  const original = ['音樂', '', '音樂', 'Hello', '𠮷'];
  const pinyin = ['yīn yuè', '', 'yīn yuè', 'Hello', 'jí'];
  const english = ['Music', '', 'Music', 'Hello', 'Lucky'];
  const before = JSON.stringify([original, pinyin, english]);
  const rows = studySheetLines(original, pinyin, english);
  assert.deepEqual(rows.map(row => row.original), original);
  assert.deepEqual(rows.map(row => row.index), [0, 1, 2, 3, 4]);
  assert.equal(rows[2].english, 'Music');
  assert.equal(rows[3].pinyin, '');
  assert.equal(rows[3].english, '');
  assert.equal(rows[4].pinyin, 'jí');
  assert.equal(JSON.stringify([original, pinyin, english]), before);
});

test('missing parallel fields and translation-only trailing lines never shift source positions', () => {
  assert.deepEqual(studySheetLines(['我'], [], ['', 'Translation-only']), [
    { index: 0, original: '我', pinyin: '', english: '' },
    { index: 1, original: '', pinyin: '', english: 'Translation-only' },
  ]);
});
