import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lineHash, buildLineHash, parseLineHash, resolveLine, lineCopyText } from './lineLinks.js';

test('hashes are stable, 4 hex chars, and ignore surrounding whitespace', () => {
  assert.match(lineHash('我们'), /^[0-9a-f]{4}$/);
  assert.equal(lineHash(' 我们 '), lineHash('我们'));
  assert.notEqual(lineHash('我们'), lineHash('你们'));
});

test('build and parse round-trip; junk and out-of-shape hashes are rejected', () => {
  const hash = buildLineHash(13, '我们');
  assert.match(hash, /^#line-14-[0-9a-f]{4}$/);
  assert.deepEqual(parseLineHash(hash), { line: 14, check: lineHash('我们') });
  assert.deepEqual(parseLineHash('#line-3'), { line: 3, check: null });
  for (const bad of ['#line-0', '#line-x', '#comments', '', null, '#line-1-zz', '#line-123456']) assert.equal(parseLineHash(bad), null);
});

test('resolveLine follows the text when lines shift and falls back to the number', () => {
  const lines = ['a', 'b', 'c', 'd'];
  const link = parseLineHash(buildLineHash(2, 'c'));
  assert.equal(resolveLine(lines, link), 2);
  assert.equal(resolveLine(['new', ...lines], link), 3); // a line was inserted above
  assert.equal(resolveLine(['a', 'b', 'EDITED', 'd'], link), 2); // text changed: use the position
  assert.equal(resolveLine(['a'], link), -1);
  assert.equal(resolveLine(lines, { line: 2, check: null }), 1);
  assert.equal(resolveLine(lines, { line: 9, check: null }), -1);
  assert.equal(resolveLine(lines, null), -1);
});

test('copy text: original only, or original + pinyin + English without repeating English-sung lines', () => {
  const line = { original: '我爱你', pinyin: 'wǒ ài nǐ', english: 'I love you' };
  assert.equal(lineCopyText(line), '我爱你');
  assert.equal(lineCopyText(line, { full: true }), '我爱你\nwǒ ài nǐ\nI love you');
  assert.equal(lineCopyText({ original: 'Oh baby', english: 'Oh baby' }, { full: true }), 'Oh baby');
});
