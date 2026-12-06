import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';

const song = { id: 91, slug: 'listening-fixture', title_zh: '练习歌', title_en: 'Practice Song', artist_en: 'Test Artist', tags: [], cover_url: '', youtube_url: 'https://www.youtube.com/watch?v=hX9S94XsySk', lyrics_chinese: '音乐在这里\nHello', lyrics_pinyin: 'yīn yuè zài zhè lǐ\nHello', lyrics_english: 'Music is here\nHello', created_at: '2026-01-01' };

test('listening practice repeats user-marked sections without lyric timing or writes', { timeout: 90000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-listening-'));
  let server, browser;
  t.after(async () => { await browser?.close(); if (server) await new Promise(resolve => server.httpServer.close(resolve)); await rm(outDir, { recursive: true, force: true }); });
  await build({ logLevel: 'error', define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://listening-test.supabase.co'), 'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-anon') }, build: { outDir, emptyOutDir: true } });
  const template = await readFile(path.join(outDir, 'index.html'), 'utf8');
  await mkdir(path.join(outDir, 'song'));
  await writeFile(path.join(outDir, `song/${song.slug}.html`), prerender.songPage(template, song));
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();
  for (const width of [1280, 390]) {
    await t.test(`manual section boundaries and looping at ${width}px`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      await context.addInitScript(() => {
        window.players = []; window.seeks = []; window.destroyedPlayers = 0;
        window.YT = { PlayerState: { PLAYING: 1 }, Player: class {
          constructor(slot, options) {
            this.options = options; this.time = 0; this.state = 1;
            this.iframe = document.createElement('iframe'); this.iframe.title = 'Fixture video'; this.iframe.width = '100%'; this.iframe.height = '100%';
            slot.replaceWith(this.iframe); window.players.push(this);
            queueMicrotask(() => { options.events.onReady(); options.events.onStateChange({ data: 1 }); });
          }
          getCurrentTime() { return this.time; }
          getDuration() { return 60; }
          getPlayerState() { return this.state; }
          seekTo(value) { this.time = value; window.seeks.push(value); }
          playVideo() { this.state = 1; this.options.events.onStateChange({ data: 1 }); }
          pauseVideo() { this.state = 2; this.options.events.onStateChange({ data: 2 }); }
          destroy() { this.iframe.remove(); window.destroyedPlayers++; }
        } };
      });
      const page = await context.newPage(); page.setDefaultTimeout(7000); const writes = [], errors = [], remotePlayers = [];
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method() + ' ' + url.pathname);
        if (url.hostname.includes('youtube')) remotePlayers.push(url.pathname);
        if (url.origin === origin) return route.continue();
        if (url.hostname === 'listening-test.supabase.co') return route.fulfill({ json: url.pathname.endsWith('/songs') && url.searchParams.has('slug') ? song : [] });
        return route.abort();
      });
      try {
        await page.goto(origin + '/song/' + song.slug, { waitUntil: 'networkidle' });
        const before = await page.locator('#prerender-data').textContent();
        assert.equal(await page.locator('iframe').count(), 0);
        assert.deepEqual(remotePlayers, []);
        assert.equal(await page.evaluate(() => window.players.length), 0);
        const play = page.getByRole('button', { name: 'Play 练习歌 music video', exact: true });
        await play.click();
        const iframe = page.getByTitle('练习歌 music video', { exact: true });
        await iframe.waitFor();
        const box = await iframe.boundingBox();
        assert.ok(box.width >= 200 && box.height >= 200, JSON.stringify(box));
        assert.equal(await page.evaluate(() => window.players[0].options.host), 'https://www.youtube-nocookie.com');
        await page.getByText('Repeat a section', { exact: true }).focus();
        await page.keyboard.press('Enter');
        const form = page.getByRole('form', { name: 'Listening practice', exact: true });
        const a = form.getByRole('textbox', { name: 'A · Start', exact: true });
        const b = form.getByRole('textbox', { name: 'B · End', exact: true });
        const repeat = form.getByRole('checkbox', { name: 'Repeat section', exact: true });
        assert.equal(await form.getByRole('button', { name: 'Replay A–B', exact: true }).isDisabled(), true);
        await page.evaluate(() => { window.players[0].time = 10; });
        await page.waitForFunction(() => document.querySelector('output')?.textContent.startsWith('0:10.0'));
        await form.getByRole('button', { name: 'Set A here', exact: true }).click();
        assert.equal(await a.inputValue(), '0:10.0');
        await page.evaluate(() => { window.players[0].time = 15; });
        await page.waitForFunction(() => document.querySelector('output')?.textContent.startsWith('0:15.0'));
        await form.getByRole('button', { name: 'Set B here', exact: true }).click();
        assert.equal(await b.inputValue(), '0:15.0');
        await form.getByRole('button', { name: 'Replay A–B', exact: true }).click();
        assert.equal(await page.evaluate(() => window.seeks.at(-1)), 10);
        await page.evaluate(() => { window.players[0].time = 15.2; });
        await page.waitForFunction(() => window.players[0].state === 2);
        await repeat.focus(); await page.keyboard.press('Space');
        await form.getByRole('button', { name: 'Replay A–B', exact: true }).click();
        const count = await page.evaluate(() => window.seeks.length);
        await page.evaluate(() => { window.players[0].time = 15.2; });
        await page.waitForFunction(n => window.seeks.length > n && window.seeks.at(-1) === 10, count);
        await page.evaluate(() => { window.players[0].pauseVideo(); window.players[0].time = 16; });
        await page.waitForFunction(() => document.querySelector('output')?.textContent.startsWith('0:16.0'));
        assert.equal(await page.evaluate(() => window.players[0].time), 16, 'Paused playback stays paused at the chosen position');
        await b.fill('0:09');
        assert.equal(await repeat.isChecked(), false, 'Changing a boundary stops repeating');
        await form.getByText('End must be at least one second after start.', { exact: true }).waitFor();
        assert.equal(await form.getByRole('button', { name: 'Replay A–B', exact: true }).isDisabled(), true);
        await b.fill('61');
        await form.getByText('End must be within the video.', { exact: true }).waitFor();
        await b.fill('60');
        await repeat.check();
        const atEnd = await page.evaluate(() => window.seeks.length);
        await page.evaluate(() => { const p = window.players[0]; p.time = 60; p.state = 0; p.options.events.onStateChange({ data: 0 }); });
        await page.waitForFunction(n => window.seeks.length > n && window.seeks.at(-1) === 10 && window.players[0].state === 1, atEnd);
        assert.equal(await page.evaluate(() => window.players.length), 1, 'Practice keeps one official player mounted');
        assert.equal(await page.locator('#prerender-data').textContent(), before);
        assert.equal(await page.locator('#line-1 rt').count(), 5, 'Listening does not reindex or rewrite the reading view');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: path.join(tmpdir(), `cn-listening-${width}.png`), fullPage: true });
        await page.getByText('Repeat a section', { exact: true }).click();
        await page.waitForFunction(() => !document.querySelector('details input[type="checkbox"]').checked);
        const stopped = await page.evaluate(() => window.seeks.length);
        await page.evaluate(() => { window.players[0].time = 60; });
        await page.waitForFunction(() => document.querySelector('output')?.textContent.startsWith('1:00.0'));
        assert.equal(await page.evaluate(() => window.seeks.length), stopped, 'Closing practice stops looping');
        await page.getByRole('link', { name: 'CN Lyrics home', exact: true }).first().click();
        await page.waitForFunction(() => window.destroyedPlayers === 1);
        assert.deepEqual(writes, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }
  await t.test('a blocked player API offers retry and a direct recording link', async () => {
    const context = await browser.newContext(); const page = await context.newPage();
    let requests = 0;
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname === 'www.youtube.com' && url.pathname === '/iframe_api') { requests++; return route.abort(); }
      if (url.origin === origin) return route.continue();
      if (url.hostname === 'listening-test.supabase.co') return route.fulfill({ json: url.pathname.endsWith('/songs') && url.searchParams.has('slug') ? song : [] });
      return route.abort();
    });
    try {
      await page.goto(origin + '/song/' + song.slug, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Play 练习歌 music video', exact: true }).click();
      await page.getByRole('alert').getByText('Couldn’t load this video.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('link', { name: 'Watch on YouTube', exact: true }).getAttribute('href'), song.youtube_url);
      await page.getByRole('button', { name: 'Retry video', exact: true }).click();
      await page.getByRole('alert').waitFor();
      assert.equal(requests, 2);
      assert.equal(await page.locator('#line-1 rt').count(), 5);
    } finally { await context.close(); }
  });
});
