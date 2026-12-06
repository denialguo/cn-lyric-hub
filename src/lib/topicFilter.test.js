import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topicArray } from './topicFilter.js';

test('topic filters keep punctuation, quotes and backslashes inside one array member', () => {
  assert.equal(topicArray('Friendship'), '{"Friendship"}');
  assert.equal(topicArray('Family, (Home)'), '{"Family, (Home)"}');
  assert.equal(topicArray('A "quote" \\ path}'), '{"A \\"quote\\" \\\\ path}"}');
  assert.equal(topicArray('音樂\n朋友'), '{"音樂\n朋友"}');
});
