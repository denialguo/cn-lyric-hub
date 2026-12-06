import test from 'node:test';
import assert from 'node:assert/strict';
import { readingLevel, levelLabel, charLevel } from './readingLevel.js';

test('simple HSK 1 lyrics read as HSK 1, in either script', () => {
  const simple = '我爱你\n你爱我\n我们是朋友\n我们一起去学校\n他是我的好朋友';
  assert.equal(readingLevel(simple).level, 1);
  assert.equal(readingLevel('我愛你\n你愛我\n我們是朋友\n我們一起去學校\n他是我的好朋友').level, 1);
});

test('one rare character in a long simple lyric stays within the 95% band and is listed', () => {
  const result = readingLevel('我爱你'.repeat(10) + '憔');
  assert.equal(result.level, 1);
  assert.deepEqual(result.harder, ['憔']);
  assert.ok(result.coverage > 0.95 && result.coverage < 1);
});

test('dense rare characters climb to Beyond HSK, harder characters ordered by frequency', () => {
  const result = readingLevel('憔悴憔悴憔悴憔悴憔悴蹉跎蹉跎蹉跎蹉跎蹉跎');
  assert.equal(result.level, 8);
  assert.equal(levelLabel(result.level), 'Beyond HSK');
  assert.deepEqual(result.harder, ['憔', '悴', '蹉', '跎']);
});

test('non-Chinese and very short lyrics get no level; Latin and Zhuyin are ignored', () => {
  assert.equal(readingLevel('I love you baby\n'.repeat(30)), null);
  assert.equal(readingLevel('我爱你'), null);
  assert.equal(readingLevel('ㄒ一ㄌㄚ '.repeat(10) + 'oh yeah '.repeat(10) + '我爱你'.repeat(7)).level, 1);
});

test('labels and per-character levels', () => {
  assert.equal(levelLabel(3), 'HSK 3');
  assert.equal(levelLabel(7), 'HSK 7–9');
  assert.equal(charLevel('爱'), 1);
  assert.equal(charLevel('愛'), 1);
  assert.equal(charLevel('A'), null);
});

test('harder characters take their in-context reading from the stored pinyin', async () => {
  const { harderCharacterReadings } = await import('./readingLevel.js');
  const chinese = '我們去銀行\n憔悴的你';
  const pinyin = 'wǒ men qù yín háng\nqiáo cuì de nǐ';
  assert.deepEqual(harderCharacterReadings(chinese, pinyin, ['悴', '银', '憔']), [
    { char: '悴', original: '悴', pinyin: 'cuì' },
    { char: '银', original: '銀', pinyin: 'yín' },
    { char: '憔', original: '憔', pinyin: 'qiáo' },
  ]);
  // A line whose stored pinyin doesn't align yields null, for the caller's fallback.
  assert.deepEqual(harderCharacterReadings('憔悴', 'qiáocuì', ['憔']), [{ char: '憔', original: '憔', pinyin: null }]);
});

test('song-page links never point at a level the homepage cannot filter by', async () => {
  const { browseLevel, READING_LEVELS } = await import('./readingLevel.js');
  for (const level of [1, 2, 3, 4, 5, 6]) assert.ok(READING_LEVELS.includes(browseLevel(level)));
});

test('outside-list characters remain uncovered when the song exceeds the threshold', () => {
  const result = readingLevel('我'.repeat(21) + '龘龘');
  assert.equal(result.level, 8);
  assert.equal(result.coverage, 21 / 23);
  assert.deepEqual(result.harder, ['龘']);
  assert.equal(readingLevel('ㄒ一ㄌㄚ'.repeat(25)), null);
});
