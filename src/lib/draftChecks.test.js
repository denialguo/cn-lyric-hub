import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftChecklist } from './draftChecks.js';

const get = (list, key) => list.find(item => item.key === key);

test('checklist reports what is filled and flags non-parallel columns', () => {
  const list = draftChecklist({ title_zh: 'T', lyrics_chinese: 'a\nb\n', lyrics_pinyin: 'a\nb\nc', lyrics_english: 'x\ny', youtube_url: 'nope' }, [{}]);
  assert.equal(get(list, 'title').done, true);
  assert.equal(get(list, 'bio').done, false);
  assert.match(get(list, 'pinyin').problem, /3 lines, lyrics have 2/);
  assert.equal(get(list, 'english').problem, '');
  assert.match(get(list, 'youtube').problem, /YouTube/);
});

test('empty columns are missing, not mismatched', () => {
  const list = draftChecklist({ lyrics_chinese: 'a\nb' }, []);
  assert.equal(get(list, 'pinyin').problem, '');
  assert.equal(get(list, 'artist').done, false);
});
