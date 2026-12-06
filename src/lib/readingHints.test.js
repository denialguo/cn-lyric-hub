import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readingHints } from './readingHints.js';

test('reading hints default to visible and preserve each explicit preference', () => {
  for (const value of [undefined, null, [], 42, 'false', { pinyin: 'false', english: 0 }]) {
    assert.deepEqual(readingHints(value), { pinyin: true, english: true });
  }
  assert.deepEqual(readingHints({ pinyin: false, english: true }), { pinyin: false, english: true });
  assert.deepEqual(readingHints({ pinyin: true, english: false }), { pinyin: true, english: false });
  assert.deepEqual(readingHints({ pinyin: false, english: false }), { pinyin: false, english: false });
});
