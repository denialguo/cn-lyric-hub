import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';

const HOST = 'pinyin-level-test.supabase.co';
// HSK 3.0 bands: 我爱你有多月的 = 1, 亮表心 = 2, 深代 = 3.
const song = {
  id: 1, slug: 'pinyin-level-fixture', title_zh: '月亮代表我的心', title_en: '',
  artist_en: 'Test Artist', artist_zh: '', cover_url: '', tags: [], created_at: '2026-01-01T00:00:00Z',
  lyrics_chinese: '你问我爱你有多深\n月亮代表我的心',
  lyrics_pinyin: 'nǐ wèn wǒ ài nǐ yǒu duō shēn\nyuè liàng dài biǎo wǒ de xīn',
  lyrics_english: 'You ask how deeply I love you\nThe moon represents my heart',
};

test('pinyin can be limited to characters above an HSK level', { timeout: 180_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-pinyin-level-'));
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

  for (const width of [1280, 390]) {
    await t.test(`at ${width}px`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
      const page = await context.newPage();
      const errors = [], writes = [];
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method() + ' ' + url.pathname);
        if (url.origin === origin) return route.continue();
        if (url.hostname !== HOST) return route.abort();
        if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
        return route.fulfill({ json: [] });
      });
      try {
        await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        const line = n => page.locator(`[data-lyric-index="${n}"]`);
        const readings = n => line(n).locator('rt').allInnerTexts();
        assert.equal((await readings(0)).length, 8, 'Every character has pinyin by default');

        await page.locator('summary', { hasText: 'Study tools' }).click();
        const limit = page.getByRole('combobox', { name: /^Show pinyin for/ });
        await limit.focus();
        await limit.selectOption('1');
        await page.waitForFunction(() => document.querySelectorAll('[data-lyric-index="0"] rt').length === 1);
        assert.deepEqual(await readings(0), ['shēn']);
        assert.deepEqual(await readings(1), ['liàng', 'dài', 'biǎo', 'xīn']);
        // Adoption events reach the cookieless analytics queue with enum values only.
        const events = await page.evaluate(() => (window.vaq || []).filter(([type]) => type === 'event').map(([, event]) => event));
        // details fires toggle asynchronously, so order isn't fixed.
        assert.deepEqual(events.map(event => event.name).sort(), ['pinyin_level', 'study_tools'], JSON.stringify(events));
        assert.deepEqual(events.find(event => event.name === 'pinyin_level').data, { level: 1 });

        // Reveal shows every reading on that line only; hiding restores the limit.
        await page.getByRole('button', { name: 'Reveal hints for line 1' }).click();
        assert.equal((await readings(0)).length, 8);
        assert.equal((await readings(1)).length, 4);
        await page.getByRole('button', { name: 'Hide hints for line 1' }).click();
        assert.deepEqual(await readings(0), ['shēn']);

        // The preference survives a reload.
        await limit.selectOption('3');
        await page.reload({ waitUntil: 'networkidle' });
        await page.locator('summary', { hasText: 'Study tools' }).click();
        await page.waitForFunction(() => document.querySelectorAll('[data-lyric-index] rt').length === 0);
        assert.equal(await limit.inputValue(), '3');
        await page.getByRole('button', { name: 'Reveal hints for line 2' }).waitFor();

        // Turning pinyin off hides every reading; the level choice waits in Study tools.
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        await page.getByRole('switch', { name: 'Show pinyin' }).uncheck();
        assert.equal((await readings(0)).length, 0);
        await page.getByRole('switch', { name: 'Show pinyin' }).check();
        await page.getByRole('button', { name: 'Close appearance', exact: true }).click();
        await limit.selectOption('0');
        await page.waitForFunction(() => document.querySelectorAll('[data-lyric-index="0"] rt').length === 8);
        assert.equal(await page.getByRole('button', { name: /Reveal hints/ }).count(), 0, 'Nothing to reveal when all pinyin shows');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No horizontal overflow');
        assert.deepEqual(errors, []);
        assert.deepEqual(writes, []);
      } finally { await context.close(); }
    });
  }
});
