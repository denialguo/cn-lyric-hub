import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, searchIndex, didYouMean, highlight, editDistance, normalize } from './search.js';

const songs = [
  { id: 1, slug: 'a', title_zh: '红豆', title_en: 'Red Bean', artist_en: 'Faye Wong', artist_zh: '王菲' },
  { id: 2, slug: 'b', title_zh: '七里香', title_en: 'Qi Li Xiang', artist_en: 'Jay Chou', artist_zh: '周杰伦' },
  { id: 3, slug: 'c', title_zh: '海嶼你', title_en: '', artist_en: 'Ma Ye', artist_zh: '马也' },
  { id: 4, slug: 'd', title_zh: '夜曲', title_en: 'Nocturne', artist_en: 'Jay Chou', artist_zh: '周杰伦' },
];
const PINYIN = { 红豆: 'hong-dou', 王菲: 'wang-fei', 七里香: 'qi-li-xiang', 周杰伦: 'zhou-jie-lun', 海嶼你: 'hai-yu-ni', 马也: 'ma-ye', 夜曲: 'ye-qu' };
const index = await buildIndex(songs, async text => PINYIN[text] || '');
const ids = q => searchIndex(index, q).songs.map(h => h.song.id);

test('normalize folds script, case, accents and punctuation', () => {
  assert.equal(normalize('Hóng-Dòu!'), 'hongdou');
  assert.equal(normalize('海嶼你'), normalize('海屿你'));
});

test('Simplified, Traditional, English and artist queries all find the song', () => {
  assert.deepEqual(ids('红豆'), [1]);
  assert.deepEqual(ids('海屿你'), [3]);
  assert.deepEqual(ids('海嶼你'), [3]);
  assert.deepEqual(ids('red bean'), [1]);
  assert.deepEqual(ids('FAYE'), [1]);
  assert.deepEqual(ids('王菲'), [1]);
});

test('pinyin, pinyin initials and artist+title queries work', () => {
  assert.deepEqual(ids('hongdou'), [1]);
  assert.deepEqual(ids('hong dou'), [1]);
  assert.deepEqual(ids('qlx'), [2]);
  assert.deepEqual(ids('jay chou ye qu'), [4]);
  assert.deepEqual(ids('周杰伦夜曲'), [4]);
  assert.deepEqual(ids('jay chou').sort(), [2, 4]);
});

test('small typos only match when nothing matches exactly; nonsense matches nothing', () => {
  const typo = searchIndex(index, 'nocturn');
  assert.deepEqual(typo.songs.map(h => h.song.id), [4]); // prefix still exact
  const fuzzy = searchIndex(index, 'nocturen');
  assert.deepEqual(fuzzy.songs.map(h => h.song.id), [4]);
  assert.equal(fuzzy.fuzzy, true);
  assert.deepEqual(ids('zzzzqqq'), []);
  assert.deepEqual(ids(''), []);
  assert.equal(editDistance('abc', 'abd', 1), 1);
  assert.equal(editDistance('ab', 'ba', 1), 1);
});

test('artists are returned for partial names and did-you-mean suggests near spellings', () => {
  assert.deepEqual(searchIndex(index, 'jay').artists.map(a => [a.name, a.count]), [['Jay Chou', 2]]);
  assert.equal(didYouMean(index, 'nocturen'), 'nocturne');
  assert.equal(didYouMean(index, 'zzzzqqq'), null);
  assert.equal(didYouMean(index, 'abc'), null);
});

test('highlight finds the match across scripts and leaves unmatched text alone', () => {
  assert.deepEqual(highlight('Red Bean', 'bean'), [{ text: 'Red ', hit: false }, { text: 'Bean', hit: true }]);
  assert.deepEqual(highlight('海嶼你', '海屿'), [{ text: '海嶼', hit: true }, { text: '你', hit: false }]);
  assert.deepEqual(highlight('Nocturne', 'xyz'), [{ text: 'Nocturne', hit: false }]);
});


test('every query term matters, including terms beyond the old six-token cap', async () => {
  const long = await buildIndex([
    { id: 1, slug: 'long', title_en: 'one two three four five six seven', artist_en: 'Artist' },
    { id: 2, slug: 'short', title_en: 'one two three four five six', artist_en: 'Artist' },
  ]);
  assert.deepEqual(searchIndex(long, 'one two three four five six seven').songs.map(hit => hit.song.id), [1]);
  assert.deepEqual(searchIndex(long, 'one two three four five six completelywrong').songs, []);
  assert.deepEqual(searchIndex(long, 'one two three four five six seven Artist').songs.map(hit => hit.song.id), [1]);
});

test('long spaced pinyin can merge across the sixth token and still include an artist name', async () => {
  const long = await buildIndex([{ id: 1, slug: 'pinyin', title_zh: '明天我要嫁给你了', artist_en: 'Artist' }], async () => 'ming-tian-wo-yao-jia-gei-ni-le');
  assert.deepEqual(searchIndex(long, 'ming tian wo yao jia gei ni le Artist').songs.map(hit => hit.song.id), [1]);
  assert.deepEqual(searchIndex(long, 'ming tian wo yao jia gei ni le wrongartist').songs, []);
  assert.equal(searchIndex(long, 'nonsense '.repeat(1000)).songs.length, 0);
});


test('topic-scoped search filters songs before fuzzy matching and scopes artist suggestions', async () => {
  const scoped = await buildIndex([
    { id: 1, slug: 'love', title_en: 'Nocturne', artist_en: 'Artist A', tags: ['Love'] },
    { id: 2, slug: 'friend', title_en: 'Nocturen', artist_en: 'Artist B', tags: ['Friendship'] },
    { id: 3, slug: 'untagged', title_en: 'Nocturne', artist_en: 'Artist A' },
  ]);
  const found = searchIndex(scoped, 'Nocturen', { topic: 'Love' });
  assert.deepEqual(found.songs.map(hit => hit.song.id), [1]);
  assert.equal(found.fuzzy, true, 'An exact match outside the topic cannot suppress a close match inside it');
  assert.deepEqual(searchIndex(scoped, 'Artist', { topic: 'Love' }).artists.map(artist => [artist.name, artist.count]), [['Artist A', 1]]);
  assert.deepEqual(searchIndex(scoped, 'Nocturne', { topic: 'Missing' }).songs, []);
});

test('web-search-shaped queries drop intent words only when the full query misses', async () => {
  const { withoutIntentWords } = await import('./search.js');
  const more = await buildIndex([...songs,
    { id: 5, slug: 'e', title_zh: '', title_en: 'Love Song', artist_en: 'Test', artist_zh: '' },
    { id: 6, slug: 'f', title_zh: '', title_en: 'Hong Kong', artist_en: 'The Weeknd, Faye Wong', artist_zh: '' },
  ], async text => PINYIN[text] || '');
  const find = q => searchIndex(more, q).songs.map(h => h.song.id);
  // Real Search Console queries for this site.
  assert.deepEqual(find('hong kong the weeknd lyrics pinyin'), [6]);
  assert.deepEqual(find('lirik lagu hongkong the weeknd'), [6]);
  assert.deepEqual(find('hong kong by the weeknd lyrics'), [6]);
  assert.equal(searchIndex(more, 'hong kong by the weeknd lyrics').fuzzy, false);
  assert.deepEqual(find('เนื้อเพลง hong kong'), [6]);
  assert.deepEqual(find('hong kong lyrics pin yin'), [6]);
  assert.deepEqual(find('红豆lyrics pinyin'), [1], 'Han glued to Latin is split');
  assert.deepEqual(find('紅豆 歌詞'), [1]);
  assert.deepEqual(find('七里香歌词拼音'), [2]);
  // A title made of an intent word still matches as typed, and ranks first.
  assert.equal(find('love song')[0], 5);
  // Nothing but intent words: keep the query rather than searching for nothing.
  assert.equal(withoutIntentWords('chinese lyrics'), 'chinese lyrics');
  assert.equal(withoutIntentWords('  '), '');
});

test('explicit result modifiers do not strip words from a real title', async () => {
  const index = await buildIndex([
    { slug: 'love', title_en: 'Love' },
    { slug: 'love-song', title_en: 'Love Song' },
    { slug: 'teacher', title_zh: '老师' },
    { slug: 'english-teacher', title_zh: '英文老师' },
  ]);
  assert.equal(searchIndex(index, 'Love Song lyrics').songs[0].song.slug, 'love-song');
  assert.equal(searchIndex(index, '英文老师 歌词').songs[0].song.slug, 'english-teacher');
});
