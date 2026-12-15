import test from 'node:test';
import assert from 'node:assert/strict';
import { publicPageEvent, trackFeature } from './analytics.js';

test('feature events are allowlisted, deduped and carry no free text', () => {
  const calls = [];
  const send = (name, props) => calls.push([name, props]);
  assert.equal(trackFeature('pronunciation', { mode: 'jyutping' }, send), true);
  assert.equal(trackFeature('pronunciation', { mode: 'jyutping' }, send), false, 'once per page load');
  assert.equal(trackFeature('pinyin_level', { level: 3, query: 'roses', line: '月亮代表我的心', id: 45 }, send), true);
  assert.equal(trackFeature('tone_practice_done', { correct: 7, of: 10 }, send), true);
  assert.equal(trackFeature('anything_else', {}, send), false);
  assert.equal(trackFeature('print', {}, () => { throw new Error('blocked'); }), true, 'a blocked beacon is harmless');
  assert.deepEqual(calls, [['pronunciation', { mode: 'jyutping' }], ['pinyin_level', { level: 3 }], ['tone_practice_done', {}]]);
});

test('analytics and speed callbacks strip query text and hash data and skip private pages', () => {
  for (const type of ['pageview', 'event', 'vital']) {
    const event = { type, url: 'https://cnlyrics.app/song/abc?q=lyrics#private' };
    assert.deepEqual(publicPageEvent(event), { type, url: 'https://cnlyrics.app/song/abc' });
    for (const path of ['login?code=test', 'admin/review/10', 'profile', 'user/example', 'edit/42', 'add']) {
      assert.equal(publicPageEvent({ type, url: 'https://cnlyrics.app/' + path }), null);
    }
  }
  assert.equal(publicPageEvent({ url: 'invalid' }), null);
});
