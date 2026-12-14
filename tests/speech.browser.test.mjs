import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import prerender from '../scripts/prerender.cjs';

const HOST = 'speech-test.supabase.co';
const song = {
  id: 1, slug: 'speech-fixture', title_zh: '学习歌曲', title_en: 'Learning Song', artist_en: 'Test Artist', artist_zh: '',
  cover_url: '', tags: [], created_at: '2026-01-01T00:00:00Z',
  lyrics_chinese: '音樂在這裡\n我喜欢音乐\nHello baby', lyrics_pinyin: 'yīn yuè zài zhè lǐ\nwǒ xǐ huān yīn yuè\nHello baby', lyrics_english: 'Music is here\nI like music\nHello baby',
};

// Headless Chromium ships no voices, so install a controllable fake before the app loads.
const fakeSpeech = voices => {
  const spoken = [];
  let current = voices;
  const listeners = new Set();
  const synth = {
    getVoices: () => current, speak: u => spoken.push({ text: u.text, lang: u.lang, voice: u.voice?.name, rate: u.rate }), cancel: () => spoken.push('cancel'),
    addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn),
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  // Real utterances only accept real SpeechSynthesisVoice objects.
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  window.__spoken = spoken;
  window.__setVoices = next => { current = next; listeners.forEach(fn => fn()); };
};

test('hear a line with an installed Chinese voice', { timeout: 120_000 }, async t => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'cn-speech-'));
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

  const open = async (voices, width = 390) => {
    const context = await browser.newContext({ viewport: { width, height: 844 } });
    await context.addInitScript(() => localStorage.setItem('learner-mode', '1')); // study tools are opt-in
    await context.addInitScript(fakeSpeech, voices);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      if (url.hostname !== HOST) return route.abort();
      if (url.pathname.endsWith('/songs') && url.searchParams.has('slug')) return route.fulfill({ json: song });
      return route.fulfill({ json: [] });
    });
    await page.goto(`${origin}/song/${song.slug}`, { waitUntil: 'networkidle' });
    return { context, page, errors };
  };

  await t.test('Mandarin voice reads the displayed line, slowly, from the keyboard; menu stays open to replay', async () => {
    const { context, page, errors } = await open([{ name: 'HK', lang: 'zh-HK', localService: true }, { name: 'CN', lang: 'zh-CN', localService: true }]);
    try {
      const actions = page.getByRole('button', { name: 'Actions for line 1', exact: true });
      await actions.focus();
      await page.keyboard.press('Enter');
      const hear = page.getByRole('button', { name: /^Hear line/ });
      await hear.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      const spoken = await page.evaluate(() => window.__spoken);
      assert.deepEqual(spoken.filter(s => s !== 'cancel'), Array(2).fill({ text: '音乐在这里', lang: 'zh-CN', voice: 'CN', rate: 0.85 }), 'Displayed (Simplified) text, Mandarin voice, learner rate');
      assert.equal(spoken.filter(s => s === 'cancel').length, 2, 'A replay replaces rather than queues');
      const box = await hear.boundingBox();
      assert.ok(box.height >= 44);
      const menu = await page.getByRole('group', { name: 'Line 1 actions' }).boundingBox();
      assert.ok(menu.x >= 0 && menu.x + menu.width <= 390, 'Menu fits a phone screen');
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Actions for line 3', exact: true }).click();
      await page.getByRole('button', { name: 'Copy line' }).waitFor();
      assert.equal(await page.getByRole('button', { name: /^Hear line/ }).count(), 0, 'English-only lines are not read by a Chinese voice');
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });

  await t.test('no Chinese voice: no button; a voice arriving later adds it', async () => {
    const { context, page, errors } = await open([{ name: 'HK', lang: 'zh-HK', localService: true }], 1280);
    try {
      await page.getByRole('button', { name: 'Actions for line 2', exact: true }).click();
      await page.getByRole('button', { name: 'Copy line' }).waitFor();
      assert.equal(await page.getByRole('button', { name: /^Hear line/ }).count(), 0, 'A Cantonese voice never reads pinyin lines');
      await page.evaluate(() => window.__setVoices([{ name: 'TW', lang: 'zh-TW', localService: false }]));
      assert.equal(await page.getByRole('button', { name: /^Hear line/ }).count(), 0, 'Remote voice is never used');
      await page.evaluate(() => window.__setVoices([{ name: 'TW', lang: 'zh-TW', localService: true }]));
      await page.getByRole('button', { name: /^Hear line/ }).click();
      assert.deepEqual((await page.evaluate(() => window.__spoken)).filter(s => s !== 'cancel'), [{ text: '我喜欢音乐', lang: 'zh-TW', voice: 'TW', rate: 0.85 }]);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
});
