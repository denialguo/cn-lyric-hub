import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wrapText, layoutCard, cardText, CARD } from './shareCard.js';

const measure = text => [...text].length * 10; // 10px per character

test('wrapText breaks Latin at word boundaries and Han between characters', () => {
  assert.deepEqual(wrapText(measure, 'I love you so much', 100), ['I love you', 'so much']);
  assert.deepEqual(wrapText(measure, '我爱你我爱你我爱你', 50), ['我爱你我爱', '你我爱你']);
  assert.deepEqual(wrapText(measure, '', 50), []);
});

test('layout stacks original, pinyin and English, and omits English that repeats the original', () => {
  const fixed = (text) => text.length * 6;
  const full = layoutCard(fixed, { title: 'T', artist: 'A', original: '我爱你', pinyin: 'wǒ ài nǐ', english: 'I love you' });
  assert.deepEqual(full.lines.map(l => l.text), ['我爱你', 'wǒ ài nǐ', 'I love you']);
  assert.ok(full.lines.every((l, i, all) => i === 0 || l.y > all[i - 1].y));
  const sung = layoutCard(fixed, { title: 'T', artist: 'A', original: 'Oh baby', english: 'Oh baby' });
  assert.deepEqual(sung.lines.map(l => l.text), ['Oh baby']);
});

test('very long lines shrink the font', () => {
  const px = font => Number(/(\d+)px/.exec(font)[1]);
  const out = layoutCard((text, font) => [...text].length * px(font), { title: 'T', artist: 'A', original: '我'.repeat(120) });
  assert.ok(out.lines.length > 0);
  assert.ok(px(out.lines[0].font) < 76);
  assert.ok(out.lines.at(-1).y < CARD.size);
});

test('cardText is a tidy quote with attribution and link', () => {
  assert.equal(cardText({ title: 'T', artist: 'A', original: '我爱你', pinyin: 'wǒ ài nǐ', english: 'I love you', url: 'https://x/y' }),
    '“我爱你”\nwǒ ài nǐ\nI love you\n— T, A\nhttps://x/y');
});
