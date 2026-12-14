import test from 'node:test';
import assert from 'node:assert/strict';
import { recordings, recordingFor } from './recordings.js';
import { parseLineHash } from './lineLinks.js';
import { songMeta, songStructuredData } from './pageMeta.js';
import { buildIndex, searchIndex } from './search.js';
import { generateJyutping } from '../utils/jyutping.js';

const hk = { slug: 'the-weeknd-hong-kong', id: 1866, artist_en: 'The Weeknd, Faye Wong', title_en: 'Hong Kong',
  lyrics_chinese: 'There was something in the air\n那次季候風 吹得那樣空\n…\n那次季候風 吹得那樣空' };
const monsoon = { slug: 'faye-wong-monsoon', id: 1069, artist_en: 'Faye Wong', title_zh: '季候风',
  lyrics_chinese: '明明还说分开\n那次季候风' };

test('pilot entries cite sources and have unambiguous, checked section anchors', () => {
  assert.equal(Object.keys(recordings).length, 12);
  for (const entry of Object.values(recordings)) {
    assert.ok(Object.keys(entry.sources).length);
    for (const url of Object.values(entry.sources)) assert.equal(new URL(url).protocol, 'https:');
    assert.equal(new Set(Object.values(entry.sections)).size, 2);
    for (const hash of Object.values(entry.sections)) assert.ok(parseLineHash(hash)?.check);
    for (const [phrase, value] of Object.entries(entry.checked ?? {})) {
      assert.equal([...phrase].length, value.split(' ').length);
      assert.match(value, /^[a-z]+[1-6]( [a-z]+[1-6])*$/);
    }
  }
});

test('pronunciation and year follow the version, including two languages by one artist', () => {
  const mandarin = { id: 306, slug: 'beyond-guang-hui-sui-yue', artist_en: 'Beyond', year: 1990, lyrics_chinese: '一生要走多远的路程' };
  const cantonese = { id: 428, slug: 'beyond-hai-kuo-tian-kong', artist_en: 'Beyond', lyrics_chinese: '今天我 寒夜里看雪飘过' };
  assert.equal(recordingFor(mandarin).mode, 'pinyin');
  assert.equal(recordingFor(cantonese).mode, 'jyutping');
  assert.equal(songStructuredData(mandarin, '', recordingFor(mandarin)).datePublished, '1991');
  assert.equal(recordingFor({ ...cantonese, id: 306 }), null);
  assert.equal(recordingFor({ ...cantonese, lyrics_chinese: '' }), null);
  assert.equal(recordingFor({ ...cantonese, lyrics_chinese: mandarin.lyrics_chinese }), null);
  assert.equal(recordingFor({ ...cantonese, slug: 'different-release' }), null);
  assert.equal(recordingFor(null), null);
});

test('mixed recording and language inference are distinguished in metadata', () => {
  const song = { id: 1865, slug: 'kang-xi-luo-lei-falling-tears', lyrics_chinese: '我真的特别爱你' };
  assert.equal(recordingFor(song).inferred, true);
  assert.equal(songStructuredData(song, '', recordingFor(song)).inLanguage, 'zh');
  assert.deepEqual(songStructuredData(hk, '', recordingFor(hk)).inLanguage, ['en', 'yue']);
  assert.match(songMeta(monsoon, recordingFor(monsoon)).title, /Jyutping/);
});

test('section targets follow edits, drop ambiguous repeats and link each sample to its source', () => {
  const recording = recordingFor(hk);
  assert.deepEqual(recording.sections.map(s => s.hash), ['#line-2-a83c8b-1-2', '#line-4-a83c8b-2-2']);
  assert.equal(recordingFor({ ...hk, lyrics_chinese: hk.lyrics_chinese.split('\n').slice(0, 2).join('\n') }).sections.length, 0);
  assert.deepEqual(recording.checks, [['季候風', 'gwai3 hau6 fung1']]);
  assert.deepEqual(recordingFor(monsoon).checks, [['季候风', 'gwai3 hau6 fung1']]);
  assert.equal(recording.links[0].href, '/song/faye-wong-monsoon#line-10-806baf');
  assert.equal(recordingFor(monsoon).links[0].href, '/song/the-weeknd-hong-kong#line-12-a83c8b-1-2');
});

test('adaptations point to their counterpart’s chorus in both directions', () => {
  const original = recordingFor({ slug: 'eason-chan-ming-nian-jin-ri', id: 1672, lyrics_chinese: '若这一束吊灯倾泻下来' });
  const adaptation = recordingFor({ slug: 'eason-chan-shi-nian', id: 1533, lyrics_chinese: '如果那两个字没有颤抖' });
  assert.equal(original.links[0].href, '/song/eason-chan-shi-nian#line-10-d60f3c-1-2');
  assert.equal(adaptation.links[0].href, '/song/eason-chan-ming-nian-jin-ri#line-12-1c3ee5-1-2');
  assert.equal(adaptation.links[0].relation, original.version);
});

test('source checks stay local to a phrase and keep mixed lines aligned', async () => {
  const lines = await generateJyutping('English\n这次季候风\n抵擋計劃\n然後\n然后是埸空\n彷佛', recordingFor(hk).checked);
  assert.deepEqual(lines[0], { text: 'English', syllables: [] });
  assert.deepEqual(lines[1].syllables, ['ze2', 'ci3', 'gwai3', 'hau6', 'fung1']);
  assert.equal(lines[2].text, 'dai2 dong2 gai3 waak6');
  assert.equal(lines[4].syllables[3], 'coeng4');
  assert.equal(lines[5].text, 'fong2 fat1');
  assert.equal((await generateJyutping('季候風', { '季候風': 'broken' }))[0].syllables.length, 3);
});

test('Cantonese aliases work with existing script and multilingual search modifiers', async () => {
  const index = await buildIndex([monsoon, hk]);
  for (const query of ['季候風', 'gwai hau fung jyutping', 'gwai3 hau6 fung1', 'lirik gwai hau fung']) {
    assert.equal(searchIndex(index, query).songs[0]?.song.id, monsoon.id, query);
  }
});
