import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readingHints, pinyinAboveLevel } from './readingHints.js';
import { charLevel } from './readingLevel.js';

test('reading hints default to visible and preserve each explicit preference', () => {
  for (const value of [undefined, null, [], 42, 'false', { pinyin: 'false', english: 0 }]) {
    assert.deepEqual(readingHints(value), { pinyin: true, english: true, pinyinAbove: 0 });
  }
  assert.deepEqual(readingHints({ pinyin: false, english: true }), { pinyin: false, english: true, pinyinAbove: 0 });
  assert.deepEqual(readingHints({ pinyin: true, english: false }), { pinyin: true, english: false, pinyinAbove: 0 });
  assert.deepEqual(readingHints({ pinyin: false, english: false }), { pinyin: false, english: false, pinyinAbove: 0 });
});

test('pinyin level limit accepts HSK 1–6 only', () => {
  for (const above of [1, 3, 6]) assert.equal(readingHints({ pinyinAbove: above }).pinyinAbove, above);
  for (const above of [0, 7, -1, 2.5, '3', null]) assert.equal(readingHints({ pinyinAbove: above }).pinyinAbove, 0);
});

test('only characters above the chosen band keep pronunciation, in either script', () => {
  const keep = pinyinAboveLevel(1, charLevel);
  assert.equal(keep('我'), false, 'HSK 1 character loses its pinyin');
  assert.equal(keep('爱'), false);
  assert.equal(keep('愛'), false, 'Traditional form of a known character too');
  assert.equal(keep('情'), true, 'HSK 2 character keeps it above HSK 1');
  assert.equal(pinyinAboveLevel(2, charLevel)('情'), false);
  assert.equal(keep('龘'), true, 'Characters outside HSK always keep it');
});
