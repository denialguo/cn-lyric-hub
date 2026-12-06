import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectionPhrase, typedPhrase } from './selectionPhrase.js';

test('keeps Han characters only, ignoring ruby pinyin and punctuation', () => {
  assert.equal(selectionPhrase('我wǒ们men'), '我们');
  assert.equal(selectionPhrase(' 我们，'), '我们');
});

test('rejects empty, non-Chinese and over-long selections', () => {
  assert.equal(selectionPhrase(''), '');
  assert.equal(selectionPhrase('hello'), '');
  assert.equal(selectionPhrase('我'.repeat(9)), '');
  assert.equal(selectionPhrase(null), '');
});


test('typed phrase lookup keeps script and supplementary Han, rejecting partial or overlong input', () => {
  for (const value of ['音乐', '音樂', '𠮷', '𠮷'.repeat(8)]) assert.equal(typedPhrase(value), value);
  assert.equal(typedPhrase(' 音乐 '), '音乐');
  for (const value of ['', null, 'hello', '我 love 你', '音乐！', '我'.repeat(9), '𠮷'.repeat(9)]) assert.equal(typedPhrase(value), '');
  assert.equal(selectionPhrase('𠮷'.repeat(8)), '𠮷'.repeat(8));
});
