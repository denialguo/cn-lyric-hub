import { test } from 'node:test';
import assert from 'node:assert/strict';
import { songMeta, metaWidth } from './pageMeta.js';
test('metadata preserves long Unicode identities and never invents translations', () => {
  const song = { title_zh: '𠮷的歌曲'.repeat(25), artist_en: 'Artist One, Artist Two', lyrics_chinese: 'Hello', lyrics_english: 'Hello' };
  const meta = songMeta(song);
  assert.ok(meta.title.includes(song.title_zh));
  assert.ok(meta.title.includes(song.artist_en));
  assert.doesNotMatch(meta.description, /translation/);
  assert.doesNotMatch(meta.title, /\uFFFD/);
  assert.equal(metaWidth('歌曲'), 4);
});
test('Hong Kong metadata fits guidelines and retains both artists and translation availability', () => {
  const meta = songMeta({ title_en: 'Hong Kong', artist_en: 'The Weeknd, Faye Wong', lyrics_chinese: '你好', lyrics_english: 'Hello' });
  assert.ok(meta.title.length <= 60);
  assert.ok(meta.description.length >= 120 && meta.description.length <= 160);
  assert.match(meta.description, /English translation/);
  assert.match(meta.title, /The Weeknd, Faye Wong/);
});
