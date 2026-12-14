import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';

const HOST = 'video-lcp-test.supabase.co';
const VIDEO = 'abcdefghijk';
const song = {
  id: 1, slug: 'video-fixture', title_zh: '香港', title_en: 'Hong Kong', artist_en: 'Test Artist', artist_zh: '',
  cover_url: '', tags: [], created_at: '2026-01-01T00:00:00Z', youtube_url: `https://www.youtube.com/watch?v=${VIDEO}`,
  lyrics_chinese: '你问我爱你有多深\n月亮代表我的心', lyrics_pinyin: 'nǐ wèn wǒ ài nǐ yǒu duō shēn\nyuè liàng dài biǎo wǒ de xīn',
  lyrics_english: 'You ask how deeply I love you\nThe moon represents my heart',
};
const mixed = {
  ...song, slug: 'the-weeknd-hong-kong', id: 1866, youtube_url: '',
  lyrics_chinese: ['There was something in the air', '那次季候風 吹得那樣空', '…', '那次季候風 吹得那樣空', ...Array(24).fill('…')].join('\n'),
  lyrics_pinyin: '\nnà cì jì hòu fēng chuī de nà yàng kōng\n\nnà cì jì hòu fēng chuī de nà yàng kōng',
  lyrics_english: '',
};
const JS_DELAY = 1500;

test('a song video poster paints from the prerendered HTML in the same box React uses', { timeout: 180_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-video-lcp-'));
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
  await writeFile(path.join(outDir, 'song/no-video.html'), prerender.songPage(template, { ...song, slug: 'no-video', youtube_url: '' }));
  await writeFile(path.join(outDir, 'song/' + mixed.slug + '.html'), prerender.songPage(template, mixed));
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  const poster = await readFile('public/logo.png');
  browser = await chromium.launch();

  const open = async ({ width, javaScriptEnabled = true, delayJs = false }) => {
    const context = await browser.newContext({ viewport: { width, height: 844 }, javaScriptEnabled });
    const posterRequests = [], apiRequests = [];
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'i.ytimg.com') { posterRequests.push(url.pathname); return route.fulfill({ body: poster, contentType: 'image/png' }); }
      if (url.origin === origin) {
        if (delayJs && url.pathname.endsWith('.js')) await new Promise(resolve => setTimeout(resolve, JS_DELAY));
        return route.continue();
      }
      if (url.hostname === 'www.youtube.com' && url.pathname === '/iframe_api') {
        apiRequests.push(url.pathname);
        return route.fulfill({ contentType: 'text/javascript', body: `
          window.YT = { PlayerState: { PLAYING: 1 }, Player: class {
            constructor(slot, options) {
              this.frame = document.createElement('iframe');
              slot.replaceWith(this.frame);
              queueMicrotask(() => options.events.onReady());
            }
            destroy() { this.frame.remove(); }
          }};
          window.onYouTubeIframeAPIReady();
        ` });
      }
      if (url.hostname !== HOST) return route.abort();
      if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: url.searchParams.get('slug').includes(mixed.slug) ? mixed : song });
      return route.fulfill({ json: [] });
    });
    return { context, page: await context.newPage(), posterRequests, apiRequests };
  };
  // The thumbnail is the LCP element; React must draw it in the same box (VideoEmbed and its
  // SongPage slot vs videoPoster() in prerender.cjs: change one, change the other).
  const box = page => page.locator('img[src*="i.ytimg.com"]').evaluate(node => {
    const { width, height, top, left } = node.getBoundingClientRect();
    return [width, height, top, left].map(Math.round);
  });

  await t.test('mobile sample links, keyboard focus and per-song overrides survive hydration', async () => {
    const still = await open({ width: 320, javaScriptEnabled: false });
    const live = await open({ width: 320 });
    const url = origin + '/song/' + mixed.slug;
    try {
      await still.page.goto(url);
      assert.match(await still.page.locator('body').innerText(), /gwai3 hau6 fung1/);
      assert.equal(await still.page.locator('[id="line-4-a83c8b-2-2"]').count(), 1);
      const { page } = live;
      await page.goto(url);
      await page.locator('#line-2 rt').filter({ hasText: 'gwai3' }).waitFor();
      assert.equal(await page.locator('#line-1 rt').count(), 0);
      await page.getByText('Recording notes', { exact: true }).click();
      await page.getByText('Checked Jyutping', { exact: true }).click();
      assert.equal(await page.locator('[aria-label="Recording"] dd').innerText(), 'gwai3 hau6 fung1');
      await page.getByText('Recording notes', { exact: true }).click();
      assert.equal(await page.locator('#line-2 a').getAttribute('href'), '/song/faye-wong-monsoon#line-10-806baf');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.getByRole('link', { name: 'Final chorus' }).press('Enter');
      await page.waitForSelector('#line-4 [role="button"]:focus');
      assert.ok(page.url().endsWith('#line-4-a83c8b-2-2'));
      await page.getByRole('button', { name: 'Appearance', exact: true }).click();
      await page.locator('#lyric-pronunciation').selectOption('pinyin');
      await page.getByRole('button', { name: 'Close appearance' }).click();
      await page.reload();
      await page.locator('#line-2 rt').filter({ hasText: 'jì' }).waitFor();
      await page.getByRole('button', { name: 'Restore Cantonese Jyutping' }).click();
      await page.locator('#line-2 rt').filter({ hasText: 'gwai3' }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('song-pronunciation:the-weeknd-hong-kong')), null);
    } finally {
      await still.context.close();
      await live.context.close();
    }
  });

  for (const width of [1280, 390, 320]) {
    await t.test(`same box at ${width}px`, async () => {
      const still = await open({ width, javaScriptEnabled: false });
      const live = await open({ width });
      try {
        await still.page.goto(`${origin}/song/${song.slug}`);
        await live.page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        await live.page.getByRole('button', { name: /^Play / }).waitFor();
        assert.deepEqual(await box(still.page), await box(live.page));
        assert.equal(await still.page.locator('img[src*="i.ytimg.com"]').getAttribute('fetchpriority'), 'high');
        assert.deepEqual(still.posterRequests, [`/vi/${VIDEO}/hqdefault.jpg`]);
        // Lyrics stay readable without JavaScript, below the poster on phones.
        await still.page.getByText('月亮代表我的心').waitFor();
        assert.ok(await still.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        // Singers come for the words: on a 390×844 phone the first lyric starts above the fold, under the
        // video, with learner tools folded away (they were 874px down before Study tools existed).
        if (width === 390) {
          const top = await live.page.locator('[data-lyric-index="0"]').evaluate(node => node.getBoundingClientRect().top);
          assert.ok(top < 844, `first lyric at ${Math.round(top)}px`);
          assert.ok(await live.page.evaluate(() => [...document.querySelectorAll('button, a, summary')].every(node => { const r = node.getBoundingClientRect(); return !r.width || (r.left >= 0 && r.right <= innerWidth); })), 'No control hangs off-screen');
          // Learner tools are opt-in: hidden by default, one switch in Appearance shows them.
          const tools = live.page.locator('summary', { hasText: 'Study tools' });
          assert.equal(await tools.count(), 0);
          await live.page.getByRole('button', { name: 'Appearance', exact: true }).click();
          await live.page.getByRole('switch', { name: 'Learner tools', exact: true }).click();
          await tools.waitFor();
        }
      } finally { await still.context.close(); await live.context.close(); }
    });
  }

  await t.test('the poster is the LCP and paints before the app bundle arrives', async () => {
    const { context, page, apiRequests } = await open({ width: 390, delayJs: true });
    try {
      await page.addInitScript(() => {
        window.__lcp = [];
        new PerformanceObserver(list => window.__lcp.push(...list.getEntries().map(entry => ({ url: entry.url, time: entry.startTime })))).observe({ type: 'largest-contentful-paint', buffered: true });
      });
      await page.goto(`${origin}/song/${song.slug}`);
      await page.getByRole('button', { name: /^Play / }).waitFor();
      const entries = await page.evaluate(() => window.__lcp);
      const last = entries.at(-1);
      assert.match(last.url, /i\.ytimg\.com/, JSON.stringify(entries));
      assert.ok(last.time < JS_DELAY, `LCP at ${Math.round(last.time)} ms, before the ${JS_DELAY} ms bundle delay`);
      assert.deepEqual(apiRequests, []);
      assert.equal(await page.locator('iframe').count(), 0);
      await page.getByRole('button', { name: /^Play / }).click();
      await page.getByTitle('香港 music video', { exact: true }).waitFor({ state: 'attached' });
      assert.deepEqual(apiRequests, ['/iframe_api']);
    } finally { await context.close(); }
  });

  await t.test('songs without a video keep the original static layout', async () => {
    const html = await readFile(path.join(outDir, 'song/no-video.html'), 'utf8');
    assert.doesNotMatch(html, /data-video-poster|i\.ytimg\.com/);
    assert.match(html, /<main class="max-w-5xl mx-auto px-6 py-12">/);
  });
});
