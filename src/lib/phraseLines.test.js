import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phraseMatches, withExamples } from './phraseLines.js';

const song = {
  lyrics_chinese: '我们在一起\n你好\n我们在一起\n留下我們的夢',
  lyrics_pinyin: 'wǒ men zài yī qǐ\nnǐ hǎo\nwǒ men zài yī qǐ\nliú xià wǒ men de mèng',
  lyrics_english: 'We are together\nHello\nWe are together\nKeep our dream',
};

test('finds lines, highlights the phrase, dedupes repeats, and caps per song', () => {
  const found = phraseMatches(song, '我们');
  assert.equal(found.length, 2);
  assert.deepEqual(found[0].parts, ['', '我们', '在一起']);
  assert.match(found[0].hash, /^#line-1-[0-9a-f]{6}-1-2$/);
  assert.equal(found[0].pinyin, 'wǒ men zài yī qǐ');
  assert.equal(found[0].english, 'We are together');
  // Traditional text matches a Simplified phrase and keeps its own characters.
  assert.deepEqual(found[1].parts, ['留下', '我們', '的夢']);
  assert.equal(found[1].index, 3);
  assert.equal(phraseMatches(song, '我们', { maxPerSong: 1 }).length, 1);
});

test('empty phrases, misses and mismatched pinyin columns are handled', () => {
  assert.deepEqual(phraseMatches(song, ''), []);
  assert.deepEqual(phraseMatches(song, '不存在'), []);
  assert.equal(phraseMatches({ ...song, lyrics_pinyin: 'one line' }, '我们')[0].pinyin, '');
  assert.equal(withExamples([song, { lyrics_chinese: '没有' }], '我们').length, 1);
});
