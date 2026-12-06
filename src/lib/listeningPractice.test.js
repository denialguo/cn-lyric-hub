import { test } from 'node:test';
import assert from 'node:assert/strict';
import { practiceTime, practiceRange } from './listeningPractice.js';

test('practice times accept complete timestamps and seconds without partial or non-finite values', () => {
  for (const [input, seconds] of [['0:00', 0], ['1:02.5', 62.5], ['75:03', 4503], [' 12.25 ', 12.25], ['0', 0]]) assert.equal(practiceTime(input), seconds);
  for (const input of ['', '-1', 'Infinity', 'NaN', '1:60', '1:2', '1:02:03', '12oops', '1e3', '1.1234']) assert.equal(practiceTime(input), null, input);
});

test('ranges reject reversed, tiny or out-of-recording loops and allow a video-end boundary', () => {
  assert.deepEqual(practiceRange('1:00', '1:05', 65), { start: 60, end: 65, error: '' });
  for (const [a, b] of [['10', '9'], ['10', '10'], ['10', '10.5'], ['x', '15'], ['2', '100']]) assert.ok(practiceRange(a, b, 90).error);
  assert.equal(practiceRange('0', '1', 0).error, '', 'Duration is zero until metadata loads');
  assert.ok(practiceRange('0', '100', 90).error, 'A newly available duration can invalidate an entered range');
});

test('the player timestamp rounds over a minute boundary to a valid loop marker', async () => {
  const { formatTime } = await import('./timing.js');
  assert.equal(formatTime(59.96), '1:00.0');
  assert.equal(practiceTime(formatTime(59.96)), 60);
});
