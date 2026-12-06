import test from 'node:test';
import assert from 'node:assert/strict';
import { pickVoice } from './speech.js';

const v = (name, lang, localService = true) => ({ name, lang, localService });

test('Mandarin prefers mainland, then Taiwan, and never a Cantonese voice', () => {
  assert.equal(pickVoice([v('HK', 'zh-HK'), v('TW', 'zh-TW'), v('CN', 'zh-CN')], 'mandarin').name, 'CN');
  assert.equal(pickVoice([v('HK', 'zh-HK'), v('TW', 'zh-TW')], 'mandarin').name, 'TW');
  assert.equal(pickVoice([v('HK', 'zh-HK'), v('EN', 'en-US')], 'mandarin'), null);
  assert.equal(pickVoice([v('Android', 'zh_CN')], 'mandarin').name, 'Android', 'Android underscore tags');
  assert.equal(pickVoice([v('cmn', 'cmn-Hans-CN')], 'mandarin').name, 'cmn');
});

test('Cantonese picks zh-HK or yue voices only, local voices first', () => {
  assert.equal(pickVoice([v('CN', 'zh-CN'), v('Remote', 'zh-HK', false), v('Local', 'zh-HK')], 'cantonese').name, 'Local');
  assert.equal(pickVoice([v('yue', 'yue-Hant-HK', false)], 'cantonese').name, 'yue');
  assert.equal(pickVoice([v('CN', 'zh-CN')], 'cantonese'), null);
});

test('pickVoices lists every matching voice, tier by tier, local first; pickVoice is its head', async () => {
  const { pickVoices } = await import('./speech.js');
  const voices = [v('TW remote', 'zh-TW', false), v('CN remote', 'zh-CN', false), v('CN local', 'zh-CN'), v('HK', 'zh-HK'), v('TW local', 'zh-TW')];
  assert.deepEqual(pickVoices(voices, 'mandarin').map(x => x.name), ['CN local', 'CN remote', 'TW local', 'TW remote']);
  assert.equal(pickVoice(voices, 'mandarin').name, 'CN local');
});
