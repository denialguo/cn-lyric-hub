import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';
import { buildCatalogue } from '../src/lib/catalogue.js';

const HOST = 'level-test.supabase.co';
// 长 is a polyphone: isolated pinyin-pro says cháng, but this lyric's stored reading is zhǎng.
const song = {
  id: 1, slug: 'level-fixture', title_zh: '长大', title_en: 'Growing Up',
  artist_en: 'Test Artist', artist_zh: '', cover_url: '', tags: ['Nostalgia'], created_at: '2026-01-01T00:00:00Z',
  lyrics_chinese: '我爱你我爱你我爱你我爱你\n你是我的朋友我们一起去学校\n我们一起去学校你是我的朋友\n他们都長大',
  lyrics_pinyin: 'wǒ ài nǐ wǒ ài nǐ wǒ ài nǐ wǒ ài nǐ\nnǐ shì wǒ de péng you wǒ men yì qǐ qù xué xiào\nwǒ men yì qǐ qù xué xiào nǐ shì wǒ de péng you\ntā men dōu zhǎng dà',
  lyrics_english: 'I love you\nYou are my friend, we go to school together\nWe go to school together, you are my friend\nThey all grew up',
};
const card = (id, title, tags = []) => ({ ...song, id, slug: `song-${id}`, title_zh: title, tags, song_likes: [{ count: 0 }] });
// Song 4 is HSK 4 (excluded at "up to HSK 3"); 2 and 3 are HSK 3, 1 is HSK 1; 5 has no level (English).
const levels = [[3, 3], [1, 1], [4, 4], [2, 3]];
const rows = [card(1, '一', ['Nostalgia']), card(2, '二', ['Nostalgia']), card(3, '三'), card(4, '四', ['Nostalgia'])];

test('reading level: song details and easiest-first browsing', { timeout: 180_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-level-'));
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
  await writeFile(path.join(outDir, 'song-levels.json'), JSON.stringify(levels));
  await writeFile(path.join(outDir, 'catalogue.json'), JSON.stringify(buildCatalogue(rows)));
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();

  const open = async ({ width, failLevels = false } = {}) => {
    const context = await browser.newContext({ viewport: { width: width || 1280, height: 844 } });
    await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
    const page = await context.newPage();
    const state = { errors: [], writes: [], idQueries: [], levelFetches: 0, failLevels };
    page.on('pageerror', error => state.errors.push(error.message));
    await context.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (!['GET', 'HEAD'].includes(request.method())) state.writes.push(request.method() + ' ' + url.pathname);
      if (url.origin === origin && url.pathname === '/song-levels.json') {
        state.levelFetches++;
        if (state.failLevels) return route.fulfill({ status: 503, body: 'down' });
      }
      if (url.origin === origin) return route.continue();
      if (url.hostname !== HOST) return route.abort();
      if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
      if (url.pathname.endsWith('/songs') && url.searchParams.get('id')?.startsWith('in.')) {
        if (url.searchParams.get('select')?.includes('slug')) state.idQueries.push(url.searchParams.get('id'));
        const ids = url.searchParams.get('id').slice(4, -1).split(',').map(Number);
        return route.fulfill({ json: rows.filter(row => ids.includes(row.id)).reverse() });
      }
      if (url.pathname.endsWith('/songs') && url.searchParams.has('tags')) return route.fulfill({ json: rows.filter(row => row.tags.includes('Nostalgia')) });
      return route.fulfill({ json: [] });
    });
    return { context, page, state };
  };

  for (const width of [1280, 390]) {
    await t.test(`song page at ${width}px shows the level and harder characters with in-context pinyin`, async () => {
      const { context, page, state } = await open({ width });
      try {
        await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        const summary = page.locator('summary', { hasText: 'Reading level' });
        await summary.waitFor();
        assert.match(await summary.innerText(), /HSK 1/);
        await summary.focus();
        await page.keyboard.press('Enter');
        const details = page.locator('details', { has: summary });
        assert.equal(await details.evaluate(el => el.open), true, 'Keyboard opens the disclosure');
        await details.getByText('97% of this song’s characters are HSK 1.').waitFor();
        const item = details.locator('li');
        assert.equal(await item.count(), 1);
        assert.equal(await item.locator('span').first().innerText(), '长', 'Simplified display mode');
        assert.equal(await item.locator('span').nth(1).innerText(), 'zhǎng', 'Reading comes from the stored lyric, not isolated pinyin');
        const box = await summary.boundingBox();
        assert.ok(box.height >= 44, 'Disclosure is a comfortable touch target');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No horizontal overflow');
        assert.equal(await details.getByRole('link', { name: 'More songs up to HSK 3' }).getAttribute('href'), '/?level=3&tab=all', 'HSK 1–2 songs link to the lowest browsable band');
        assert.deepEqual(state.errors, []);
        assert.deepEqual(state.writes, []);
      } finally { await context.close(); }
    });
  }

  await t.test('homepage filter lists songs up to a level, easiest first, and combines with topic', async () => {
    const { context, page, state } = await open({ width: 390 });
    try {
      await page.goto(`${origin}/?level=3&tab=all`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Songs up to HSK 3, easiest first' }).waitFor();
      assert.deepEqual(state.idQueries, ['in.(1,2,3)'], 'Only songs at or below HSK 3, ordered easiest first');
      const titles = await page.locator('main .grid').first().innerText();
      assert.ok(titles.indexOf('一') < titles.indexOf('二') && titles.indexOf('二') < titles.indexOf('三'), 'Cards keep level order despite the API returning another order');
      assert.ok(!titles.includes('四'));
      assert.equal(await page.locator('#song-level').inputValue(), '3');

      // Keyboard: choose a topic and a wider level, then submit.
      await page.locator('#song-topic').selectOption('Nostalgia');
      await page.locator('#song-level').focus();
      await page.locator('#song-level').selectOption('4');
      await page.getByRole('button', { name: 'Explore' }).press('Enter');
      await page.getByRole('heading', { name: 'Nostalgia songs up to HSK 4, easiest first' }).waitFor();
      const url = new URL(page.url());
      assert.equal(url.searchParams.get('level'), '4');
      assert.equal(url.searchParams.get('topic'), 'Nostalgia');
      // The heading changes before the new page of results lands; wait for the filtered grid.
      await page.waitForFunction(() => !document.querySelector('main .grid')?.innerText.includes('三'));
      const topical = await page.locator('main .grid').first().innerText();
      assert.ok(topical.indexOf('一') < topical.indexOf('二') && topical.indexOf('二') < topical.indexOf('四'));
      assert.ok(!topical.includes('三'), 'Topic still filters');

      await page.getByRole('button', { name: 'Clear level' }).click();
      await page.getByRole('heading', { name: 'Nostalgia songs', exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('topic'), 'Nostalgia', 'Clearing level keeps the topic');
      assert.equal(state.levelFetches, 1, 'Levels are fetched once per session');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      assert.deepEqual(state.errors, []);
      assert.deepEqual(state.writes, []);
    } finally { await context.close(); }
  });

  await t.test('an unavailable level file shows the retryable error, not an empty catalogue', async () => {
    const { context, page, state } = await open({ failLevels: true });
    try {
      await page.goto(`${origin}/?level=5&tab=all`, { waitUntil: 'networkidle' });
      await page.getByText('We couldn\'t load the library just now.').waitFor();
      state.failLevels = false;
      await page.getByRole('button', { name: 'Try again' }).click();
      await page.getByRole('heading', { name: 'Songs up to HSK 5, easiest first' }).waitFor();
      await page.getByRole('link', { name: '四', exact: true }).waitFor();
      assert.equal(state.levelFetches, 2, 'A failed fetch is retried, not cached');
      // Out-of-range levels are ignored rather than producing an empty list.
      await page.goto(`${origin}/?level=99&tab=all`, { waitUntil: 'networkidle' });
      assert.equal(await page.locator('#song-level').inputValue(), '');
      assert.deepEqual(state.errors, []);
    } finally { await context.close(); }
  });
});
