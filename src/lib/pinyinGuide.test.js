import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pinyinGuide, plainSyllable, PINYIN_TIPS } from './pinyinGuide.js';

const rule = id => PINYIN_TIPS.find(tip => tip.id === id).test;

test('syllables are compared toneless, with ü kept apart from u', () => {
  assert.equal(plainSyllable('Lǜ'), 'lv');
  assert.equal(plainSyllable('xīn'), 'xin');
  assert.equal(plainSyllable('nǚ'), 'nv');
  assert.equal(plainSyllable('lù'), 'lu');
});

test('each tip matches the spellings it explains and not their look-alikes', () => {
  assert.ok(rule('c')('ci') && rule('c')('cong') && !rule('c')('chi'));
  assert.ok(rule('z')('zai') && !rule('z')('zhai'));
  assert.ok(rule('buzz-i')('shi') && rule('buzz-i')('si') && !rule('buzz-i')('xi') && !rule('buzz-i')('shin'));
  assert.ok(rule('u-umlaut')('yue') && rule('u-umlaut')('qu') && rule('u-umlaut')('lv') && !rule('u-umlaut')('lu') && !rule('u-umlaut')('you'));
  assert.ok(rule('e')('de') && rule('e')('shen') && rule('e')('feng') && rule('e')('wen') && !rule('e')('ye') && !rule('e')('xue') && !rule('e')('lei'));
  assert.ok(rule('ian')('tian') && rule('ian')('yan') && !rule('ian')('yang') && !rule('ian')('tiang'));
  assert.ok(rule('ong')('xiong') && !rule('ong')('ang'));
});

test('a song gets only the tips its own pinyin needs, with its own examples', async () => {
  const guide = await pinyinGuide('你问我爱你有多深\n月亮代表我的心', 'nǐ wèn wǒ ài nǐ yǒu duō shēn\nyuè liàng dài biǎo wǒ de xīn');
  assert.deepEqual(guide.map(tip => tip.id), ['x', 'u-umlaut', 'e', 'ao']);
  assert.deepEqual(guide.find(tip => tip.id === 'e').examples, [{ char: '问', syllable: 'wèn' }, { char: '深', syllable: 'shēn' }, { char: '的', syllable: 'de' }]);
  assert.deepEqual(guide.find(tip => tip.id === 'x'), { id: 'x', tip: PINYIN_TIPS[1].tip, count: 1, examples: [{ char: '心', syllable: 'xīn' }] });
});

test('repeats count but do not repeat as examples; Latin lines add nothing', async () => {
  const guide = await pinyinGuide('心心\nHello world', 'xīn xīn\nHello world');
  const x = guide.find(tip => tip.id === 'x');
  assert.equal(x.count, 2);
  assert.deepEqual(x.examples, [{ char: '心', syllable: 'xīn' }]);
  assert.deepEqual(await pinyinGuide('', ''), []);
});

test('word-grouped stored pinyin is re-read in context instead of skipped', async () => {
  // Stored on the top landing page as words; 場 must stay chǎng (context), not cháng.
  const guide = await pinyinGuide('然後是場空 加上不死的心痛', 'ránhòu shì chǎng kōng jiā shàng bùsǐ de xīntòng');
  assert.deepEqual(guide.map(tip => tip.id), ['x', 'r', 'buzz-i', 'e', 'ong']);
  assert.deepEqual(guide.find(tip => tip.id === 'ong').examples.map(example => example.syllable), ['kōng', 'tòng']);
  let calls = 0;
  await pinyinGuide('心', 'xīn', async () => { calls++; return ''; });
  assert.equal(calls, 0, 'Aligned lines are not regenerated');
});
