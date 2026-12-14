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

const cantoneseSong = {
  ...song, id: 88, slug: 'cantonese-fixture', title_zh: '廣東歌',
  lyrics_chinese: '行街銀行音樂\nHello\n\n香𠮷港\nㄒ一ㄌㄚ，一個',
  lyrics_pinyin: 'xíng jiē yín háng yīn yuè\nHello\n\nxiāng jí gǎng\nㄒ一ㄌㄚ，yī gè',
  lyrics_english: 'Shopping, banks and music\nHello\n\nHong Kong\nSolfège, one',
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
  }, build: { outDir, emptyOutDir: true, manifest: true } });
  const template = await readFile(path.join(outDir, 'index.html'), 'utf8');
  const assets = JSON.parse(await readFile(path.join(outDir, '.vite/manifest.json'), 'utf8'));
  const jyutpingAsset = Object.entries(assets).find(([name]) => name.includes('/to-jyutping/'))?.[1].file;
  assert.ok(jyutpingAsset, 'The optional Cantonese dictionary is a separately emitted chunk');
  await mkdir(path.join(outDir, 'song'));
  await writeFile(path.join(outDir, `song/${song.slug}.html`), prerender.songPage(template, song));
  await writeFile(path.join(outDir, `song/${cantoneseSong.slug}.html`), prerender.songPage(template, cantoneseSong));
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();

  for (const width of [1280, 390]) {
    await t.test(`reading recall at ${width}px: hints, accessibility, persistence and source integrity`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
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
        // Pinyin and English visibility live in the Appearance panel.
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        const pinyin = page.getByRole('switch', { name: 'Show pinyin', exact: true });
        const english = page.getByRole('switch', { name: 'Show English', exact: true });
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
        await page.getByRole('button', { name: 'Close appearance', exact: true }).click();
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
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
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
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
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
        const trigger = page.getByRole('button', { name: 'Your library', exact: true });
        await trigger.click();
        const dialog = page.getByRole('dialog', { name: 'Your library', exact: true });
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
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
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
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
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
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
      const page = await context.newPage();
      const errors = [], writes = [], requests = [];
      const taggedSong = { ...song, tags: ['Friendship'] };
      const rows = [
        ...Array.from({ length: 40 }, (_, i) => ({ ...song, id: 100 + i, slug: `friendship-${i}`, title_zh: '', title_en: `Friendship ${i}`, tags: ['Friendship'] })),
        { ...song, id: 200, slug: 'family-a', title_zh: '', title_en: 'Shared home', tags: [' Family, (Home) '] },
        { ...song, id: 201, slug: 'family-b', title_zh: '', title_en: 'Shared family', tags: [' Family, (Home) '] },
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
          const topic = tags === 'cs.{" Family, (Home) "}' ? ' Family, (Home) ' : 'Friendship';
          requests.push({ tags, limit: Number(url.searchParams.get('limit')) });
          if (topic === ' Family, (Home) ' && failFamily) { failFamily = false; return route.fulfill({ status: 503, json: { message: 'Unavailable' } }); }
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
        await select.selectOption(' Family, (Home) ');
        assert.equal(new URL(page.url()).searchParams.get('topic'), 'Friendship', 'Changing selection alone does not navigate');
        await page.getByRole('button', { name: 'Explore', exact: true }).click();
        await page.getByRole('button', { name: 'Try again', exact: true }).click();
        await library.locator('a[href="/song/family-a"]').first().waitFor();
        assert.equal(requests.at(-1).limit, 37, 'Changing topic resets pagination before requesting');
        assert.equal(requests.at(-1).tags, 'cs.{" Family, (Home) "}', 'Punctuation stays in an exact array filter');
        assert.equal(await library.locator('a[aria-label^="Read "]').count(), 2);
        const input = page.getByRole('combobox', { name: /Search/ });
        await input.fill('Shared');
        await library.locator('a[href="/song/family-b"]').first().waitFor();
        await page.waitForFunction(() => document.querySelectorAll('#song-search + button').length > 0);
        const suggestions = page.getByRole('listbox', { name: 'Search suggestions', exact: true });
        await suggestions.getByRole('option').first().waitFor();
        assert.equal(await suggestions.getByRole('option').count(), 2);
        assert.equal(await library.locator('a[href="/song/outside-topic"]').count(), 0);
        assert.equal(new URL(page.url()).searchParams.get('topic'), ' Family, (Home) ');
        await page.screenshot({ path: path.join(tmpdir(), `cn-topics-${width}.png`) });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.reload({ waitUntil: 'networkidle' });
        assert.equal(await select.inputValue(), ' Family, (Home) ');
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
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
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
        await page.locator('summary', { hasText: 'Study tools' }).locator('xpath=..').evaluate(node => { node.open = true; });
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

  for (const width of [1280, 390]) {
    await t.test(`vocabulary notebook at ${width}px: context, editing, backups, exports and concurrent edits`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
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
        const sourceBefore = await page.locator('#prerender-data').textContent();
        const actions = page.getByRole('button', { name: 'Actions for line 1', exact: true });
        await actions.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Tab');
        assert.equal(await page.getByRole('button', { name: 'Save to notebook', exact: true }).evaluate(element => element === document.activeElement), true);
        await page.keyboard.press('Enter');
        let editor = page.getByRole('dialog', { name: 'Save to notebook', exact: true });
        await editor.getByLabel('Word or line', { exact: true }).fill('音乐');
        await editor.getByLabel('Your notes (optional)', { exact: true }).fill('A "music" phrase\n个人笔记 <b>not HTML</b>');
        await editor.getByRole('button', { name: 'Save entry', exact: true }).click();
        assert.equal(await actions.evaluate(element => element === document.activeElement), true);
        await page.getByRole('button', { name: 'Your library', exact: true }).click();
        const library = page.getByRole('dialog', { name: 'Your library', exact: true });
        await library.getByRole('button', { name: 'Vocabulary', exact: true }).click();
        let notebook = page.getByRole('region', { name: 'Vocabulary notebook', exact: true });
        await notebook.getByRole('heading', { name: '音乐', exact: true }).waitFor();
        assert.equal(await notebook.locator('b').count(), 0, 'Personal notes render as plain text');
        const source = notebook.getByRole('link', { name: /Source line/ });
        assert.match(await source.getAttribute('href'), /^\/song\/learning-fixture#line-1-/);
        await notebook.getByRole('button', { name: 'Edit entry', exact: true }).click();
        editor = page.getByRole('dialog', { name: 'Edit notebook entry', exact: true });
        assert.ok((await editor.getByLabel('Your notes (optional)', { exact: true }).inputValue()).includes('<b>not HTML</b>'));
        await editor.getByLabel('Your notes (optional)', { exact: true }).fill('Edited note\nwith a tab\there and "quotes"');
        await editor.getByRole('button', { name: 'Save entry', exact: true }).click();
        const find = notebook.getByRole('searchbox', { name: 'Find saved words or lines', exact: true });
        await find.fill('不存在'); await notebook.getByRole('status').getByText('No matching entries.', { exact: true }).waitFor();
        await find.fill('音樂'); await notebook.getByRole('heading', { name: '音乐', exact: true }).waitFor();
        const ankiDownload = page.waitForEvent('download');
        await notebook.getByRole('button', { name: 'Export all for Anki', exact: true }).click();
        const tsv = await readFile(await (await ankiDownload).path(), 'utf8');
        assert.ok(tsv.startsWith('#separator:Tab\n#html:false\n#columns:Front\tBack\n'));
        assert.ok(tsv.includes('Edited note\nwith a tab\there and ""quotes""'));
        assert.ok(tsv.includes('https://cnlyrics.app/song/learning-fixture#line-1-'));
        await writeFile(path.join(tmpdir(), `cn-notebook-export-${width}.tsv`), tsv);
        const backupDownload = page.waitForEvent('download');
        await notebook.getByRole('button', { name: 'Download backup', exact: true }).click();
        const backup = await readFile(await (await backupDownload).path(), 'utf8');
        const saved = JSON.parse(backup).notes[0];
        assert.equal(saved.original, '音乐在这里');
        assert.equal(saved.pinyin, 'yīn yuè zài zhè lǐ');
        assert.equal(saved.english, 'Music is here');
        const otherTab = await context.newPage();
        await otherTab.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
        await otherTab.getByRole('button', { name: 'Your library', exact: true }).click();
        await otherTab.getByRole('button', { name: 'Vocabulary', exact: true }).click();
        const otherNotebook = otherTab.getByRole('region', { name: 'Vocabulary notebook', exact: true });
        await otherNotebook.getByRole('heading', { name: '音乐', exact: true }).waitFor();
        await page.bringToFront();
        await notebook.getByRole('button', { name: 'Remove 音乐 from notebook', exact: true }).click();
        await otherNotebook.getByText('Save a phrase or use a line’s actions to start your notebook.', { exact: true }).waitFor();
        await notebook.getByLabel('Import backup', { exact: true }).focus();
        assert.ok(await notebook.getByLabel('Import backup', { exact: true }).evaluate(element => parseFloat(getComputedStyle(element.parentElement).outlineWidth) >= 2), 'File import has a visible keyboard focus indicator');
        await notebook.getByLabel('Import backup', { exact: true }).setInputFiles({ name: 'notebook.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
        await notebook.getByRole('heading', { name: '音乐', exact: true }).waitFor();
        const beforeInvalid = await page.evaluate(() => localStorage.getItem('lyric-notebook'));
        await notebook.getByLabel('Import backup', { exact: true }).setInputFiles({ name: 'notebook.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
        await page.getByText('0 entries added; 1 existing entry kept', { exact: true }).waitFor();
        await notebook.getByLabel('Import backup', { exact: true }).setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('invalid') });
        await notebook.getByRole('alert').getByText('This backup isn’t a valid CN Lyrics notebook. No notes were changed.', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => localStorage.getItem('lyric-notebook')), beforeInvalid);
        await notebook.getByRole('button', { name: 'Edit entry', exact: true }).click();
        editor = page.getByRole('dialog', { name: 'Edit notebook entry', exact: true });
        await editor.getByLabel('Your notes (optional)', { exact: true }).fill('Stale edit');
        await otherNotebook.getByRole('button', { name: 'Edit entry', exact: true }).click();
        const otherEditor = otherTab.getByRole('dialog', { name: 'Edit notebook entry', exact: true });
        await otherEditor.getByLabel('Your notes (optional)', { exact: true }).fill('From another tab');
        await otherEditor.getByRole('button', { name: 'Save entry', exact: true }).click();
        await editor.getByRole('button', { name: 'Save entry', exact: true }).click();
        await editor.getByRole('alert').getByText('This entry changed or was removed in another tab. Your notebook has been kept. Copy your edits before closing.', { exact: true }).waitFor();
        await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
        await notebook.getByText('From another tab', { exact: true }).waitFor();
        await otherTab.close();
        await notebook.getByRole('button', { name: 'Edit entry', exact: true }).click();
        editor = page.getByRole('dialog', { name: 'Edit notebook entry', exact: true });
        await editor.getByLabel('Your notes (optional)', { exact: true }).fill('Blocked save');
        await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); }; });
        await editor.getByRole('button', { name: 'Save entry', exact: true }).click();
        await editor.getByRole('alert').getByText('Couldn’t save the notebook. Browser storage may be full or disabled.', { exact: true }).waitFor();
        await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
        assert.equal(await notebook.getByText('Blocked save', { exact: true }).count(), 0);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: path.join(tmpdir(), `cn-notebook-${width}.png`) });
        await notebook.getByRole('link', { name: /Source line/ }).click();
        assert.ok(new URL(page.url()).hash.startsWith('#line-1-'));
        await page.reload({ waitUntil: 'networkidle' });
        if (width === 1280) {
          await page.locator('#line-1').scrollIntoViewIfNeeded();
          const first = await page.locator('#line-1 ruby').nth(0).boundingBox(), second = await page.locator('#line-1 ruby').nth(1).boundingBox();
          const y = first.y + first.height * .75;
          await page.mouse.move(first.x + 1, y); await page.mouse.down();
          await page.mouse.move(second.x + second.width - 1, y, { steps: 8 }); await page.mouse.up();
          assert.equal(await page.getByRole('dialog').count(), 0, 'Selecting lyric text cannot open discussion or seek playback');
        } else {
          await page.evaluate(() => {
            const ruby = document.querySelectorAll('#line-1 ruby');
            const range = document.createRange(); range.setStart(ruby[0].firstChild, 0); range.setEnd(ruby[1].firstChild, 1);
            getSelection().removeAllRanges(); getSelection().addRange(range); document.dispatchEvent(new Event('selectionchange'));
          });
        }
        await page.getByRole('region', { name: 'Selected text', exact: true }).getByRole('button', { name: 'Save phrase', exact: true }).click();
        editor = page.getByRole('dialog', { name: 'Edit notebook entry', exact: true });
        assert.equal(await editor.getByLabel('Your notes (optional)', { exact: true }).inputValue(), 'From another tab', 'Saving the same phrase/context reopens the existing entry');
        await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
        assert.equal(await page.locator('#prerender-data').textContent(), sourceBefore);
        assert.deepEqual(writes, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }

  await t.test('an unreadable notebook stays intact and can be backed up without false success', async () => {
    const context = await browser.newContext();
    await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
    await context.addInitScript(() => { localStorage.setItem('lyric-notebook', '{broken notebook'); localStorage.setItem('theme-mode', 'light'); });
    const page = await context.newPage();
    await context.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    try {
      await page.goto(origin + '/');
      await page.getByRole('button', { name: 'Your library', exact: true }).click();
      await page.getByRole('button', { name: 'Vocabulary', exact: true }).click();
      const notebook = page.getByRole('region', { name: 'Vocabulary notebook', exact: true });
      await notebook.getByRole('alert').waitFor();
      const contrast = await notebook.getByRole('alert').evaluate(element => {
        const luminance = value => {
          const channels = value.match(/[\d.]+/g).slice(0, 3).map(Number).map(channel => { const scaled = channel / 255; return scaled <= .04045 ? scaled / 12.92 : ((scaled + .055) / 1.055) ** 2.4; });
          return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
        };
        const background = luminance(getComputedStyle(element.closest('dialog')).backgroundColor);
        const ratio = node => { const foreground = luminance(getComputedStyle(node).color); return (Math.max(foreground, background) + .05) / (Math.min(foreground, background) + .05); };
        return Math.min(ratio(element), ratio(element.closest('dialog').querySelector('p.text-slate-400')));
      });
      assert.ok(contrast >= 4.5, `Light-mode dialog text contrast: ${contrast}`);
      await page.screenshot({ path: path.join(tmpdir(), 'cn-notebook-error-light.png') });
      const download = page.waitForEvent('download');
      await notebook.getByRole('button', { name: 'Download backup', exact: true }).click();
      assert.equal(await readFile(await (await download).path(), 'utf8'), '{broken notebook');
      await notebook.getByRole('button', { name: 'Add entry', exact: true }).click();
      const editor = page.getByRole('dialog', { name: 'Save to notebook', exact: true });
      await editor.getByLabel('Word or line', { exact: true }).fill('朋友');
      await editor.getByRole('button', { name: 'Save entry', exact: true }).click();
      await editor.getByRole('alert').getByText('Couldn’t read this notebook. Your data has been kept. Download a backup before making changes.', { exact: true }).waitFor();
      assert.equal(await page.evaluate(() => localStorage.getItem('lyric-notebook')), '{broken notebook');
      assert.equal(await editor.isVisible(), true, 'Failed save keeps the entered text available');
    } finally { await context.close(); }
  });

  for (const width of [1280, 390]) {
    await t.test(`Cantonese pronunciation at ${width}px: lazy loading, alignment and reusable study actions`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
      await context.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copiedText = text; } } }));
      const page = await context.newPage();
      const writes = [], errors = [], dictionary = [];
      page.on('pageerror', error => errors.push(error.message));
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.method() + ' ' + url.pathname);
        if (url.pathname === '/' + jyutpingAsset) dictionary.push(url.pathname);
        if (url.origin === origin) return route.continue();
        if (url.hostname !== 'learning-test.supabase.co') return route.abort();
        if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: url.searchParams.get('slug').includes(cantoneseSong.slug) ? cantoneseSong : song });
        return route.fulfill({ json: [] });
      });
      try {
        await page.goto(origin + '/song/' + cantoneseSong.slug, { waitUntil: 'networkidle' });
        const snapshot = await page.locator('#prerender-data').textContent();
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        const mode = page.getByRole('combobox', { name: 'Pronunciation', exact: true });
        assert.equal(await mode.inputValue(), 'pinyin');
        assert.deepEqual(dictionary, [], 'Mandarin reading does not download the Cantonese dictionary');
        await mode.selectOption('jyutping');
        await page.getByRole('button', { name: 'Close appearance', exact: true }).click();
        await page.locator('#line-1 rt').filter({ hasText: 'haang4' }).waitFor();
        assert.deepEqual(await page.locator('#line-1 rt').allTextContents(), ['haang4', 'gaai1', 'ngan4', 'hong4', 'jam1', 'ngok6']);
        assert.equal(dictionary.length, 1);
        assert.deepEqual(await page.locator('#line-4 rt').allTextContents(), ['hoeng1', 'gong2']);
        assert.deepEqual(await page.locator('#line-5 rt').allTextContents(), ['jat1', 'go3']);
        assert.equal(await page.locator('#line-2').getByText('Hello', { exact: true }).count(), 1);
        const hints = page.getByRole('switch', { name: 'Show Jyutping', exact: true });
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        await hints.uncheck();
        assert.equal(await page.locator('#line-1 rt').count(), 0);
        await page.getByRole('button', { name: 'Close appearance', exact: true }).click();
        await page.getByRole('button', { name: 'Reveal hints for line 1', exact: true }).click();
        assert.equal(await page.locator('#line-1 rt').count(), 6);
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        await hints.check();
        await page.getByRole('button', { name: 'Close appearance', exact: true }).click();
        const trigger = page.getByRole('button', { name: 'Actions for line 1', exact: true });
        await trigger.click();
        await page.getByRole('button', { name: 'Copy with Jyutping & English', exact: true }).click();
        await page.waitForFunction(() => window.copiedText?.includes('haang4 gaai1 ngan4 hong4 jam1 ngok6'));
        assert.equal(await trigger.evaluate(node => document.activeElement === node), true);
        await trigger.click();
        await page.getByRole('button', { name: 'Share card…', exact: true }).click();
        const card = page.getByRole('dialog', { name: 'Share this line', exact: true });
        await card.getByRole('button', { name: 'Copy text', exact: true }).click();
        assert.ok((await page.evaluate(() => window.copiedText)).includes('haang4 gaai1 ngan4 hong4 jam1 ngok6'));
        for (let n = 0; n < 8; n++) {
          await page.keyboard.press('Tab');
          const focus = await card.evaluate(node => ({ inside: node.contains(document.activeElement), documentFocused: document.hasFocus(), active: document.activeElement.outerHTML.slice(0, 200) }));
          assert.ok(focus.inside || !focus.documentFocused, JSON.stringify(focus));
        }
        await page.keyboard.press('Escape');
        assert.equal(await trigger.evaluate(node => document.activeElement === node), true);
        await trigger.click();
        await page.getByRole('button', { name: 'Save to notebook', exact: true }).click();
        const editor = page.getByRole('dialog', { name: 'Save to notebook', exact: true });
        await editor.getByText('haang4 gaai1 ngan4 hong4 jam1 ngok6', { exact: true }).waitFor();
        await editor.getByRole('button', { name: 'Save entry', exact: true }).click();
        const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('lyric-notebook')).notes[0]);
        assert.equal(saved.original, cantoneseSong.lyrics_chinese.split('\n')[0]);
        assert.equal(saved.pinyin, 'haang4 gaai1 ngan4 hong4 jam1 ngok6');
        await page.locator('summary', { hasText: 'Study tools' }).locator('xpath=..').evaluate(node => { node.open = true; });
        await page.getByRole('button', { name: 'Print lyrics', exact: true }).click();
        const print = page.getByRole('dialog', { name: 'Print lyrics', exact: true });
        assert.equal(await print.getByRole('checkbox', { name: 'Include Jyutping', exact: true }).isChecked(), true);
        assert.equal(await page.locator('[data-print-lyrics] .print-pinyin').first().textContent(), saved.pinyin);
        await page.keyboard.press('Escape');
        await page.locator('#line-1 [role="button"]').click();
        await page.getByRole('button', { name: 'Copy Jyutping', exact: true }).click();
        assert.equal(await page.evaluate(() => window.copiedText), saved.pinyin);
        await page.getByRole('button', { name: 'Close line contributions', exact: true }).click();
        await page.getByRole('button', { name: 'Close line contributions', exact: true }).waitFor({ state: 'hidden' });
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        assert.equal(await page.getByRole('switch', { name: 'Jyutping spacing', exact: true }).getAttribute('aria-checked'), 'true');
        await page.getByRole('button', { name: '简体字', exact: true }).click();
        await page.getByRole('button', { name: 'Close appearance', exact: true }).click();
        await page.getByRole('switch', { name: 'Jyutping spacing', exact: true }).waitFor({ state: 'hidden' });
        assert.equal(await page.locator('#line-1 ruby').evaluateAll(nodes => nodes.map(node => node.firstChild.textContent).join('')), '行街銀行音樂');
        assert.deepEqual(await page.locator('#line-1 rt').allTextContents(), ['haang4', 'gaai1', 'ngan4', 'hong4', 'jam1', 'ngok6']);
        assert.equal(await page.locator('#prerender-data').textContent(), snapshot);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        await page.screenshot({ path: path.join(tmpdir(), `cn-jyutping-${width}.png`), fullPage: true });
        await page.reload({ waitUntil: 'networkidle' });
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        assert.equal(await mode.inputValue(), 'jyutping');
        await page.getByRole('button', { name: 'Close appearance', exact: true }).click();
        await page.locator('#line-1 rt').filter({ hasText: 'haang4' }).waitFor();
        await page.goto(origin + '/song/' + song.slug, { waitUntil: 'networkidle' });
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        assert.equal(await mode.inputValue(), 'pinyin', 'A Cantonese preference does not leak into another song');
        await page.getByRole('button', { name: 'Close appearance', exact: true }).click();
        await page.getByRole('button', { name: 'Appearance', exact: true }).click();
        await page.getByRole('switch', { name: 'Show pinyin', exact: true }).waitFor();
        assert.deepEqual(writes, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }

  await t.test('a late dictionary load cannot replace restored Mandarin pronunciation', async () => {
    const context = await browser.newContext();
    await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
    const page = await context.newPage();
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    let requested;
    const requestedPromise = new Promise(resolve => { requested = resolve; });
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/' + jyutpingAsset) { requested(); await pending; return route.continue(); }
      if (url.origin === origin) return route.continue();
      if (url.hostname === 'learning-test.supabase.co' && url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: cantoneseSong });
      return route.fulfill({ json: [] });
    });
    try {
      await page.goto(origin + '/song/' + cantoneseSong.slug, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Appearance', exact: true }).click();
      const mode = page.getByRole('combobox', { name: 'Pronunciation', exact: true });
      await mode.selectOption('jyutping');
      await requestedPromise;
      await page.getByRole('status').getByText('Loading Jyutping…', { exact: true }).waitFor();
      assert.equal(await page.locator('#line-1 rt').count(), 0, 'Loading Jyutping never presents Mandarin under a Cantonese label');
      await mode.selectOption('pinyin');
      release();
      await page.waitForLoadState('networkidle');
      assert.equal(await mode.inputValue(), 'pinyin');
      assert.ok((await page.locator('#line-1 rt').allTextContents()).includes('yuè'));
      assert.ok(!(await page.locator('#line-1 rt').allTextContents()).includes('ngok6'));
    } finally { release(); await context.close(); }
  });

  await t.test('dictionary failure leaves lyrics readable and permits returning to Mandarin', async () => {
    const context = await browser.newContext();
    await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
    const page = await context.newPage();
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/' + jyutpingAsset) return route.abort();
      if (url.origin === origin) return route.continue();
      if (url.hostname === 'learning-test.supabase.co' && url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: cantoneseSong });
      return route.fulfill({ json: [] });
    });
    try {
      await page.goto(origin + '/song/' + cantoneseSong.slug, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Appearance', exact: true }).click();
      const mode = page.getByRole('combobox', { name: 'Pronunciation', exact: true });
      await mode.selectOption('jyutping'); // the failed chunk reloads the page, which closes the panel
      const alert = page.getByRole('alert').filter({ hasText: 'Couldn’t load Jyutping.' });
      await alert.waitFor();
      await page.waitForLoadState('networkidle');
      assert.equal(await page.locator('#line-1 rt').count(), 0);
      assert.equal(await page.locator('[data-lyric-list] > div').count(), 5);
      await alert.getByRole('button', { name: 'Use Mandarin pinyin', exact: true }).click();
      await page.getByRole('button', { name: 'Appearance', exact: true }).click();
      await page.getByRole('switch', { name: 'Show pinyin', exact: true }).waitFor();
      assert.ok((await page.locator('#line-1 rt').allTextContents()).includes('yuè'));
    } finally { await context.close(); }
  });

});
