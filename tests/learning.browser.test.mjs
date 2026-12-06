import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';
import { buildCatalogue } from '../src/lib/catalogue.js';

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
      await context.route('**/*', route => {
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
  for (const width of [1280, 390, 320]) {
    await t.test(`saved songs at ${width}px: persistence, focus containment, navigation and removal`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      const errors = [], writes = [];
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
        if (url.origin === origin) return route.continue();
        if (url.hostname !== 'learning-test.supabase.co') return route.abort();
        if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
        return route.fulfill({ json: [] });
      });
      try {
        await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        await page.getByRole('button', { name: 'Save song', exact: true }).click();
        const saved = page.getByRole('button', { name: 'Saved song', exact: true });
        assert.equal(await saved.getAttribute('aria-pressed'), 'true');
        await page.reload({ waitUntil: 'networkidle' });
        assert.equal(await saved.getAttribute('aria-pressed'), 'true');
        const trigger = page.getByRole('button', { name: 'Saved songs', exact: true });
        await trigger.click();
        const dialog = page.getByRole('dialog', { name: 'Saved songs', exact: true });
        await dialog.waitFor();
        assert.equal(await dialog.getByRole('link', { name: /学习歌曲/ }).count(), 1);
        for (let i = 0; i < 6; i++) {
          await page.keyboard.press('Tab');
          const focus = await page.evaluate(() => ({
            inside: document.querySelector('dialog[open]').contains(document.activeElement),
            documentFocused: document.hasFocus(),
            active: document.activeElement.outerHTML.slice(0, 200),
          }));
          assert.ok(focus.inside || !focus.documentFocused, JSON.stringify(focus));
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: path.join(tmpdir(), `cn-saved-songs-${width}.png`) });
        await page.keyboard.press('Escape');
        assert.equal(await dialog.isVisible(), false);
        assert.equal(await trigger.evaluate(element => element === document.activeElement), true);
        await trigger.click();
        await dialog.getByRole('link', { name: /学习歌曲/ }).click();
        assert.equal(await dialog.isVisible(), false, 'Following a saved song dismisses the library');
        const otherTab = await context.newPage();
        await otherTab.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        assert.equal(await otherTab.getByRole('button', { name: 'Saved song', exact: true }).getAttribute('aria-pressed'), 'true');
        await page.bringToFront();
        await trigger.click();
        await dialog.getByRole('button', { name: 'Remove 学习歌曲 from saved songs', exact: true }).click();
        await dialog.getByText('Use “Save song” on a song you want to revisit.', { exact: true }).waitFor();
        await page.keyboard.press('Escape');
        assert.equal(await page.getByRole('button', { name: 'Save song', exact: true }).getAttribute('aria-pressed'), 'false');
        await otherTab.getByRole('button', { name: 'Save song', exact: true }).waitFor();
        await otherTab.close();
        await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Disabled', 'QuotaExceededError'); }; });
        await page.getByRole('button', { name: 'Save song', exact: true }).click();
        await page.getByText('Couldn’t update saved songs. Browser storage may be full or disabled.', { exact: true }).waitFor();
        assert.equal(await page.getByRole('button', { name: 'Saved song', exact: true }).count(), 0, 'No false saved state when storage fails');
        assert.deepEqual(writes, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }

  for (const width of [1280, 390]) {
    await t.test(`phrase lookup at ${width}px: typed input, selection, retry and stable pagination`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      const errors = [], writes = [], offsets = [];
      let firstAttempts = 0, moreAttempts = 0, releaseMore;
      const moreGate = new Promise(resolve => { releaseMore = resolve; });
      const examples = Array.from({ length: 13 }, (_, i) => ({ ...song, id: i + 100, slug: `example-${i}`, title_zh: `歌曲${i}` }));
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
        if (url.origin === origin) return route.continue();
        if (url.hostname !== 'learning-test.supabase.co') return route.abort();
        if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
        if (url.pathname.endsWith('/songs') && url.searchParams.get('or')?.includes('lyrics_chinese')) {
          const offset = Number(url.searchParams.get('offset') || 0);
          offsets.push(offset);
          if (url.searchParams.get('or').includes('再见') || url.searchParams.get('or').includes('再見')) {
            return route.fulfill({ json: [{ ...song, id: 500, slug: 'goodbye', title_zh: '再见歌曲', lyrics_chinese: '再見', lyrics_pinyin: 'zài jiàn', lyrics_english: 'Goodbye' }] });
          }
          if (offset === 0 && ++firstAttempts === 1) return route.fulfill({ status: 503, json: { message: 'Temporarily unavailable' } });
          if (offset === 12 && ++moreAttempts === 1) {
            return moreGate.then(() => route.fulfill({ status: 503, json: { message: 'Retry this page' } }));
          }
          return route.fulfill({ json: offset === 0 ? examples : [examples[11], { ...song, id: 999, slug: 'last-example', title_zh: '最后歌曲' }] });
        }
        return route.fulfill({ json: [] });
      });
      try {
        await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        const trigger = page.getByRole('button', { name: 'Find a phrase', exact: true });
        await trigger.focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Find a phrase', exact: true });
        const input = dialog.getByRole('textbox', { name: 'Chinese phrase', exact: true });
        await input.fill('music 音乐');
        await dialog.getByRole('button', { name: 'Find', exact: true }).click();
        await dialog.getByRole('alert').getByText('Enter 1–8 Chinese characters.', { exact: true }).waitFor();
        assert.deepEqual(offsets, [], 'Invalid input sends no query');
        await input.fill('音乐');
        await input.evaluate(element => element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
        assert.deepEqual(offsets, [], 'IME confirmation does not submit the partial phrase');
        await dialog.getByRole('button', { name: 'Find', exact: true }).click();
        await dialog.getByRole('button', { name: 'Retry examples', exact: true }).click();
        await dialog.getByRole('link', { name: '歌曲0', exact: true }).waitFor();
        const results = dialog.getByRole('region', { name: 'Songs containing 音乐', exact: true });
        assert.equal(await results.locator('ul > li').count(), 12);
        await dialog.getByRole('button', { name: 'Load more songs', exact: true }).click();
        await dialog.getByRole('status').getByText('Loading more examples…', { exact: true }).waitFor();
        assert.equal(await dialog.getByRole('button', { name: 'Load more songs', exact: true }).count(), 0, 'Pending pages cannot be skipped with repeated clicks');
        releaseMore();
        await dialog.getByRole('button', { name: 'Retry examples', exact: true }).waitFor();
        assert.equal(await results.locator('ul > li').count(), 12, 'Failed page retains earlier examples');
        await dialog.getByRole('button', { name: 'Retry examples', exact: true }).click();
        await dialog.getByRole('link', { name: '最后歌曲', exact: true }).waitFor();
        assert.equal(await results.locator('ul > li').count(), 13, 'Overlapping rows never duplicate');
        assert.deepEqual(offsets, [0, 0, 12, 12], 'Retries request the failed page without skipping');
        await input.fill('再见');
        await dialog.getByRole('button', { name: 'Find', exact: true }).click();
        await dialog.getByRole('link', { name: '再见歌曲', exact: true }).waitFor();
        assert.equal(await dialog.getByRole('link', { name: '歌曲0', exact: true }).count(), 0, 'Changing phrase resets results and paging');
        assert.equal(offsets.at(-1), 0);
        assert.notEqual(await dialog.locator('mark').first().evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 0)', 'Highlights use the themed background instead of unreadable browser yellow');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: path.join(tmpdir(), `cn-phrase-lookup-${width}.png`) });
        await page.keyboard.press('Escape');
        assert.equal(await trigger.evaluate(element => element === document.activeElement), true);
        await page.evaluate(() => {
          const ruby = document.querySelectorAll('#line-1 ruby');
          const range = document.createRange();
          range.setStart(ruby[0].firstChild, 0); range.setEnd(ruby[1].firstChild, 1);
          const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
          document.dispatchEvent(new Event('selectionchange'));
        });
        await page.getByRole('region', { name: 'Selected text', exact: true }).getByRole('button', { name: 'Other songs', exact: true }).click();
        await page.evaluate(() => { getSelection().removeAllRanges(); document.dispatchEvent(new Event('selectionchange')); });
        await dialog.getByRole('region', { name: 'Songs containing 音乐', exact: true }).waitFor();
        assert.equal(await input.inputValue(), '音乐', 'Captured phrase survives losing text selection');
        await dialog.getByRole('link', { name: '歌曲0', exact: true }).waitFor();
        await dialog.locator('a[href*="#line-"]').first().click();
        assert.ok(page.url().includes('/song/example-0#line-1-'));
        assert.equal(await dialog.isVisible(), false, 'Example navigation dismisses lookup');
        assert.deepEqual(writes, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }

  for (const width of [1280, 390]) {
    await t.test(`multilingual search at ${width}px: complete queries, composition events and keyboard recovery`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      const errors = [], writes = [];
      const rows = [
        { ...song, title_zh: '音乐学习歌曲' },
        { ...song, id: 2, slug: 'long-title', title_zh: '', title_en: 'one two three four five six seven' },
        { ...song, id: 3, slug: 'short-title', title_zh: '', title_en: 'one two three four five six' },
      ];
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
        if (url.origin === origin) return route.continue();
        if (url.hostname !== 'learning-test.supabase.co') return route.abort();
        if (url.pathname.endsWith('/songs')) return route.fulfill({ json: url.searchParams.has('slug') ? song : rows });
        return route.fulfill({ json: [] });
      });
      try {
        await page.goto(origin + '/', { waitUntil: 'networkidle' });
        const input = page.getByRole('combobox', { name: 'Search all songs and artists', exact: true });
        await input.fill('one two three four five six seven');
        let list = page.getByRole('listbox', { name: 'Search suggestions', exact: true });
        await list.getByRole('option', { name: 'one two three four five six seven — Test Artist', exact: true }).waitFor();
        assert.equal(await list.getByRole('option', { name: 'one two three four five six — Test Artist', exact: true }).count(), 0);
        await input.fill('one two three four five six completelywrong');
        await page.waitForFunction(() => document.querySelector('[role="combobox"]').getAttribute('aria-expanded') === 'false');
        await input.fill('Learning');
        await list.getByRole('option').first().waitFor();
        await page.keyboard.press('ArrowDown');
        assert.ok(await input.getAttribute('aria-activedescendant'));
        await input.dispatchEvent('compositionstart', { data: '' });
        await input.fill('音乐');
        assert.equal(new URL(page.url()).searchParams.get('q'), 'Learning', 'Uncommitted IME text never changes the catalogue query');
        assert.equal(await input.getAttribute('aria-expanded'), 'false');
        assert.equal(await input.getAttribute('aria-activedescendant'), null, 'Hidden suggestions are not exposed as active');
        await input.evaluate(element => {
          for (const key of ['ArrowDown', 'Enter', 'Escape']) element.dispatchEvent(new KeyboardEvent('keydown', { key, isComposing: true, bubbles: true, cancelable: true }));
        });
        assert.equal(new URL(page.url()).pathname, '/', 'IME candidate keys cannot choose a song');
        await input.evaluate(element => {
          element.dispatchEvent(new CompositionEvent('compositionend', { data: '音乐', bubbles: true }));
          // Safari can deliver the confirmation key after compositionend with isComposing=false.
          element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        });
        await page.waitForFunction(() => new URL(location.href).searchParams.get('q') === '音乐');
        await list.getByRole('option').first().waitFor();
        assert.equal(new URL(page.url()).pathname, '/');
        await page.getByRole('button', { name: 'Clear search', exact: true }).click();
        assert.equal(await input.inputValue(), '');
        assert.equal(await input.evaluate(element => document.activeElement === element), true);
        assert.equal(await input.getAttribute('aria-activedescendant'), null);
        await input.fill('Learning');
        await list.getByRole('option').first().waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: path.join(tmpdir(), `cn-search-${width}.png`) });
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('Enter');
        await page.waitForURL(`**/song/${song.slug}`);
        assert.deepEqual(writes, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }

  for (const width of [1280, 390]) {
    await t.test(`topic discovery at ${width}px: song links, paging, scoped search, retries and history`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      const errors = [], writes = [], requests = [];
      const taggedSong = { ...song, tags: ['Friendship'] };
      const rows = [
        ...Array.from({ length: 40 }, (_, i) => ({ ...song, id: 100 + i, slug: `friendship-${i}`, title_zh: '', title_en: `Friendship ${i}`, tags: ['Friendship'] })),
        { ...song, id: 200, slug: 'family-a', title_zh: '', title_en: 'Shared home', tags: ['Family, (Home)'] },
        { ...song, id: 201, slug: 'family-b', title_zh: '', title_en: 'Shared family', tags: ['Family, (Home)'] },
        { ...song, id: 202, slug: 'outside-topic', title_zh: '', title_en: 'Shared elsewhere', tags: ['Other'] },
      ];
      let failFamily = true;
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
        if (url.origin === origin && url.pathname === '/catalogue.json') return route.fulfill({ json: buildCatalogue(rows) });
        if (url.origin === origin) return route.continue();
        if (url.hostname !== 'learning-test.supabase.co') return route.abort();
        if (!url.pathname.endsWith('/songs')) return route.fulfill({ json: [] });
        if (url.searchParams.has('slug')) return route.fulfill({ json: taggedSong });
        let matches = rows;
        const tags = url.searchParams.get('tags');
        if (tags) {
          const topic = tags === 'cs.{"Family, (Home)"}' ? 'Family, (Home)' : 'Friendship';
          requests.push({ tags, limit: Number(url.searchParams.get('limit')) });
          if (topic === 'Family, (Home)' && failFamily) { failFamily = false; return route.fulfill({ status: 503, json: { message: 'Unavailable' } }); }
          matches = matches.filter(row => row.tags.includes(topic));
        }
        const ids = url.searchParams.get('id');
        if (ids?.startsWith('in.')) matches = matches.filter(row => ids.slice(4, -1).split(',').includes(String(row.id)));
        const offset = Number(url.searchParams.get('offset') || 0), limit = Number(url.searchParams.get('limit') || 1000);
        return route.fulfill({ json: matches.slice(offset, offset + limit) });
      });
      try {
        await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        await page.getByRole('link', { name: '#Friendship', exact: true }).click();
        await page.getByRole('heading', { name: 'Friendship songs', exact: true }).waitFor();
        const library = page.locator('section[aria-labelledby="library-heading"]');
        await library.locator('a[href="/song/friendship-35"]').first().waitFor();
        assert.equal(await library.locator('a[aria-label^="Read "]').count(), 36);
        await library.getByRole('button', { name: /Load More|Load more/ }).click();
        await library.locator('a[href="/song/friendship-39"]').first().waitFor();
        assert.equal(await library.locator('a[aria-label^="Read "]').count(), 40);
        assert.equal(requests.at(-1).limit, 73);
        const select = page.getByLabel('Topic or style', { exact: true });
        await select.selectOption('Family, (Home)');
        assert.equal(new URL(page.url()).searchParams.get('topic'), 'Friendship', 'Changing selection alone does not navigate');
        await page.getByRole('button', { name: 'Explore', exact: true }).click();
        await page.getByRole('button', { name: 'Try again', exact: true }).click();
        await library.locator('a[href="/song/family-a"]').first().waitFor();
        assert.equal(requests.at(-1).limit, 37, 'Changing topic resets pagination before requesting');
        assert.equal(requests.at(-1).tags, 'cs.{"Family, (Home)"}', 'Punctuation stays in an exact array filter');
        assert.equal(await library.locator('a[aria-label^="Read "]').count(), 2);
        const input = page.getByRole('combobox', { name: /Search/ });
        await input.fill('Shared');
        await library.locator('a[href="/song/family-b"]').first().waitFor();
        await page.waitForFunction(() => document.querySelectorAll('#song-search + button').length > 0);
        const suggestions = page.getByRole('listbox', { name: 'Search suggestions', exact: true });
        await suggestions.getByRole('option').first().waitFor();
        assert.equal(await suggestions.getByRole('option').count(), 2);
        assert.equal(await library.locator('a[href="/song/outside-topic"]').count(), 0);
        assert.equal(new URL(page.url()).searchParams.get('topic'), 'Family, (Home)');
        await page.screenshot({ path: path.join(tmpdir(), `cn-topics-${width}.png`) });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.reload({ waitUntil: 'networkidle' });
        assert.equal(await select.inputValue(), 'Family, (Home)');
        await page.getByRole('button', { name: 'Clear search', exact: true }).click();
        await page.getByRole('heading', { name: 'Family, (Home) songs', exact: true }).waitFor();
        await page.getByRole('button', { name: 'Clear topic', exact: true }).click();
        await page.getByRole('heading', { name: 'All Songs', exact: true }).waitFor();
        await page.goBack();
        await page.getByRole('heading', { name: 'Family, (Home) songs', exact: true }).waitFor();
        assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://cnlyrics.app/');
        assert.equal(await page.locator('meta[name="robots"][content*="noindex"]').count(), 0);
        assert.deepEqual(writes, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }

  for (const width of [1280, 390]) {
    await t.test(`print study sheets at ${width}px: options, source positions, scripts and print styling`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      const page = await context.newPage();
      const errors = [], writes = [];
      await page.addInitScript(() => localStorage.setItem('prefs_learning-fixture', JSON.stringify({
        0: { original_line: '音乐在这里', content: 'My study translation' },
        3: { original_line: 'Old edited lyric', content: 'Stale translation must not appear' },
      })));
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method());
        if (url.origin === origin) return route.continue();
        if (url.hostname !== 'learning-test.supabase.co') return route.abort();
        if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
        return route.fulfill({ json: [] });
      });
      try {
        await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        const sheet = page.locator('[data-print-lyrics]');
        assert.equal(await sheet.isVisible(), false, 'Study sheet stays out of normal reading and keyboard navigation');
        const before = await page.locator('#prerender-data').textContent();
        const trigger = page.getByRole('button', { name: 'Print lyrics', exact: true });
        await trigger.click();
        const dialog = page.getByRole('dialog', { name: 'Print lyrics', exact: true });
        await dialog.getByRole('checkbox', { name: 'Include English', exact: true }).uncheck();
        await dialog.getByRole('checkbox', { name: 'Leave space for notes', exact: true }).check();
        await page.evaluate(() => { window.printCalls = 0; window.print = () => { window.printCalls++; }; });
        await dialog.getByRole('button', { name: 'Print / Save PDF', exact: true }).click();
        assert.equal(await page.evaluate(() => window.printCalls), 1, 'Print opens only after the explicit user action');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: path.join(tmpdir(), `cn-print-options-${width}.png`) });
        await page.setViewportSize({ width: 794, height: 1123 });
        await page.emulateMedia({ media: 'print' });
        assert.equal(await sheet.isVisible(), true);
        assert.equal(await page.locator('#root').isVisible(), false, 'Navigation, player and discussion do not consume printed pages');
        assert.deepEqual(await sheet.locator('.print-original').allTextContents(), ['音乐在这里', 'Hello', '我喜欢音乐']);
        assert.equal(await sheet.locator('.print-pinyin').count(), 2);
        assert.equal(await sheet.locator('.print-english').count(), 0);
        assert.equal(await sheet.locator('.print-notes').count(), 3);
        assert.equal(await sheet.locator('.print-stanza').count(), 1);
        assert.deepEqual(await sheet.locator('.print-line').evaluateAll(elements => elements.map(element => element.value)), [1, 2, 4]);
        assert.equal(await sheet.getByRole('link').getAttribute('href'), `https://cnlyrics.app/song/${song.slug}`);
        assert.equal(await sheet.evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)');
        assert.equal(await page.locator('html').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)', 'Dark theme cannot fill unused paper with black');
        assert.equal(await page.locator('body').evaluate(element => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)');
        assert.equal(await sheet.locator('.print-line').first().evaluate(element => getComputedStyle(element).breakInside), 'avoid');
        await page.screenshot({ path: path.join(tmpdir(), `cn-study-sheet-${width}.png`), fullPage: true });
        await page.emulateMedia({ media: 'screen' });
        await dialog.getByRole('checkbox', { name: 'Include English', exact: true }).check();
        await dialog.getByRole('checkbox', { name: 'Include pinyin', exact: true }).uncheck();
        await dialog.getByRole('checkbox', { name: 'Leave space for notes', exact: true }).uncheck();
        await page.emulateMedia({ media: 'print' });
        assert.equal(await sheet.locator('.print-pinyin').count(), 0);
        assert.equal(await sheet.locator('.print-english').count(), 2);
        assert.deepEqual(await sheet.locator('.print-english').allTextContents(), ['My study translation', 'I like music'], 'Chosen translations print only while their source text matches');
        assert.equal(await sheet.locator('.print-notes').count(), 0);
        assert.equal(await sheet.getByText('Hello', { exact: true }).count(), 1);
        await page.emulateMedia({ media: 'screen' });
        await page.keyboard.press('Escape');
        assert.equal(await trigger.evaluate(element => document.activeElement === element), true);
        await page.getByRole('button', { name: 'Switch to Traditional Chinese', exact: true }).click();
        await page.emulateMedia({ media: 'print' });
        assert.ok((await sheet.locator('.print-original').first().textContent()).includes('音樂'));
        assert.equal(await page.locator('#prerender-data').textContent(), before, 'Printing never rewrites source data');
        await page.emulateMedia({ media: 'screen' });
        assert.equal(await sheet.isVisible(), false);
        assert.equal(await page.locator('#root').isVisible(), true);
        assert.deepEqual(writes, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }

});
