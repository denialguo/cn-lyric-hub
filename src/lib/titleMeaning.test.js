import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildShards } from './dictionary.js';
import { buildIndex, withoutIntentWords } from './search.js';
import { englishStems, titleMeaning, searchByMeaning } from './titleMeaning.js';

const shards = buildShards(readFileSync(new URL('../../data/cedict-lyrics.tsv', import.meta.url), 'utf8'));
const load = async id => shards[id];
const songs = [
  { id: 1, slug: 'a', title_zh: '红玫瑰', artist_en: 'Eason Chan' },
  { id: 2, slug: 'b', title_zh: '葡萄成熟時', artist_en: 'Eason Chan' },
  { id: 3, slug: 'c', title_zh: '月亮代表我的心', artist_en: 'Teresa Teng' },
  { id: 4, slug: 'd', title_zh: '早班火车', artist_en: 'Beyond' },
  { id: 5, slug: 'e', title_zh: '因为爱情', artist_en: 'Eason Chan', tags: ['Nostalgia'] },
  { id: 6, slug: 'f', title_zh: '玫瑰', artist_en: 'Other Singer' },
  { id: 7, slug: 'g', title_zh: 'Hong Kong', artist_en: 'The Weeknd' },
];
const index = await buildIndex(songs);
const meanings = {};
for (const song of songs) { const meaning = await titleMeaning(song.title_zh, load); if (meaning) meanings[song.id] = meaning; }
const find = (query, options) => searchByMeaning(index, meanings, query, options).map(song => song.id);

test('english stems fold plurals and drop function words', () => {
  assert.deepEqual(englishStems('The Moon Represents My Heart'), ['moon', 'represent', 'heart']);
  assert.deepEqual(englishStems('red roses, cherries'), ['red', 'rose', 'cherry']);
  assert.deepEqual(englishStems('emptiness glass'), ['emptiness', 'glass'], 'double s and short words are not plurals');
});

test('titles are glossed from the dictionary, in either script, and Latin titles are skipped', () => {
  assert.match(meanings[1], /\bred\b/);
  assert.match(meanings[1], /\brose\b/);
  assert.match(meanings[2], /\bgrape\b/, 'Traditional 葡萄成熟時 is folded to Simplified first');
  assert.equal(meanings[7], undefined);
});

test('english title searches find the Chinese title, with or without the artist', () => {
  assert.deepEqual(find('eason chan red roses lyrics'), [1]);
  assert.deepEqual(find('red roses'), [1, 6].filter(id => id === 1), 'every word must be covered: 玫瑰 alone is not red');
  assert.deepEqual(find('roses'), [6, 1], 'tighter title first');
  assert.deepEqual(find('when grapes are ripe'), [2]);
  assert.deepEqual(find('teresa teng the moon represents my heart pinyin'), [3]);
  assert.deepEqual(find('beyond morning train'), [4]);
  assert.deepEqual(find('eason chan because of love lyrics'), [5]);
  assert.deepEqual(find('because of love', { topic: 'Nostalgia' }), [5]);
  assert.deepEqual(find('red roses', { topic: 'Nostalgia' }), []);
});

test('queries that name no title words match nothing', () => {
  for (const query of ['lyrics', 'full lyrics and translation', 'in chinese', 'eason chan', 'chinese song lyrics', '红玫瑰', 'roses 红']) assert.deepEqual(find(query), [], query);
  assert.equal(withoutIntentWords('hong kong testo'), 'hong kong', 'Italian "lyrics" from Search Console');
  assert.equal(withoutIntentWords('lyrics of hong kong'), 'hong kong');
});
