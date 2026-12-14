import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';
import { buildShards, shardOf } from '../src/lib/dictionary.js';

const HOST = 'dict-test.supabase.co';
const song = {
  id: 1, slug: 'dict-fixture', title_zh: '长大', title_en: 'Growing Up', artist_en: 'Test Artist', artist_zh: '',
  cover_url: '', tags: [], created_at: '2026-01-01T00:00:00Z',
  lyrics_chinese: '我們都長大了\nHello baby', lyrics_pinyin: 'wǒ men dōu zhǎng dà le\nHello baby', lyrics_english: 'We all grew up\nHello baby',
};
const TSV = ['我们\t我們\two men\twe; us', '都\t都\tdōu\tall; both', '都\t都\tdū\tcapital city', '长大\t長大\tzhǎng dà\tto grow up',
  '了\t了\tle\t(completed action marker)', '了\t了\tliǎo\tto finish; to understand'].join('\n');

test('word glosses in the line panel', { timeout: 120_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-dict-'));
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
  await mkdir(path.join(outDir, 'dict'));
  await writeFile(path.join(outDir, `song/${song.slug}.html`), prerender.songPage(template, song));
  await Promise.all(buildShards(TSV).map((shard, id) => writeFile(path.join(outDir, 'dict', `${id}.json`), JSON.stringify(shard))));
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();

  for (const width of [390, 1280]) {
    await t.test(`at ${width}px`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
      const page = await context.newPage();
      const errors = [], writes = [], shardRequests = [];
      let failShards = width === 1280;
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
        if (url.origin === origin && url.pathname.startsWith('/dict/')) {
          shardRequests.push(url.pathname);
          if (failShards) return route.fulfill({ status: 503, body: 'down' });
        }
        if (url.origin === origin) return route.continue();
        if (url.hostname !== HOST) return route.abort();
        if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
        return route.fulfill({ json: [] });
      });
      try {
        await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        const line = page.locator('#line-1 [role="button"]').first();
        await line.focus();
        await page.keyboard.press('Enter');
        const panel = page.getByRole('dialog');
        const wordsTab = panel.getByRole('button', { name: 'Words' });
        await wordsTab.click();
        if (failShards) {
          await panel.getByText('Couldn’t load the dictionary.').waitFor();
          failShards = false;
          await panel.getByRole('button', { name: 'Try again' }).click();
        }
        const list = panel.getByRole('list', { name: 'Words in this line' });
        await list.waitFor();
        assert.equal(await wordsTab.getAttribute('aria-pressed'), 'true');
        assert.equal(await panel.getByRole('button', { name: /Translations/ }).getAttribute('aria-pressed'), 'false');
        const items = list.locator(':scope > li');
        assert.deepEqual(await items.locator('[lang="zh"]').allInnerTexts(), ['我们', '都', '长大', '了'], 'Longest-match words, shown in the display script');
        assert.match(await items.nth(1).innerText(), /dōu[\s\S]*all; both/);
        assert.match(await items.nth(1).innerText(), /Another reading/, 'The other reading of 都 is available but secondary');
        assert.match(await items.nth(2).innerText(), /zhǎng dà[\s\S]*to grow up/);
        assert.equal(await panel.getByPlaceholder(/translation|comment/i).count(), 0, 'No contribution form on the Words tab');
        const expectedShards = new Set([...'我们都长大了'].map(char => `/dict/${shardOf(char)}.json`));
        assert.deepEqual(new Set(shardRequests), expectedShards, 'Only the shards for this line’s characters are fetched');
        if (width === 390) assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({ state: 'detached' });

        // English-only line: no Words tab.
        await page.locator('#line-2 [role="button"]').first().click();
        await page.getByRole('dialog').getByRole('heading', { name: 'Line #2' }).waitFor();
        assert.equal(await page.getByRole('dialog').getByRole('button', { name: 'Words' }).count(), 0);
        assert.deepEqual(errors, []);
        assert.deepEqual(writes, []);
      } finally { await context.close(); }
    });
  }
});
