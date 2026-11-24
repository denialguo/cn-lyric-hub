import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLrc, parseSubtitles } from './lrc.js';

test('parseLrc reads minutes/seconds/fractions, skips metadata, handles multi-stamp lines and sorts', () => {
  const lrc = '[ti:Title]\n[ar:Artist]\n[00:12.50]second\n[00:01.5][01:00.25]first and repeat\n[bad]nothing\n[00:03]\n';
  const out = parseLrc(lrc);
  assert.deepEqual(out.map(x => [x.time, x.text]), [[1.5, 'first and repeat'], [3, ''], [12.5, 'second'], [60.25, 'first and repeat']]);
});

test('parseLrc strips inline word timestamps and applies [offset:]', () => {
  assert.deepEqual(parseLrc('[offset:+500]\n[00:05.00]<00:05.00>he<00:05.50>llo'), [{ time: 4.5, text: 'hello' }]);
});

test('parseLrc never throws on junk', () => {
  for (const junk of [null, undefined, 5, '', '\u0000[[[', '[99:99.999]x']) assert.ok(Array.isArray(parseLrc(junk)));
});

test('parseSubtitles reads VTT and SRT, strips tags and sound labels', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n<c>你好</c>\n\n00:00:03.500 --> 00:00:05.000\n[Music]\n\n00:00:06.000 --> 00:00:08.000\n♪\n再见\n';
  assert.deepEqual(parseSubtitles(vtt), [{ time: 1, text: '你好' }, { time: 6, text: '再见' }]);
  const srt = '1\n00:00:01,500 --> 00:00:02,500\nhello\n\n2\n01:00:00,000 --> 01:00:01,000\nworld\n';
  assert.deepEqual(parseSubtitles(srt), [{ time: 1.5, text: 'hello' }, { time: 3600, text: 'world' }]);
});

test('parseSubtitles collapses rolling auto-caption repeats', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n第一行\n\n00:00:03.000 --> 00:00:05.000\n第一行\n第二行\n\n00:00:05.000 --> 00:00:07.000\n第二行\n';
  assert.deepEqual(parseSubtitles(vtt).map(x => [x.time, x.text]), [[1, '第一行'], [3, '第二行']]);
});

test('parseSubtitles returns [] for empty or non-text input', () => {
  for (const x of ['', 'WEBVTT\n\n', null, undefined]) assert.deepEqual(parseSubtitles(x), []);
});
