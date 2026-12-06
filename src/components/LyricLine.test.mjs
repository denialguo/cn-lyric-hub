import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Renders the real component through Vite's SSR loader, so JSX needs no extra tooling.
let server, LyricLine;
before(async () => {
  server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false } });
  LyricLine = (await server.ssrLoadModule('/src/components/LyricLine.jsx')).default;
});
after(() => server?.close());

const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&#x27;').replace(/"/g, '&quot;');
// Rows are the leaf text nodes; the aria-label is an attribute, so it can't be double counted.
const rows = (markup, text) => markup.split(`>${escape(text)}<`).length - 1;
const render = (originalText, translatedText, pinyin = '') =>
  renderToStaticMarkup(createElement(LyricLine, { index: 0, originalText, pinyin, translatedText, isActive: false, onClick() {} }));

test('Chinese original with a different English translation renders both', () => {
  const html = render('我爱你', 'I love you', 'wǒ ài nǐ');
  assert.equal(rows(html, 'I love you'), 1);
  assert.match(html, /<ruby>我/);
});

test('an English original identical to the English field renders once', () => {
  assert.equal(rows(render("Baby don't cry", "Baby don't cry"), "Baby don't cry"), 1);
  assert.equal(rows(render('Oh', 'Oh'), 'Oh'), 1);
});

test('surrounding whitespace alone does not make it a different line', () => {
  assert.equal(rows(render('Oh baby', '  Oh baby \n'), 'Oh baby'), 1);
  assert.equal(rows(render('  Oh baby ', 'Oh baby'), '  Oh baby '), 1);
  assert.doesNotMatch(render('Oh baby', ' Oh baby'), /text-slate-400 transition-\[font-size\]/); // no translation row
});

test('punctuation or capitalization differences still render both rows', () => {
  const punctuation = render('Oh baby', 'Oh baby!');
  assert.equal(rows(punctuation, 'Oh baby'), 1);
  assert.equal(rows(punctuation, 'Oh baby!'), 1);
  const capitals = render('Oh baby', 'oh baby');
  assert.equal(rows(capitals, 'Oh baby'), 1);
  assert.equal(rows(capitals, 'oh baby'), 1);
});

test('a mixed Chinese/English original is not treated as a duplicate of its translation', () => {
  const html = render('我真的特别爱你 baby', 'I truly love you baby');
  assert.equal(rows(html, 'I truly love you baby'), 1);
});

test('explicit Cantonese character slots never shift across unknown glyphs or use stored Mandarin', () => {
  const html = renderToStaticMarkup(createElement(LyricLine, { index: 0, originalText: '香𠮷港', pinyin: 'xiāng jí gǎng', characterPronunciation: ['hoeng1', '', 'gong2'], onClick() {} }));
  const ruby = [...html.matchAll(/<ruby>([\s\S]*?)<\/ruby>/g)].map(match => match[1]);
  assert.equal(ruby.length, 3);
  assert.match(ruby[0], /hoeng1/);
  assert.doesNotMatch(ruby[1], /<rt|jí/);
  assert.match(ruby[2], /gong2/);
  assert.doesNotMatch(html, /xiāng|gǎng/);
});
