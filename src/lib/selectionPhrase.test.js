import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectionPhrase } from './selectionPhrase.js';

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
