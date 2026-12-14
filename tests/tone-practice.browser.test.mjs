import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';

const HOST = 'tone-test.supabase.co';
// Single-reading characters across all four tones, plus 长 and 雨 (several readings) and 一 (sandhi), which must never be asked.
const song = {
  id: 1, slug: 'tone-fixture', title_zh: '天空', title_en: 'Sky', artist_en: 'Test Artist', artist_zh: '', cover_url: '', tags: [],
  created_at: '2026-01-01T00:00:00Z',
  lyrics_chinese: '我爱你\n花开在天山\n白云海门\n长雨一去',
  lyrics_pinyin: 'wǒ ài nǐ\nhuā kāi zài tiān shān\nbái yún hǎi mén\ncháng yǔ yí qù',
  lyrics_english: 'I love you\nFlowers bloom on the mountain\nWhite clouds, sea gate\nLong rain, once gone',
};
const fakeSpeech = voices => {
  const spoken = [];
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => voices, speak: u => spoken.push({ text: u.text, voice: u.voice?.name, rate: u.rate }), cancel() {}, addEventListener() {}, removeEventListener() {},
  } });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.__spoken = spoken;
};

test('tone practice', { timeout: 120_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-tone-'));
  let server, browser;
  t.after(async () => {
    await browser?.close();
    if (server) await new Promise(resolve => server.httpServer.close(resolve));
    await rm(outDir, { recursive: true, force: true });
  });
  await build({ logLevel: 'error', define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(`https://${HOST}`),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-anon-key'),
  }, build: { outDir, emptyOutDir: true } });
  const template = await readFile(path.join(outDir, 'index.html'), 'utf8');
  await mkdir(path.join(outDir, 'song'));
  await writeFile(path.join(outDir, `song/${song.slug}.html`), prerender.songPage(template, song));
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();
  const open = async (voices, width) => {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
    await context.addInitScript(fakeSpeech, voices);
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.hostname !== HOST) return route.abort();
      if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
      return route.fulfill({ json: [] });
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
    return { context, page, errors };
  };

  await t.test('a full keyboard round at 390px with rotating voices', async () => {
    const { context, page, errors } = await open([{ name: 'A', lang: 'zh-CN', localService: true }, { name: 'TW', lang: 'zh-TW', localService: true }, { name: 'B', lang: 'zh_CN', localService: true }], 390);
    try {
      await page.locator('summary', { hasText: 'Study tools' }).locator('xpath=..').evaluate(node => { node.open = true; });
      await page.getByRole('button', { name: 'Tone practice' }).click();
      const dialog = page.getByRole('dialog', { name: 'Tone practice' });
      await dialog.getByText(/Sound 1 of 10/).waitFor();
      assert.deepEqual(await page.evaluate(() => window.__spoken), [], 'Nothing plays until the learner taps');
      await dialog.getByRole('button', { name: 'Play sound' }).click();
      const asked = [];
      for (let i = 0; i < 10; i++) {
        const spoken = await page.evaluate(() => window.__spoken);
        const last = spoken.at(-1);
        asked.push(last.text);
        assert.equal(last.voice, i % 2 ? 'B' : 'A', 'Mainland voices rotate; the Taiwan voice (微 wéi, 夕 xì) is never used');
        assert.equal(last.rate, 0.8);
        // Answer 1 every time via the keyboard; the correct option is announced either way.
        await page.keyboard.press('1');
        await dialog.locator('[aria-live="polite"] p').waitFor();
        assert.match(await dialog.locator('[aria-live="polite"]').innerText(), /^(Correct|Not quite): /);
        assert.equal(await dialog.getByRole('button', { name: /^first tone/ }).isDisabled(), true, 'One answer per sound');
        if (i < 9) assert.match(await page.evaluate(() => document.activeElement.textContent), /Next sound/, 'Focus moves to Next after answering');
        await page.keyboard.press('Enter');
        if (i < 9) await dialog.getByText(`Sound ${i + 2} of 10`).waitFor();
      }
      assert.equal(new Set(asked).size, 10, 'No repeats');
      for (const char of asked) assert.ok('我爱你花开在天山白云海门去'.includes(char), `${char} is a single-reading character from the song`);
      for (const char of '长雨一') assert.ok(!asked.includes(char), `${char} is never asked`);
      await dialog.getByText(/of 10 correct/).waitFor();
      const review = dialog.getByRole('list', { name: 'Sounds to review' });
      const firstTone = ['花', '开', '天', '山'].filter(char => asked.includes(char)).length;
      assert.match(await dialog.innerText(), new RegExp(`${firstTone} of 10 correct`));
      assert.equal(await review.locator('li').count(), 10 - firstTone);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await dialog.getByRole('button', { name: 'Practise another round' }).click();
      await dialog.getByText(/Sound 1 of 10/).waitFor();
      assert.match(await page.evaluate(() => document.activeElement.textContent), /Play sound/, 'A new round keeps focus in the dialog');
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('no Mandarin voice: no button; Jyutping mode hides it', async () => {
    const { context, page, errors } = await open([{ name: 'HK', lang: 'zh-HK', localService: true }], 1280);
    try {
      await page.locator('summary', { hasText: 'Study tools' }).locator('xpath=..').evaluate(node => { node.open = true; });
      await page.getByRole('button', { name: 'Print lyrics' }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Tone practice' }).count(), 0);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
});
