import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lyricSnapshot, readEditDraft, sameLyrics, storeEditDraft } from './songEditDraft.js';

const base = lyricSnapshot({ lyrics_chinese: '繁體\n\n歌词', lyrics_pinyin: 'fan ti\n\nge ci', lyrics_english: 'Traditional\n\nLyrics', slug: 'unchanged' });
const draft = { version: 1, base, lyrics: { ...base, lyrics_english: 'My translation\n\nLyrics' } };

test('drafts preserve exact line positions, ignore metadata, and reject invalid lyric data', () => {
  assert.deepEqual(readEditDraft(JSON.stringify({ ...draft, slug: 'ignored' })), { base, lyrics: draft.lyrics });
  assert.equal('slug' in base, false);
  assert.equal(readEditDraft('{broken'), null);
  assert.equal(readEditDraft(JSON.stringify({ ...draft, lyrics: { lyrics_english: 'partial' } })), null);
  assert.equal(sameLyrics(base, { ...base, updated_at: 'new' }), true);
  assert.equal(sameLyrics(base, { ...base, lyrics_pinyin: 'changed' }), false);
  assert.equal(sameLyrics(base, { ...base, lyrics_chinese: base.lyrics_chinese.replace('\n\n', '\n') }), false);
});

test('failed writes and stale tabs keep the value that is already stored', t => {
  const map = new Map();
  globalThis.localStorage = { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
  t.after(() => { delete globalThis.localStorage; });
  const saved = storeEditDraft('song', null, draft);
  assert.equal(saved.ok, true);
  assert.deepEqual(storeEditDraft('song', null, null), { ok: false, conflict: true });
  assert.deepEqual(storeEditDraft('song', null, draft), { ok: false, conflict: true });
  globalThis.localStorage.setItem = () => { throw new Error('Quota'); };
  assert.deepEqual(storeEditDraft('song', saved.raw, draft), { ok: false });
  assert.equal(map.get('song'), saved.raw);
  assert.deepEqual(storeEditDraft('song', saved.raw, null), { ok: true, raw: null });
  assert.equal(map.has('song'), false);
});
