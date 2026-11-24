import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { buildDraft } from '../src/lib/timingDraft.js';
import { scoreVideo } from '../src/lib/videoCandidates.js';

// A full local review must never POST/PATCH to Supabase, even for an admin.
test('local recording → timing review → export stays offline and separates approvals', { timeout: 60000 }, async t => {
  const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 },
    define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://video-test.supabase.co'), 'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-anon') } });
  await server.listen();
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await server.close(); });
  const page = await browser.newPage();
  // Exercise the real clock hook without depending on a playable external video.
  await page.addInitScript(() => {
    window.createdPlayers = 0;
    window.YT = { PlayerState: { PLAYING: 1 }, Player: class {
      constructor(slot, options) {
        this.time = 2;
        this.iframe = document.createElement('iframe');
        this.iframe.title = 'Fixture video';
        slot.replaceWith(this.iframe);
        window.createdPlayers++;
        queueMicrotask(() => options.events.onReady());
      }
      getCurrentTime() { return this.time; }
      seekTo(time) { this.time = time; }
      destroy() { this.iframe.remove(); }
    } };
  });
  const writes = [];
  await page.route('**/*', route => {
    const request = route.request();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) writes.push(`${request.method()} ${request.url()}`);
    return request.url().startsWith('http://127.0.0.1:') ? route.continue() : route.abort();
  });
  const song = { id: 7, slug: 'review-fixture', title_zh: '静夜思', artist_en: 'Li Bai', artist_zh: '李白', youtube_url: '', lyrics_chinese: '床前明月光\n疑是地上霜\n举头望明月\n低头思故乡', lyrics_pinyin: '', lyrics_english: '' };
  const lines = song.lyrics_chinese.split('\n').map((text, i) => ({ time: i * 5 + 1, text }));
  const candidates = [];
  for (const id of ['AAAAAAAAAAA', 'BBBBBBBBBBB']) {
    const video = scoreVideo(song, { video_id: id, title: '李白 静夜思 official', channel: 'Li Bai', channel_is_verified: true, duration: 100 }, 100);
    candidates.push({ ...video, timing_draft: await buildDraft({ song, videoId: id, source: 'lrclib', sourceRef: '1', sourceLines: lines, duration: 100 }) });
  }
  const entry = { song_id: 7, slug: song.slug, title: '静夜思', artist: 'Li Bai', song, source_hash: 'fixture', lrclib: { duration: 100 }, timing_source: { source_ref: '1', duration: 100, lines }, candidates };
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/admin/video-review`);
  await page.getByLabel('Load candidate batch', { exact: true }).setInputFiles({ name: 'batch.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, songs: [entry] })) });
  await page.getByLabel('Line 1: 床前明月光. Jump to this line', { exact: true }).waitFor();
  assert.equal(await page.locator('iframe').count(), 1);
  await page.waitForFunction(() => document.querySelector('[data-line="0"] [aria-current="true"]'));
  await page.getByLabel('Line 2: 疑是地上霜. Jump to this line', { exact: true }).click();
  await page.waitForFunction(() => document.querySelector('[data-line="1"] [aria-current="true"]'));
  await page.getByRole('button', { name: 'Timing', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Accept video to approve timing', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: 'Reject candidate', exact: true }).click();
  assert.match(await page.getByRole('status').innerText(), /rejected locally/);
  await page.getByRole('button', { name: 'Try next candidate', exact: true }).click();
  await page.getByLabel('Line 1: 床前明月光. Jump to this line', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Timing', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Accept video to approve timing', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: 'Accept video', exact: true }).click();
  await page.getByRole('button', { name: 'Approve timing locally', exact: true }).waitFor();
  assert.match(await page.getByRole('status').first().innerText(), /Timing still needs/);
  assert.equal(await page.evaluate(() => window.createdPlayers), 2, 'acceptance keeps the current player mounted');
  await page.getByRole('button', { name: 'Offset +0.1 seconds', exact: true }).click();
  await page.getByRole('button', { name: 'Approve timing locally', exact: true }).click();
  await page.getByText('Have you checked every line and the global offset against this video?', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Approve timing locally', exact: true }).last().click();
  await page.getByText('Recording and timing approved locally. Export to prepare handoff.', { exact: true }).waitFor();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export decisions', exact: true }).click();
  const download = await downloadPromise;
  const { readFile } = await import('node:fs/promises');
  const output = JSON.parse(await readFile(await download.path(), 'utf8'));
  assert.equal(output.production_writes_enabled, false);
  const accepted = output.decisions.find(decision => decision.video_id === 'BBBBBBBBBBB');
  assert.ok(accepted.recording_reviewed_at);
  assert.ok(accepted.timing_reviewed_at);
  assert.equal(accepted.timing.offset_ms, 100);
  assert.equal(accepted.timing.verified, false);
  assert.equal(accepted.publishable, false);
  await page.getByRole('button', { name: 'Offset +0.1 seconds', exact: true }).click();
  assert.match(await page.getByRole('status').first().innerText(), /Timing still needs/);
  const againPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export decisions', exact: true }).click();
  const again = JSON.parse(await readFile(await (await againPromise).path(), 'utf8'));
  const changed = again.decisions.find(decision => decision.video_id === 'BBBBBBBBBBB');
  assert.equal(changed.timing_reviewed_at, null);
  assert.equal(changed.timing, null);
  assert.deepEqual(writes, []);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
});
