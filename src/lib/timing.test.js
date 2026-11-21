import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCues, activeLine, stampLine, nudgeLine, nextUnstamped, parseCues } from './timing.js';

const cues = [{ time: 12.4, line: 0 }, { time: 16.8, line: 1 }, { time: 22.1, line: 2 }];

test('activeLine finds the current cue at, between and outside the cue times', () => {
  assert.equal(activeLine(cues, 0), -1);
  assert.equal(activeLine(cues, 12.4), 0);
  assert.equal(activeLine(cues, 16.79), 0);
  assert.equal(activeLine(cues, 16.8), 1);
  assert.equal(activeLine(cues, 999), 2);
  assert.equal(activeLine([], 5), -1);
});

test('sanitizeCues drops junk, dedupes by line (last wins), clamps rounding and sorts by time', () => {
  const out = sanitizeCues([
    { time: 5, line: 1 }, { time: 1, line: 0 }, { time: NaN, line: 2 }, { time: -1, line: 3 },
    { time: 2.12345, line: 1 }, { time: 3, line: 9 }, { time: 4, line: 1.5 }, null,
  ], 4);
  assert.deepEqual(out, [{ time: 1, line: 0 }, { time: 2.123, line: 1 }]);
  assert.deepEqual(sanitizeCues('x'), []);
});

test('stamping replaces an existing line, may reorder, and nudging never goes below zero', () => {
  assert.deepEqual(stampLine(cues, 2, 1).map(c => c.line), [2, 0, 1]);
  assert.equal(nudgeLine(cues, 0, -50)[0].time, 0);
  assert.equal(nudgeLine(cues, 0, 0.1).find(c => c.line === 0).time, 12.5);
  assert.deepEqual(nudgeLine(cues, 7, 1), cues);
});

test('nextUnstamped skips blank lines and stamped lines', () => {
  const lyrics = ['a', '', 'b', 'c'];
  assert.equal(nextUnstamped([{ time: 1, line: 0 }], lyrics), 2);
  assert.equal(nextUnstamped([{ time: 1, line: 0 }, { time: 2, line: 2 }], lyrics, 0), 3);
  assert.equal(nextUnstamped([{ time: 1, line: 0 }, { time: 2, line: 2 }, { time: 3, line: 3 }], lyrics), -1);
});

test('parseCues tolerates bad JSON', () => {
  assert.deepEqual(parseCues('nope', 3), []);
  assert.deepEqual(parseCues(JSON.stringify(cues), 2), [{ time: 12.4, line: 0 }, { time: 16.8, line: 1 }]);
});
