import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankLrclib } from './lrclibMatch.js';

const song = { title_zh: '晴天', title_en: 'Sunny Day', artist_en: 'Jay Chou', artist_zh: '周杰伦' };
const entry = (extra = {}) => ({ id: 1, trackName: '晴天', artistName: '周杰伦', albumName: '叶惠美', duration: 269, instrumental: false, syncedLyrics: '[00:01.00]x', ...extra });

test('prefers the exact title/artist/duration match', () => {
  const ranked = rankLrclib(song, [entry({ id: 1, duration: 300 }), entry({ id: 2, duration: 269 })], { duration: 269 });
  assert.equal(ranked[0].result.id, 2);
});

test('rejects live, remix, cover and sped-up versions the song is not itself', () => {
  const bad = ['晴天 (Live)', '晴天 - Remix', '晴天 cover', '晴天 sped up', '晴天 伴奏'].map((trackName, id) => entry({ id, trackName }));
  assert.deepEqual(rankLrclib(song, bad), []);
});

test('a live song may match a live recording', () => {
  const live = { ...song, title_en: 'Sunny Day (Live)' };
  assert.equal(rankLrclib(live, [entry({ trackName: '晴天 (Live)' })]).length, 1);
});

test('rejects unsynced, instrumental, other-title and other-artist entries', () => {
  const out = rankLrclib(song, [
    entry({ id: 1, syncedLyrics: '' }), entry({ id: 2, instrumental: true }),
    entry({ id: 3, trackName: '七里香' }), entry({ id: 4, artistName: 'Someone Else', duration: 100 }),
  ], { duration: 269 });
  assert.deepEqual(out, []);
});

test('accepts an English artist spelling for an exact title on a matching recording', () => {
  assert.equal(rankLrclib(song, [entry({ artistName: 'Jay Chou' })], { duration: 269 }).length, 1);
});

test('tolerates junk input', () => {
  assert.deepEqual(rankLrclib(song, null), []);
  assert.deepEqual(rankLrclib(song, [null, {}]), []);
});
