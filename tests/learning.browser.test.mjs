import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';

const song = {
  id: 1, slug: 'learning-fixture', title_zh: '学习歌曲', title_en: 'Learning Song',
  artist_en: 'Test Artist', artist_zh: '', cover_url: '', tags: [],
  lyrics_chinese: '音乐在这里\nHello\n\n我喜欢音乐',
  lyrics_pinyin: 'yīn yuè zài zhè lǐ\nHello\n\nwǒ xǐ huān yīn yuè',
  lyrics_english: 'Music is here\nHello\n\nI like music',
};

test('learning tools work with real browser input without production requests', { timeout: 120_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-learning-'));
  let server, browser;
  t.after(async () => {
    await browser?.close();
    if (server) await new Promise(resolve => server.httpServer.close(resolve));
    await rm(outDir, { recursive: true, force: true });
  });
  await build({ logLevel: 'error', define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://learning-test.supabase.co'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-anon-key'),
  }, build: { outDir, emptyOutDir: true } });
  const template = await readFile(path.join(outDir, 'index.html'), 'utf8');
  await mkdir(path.join(outDir, 'song'));
  await writeFile(path.join(outDir, `song/${song.slug}.html`), prerender.songPage(template, song));
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();

  for (const width of [1280, 390]) {
    await t.test(`reading recall at ${width}px: hints, accessibility, persistence and source integrity`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      const errors = [], writes = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method() + ' ' + url.pathname);
        if (url.origin === origin) return route.continue();
        if (url.hostname !== 'learning-test.supabase.co') return route.abort();
        if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
        return route.fulfill({ json: [] });
      });
      try {
        await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        const pinyin = page.getByRole('checkbox', { name: 'Show pinyin', exact: true });
        const english = page.getByRole('checkbox', { name: 'Show English', exact: true });
        assert.equal(await pinyin.isChecked(), true);
        assert.equal(await english.isChecked(), true);
        assert.equal(await page.locator('#line-1 rt').count(), 5);
        await page.locator('#line-1').getByText('Music is here', { exact: true }).waitFor();
        await pinyin.focus();
        await page.keyboard.press('Space');
        await english.uncheck();
        assert.equal(await page.locator('[data-lyric-list] rt').count(), 0);
        assert.equal(await page.locator('#line-1').getByText('Music is here', { exact: true }).count(), 0);
        assert.ok(!(await page.locator('#line-1 [role="button"]').getAttribute('aria-label')).includes('Music is here'));
        await page.getByRole('button', { name: 'Reveal hints for line 1', exact: true }).click();
        assert.equal(await page.locator('#line-1 rt').count(), 5);
        await page.locator('#line-1').getByText('Music is here', { exact: true }).waitFor();
        assert.equal(await page.locator('#line-4 rt').count(), 0);
        assert.equal(await page.getByRole('button', { name: 'Reveal hints for line 2', exact: true }).count(), 0, 'English-sung line is not hidden or duplicated');
        assert.equal(await page.locator('#line-2').getByText('Hello', { exact: true }).count(), 1);
        await page.getByRole('button', { name: 'Hide hints for line 1', exact: true }).click();
        assert.equal(await page.locator('#line-1 rt').count(), 0);
        assert.equal(await page.locator('[data-lyric-list] > div').count(), 4, 'Blank lines keep their source indices');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: path.join(tmpdir(), `cn-reading-recall-${width}.png`) });
        await page.reload({ waitUntil: 'networkidle' });
        assert.equal(await pinyin.isChecked(), false);
        assert.equal(await english.isChecked(), false);
        assert.equal(await page.locator('[data-lyric-list] rt').count(), 0);
        await pinyin.check();
        await english.check();
        assert.equal(await page.locator('#line-1 rt').count(), 5);
        assert.deepEqual(writes, [], 'Reading never signs in or writes remote data');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }
});
