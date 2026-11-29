// Render every generated indexable route. API failures retain the deployed snapshots.
// Usage: node scripts/audit-images.mjs [https://cnlyrics.app] [--limit 10]
import fs from 'node:fs';
import { chromium } from 'playwright';
import { preview } from 'vite';
const remote = process.argv.find(arg => arg.startsWith('https://'));
let server;
if (!remote) server = await preview({ logLevel: 'silent', preview: { host: '127.0.0.1', port: 0 } });
const base = remote || `http://127.0.0.1:${server.httpServer.address().port}`;
const limitIndex = process.argv.indexOf('--limit');
const limit = limitIndex < 0 ? Infinity : Number(process.argv[limitIndex + 1]);
const manifest = remote ? await (await fetch(`${base}/indexnow-manifest.json`)).json() : JSON.parse(fs.readFileSync('dist/indexnow-manifest.json'));
const routes = Object.keys(manifest.pages).slice(0, limit).map(url => new URL(url).pathname);
const browser = await chromium.launch();
const results = [];
try {
  await Promise.all(Array.from({ length: 6 }, async () => {
    const page = await browser.newPage();
    if (!remote) await page.route('**/*', route => {
      const request = route.request();
      if (new URL(request.url()).origin === base) return route.continue();
      if (request.resourceType() === 'image') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>' });
      return route.abort();
    });
    while (routes.length) {
      const route = routes.shift();
      try {
        await page.goto(base + route, { waitUntil: 'domcontentloaded' });
        // A navigation landmark confirms React has replaced the static snapshot.
        await page.locator('nav[aria-label="Main"]').waitFor({ timeout: 15_000 });
        const images = await page.locator('img').evaluateAll(nodes => nodes.map(n => ({ src: n.getAttribute('src'), alt: n.getAttribute('alt'), decorative: n.getAttribute('alt') === '', context: n.closest('a,button')?.textContent.trim().slice(0, 100) })));
        results.push({ route, images, missing: images.filter(n => n.alt === null) });
      } catch (error) { results.push({ route, error: error.message }); }
      if (results.length % 200 === 0) console.log(`Audited ${results.length} routes`);
    }
    await page.close();
  }));
} finally {
  await browser.close();
  if (server) await new Promise(resolve => server.httpServer.close(resolve));
}
const summary = { pages: results.length, images: results.reduce((n, r) => n + (r.images?.length || 0), 0), missing: results.filter(r => r.missing?.length), errors: results.filter(r => r.error) };
fs.writeFileSync('/tmp/cnlyrics-image-audit.json', JSON.stringify({ summary, results }, null, 2));
console.log(JSON.stringify(summary));
if (summary.missing.length || summary.errors.length) process.exitCode = 1;
