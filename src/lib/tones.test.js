import test from 'node:test';
import assert from 'node:assert/strict';
import { toneOf, baseSyllable, withTone, toneItems, pickRound } from './tones.js';

test('tone and base syllable from marked pinyin, keeping ü', () => {
  assert.deepEqual(['mā', 'má', 'mǎ', 'mà', 'ma', 'lǜ', 'Ài'].map(toneOf), [1, 2, 3, 4, 0, 4, 4]);
  assert.equal(baseSyllable('lǜ'), 'lü');
  assert.equal(baseSyllable('Ài'), 'ai');
  assert.deepEqual([1, 2, 3, 4].map(t => withTone('lü', t)), ['lǖ', 'lǘ', 'lǚ', 'lǜ']);
  assert.deepEqual([1, 2, 3, 4].map(t => withTone('hao', t)), ['hāo', 'háo', 'hǎo', 'hào']);
});

const READINGS = { 我: ['wǒ'], 爱: ['ài'], 你: ['nǐ'], 长: ['cháng', 'zhǎng'], 大: ['dà', 'dài', 'tài'], 一: ['yī'], 花: ['huā'], 的: ['de', 'dì'], 来: ['lái'], 们: ['men'] };
const readingsOf = char => READINGS[char] || [];

test('items: distinct, toned, single-reading characters matching the stored reading', () => {
  const items = toneItems('我爱你 一朵花\n长大的我们\n我来', 'wǒ ài nǐ yì duǒ huā\nzhǎng dà de wǒ men\nwǒ lái', readingsOf);
  assert.deepEqual(items.map(item => item.char), ['我', '爱', '你', '花', '来'],
    '一 (sandhi), 朵 (unknown readings), 长/大/的 (several readings), 们 (neutral) are left out; 我 once');
  assert.deepEqual(items[1], { char: '爱', syllable: 'ài', tone: 4, base: 'ai' });
  assert.deepEqual(toneItems('我爱你', 'wǒàinǐ', readingsOf), [], 'Unaligned lines are skipped');
});

test('a round spreads tones evenly and never repeats an item', () => {
  const items = [1, 2, 3, 4].flatMap(tone => Array.from({ length: 5 }, (_, i) => ({ char: `${tone}-${i}`, tone })));
  const round = pickRound(items, 8, () => 0.3);
  assert.equal(round.length, 8);
  assert.equal(new Set(round.map(item => item.char)).size, 8);
  for (const tone of [1, 2, 3, 4]) assert.equal(round.filter(item => item.tone === tone).length, 2);
  assert.equal(pickRound(items.slice(0, 3), 10).length, 3, 'Small songs give a short round');
});
