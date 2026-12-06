import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateJyutping } from './jyutping.js';

test('Cantonese uses phrase context for polyphones in either script', async () => {
  const rows = await generateJyutping('行街\n銀行\n银行\n音樂\n音乐\n我會去開會');
  assert.deepEqual(rows.map(row => row.text), ['haang4 gaai1', 'ngan4 hong4', 'ngan4 hong4', 'jam1 ngok6', 'jam1 ngok6', 'ngo5 wui5 heoi3 hoi1 wui2']);
});

test('unknown glyphs retain their alignment slot; Latin and Zhuyin are kept literal', async () => {
  const rows = await generateJyutping('A香𠮷港 B!\n\nㄒ一ㄌㄚ，一個\nOh baby');
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0].syllables, ['hoeng1', '', 'gong2']);
  assert.equal(rows[0].text, 'A hoeng1 𠮷 gong2 B!');
  assert.deepEqual(rows[1], { text: '', syllables: [] });
  assert.deepEqual(rows[2].syllables, ['', 'jat1', 'go3']);
  assert.equal(rows[2].text, 'ㄒ一ㄌㄚ， jat1 go3');
  assert.deepEqual(rows[3], { text: 'Oh baby', syllables: [] });
});
