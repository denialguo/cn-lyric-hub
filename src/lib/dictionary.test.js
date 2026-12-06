import test from 'node:test';
import assert from 'node:assert/strict';
import { numberedToMarks, buildShards, glossLine, shardOf } from './dictionary.js';

test('numbered pinyin to tone marks: placement rules, ü, neutral tone, erhua, capitals', () => {
  assert.equal(numberedToMarks('nu:3 er2 zhang3 da4'), 'nǚ ér zhǎng dà');
  assert.equal(numberedToMarks('lu:e4 xue2 gou3 hui4 liu2 shui3'), 'lüè xué gǒu huì liú shuǐ');
  assert.equal(numberedToMarks('de5 ma5 r5'), 'de ma r');
  assert.equal(numberedToMarks('Bei3 jing1 A1'), 'Běi jīng Ā');
  assert.equal(numberedToMarks('xx5 ,'), 'xx ,');
});

const TSV = [
  '我们\t我們\two men\twe/us',
  '长\t長\tcháng\tlong',
  '长\t長\tzhǎng\tto grow',
  '长大\t長大\tzhǎng dà\tto grow up',
  '大\t大\tdà\tbig',
  '都\t都\tdōu\tall',
  '都\t都\tdū\tcapital city',
].join('\n') + '\n';
const shards = buildShards(TSV);
const load = async id => shards[id];

test('shards group a word under its first character', () => {
  assert.deepEqual(shards[shardOf('长')]['长'].map(entry => entry[1]), ['cháng', 'zhǎng']);
  assert.equal(shards[shardOf('我')]['我们'][0][0], '我們');
  assert.equal(shards[shardOf('大')]['大'][0][0], '', 'Identical traditional form is not repeated');
});

test('longest match, traditional input, punctuation skipped, song reading first, unknown chars kept', async () => {
  const words = await glossLine('我們都長大，嗯', ['wǒ', 'men', 'dōu', 'zhǎng', 'dà', 'ǹg'], load);
  assert.deepEqual(words.map(w => [w.original, w.word]), [['我們', '我们'], ['都', '都'], ['長大', '长大'], ['嗯', '嗯']]);
  assert.equal(words[1].entries[0].pinyin, 'dōu');
  assert.equal(words[1].entries[0].matchesSong, true);
  assert.equal(words[1].entries[1].matchesSong, false);
  assert.deepEqual(words[3].entries, [], 'A character outside the pruned dictionary still appears, without entries');
});

test('without stored pinyin, all readings are kept in dictionary order', async () => {
  const [word] = await glossLine('长', null, load);
  assert.deepEqual(word.entries.map(e => [e.pinyin, e.matchesSong]), [['cháng', false], ['zhǎng', false]]);
  assert.equal(word.songReading, null);
});
