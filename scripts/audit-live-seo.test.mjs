import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectHtml, sameCrawlResponse, snapshotMatches } from './audit-live-seo.mjs';

test('inspectHtml extracts the SEO facts the live audit checks', () => {
  const html = `<html><head><title>Song &amp; Pinyin | CN Lyrics</title>
    <meta data-rh="true" name="description" content="A &quot;line&quot;" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="https://cnlyrics.app/song/a-b" data-rh="true" />
    <script id="prerender-data" type="application/json">{"type":"song","key":"a-b","data":{}}</script>
    <script type="application/ld+json" data-rh="true">{"@type":"BreadcrumbList","itemListElement":[{"item":"https://cnlyrics.app/artist/A"}]}</script>
  </head><body><div id="root"><main><h1 class="x">Song</h1><a href="/song/c">c</a><p>lyrics</p></main></div>
  </body></html>`;
  const info = inspectHtml(html);
  assert.equal(info.title, 'Song & Pinyin | CN Lyrics');
  assert.equal(info.description, 'A "line"');
  assert.equal(info.robots, 'index, follow');
  assert.equal(info.canonical, 'https://cnlyrics.app/song/a-b');
  assert.equal(info.canonicalCount, 1);
  assert.equal(info.h1, 'Song');
  assert.equal(info.prerenderKey, 'a-b');
  assert.deepEqual(info.jsonLdUrls, ['https://cnlyrics.app/artist/A']);
  assert.equal(info.links, 1);
  assert.equal(info.textLength, 'Songclyrics'.length);
});

test('inspectHtml reports an empty SPA shell as having no content', () => {
  const info = inspectHtml('<html><head><title>CN Lyrics</title></head><body><div id="root"></div></body></html>');
  assert.equal(info.canonical, null);
  assert.equal(info.h1, null);
  assert.equal(info.textLength, 0);
});

test('inspectHtml confirms the first lyric line is in the initial HTML, not only in the JSON snapshot', () => {
  const data = JSON.stringify({ type: 'song', key: 'k', data: { lyrics_chinese: "\n  I'm here & ready \n第二行" } });
  const page = body => `<html><head><script id="prerender-data" type="application/json">${data}</script></head><body><div id="root">${body}</div>\n</body></html>`;
  assert.equal(inspectHtml(page('<p>I&#39;m here &amp; ready</p>')).lyricInHtml, true);
  assert.equal(inspectHtml(page('<p>something else</p>')).lyricInHtml, false);
});

test('crawler parity includes indexing and redirect headers as well as status and content', () => {
  const response = { status: 200, body: '<p>Lyrics</p>', xRobots: null, location: null };
  assert.equal(sameCrawlResponse(response, { ...response }), true);
  for (const changed of [{ status: 403 }, { body: 'Challenge' }, { xRobots: 'noindex' }, { location: '/login' }]) {
    assert.equal(sameCrawlResponse(response, { ...response, ...changed }), false);
  }
});

test('freshness detects artist-only edits even when song counts and times are unchanged', () => {
  const snapshot = { songs: 1618, latestSongUpdate: '2026-11-27T00:48:30Z', catalogueFingerprint: 'old' };
  assert.equal(snapshotMatches(snapshot, { ...snapshot }), true);
  assert.equal(snapshotMatches(snapshot, { ...snapshot, catalogueFingerprint: 'new' }), false);
  assert.equal(snapshotMatches(snapshot, { ...snapshot, songs: 1617 }), false);
  assert.equal(snapshotMatches(snapshot, { ...snapshot, latestSongUpdate: '2026-11-28T00:48:30Z' }), false);
  assert.equal(snapshotMatches(null, snapshot), false);
});

test('the CLI exits unsuccessfully and retains its report when a site fails the audit', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cn-seo-exit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('./audit-live-seo.mjs', import.meta.url));
  const report = path.join(dir, 'report.json');
  const bootstrap = `
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.VITE_SUPABASE_ANON_KEY;
    globalThis.fetch = async () => new Response('Unavailable', {status: 503});
    process.argv = [process.execPath, ${JSON.stringify(script)}, '--base', 'https://audit.example.test', '--no-redirects', '--out', ${JSON.stringify(report)}];
    await import(${JSON.stringify(new URL('./audit-live-seo.mjs', import.meta.url).href)});
  `;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', bootstrap], { cwd: dir, encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.status, 1, result.stderr);
  assert.ok(JSON.parse(readFileSync(report)).problems.some(problem => problem.kind === 'sitemap'));
});

test('short pages are review warnings; a Bing-only blocking header fails the CLI', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cn-seo-bing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('./audit-live-seo.mjs', import.meta.url));
  for (const blocked of [false, true]) {
    const report = path.join(dir, `report-${blocked}.json`);
    const bootstrap = `
      delete process.env.VITE_SUPABASE_URL;
      delete process.env.VITE_SUPABASE_ANON_KEY;
      const paths = ['/', ...Array.from({length:99}, (_, i) => '/artist/Artist' + i)];
      globalThis.fetch = async (address, options) => {
        const url = new URL(address);
        if (url.pathname === '/robots.txt') return new Response('User-agent: *\\nAllow: /\\nSitemap: https://cnlyrics.app/sitemap.xml');
        if (url.pathname === '/sitemap.xml') return new Response('<urlset>' + paths.map(p => '<url><loc>https://cnlyrics.app' + p + '</loc></url>').join('') + '</urlset>');
        if (['/totally/bogus/path', '/songs/999', '/song', '/karaoke/demo', '/wp-login.php'].includes(url.pathname)) return new Response('', {status:404});
        if (!paths.includes(url.pathname)) return new Response('<html><body><div id="root"></div></body></html>');
        const headers = ${blocked} && options.headers['user-agent'].includes('bingbot') ? {'x-robots-tag':'noindex'} : {};
        return new Response('<html><head><title>' + url.pathname + '</title><meta name="description" content="Songs by ' + url.pathname + '"><link rel="canonical" href="https://cnlyrics.app' + url.pathname + '"></head><body><div id="root"><h1>Artist</h1><a href="/songs">Songs</a></div>\\n</body></html>', {headers});
      };
      process.argv = [process.execPath, ${JSON.stringify(script)}, '--base', 'https://audit.example.test', '--no-redirects', '--out', ${JSON.stringify(report)}];
      await import(${JSON.stringify(new URL('./audit-live-seo.mjs', import.meta.url).href)});
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', bootstrap], { cwd: dir, encoding: 'utf8', timeout: 10_000 });
    assert.equal(result.status, blocked ? 1 : 0, result.stderr + result.stdout);
    const audit = JSON.parse(readFileSync(report));
    assert.equal(audit.warnings.length, 100);
    assert.equal(audit.problems.length > 0, blocked);
    if (blocked) assert.ok(audit.problems.some(problem => problem.detail?.crawler === 'bingbot'));
  }
});
