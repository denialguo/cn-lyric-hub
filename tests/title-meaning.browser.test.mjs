import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';
import { buildShards } from '../src/lib/dictionary.js';

const HOST = 'meaning-test.supabase.co';
const row = (id, title_zh, artist_en) => ({ id, slug: `s-${id}`, title_zh, title_en: '', artist_en, artist_zh: '', cover_url: '', tags: [], song_likes: [{ count: 0 }] });
const rows = [row(1, '红玫瑰', 'Eason Chan'), row(2, '葡萄成熟时', 'Eason Chan'), row(3, '浮夸', 'Eason Chan'), row(4, 'Love Song', 'Test')];

test('english words find Chinese titles by meaning on the results page', { timeout: 120_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-meaning-'));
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
  const shards = buildShards(await readFile('data/cedict-lyrics.tsv', 'utf8'));
  await writeFile(path.join(outDir, 'title-meanings.json'), JSON.stringify(await prerender.titleMeanings(rows, async id => shards[id])));
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();

  for (const width of [1280, 390]) {
    await t.test(`at ${width}px`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      const errors = [], writes = [];
      let meaningFetches = 0;
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
        if (url.origin === origin) {
          if (url.pathname === '/title-meanings.json') meaningFetches++;
          return route.continue();
        }
        if (url.hostname !== HOST) return route.abort();
        if (url.pathname.endsWith('/songs') && url.searchParams.get('id')?.startsWith('in.')) {
          const ids = url.searchParams.get('id').slice(4, -1).split(',').map(Number);
          return route.fulfill({ json: rows.filter(r => ids.includes(r.id)) });
        }
        if (url.pathname.endsWith('/songs')) return route.fulfill({ json: rows });
        return route.fulfill({ json: [] });
      });
      try {
        await page.goto(origin + '/', { waitUntil: 'networkidle' });
        const input = page.getByRole('combobox', { name: 'Search all songs and artists', exact: true });
        await input.fill('love song');
        await page.getByRole('link', { name: 'Love Song', exact: true }).first().waitFor();
        assert.equal(meaningFetches, 0, 'Name matches never load the meanings file');

        await input.fill('eason chan red roses lyrics');
        await page.getByText('These Chinese titles mean something close, word for word.').waitFor();
        const grid = page.locator('main .grid').first();
        await grid.getByRole('link', { name: '红玫瑰', exact: true }).waitFor();
        assert.doesNotMatch(await grid.innerText(), /葡萄成熟时|浮夸/);

        await input.fill('when grapes are ripe');
        await grid.getByRole('link', { name: '葡萄成熟时', exact: true }).waitFor();
        assert.doesNotMatch(await grid.innerText(), /红玫瑰/);
        assert.equal(meaningFetches, 1, 'The meanings file is fetched once');

        await input.fill('chinese lyrics');
        await page.getByText('We don’t have “chinese lyrics” yet.').waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        assert.deepEqual(errors, []);
        assert.deepEqual(writes, []);
      } finally { await context.close(); }
    });
  }
});
