import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remainingPhrases, excludePhrase, undoExclusion, sanitizeExcluded } from './phraseExclusions.js';

const data = [['我们', 9], ['喜欢', 7], ['时间', 5], ['世界', 3]];

test('excluding promotes the next phrase and undo restores only the latest exclusion', () => {
  let excluded = excludePhrase(excludePhrase([], '我们'), '时间');
  assert.deepEqual(remainingPhrases(data, excluded).map(([p]) => p), ['喜欢', '世界']);
  excluded = undoExclusion(excluded);
  assert.deepEqual(remainingPhrases(data, excluded).map(([p]) => p), ['喜欢', '时间', '世界']);
  assert.deepEqual(undoExclusion([]), []);
});

test('excluding twice is a no-op and bad stored data is cleaned', () => {
  assert.deepEqual(excludePhrase(['a'], 'a'), ['a']);
  assert.deepEqual(sanitizeExcluded(['a', 'a', 3, '', null, 'b']), ['a', 'b']);
  assert.deepEqual(sanitizeExcluded({}), []);
});
