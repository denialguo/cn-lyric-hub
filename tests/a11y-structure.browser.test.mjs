import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';

const HOST = 'a11y-test.supabase.co';
const song = {
  id: 1, slug: 'a11y-fixture', title_zh: '学习歌曲', title_en: 'Learning Song', artist_en: 'Test Artist', artist_zh: '',
  cover_url: '', tags: ['Nostalgia'], created_at: '2026-01-01T00:00:00Z', bio: 'About it', credits: 'Someone',
  lyrics_chinese: '音乐在这里\n我喜欢音乐', lyrics_pinyin: 'yīn yuè zài zhè lǐ\nwǒ xǐ huān yīn yuè', lyrics_english: 'Music is here\nI like music',
};

test('landmarks, heading order and secondary-text contrast', { timeout: 120_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-a11y-'));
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
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  t.after(() => context.close());
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.hostname !== HOST) return route.abort();
    if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
    return route.fulfill({ json: [] });
  });
  const page = await context.newPage();
  const structure = () => page.evaluate(() => ({
    mains: document.querySelectorAll('main, [role="main"]').length,
    navInMain: Boolean(document.querySelector('main nav, [role="main"] nav')),
    levels: [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(h => h.offsetParent !== null).map(h => Number(h.tagName[1])),
  }));
  const skipsLevel = levels => levels.some((level, i) => i > 0 && level > levels[i - 1] + 1);

  for (const route of [`/song/${song.slug}`, '/faq', '/privacy', '/terms', '/no-such-page']) {
    await page.goto(origin + route, { waitUntil: 'networkidle' });
    await page.locator('h1').first().waitFor();
    const { mains, navInMain, levels } = await structure();
    assert.equal(mains, 1, `${route}: exactly one main landmark`);
    assert.equal(navInMain, false, `${route}: site navigation sits outside main`);
    assert.equal(levels[0], 1, `${route}: starts with h1`);
    assert.ok(!skipsLevel(levels), `${route}: no skipped heading levels (${levels})`);
  }

  // Secondary text: lifted to ≥4.5:1 in dark mode, untouched in light mode.
  await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
  const colour = () => page.evaluate(() => {
    const probe = Object.assign(document.createElement('span'), { className: 'text-slate-500', textContent: 'x' });
    document.body.append(probe);
    const value = getComputedStyle(probe).color; probe.remove(); return value;
  });
  assert.equal(await colour(), 'rgb(112, 131, 160)');
  await page.evaluate(() => document.documentElement.classList.add('light'));
  assert.equal(await colour(), 'rgb(100, 116, 139)');
});
