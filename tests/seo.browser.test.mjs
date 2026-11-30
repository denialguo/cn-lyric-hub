import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';
import { HOME_TITLE, SITE_NAME } from '../src/lib/pageMeta.js';

// The head fields that must be identical before and after hydration.
const readHead = page => page.evaluate(() => {
  const meta = selector => document.querySelector(selector)?.content;
  return {
    title: document.title,
    description: meta('meta[name="description"]'),
    ogTitle: meta('meta[property="og:title"]'),
    ogDescription: meta('meta[property="og:description"]'),
    siteName: meta('meta[property="og:site_name"]'),
    twitterTitle: meta('meta[name="twitter:title"]'),
    twitterDescription: meta('meta[name="twitter:description"]'),
    ogTitles: document.querySelectorAll('meta[property="og:title"]').length,
    siteNames: document.querySelectorAll('meta[property="og:site_name"]').length,
    webSites: [...document.querySelectorAll('script[type="application/ld+json"]')].filter(s => JSON.parse(s.textContent)['@type'] === 'WebSite').length,
  };
});
// Same URL with JavaScript off = the raw prerendered HTML.
async function prerenderedHead(browser, url) {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(url);
    return await readHead(page);
  } finally { await context.close(); }
}


const artist = '测试歌手';
const song = {
  id: 1, slug: 'seo-test-song', title_zh: '测试歌曲', title_en: '',
  artist_en: artist, artist_zh: '', cover_url: 'https://covers.test/album.jpg', tags: [],
  lyrics_chinese: '音乐在这里', lyrics_pinyin: 'yīn yuè zài zhè lǐ', lyrics_english: 'Music is here',
  created_at: '2026-01-01T00:00:00Z',
  // Unbroken source URLs used to force horizontal scrolling on phones.
  bio: 'Source: https://example.test/' + 'reference'.repeat(80),
  credits: 'Reference: https://example.test/' + 'credits'.repeat(80),
};

test('rendered public pages survive failed requests without hiding content or adding noindex', { timeout: 120_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-lyric-seo-'));
  let server, browser;
  t.after(async () => {
    await browser?.close();
    if (server) await new Promise(resolve => server.httpServer.close(resolve));
    await rm(outDir, { recursive: true, force: true });
  });

  // Build the real app with a fake API origin. No production data or credentials.
  await build({
    logLevel: 'error',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://seo-test.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('seo-test-anon-key'),
    },
    build: { outDir, emptyOutDir: true },
  });
  const template = await readFile(path.join(outDir, 'index.html'), 'utf8');
  const catalogueSongs = Array.from({ length: 205 }, (_, id) => ({ ...song, id, slug: id ? `fixture-${id}` : song.slug }));
  const generated = await prerender.cataloguePages(template, catalogueSongs);
  await writeFile(path.join(outDir, 'catalogue.json'), JSON.stringify(generated.catalogue));
  for (const [route, html] of generated.pages) {
    const file = path.join(outDir, `${route}.html`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, html);
  }
  const pages = [
    { type: 'song', route: `/song/${song.slug}`, html: prerender.songPage(template, song) },
    { type: 'artist', route: `/artist/${encodeURIComponent(artist)}`, html: prerender.artistPage(template, artist, [song]) },
  ];
  for (const page of pages) {
    const file = path.join(outDir, `${decodeURIComponent(page.route)}.html`);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, page.html);
  }
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();

  await t.test('catalogue navigation works without JavaScript', async () => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    try {
      await page.goto(origin + '/');
      await page.getByRole('link', { name: 'Song directory', exact: true }).click();
      assert.equal(await page.locator('a[href^="/song/"]').count(), 100);
      await page.getByRole('link', { name: 'Next page', exact: true }).click();
      assert.equal(new URL(page.url()).pathname, '/songs/2');
      await page.getByRole('link', { name: 'Next page', exact: true }).click();
      assert.equal(await page.locator('a[href^="/song/"]').count(), 5);
      await page.getByRole('link', { name: 'Artist directory', exact: true }).click();
      await page.getByRole('link', { name: artist, exact: false }).click();
      assert.equal(await page.locator(`a[href="/song/${song.slug}"]`).count(), 1);
    } finally { await context.close(); }
  });

  await t.test('React preserves directory links, pagination and canonicals on desktop and mobile', async () => {
    for (const width of [1280, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.route('**/*', request => new URL(request.request().url()).origin === origin ? request.continue() : request.abort());
        await page.goto(origin + '/songs', { waitUntil: 'networkidle' });
        await page.getByRole('navigation', { name: 'Main', exact: true }).waitFor();
        assert.equal(await page.locator('img:not([alt])').count(), 0, 'Every rendered image has an explicit alternative');
        assert.equal(await page.locator('a[href^="/song/"]').count(), 100);
        await page.getByRole('link', { name: 'Next page', exact: true }).click();
        await page.getByText('Page 2 of 3', { exact: true }).waitFor();
        await page.waitForFunction(() => document.querySelector('link[rel="canonical"]')?.href.endsWith('/songs/2'));
        assert.equal(await page.locator('link[rel="canonical"]').count(), 1);
        assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://cnlyrics.app/songs/2');
        assert.equal(await page.locator('meta[name="robots"][content*="noindex"]').count(), 0);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await page.evaluate(() => window.scrollY), 0);
        await page.screenshot({ path: path.join(tmpdir(), `cn-catalogue-${width}.png`), fullPage: false });
        await page.getByRole('link', { name: 'Artist directory', exact: true }).click();
        await page.getByRole('heading', { name: 'Chinese Music Artists', exact: true }).waitFor();
        assert.equal(await page.locator('a[href^="/artist/"]').count(), 1);
        await page.getByRole('navigation', { name: 'Catalogue', exact: true }).getByRole('link', { name: 'Home', exact: true }).click();
        await page.getByRole('heading', { name: 'Explore the catalogue', exact: true }).waitFor();
        await page.locator('#catalogue-heading').scrollIntoViewIfNeeded();
        await page.locator('section[aria-labelledby="catalogue-heading"] a[href^="/song/"]').first().waitFor();
        assert.equal(await page.locator('section[aria-labelledby="catalogue-heading"] a[href^="/song/"]').count(), 6);
        await page.evaluate(() => {
          history.pushState({}, '', '/songs/999');
          window.dispatchEvent(new PopStateEvent('popstate'));
        });
        await page.getByRole('heading', { name: 'Page not found', exact: true }).waitFor();
        await page.waitForFunction(() => [...document.querySelectorAll('meta[name="robots"]')].some(tag => tag.content.includes('noindex')));
        assert.deepEqual(errors, []);
      } finally { await page.close(); }
    }
  });

  await t.test('homepage head: hydrated matches prerender, one WebSite node', async () => {
    const page = await browser.newPage();
    try {
      await page.route('**/*', request => new URL(request.request().url()).origin === origin ? request.continue() : request.abort());
      await page.goto(origin + '/', { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Explore the catalogue', exact: true }).waitFor();
      await page.waitForTimeout(300);
      const hydrated = await readHead(page);
      assert.equal(hydrated.title, HOME_TITLE);
      assert.equal(hydrated.webSites, 1);
      assert.equal(hydrated.ogTitles, 1);
      assert.deepEqual(hydrated, await prerenderedHead(browser, origin + '/'));
    } finally { await page.close(); }
  });

  for (const { type, route } of pages) {
    // credit-only: an artist with no artists row ("A & B" credits), matched through the songs' credit columns.
    for (const mode of type === 'artist' ? ['abort', '503', 'empty', 'fresh', 'credit-only'] : ['abort', '503', 'empty', 'fresh']) {
      await t.test(`${type}: ${mode}`, async () => {
        const page = await browser.newPage();
        try {
          let requests = 0;
          const errors = [];
          page.on('pageerror', error => errors.push(error.message));
          await page.route('**/*', request => {
            const url = new URL(request.request().url());
            if (url.origin === origin) return request.continue();
            if (url.hostname !== 'seo-test.supabase.co') return request.abort();
            requests++;
            if (mode === 'abort') return request.abort();
            if (mode === '503') return request.fulfill({ status: 503, json: { message: 'Unavailable' } });
            let rows = [];
            if (mode === 'fresh') {
              const fresh = { ...song, title_zh: '更新的歌曲', lyrics_chinese: '新的音乐', lyrics_pinyin: 'xīn de yīn yuè' };
              if (url.pathname.endsWith('/songs')) rows = [fresh];
              if (url.pathname.endsWith('/artists')) rows = [{ id: 'artist-id', name_en: artist }];
              if (url.pathname.endsWith('/song_artists')) rows = [{ songs: fresh }];
            }
            if (mode === 'credit-only' && url.pathname.endsWith('/songs')) rows = [{ ...song, title_zh: '更新的歌曲' }];
            return request.fulfill({ json: rows });
          });
          await page.goto(origin + route, { waitUntil: 'networkidle' });
          // Head updates are deferred by Helmet. Wait for the real page to mount.
          // Prerendered and hydrated titles now match, so wait on the mounted app instead.
          await page.getByRole('navigation', { name: 'Main', exact: true }).waitFor();
        assert.equal(await page.locator('img:not([alt])').count(), 0, 'Every rendered image has an explicit alternative');
          if (mode === 'empty') {
            await page.waitForFunction(() => [...document.querySelectorAll('meta[name="robots"]')].some(tag => tag.content.includes('noindex')));
            assert.equal(await page.locator(type === 'song' ? 'ruby' : 'article').count(), 0);
          } else {
            if (type === 'song') {
              const characters = await page.locator('ruby').evaluateAll(nodes => nodes.map(node => node.firstChild.textContent).join(''));
              assert.equal(characters, mode === 'fresh' ? '新的音乐' : song.lyrics_chinese);
              assert.ok(await page.getByRole('button', { name: 'Appearance', exact: true }).isVisible());
            } else {
              const label = mode === 'fresh' || mode === 'credit-only' ? '更新的歌曲' : song.title_zh;
              assert.ok(await page.getByRole('link', { name: `Read ${label}`, exact: true }).isVisible());
              // Artist hub header (Nov 21 redesign): "1 song · 1 / 1 translated".
              assert.match(await page.locator('body').innerText(), /\b1 song\b/);
            }
            const robots = await page.locator('meta[name="robots"]').evaluateAll(nodes => nodes.map(node => node.content));
            assert.ok(robots.every(value => !/noindex/i.test(value)), robots.join(', '));
            assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), `https://cnlyrics.app${route}`);
            assert.doesNotMatch(await page.locator('head').innerHTML(), /cnlyrichub\.vercel\.app/);
            if (mode === 'abort') {
              // Hydrated head == prerendered head, with no duplicated tags left behind.
              await page.waitForTimeout(300);
              const hydrated = await readHead(page);
              assert.deepEqual(hydrated, await prerenderedHead(browser, origin + route));
              assert.equal(hydrated.ogTitles, 1);
              assert.equal(hydrated.siteNames, 1);
              assert.equal(hydrated.siteName, SITE_NAME);
              assert.equal(hydrated.ogTitle, hydrated.title);
              assert.equal(hydrated.twitterTitle, hydrated.title);
              assert.equal(hydrated.twitterDescription, hydrated.description);
              assert.doesNotMatch(await page.locator('head').innerHTML(), /CN Lyric Hub/);
            }
          }
          if (type === 'song' && mode === 'abort') {
            // The prerendered hero holds the LCP image. React's hero must not be larger (a new,
            // later LCP) or moved (a visible jump), so both render at one size and position.
            const heroBox = target => target.locator('[data-song-hero]').evaluate(node => {
              const { width, height, top } = node.getBoundingClientRect();
              return [width, height, top].map(Math.round);
            });
            for (const width of [1280, 390]) {
              await page.setViewportSize({ width, height: 844 });
              const staticContext = await browser.newContext({ javaScriptEnabled: false, viewport: { width, height: 844 } });
              try {
                const staticPage = await staticContext.newPage();
                await staticPage.goto(origin + route);
                assert.deepEqual(await heroBox(staticPage), await heroBox(page), `hero box at ${width}px`);
                if (width === 390) {
                  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'long source URLs must wrap on mobile after React mounts');
                  assert.ok(await staticPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'long source URLs must wrap in the initial HTML');
                }
              } finally { await staticContext.close(); }
            }
          }
          assert.ok(requests > 0, 'The rendered app must actually attempt its API request');
          assert.deepEqual(errors, []);

          // A snapshot must not leak into another URL during client navigation.
          if (mode === 'abort') {
            const missingRoute = `/${type}/no-snapshot`;
            await page.evaluate(route => {
              history.pushState({}, '', route);
              window.dispatchEvent(new PopStateEvent('popstate'));
            }, missingRoute);
            await page.getByText(type === 'song' ? 'Couldn’t load the lyrics' : 'Couldn’t load the songs.', { exact: true }).waitFor();
            await page.waitForLoadState('networkidle');
            assert.equal(await page.locator(type === 'song' ? 'ruby' : 'article').count(), 0);
            assert.doesNotMatch(await page.locator('body').innerText(), /We don't have any songs/);
            assert.equal(await page.locator('meta[name="robots"][content*="noindex"]').count(), 0);
          }
        } finally {
          await page.close();
        }
      });
    }
  }
  await t.test('account, submission review, public avatars and artist search render explicit alternatives', async () => {
    const context = await browser.newContext();
    const user = { id: '00000000-0000-4000-8000-000000000001', email: 'fixture@example.test', is_anonymous: false, user_metadata: {} };
    const profile = { id: user.id, username: 'fixture', display_name: 'Fixture', avatar_url: 'https://covers.test/avatar.jpg', role: 'admin' };
    const submission = { ...song, id: 'submission-id', cover_url: 'https://covers.test/submission.jpg', status: 'pending' };
    await context.addInitScript(session => localStorage.setItem('sb-seo-test-auth-token', JSON.stringify(session)), {
      access_token: 'fixture-token', refresh_token: 'fixture-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user,
    });
    const page = await context.newPage();
    await page.route('**/*', route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === origin) return route.continue();
      if (request.resourceType() === 'image') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>' });
      if (url.hostname !== 'seo-test.supabase.co') return route.abort();
      assert.ok(['GET', 'HEAD'].includes(request.method()), 'Image audits must never mutate account data');
      if (url.pathname.endsWith('/profiles')) return route.fulfill({ json: url.searchParams.has('username') ? { ...profile, username: null, display_name: null } : profile });
      if (url.pathname.endsWith('/song_submissions')) return route.fulfill({ json: [submission] });
      if (url.pathname.endsWith('/songs')) return route.fulfill({ json: [song] });
      if (url.pathname.endsWith('/artists')) return route.fulfill({ json: [{ id: 'artist-id', name_en: 'Fixture Artist', avatar_url: profile.avatar_url }] });
      return route.fulfill({ json: [] });
    });
    try {
      for (const route of ['/profile', '/user/fixture', '/admin', '/add']) {
        await page.goto(origin + route, { waitUntil: 'networkidle' });
        if (route === '/add') {
          await page.getByPlaceholder('Search for artist...').fill('Fixture');
          await page.getByRole('button', { name: 'Fixture Artist', exact: true }).waitFor();
        }
        assert.ok(await page.locator('img').count() > 0, `Images must render on ${route}`);
        assert.equal(await page.locator('img:not([alt])').count(), 0, route);
        if (route === '/profile') assert.equal(await page.locator('img[src="https://covers.test/submission.jpg"]').getAttribute('alt'), '');
        if (route === '/user/fixture') assert.equal(await page.getByAltText('Member profile photo', { exact: true }).count(), 1);
      }
    } finally { await context.close(); }
  });

});
