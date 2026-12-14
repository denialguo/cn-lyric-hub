import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';

const HOST = 'pinyin-guide-test.supabase.co';
const song = {
  id: 1, slug: 'guide-fixture', title_zh: '月亮代表我的心', title_en: '', artist_en: 'Test Artist', artist_zh: '',
  cover_url: '', tags: [], created_at: '2026-01-01T00:00:00Z',
  lyrics_chinese: '你问我爱你有多深\n月亮代表我的心\nOh baby', lyrics_pinyin: 'nǐ wèn wǒ ài nǐ yǒu duō shēn\nyuè liàng dài biǎo wǒ de xīn\nOh baby',
  lyrics_english: 'You ask how deeply I love you\nThe moon represents my heart\nOh baby',
};
// Headless Chromium on macOS exposes the system's real voices, so both cases are faked.
const fakeSpeech = withVoice => {
  const spoken = [];
  Object.defineProperty(window, 'speechSynthesis', { value: {
    getVoices: () => withVoice ? [{ name: 'Tingting', lang: 'zh-CN', localService: true }] : [],
    speak: u => spoken.push({ text: u.text, rate: u.rate }), cancel() {}, addEventListener() {}, removeEventListener() {},
  }, configurable: true });
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.__spoken = spoken;
};

test('song page explains the pinyin spellings this song uses', { timeout: 180_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-pinyin-guide-'));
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

  const open = async ({ width, speech = true }) => {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
    await context.addInitScript(fakeSpeech, speech);
    const page = await context.newPage();
    const state = { errors: [], writes: [] };
    page.on('pageerror', error => state.errors.push(error.message));
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (!['GET', 'HEAD'].includes(request.method())) state.writes.push(request.method());
      if (url.origin === origin) return route.continue();
      if (url.hostname !== HOST) return route.abort();
      if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
      return route.fulfill({ json: [] });
    });
    await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
    return { context, page, state };
  };

  for (const width of [1280, 390]) {
    await t.test(`at ${width}px with a voice`, async () => {
      const { context, page, state } = await open({ width });
      try {
        // The guide needs pinyin-pro (~140 KB gzip); a closed Study tools panel must not fetch it.
        const scripts = () => page.evaluate(() => performance.getEntriesByType('resource').filter(entry => entry.name.endsWith('.js')).length);
        const before = await scripts();
        await page.waitForTimeout(300);
        assert.equal(await scripts(), before, 'Nothing loads while the panel is closed');
        await page.locator('summary', { hasText: 'Study tools' }).click();
        const summary = page.locator('summary', { hasText: 'How to read the pinyin in this song' });
        await summary.focus();
        assert.ok(await scripts() > before, 'Opening the panel loads the guide');
        await page.keyboard.press('Enter');
        const details = summary.locator('xpath=..');
        assert.equal(await details.evaluate(node => node.open), true);
        const tips = await details.locator('li > p').allInnerTexts();
        assert.deepEqual(tips.map(text => text.split(' ')[0]), ['x', 'ü', 'e', 'ao'], 'Only the spellings this song uses');
        const hear = details.getByRole('button', { name: 'Hear 心, xīn' });
        assert.ok((await hear.boundingBox()).height >= 44, 'Touch-sized');
        await hear.click();
        assert.deepEqual(await page.evaluate(() => window.__spoken), [{ text: '心', rate: 0.75 }]);

        // Traditional mode shows the examples in Traditional characters.
        await page.getByRole('button', { name: /Appearance/ }).click();
        await page.getByRole('button', { name: '简体字', exact: true }).click();
        await page.keyboard.press('Escape');
        await details.getByRole('button', { name: 'Hear 問, wèn' }).waitFor();

        // Jyutping isn't pinyin: the guide goes away.
        await page.getByRole('combobox', { name: 'Pronunciation' }).selectOption('jyutping');
        await summary.waitFor({ state: 'detached' });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        assert.deepEqual(state.errors, []);
        assert.deepEqual(state.writes, []);
      } finally { await context.close(); }
    });
  }

  await t.test('without a voice the examples are plain text', async () => {
    const { context, page, state } = await open({ width: 390, speech: false });
    try {
      await page.locator('summary', { hasText: 'Study tools' }).click();
      const summary = page.locator('summary', { hasText: 'How to read the pinyin in this song' });
      await summary.click();
      const details = summary.locator('xpath=..');
      await details.getByText('xīn').waitFor();
      assert.equal(await details.getByRole('button').count(), 0);
      assert.deepEqual(state.errors, []);
    } finally { await context.close(); }
  });
});
