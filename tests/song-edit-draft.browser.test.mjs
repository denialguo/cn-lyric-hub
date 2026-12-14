import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';

const account = '00000000-0000-4000-8000-000000000001';
const song = { id: 19, slug: 'edit-fixture', title_zh: '练习歌', title_en: 'Practice', artist_en: 'Fixture', tags: [], cover_url: '', lyrics_chinese: '朋友\n\n音乐', lyrics_pinyin: 'péng you\n\nyīn yuè', lyrics_english: 'Friend\n\nMusic', created_at: '2026-01-01' };
const draftKey = `song-edit-draft:${account}:${song.id}`;
const draftText = 'A different translation\n\nMusic';

test('lyric drafts survive interruption without publishing or restoring stale versions', { timeout: 90_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-edit-draft-'));
  let server, browser;
  t.after(async () => { await browser?.close(); if (server) await new Promise(resolve => server.httpServer.close(resolve)); await rm(outDir, { recursive: true, force: true }); });
  await build({ logLevel: 'error', define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://draft-test.supabase.co'), 'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-anon') }, build: { outDir, emptyOutDir: true } });
  const template = await readFile(path.join(outDir, 'index.html'), 'utf8');
  await mkdir(path.join(outDir, 'song'));
  await writeFile(path.join(outDir, 'song', song.slug + '.html'), prerender.songPage(template, song));
  server = await preview({ logLevel: 'silent', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();
  for (const width of [390, 1280]) {
    await t.test(`restore, storage and publish guards at ${width}px`, async () => {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
      let live = { ...song }, accept = false;
      const submissions = [], unexpected = [], errors = [];
      const user = { id: account, email: 'fixture@example.test', is_anonymous: false, user_metadata: {} };
      await context.addInitScript(session => localStorage.setItem('sb-draft-test-auth-token', JSON.stringify(session)), {
        access_token: 'fixture-token', refresh_token: 'fixture-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: 'bearer', user,
      });
      await context.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin === origin) return route.continue();
        if (url.hostname !== 'draft-test.supabase.co') return route.abort();
        if (request.method() === 'POST' && url.pathname.endsWith('/song_submissions')) {
          submissions.push(request.postDataJSON()[0]);
          return route.fulfill(accept ? { status: 201, body: '' } : { status: 503, json: { message: 'Fixture unavailable' } });
        }
        if (!['GET', 'HEAD'].includes(request.method())) {
          unexpected.push(request.method() + ' ' + url.pathname);
          return route.abort();
        }
        if (url.pathname.endsWith('/songs')) {
          if (request.headers().accept?.includes('vnd.pgrst.object')) return route.fulfill({ json: live });
          return route.fulfill({ json: url.searchParams.has('slug') ? [live] : [] });
        }
        if (url.pathname.endsWith('/profiles')) return route.fulfill({ json: { id: account, username: 'fixture' } });
        if (url.pathname.endsWith('/song_artists')) return route.fulfill({ json: [{ artists: { id: '11111111-1111-4111-8111-111111111111', name_en: 'Fixture', name_zh: '' } }] });
        return route.fulfill({ json: [] });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on('pageerror', error => errors.push(error.message));
      const edit = origin + '/edit/' + song.id;
      const english = page.locator('#lyrics_english');
      const restore = page.getByRole('button', { name: 'Restore lyrics draft', exact: true });
      const submit = page.getByRole('button', { name: 'Save Changes', exact: true });
      const saved = () => page.evaluate(key => localStorage.getItem(key), draftKey);
      try {
        await page.goto(origin + '/song/' + song.slug);
        await page.locator('summary', { hasText: 'Study tools' }).locator('xpath=..').evaluate(node => { node.open = true; });
        await page.getByRole('button', { name: 'Suggest Edit', exact: true }).click();
        await page.evaluate(key => {
          const setItem = Storage.prototype.setItem;
          Storage.prototype.setItem = function (name, value) {
            if (name === key && window.blockDraftWrites) throw new DOMException('Storage quota', 'QuotaExceededError');
            setItem.call(this, name, value);
          };
          window.blockDraftWrites = true;
        }, draftKey);
        await english.fill('Unsaved attempt');
        await page.getByRole('status').getByText(/Couldn’t save this draft/).waitFor();
        assert.equal(await english.inputValue(), 'Unsaved attempt');
        assert.equal(await saved(), null);
        await page.evaluate(() => { window.blockDraftWrites = false; });
        await english.fill(draftText);
        await page.getByRole('status').getByText('Lyrics draft saved on this device.', { exact: true }).waitFor();
        assert.equal(submissions.length, 0);
        await page.reload();
        await restore.waitFor();
        assert.equal(await english.inputValue(), song.lyrics_english, 'Restore requires an explicit action');
        await restore.focus();
        await page.keyboard.press('Enter');
        assert.equal(await english.inputValue(), draftText);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'lyrics_chinese');
        await submit.click();
        await page.getByText(/Fixture unavailable/).waitFor();
        assert.equal(submissions.length, 1);
        assert.equal(JSON.parse(await saved()).lyrics.lyrics_english, draftText);
        live = { ...song, lyrics_pinyin: 'changed on server' };
        await submit.click();
        await page.getByText(/Published lyrics changed while you were editing/).waitFor();
        assert.equal(submissions.length, 1);
        await page.reload();
        await page.getByText(/published lyrics changed since this draft/i).waitFor();
        assert.equal(await restore.count(), 0);
        assert.equal(await english.inputValue(), song.lyrics_english);
        const download = page.waitForEvent('download');
        await page.getByRole('link', { name: 'Download draft', exact: true }).click();
        assert.equal(JSON.parse(await readFile(await (await download).path(), 'utf8')).lyrics.lyrics_english, draftText);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await page.screenshot({ path: path.join(tmpdir(), `cn-edit-draft-${width}.png`) });

        live = { ...song };
        await page.reload();
        await restore.click();
        const prior = await saved();
        const tab = await context.newPage();
        await tab.goto(edit);
        await tab.getByRole('button', { name: 'Restore lyrics draft', exact: true }).click();
        await tab.locator('#lyrics_english').fill('Newer edits from another tab');
        await tab.getByText('Lyrics draft saved on this device.', { exact: true }).waitFor();
        assert.notEqual(await saved(), prior);
        await english.fill('Stale tab edit');
        await page.getByText(/Draft changed in another tab/).waitFor();
        assert.equal(JSON.parse(await saved()).lyrics.lyrics_english, 'Newer edits from another tab');
        await tab.close();
        await page.reload();
        await restore.click();
        accept = true;
        await submit.click();
        await page.waitForURL(origin + '/song/' + song.slug);
        assert.equal(submissions.length, 2);
        assert.equal(submissions[1].lyrics_english, 'Newer edits from another tab');
        assert.equal(await saved(), null);
        assert.deepEqual(unexpected, []);
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }
});
