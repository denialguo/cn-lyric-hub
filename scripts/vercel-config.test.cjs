const { test } = require('node:test');
const assert = require('node:assert/strict');
const config = require('../vercel.json');
const { APP_SHELL } = require('./prerender.cjs');

// Production served Vercel's bare NOT_FOUND for every non-prerendered route from Sep 9 to Nov 27:
// cleanUrls stores foo.html as "foo", so the catch-all rewrite to "/index.html" pointed at nothing.
test('vercel.json SPA fallback: neutral app shell, covers app routes, keeps real 404s', () => {
  assert.equal(config.cleanUrls, true);
  assert.equal(config.trailingSlash, false);
  const rewrites = config.rewrites || [];
  assert.ok(rewrites.length > 0);
  for (const r of rewrites) {
    assert.doesNotMatch(r.destination, /\.html(?:[?#]|$)/, 'cleanUrls strips .html, so this rewrite would 404');
    // "/" and "/index" are the prerendered homepage (canonical "/"): serving it at a song URL
    // would tell crawlers that song is a duplicate of the homepage.
    assert.equal(r.destination, `/${APP_SHELL}`);
  }
  const matches = p => rewrites.some(r => new RegExp(`^${r.source}$`).test(p));
  for (const p of ['/song/added-after-deploy', '/song/x/karaoke', '/artist/Jody%20Chiang', '/user/bob', '/edit/12',
    '/admin', '/admin/health', '/admin/review/5', '/login', '/add', '/profile']) {
    assert.ok(matches(p), `${p} must reach the SPA`);
  }
  for (const p of ['/totally/bogus', '/songs/999', '/song', '/artist', '/karaoke/demo', '/wp-login.php', '/app-shell']) {
    assert.ok(!matches(p), `${p} must stay a real 404, not a soft 404`);
  }
});

// Vercel allows 2,048 redirects in vercel.json (docs: routing/redirects/configuration-redirects).
test('vercel.json redirects: within Vercel limit, permanent, one hop, no loops', () => {
  const redirects = config.redirects || [];
  assert.ok(redirects.length <= 2000, `${redirects.length} redirects; Vercel caps vercel.json at 2,048, switch to bulk redirects`);
  const sources = new Set(redirects.map(r => r.source));
  assert.equal(sources.size, redirects.length, 'duplicate redirect source');
  for (const r of redirects) {
    assert.equal(r.permanent, true, `${r.source} must be permanent`);
    assert.notEqual(r.source, r.destination);
    assert.ok(!sources.has(r.destination), `${r.source} chains through ${r.destination}`);
  }
});
