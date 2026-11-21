import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineHash, buildLineHash, parseLineHash, resolveLine, lineCopyText } from './lineLinks.js';

const link = (lines, index) => parseLineHash(buildLineHash(lines, index));
const at = (lines, parsed) => resolveLine(lines, parsed);

test('hashes are stable, 6 hex chars, and ignore surrounding whitespace', () => {
  assert.match(lineHash('我们'), /^[0-9a-f]{6}$/);
  assert.equal(lineHash(' 我们 '), lineHash('我们'));
  assert.notEqual(lineHash('我们'), lineHash('你们'));
});

test('unique lines get a plain anchor; repeated lines carry ordinal and total', () => {
  const lines = ['verse', 'chorus', 'verse2', 'chorus', 'chorus', 'end'];
  assert.match(buildLineHash(lines, 0), /^#line-1-[0-9a-f]{6}$/);
  assert.match(buildLineHash(lines, 1), /^#line-2-[0-9a-f]{6}-1-3$/);
  assert.match(buildLineHash(lines, 4), /^#line-5-[0-9a-f]{6}-3-3$/);
  assert.deepEqual(link(lines, 3), { line: 4, check: lineHash('chorus'), ordinal: 2, total: 3 });
});

test('malformed and old-style hashes are rejected, plain numbers still work', () => {
  for (const bad of ['#line-0', '#line-x', '#comments', '', null, '#line-1-zz', '#line-123456', '#line-3-ab12', '#line-3-abcdef-4-3', '#line-3-abcdef-1', '#line-3-abcdef-0-2'])
    assert.equal(parseLineHash(bad), null, String(bad));
  assert.deepEqual(parseLineHash('#line-3'), { line: 3, check: null, ordinal: null, total: null });
  assert.equal(resolveLine(['a'], null), null);
});

test('out-of-range numbers resolve to nothing', () => {
  assert.equal(resolveLine(['a', 'b'], parseLineHash('#line-9')), null);
  assert.equal(resolveLine(['a', 'b'], { line: 9, check: lineHash('zzz'), ordinal: null, total: null }), null);
  assert.deepEqual(resolveLine(['a', 'b'], parseLineHash('#line-2')), { index: 1, exact: true });
});

test('a unique line is found after lines are inserted above it', () => {
  const lines = ['a', 'b', 'c', 'd'];
  assert.deepEqual(at(['new', ...lines], link(lines, 2)), { index: 3, exact: true });
});

test('each copy of a repeated chorus resolves to itself, never to another copy', () => {
  const lines = ['v1', 'chorus', 'v2', 'chorus', 'v3', 'chorus'];
  for (const index of [1, 3, 5]) assert.deepEqual(at(lines, link(lines, index)), { index, exact: true });
});

test('inserting a line above a repeated line keeps the right copy (same copy count)', () => {
  const lines = ['v1', 'chorus', 'v2', 'chorus', 'chorus'];
  const third = link(lines, 4);
  assert.deepEqual(at(['intro', ...lines], third), { index: 5, exact: true });
  const second = link(lines, 3);
  assert.deepEqual(at(['intro', ...lines], second), { index: 4, exact: true });
});

test('two identical adjacent lines are told apart', () => {
  const lines = ['x', 'A', 'A', 'y'];
  const second = link(lines, 2);
  assert.deepEqual(at(lines, second), { index: 2, exact: true });
  assert.deepEqual(at(['new', ...lines], second), { index: 3, exact: true });
  assert.deepEqual(at(lines, link(lines, 1)), { index: 1, exact: true });
});

test('if a repeat is added or removed, only a copy still at its stated position/ordinal is trusted', () => {
  const lines = ['a', 'chorus', 'b', 'chorus', 'c'];
  const second = link(lines, 3); // 2nd of 2
  // a third copy appears after it: position 4 still holds copy #2 -> still right
  assert.deepEqual(at([...lines, 'chorus'], second), { index: 3, exact: true });
  // a third copy appears BEFORE it: position 4 now holds copy #3 -> contradictory, refuse
  assert.equal(at(['chorus', ...lines], second), null);
  // a copy is removed (only one left): the link was for copy #2, which no longer exists
  assert.equal(at(['a', 'chorus', 'b', 'c'], second), null);
  // a line that was unique gains a twin elsewhere: position still holds copy #1 -> trusted; shifted -> refused
  const only = link(['a', 'solo', 'b'], 1);
  assert.deepEqual(at(['a', 'solo', 'b', 'solo'], only), { index: 1, exact: true });
  assert.equal(at(['new', 'a', 'solo', 'b', 'solo'], only), null);
});

test('an edited linked line falls back to its position, flagged inexact (never highlighted)', () => {
  const lines = ['a', 'b', 'c'];
  assert.deepEqual(at(['a', 'b', 'EDITED'], link(lines, 2)), { index: 2, exact: false });
  assert.equal(at(['a'], link(lines, 2)), null);
});

test('a hash collision between different lines cannot pick a wrong line unless the counts agree', () => {
  // Brute-force two different strings with the same 24-bit hash.
  const seen = new Map();
  let pair;
  for (let i = 0; !pair; i++) {
    const text = `line ${i}`;
    const hash = lineHash(text);
    if (seen.has(hash)) pair = [seen.get(hash), text]; else seen.set(hash, text);
  }
  const [first, second] = pair;
  const lines = ['intro', first, 'mid', 'outro'];
  const linked = link(lines, 1);
  assert.equal(linked.total, null);
  // The colliding line appears as a second candidate: counts changed (1 -> 2), so only the stated position is trusted.
  assert.deepEqual(at(['intro', first, 'mid', second], linked), { index: 1, exact: true });
  assert.equal(at(['new', 'intro', first, 'mid', second], linked), null);
});

test('copy text: original only, or original + pinyin + English without repeating English-sung lines', () => {
  const line = { original: '我爱你', pinyin: 'wǒ ài nǐ', english: 'I love you' };
  assert.equal(lineCopyText(line), '我爱你');
  assert.equal(lineCopyText(line, { full: true }), '我爱你\nwǒ ài nǐ\nI love you');
  assert.equal(lineCopyText({ original: 'Oh baby', english: 'Oh baby' }, { full: true }), 'Oh baby');
});
