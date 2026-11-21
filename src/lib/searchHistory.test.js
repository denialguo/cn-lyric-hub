import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRecent, addMissing, formatMissing } from './searchHistory.js';

test('recent searches: newest first, deduped ignoring case/script, capped, short queries ignored', () => {
  let list = [];
  for (const q of ['Faye', '周杰伦', 'faye', 'a', 'x1', 'x2', 'x3', 'x4', 'x5']) list = addRecent(list, q, 4);
  assert.deepEqual(list, ['x5', 'x4', 'x3', 'x2']);
  assert.deepEqual(addRecent(['Faye'], 'FAYE'), ['FAYE']);
});

test('missing searches count repeats by normalised query and format as tab-separated text', () => {
  let list = [];
  list = addMissing(list, 'Some Song', 1);
  list = addMissing(list, 'other', 2);
  list = addMissing(list, 'some  song!', 3);
  assert.deepEqual(list.map(i => [i.q, i.count]), [['Some Song', 2], ['other', 1]]);
  assert.equal(formatMissing(list), 'Some Song\t2\nother\t1');
  assert.deepEqual(addMissing([], ' '), []);
});
