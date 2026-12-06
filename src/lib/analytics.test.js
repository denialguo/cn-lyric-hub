import test from 'node:test';
import assert from 'node:assert/strict';
import { trackFeature } from './analytics.js';

test('feature events are allowlisted, deduped and carry no free text', () => {
  const calls = [];
  const send = (name, props) => calls.push([name, props]);
  assert.equal(trackFeature('pronunciation', { mode: 'jyutping' }, send), true);
  assert.equal(trackFeature('pronunciation', { mode: 'jyutping' }, send), false, 'once per page load');
  assert.equal(trackFeature('pinyin_level', { level: 3, query: 'red roses', line: '月亮代表我的心' }, send), true);
  assert.equal(trackFeature('anything_else', {}, send), false);
  assert.equal(trackFeature('print', {}, () => { throw new Error('blocked'); }), true, 'a blocked beacon is harmless');
  assert.deepEqual(calls, [['pronunciation', { mode: 'jyutping' }], ['pinyin_level', { level: 3 }]]);
});
