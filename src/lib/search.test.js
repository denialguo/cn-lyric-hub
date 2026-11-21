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
