#!/usr/bin/env node
/**
 * Read-only live SEO audit (GET requests only; writes nothing but the JSON report).
 *
 *   node scripts/audit-live-seo.mjs [--base https://cnlyrics.app] [--bypass SECRET]
 *     [--limit N] [--concurrency 6] [--no-redirects] [--no-old-domain] [--out report.json]
 *
 * --base points at production or a preview deployment; sitemap <loc>s are always the production
 * origin, so pages are fetched from --base and their canonicals compared with the production URL.
 * --bypass sends Vercel's x-vercel-protection-bypass header for protected previews.
 * With VITE_SUPABASE_URL/ANON_KEY (.env.local) it also checks that every song in the database
 * is in the sitemap and that the live build fingerprint matches the database (stale snapshot).
 *
 * Checks: robots.txt; sitemap (unique, one host, lastmod spread); every sitemap URL as Googlebot
 * Smartphone (200 in one hop, X-Robots-Tag, meta robots, one self-canonical, unique title and
 * description, H1, song snapshot key and first lyric line present in the HTML); Googlebot/Bingbot UA parity;
 * structured-data targets; every vercel.json redirect (permanent, one hop to the right page whose
 * canonical is that page) and the same aliases on the old domain; host variants; real 404s for
 * bogus paths; query canonicals; client-only routes reaching the app shell. Short-page warnings
 * remain advisory; confirmed failures exit nonzero.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const SITE = require('../src/lib/site.json').origin;
const OLD_ORIGIN = 'https://cnlyrichub.vercel.app';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const BASE = arg('base', SITE).replace(/\/$/, '');
const BYPASS = arg('bypass', process.env.VERCEL_PROTECTION_BYPASS || '');
const LIMIT = Number(arg('limit', Infinity));
const CONCURRENCY = Number(arg('concurrency', 6));
const OUT = arg('out', path.join(os.tmpdir(), 'cnlyrics-seo-audit.json'));
const CHECK_REDIRECTS = !process.argv.includes('--no-redirects');
const CHECK_OLD_DOMAIN = CHECK_REDIRECTS && BASE === SITE && !process.argv.includes('--no-old-domain');

export const UA = {
  googlebot: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  bingbot: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  browser: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

const decode = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const escapeHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const first = (re, html) => { const m = html.match(re); return m ? decode(m[1].trim()) : null; };

/** Pull the SEO-relevant facts out of one HTML document. Pure, so it is testable. */
export function inspectHtml(html) {
  const root = html.match(/<div id="root">([\s\S]*)<\/div>\s*<\/body>/);
  const rootHtml = root ? root[1] : '';
  const prerender = first(/<script id="prerender-data" type="application\/json">([\s\S]*?)<\/script>/, html);
  let snapshot = null;
  try { snapshot = prerender ? JSON.parse(prerender) : null; } catch { snapshot = { key: 'INVALID_JSON' }; }
  const firstLine = (snapshot?.data?.lyrics_chinese || '').split('\n').find(line => line.trim())?.trim();
  return {
    title: first(/<title>([\s\S]*?)<\/title>/, html),
    canonical: first(/<link rel="canonical" href="([^"]*)"/, html),
    canonicalCount: (html.match(/rel="canonical"/g) || []).length,
    description: first(/<meta[^>]*name="description" content="([^"]*)"/, html),
    robots: first(/<meta name="robots" content="([^"]*)"/, html),
    h1: first(/<h1[^>]*>([\s\S]*?)<\/h1>/, html),
    prerenderKey: snapshot?.key ?? null,
    // The lyric text itself must be in the initial HTML, not only in the JSON snapshot.
    lyricInHtml: firstLine ? rootHtml.includes(escapeHtml(firstLine)) : null,
    jsonLdCount: (html.match(/application\/ld\+json/g) || []).length,
    // Every URL structured data points at should exist (BreadcrumbList items especially).
    jsonLdUrls: [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
      .flatMap(m => { try { return [...JSON.stringify(JSON.parse(m[1])).matchAll(/"(?:item|url)":"([^"]+)"/g)].map(u => u[1]); } catch { return []; } }),
    links: (rootHtml.match(/<a [^>]*href=/g) || []).length,
    textLength: rootHtml.replace(/<[^>]+>/g, '').trim().length,
    bytes: Buffer.byteLength(html),
  };
}

// Headers can block indexing even when the HTML is identical.
export const sameCrawlResponse = (a, b) => a.status === b.status && a.body === b.body &&
  a.xRobots === b.xRobots && a.location === b.location;

export const snapshotMatches = (live, db) => Boolean(live && live.songs === db.songs &&
  live.latestSongUpdate === db.latestSongUpdate &&
  (!db.catalogueFingerprint || live.catalogueFingerprint === db.catalogueFingerprint));

const onBase = url => { const u = new URL(url); return u.origin === SITE ? BASE + u.pathname + u.search : url; };

async function get(url, ua = UA.googlebot) {
  const headers = { 'user-agent': ua };
  if (BYPASS && url.startsWith(BASE)) headers['x-vercel-protection-bypass'] = BYPASS;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'manual', headers, signal: AbortSignal.timeout(20000) });
      const body = res.status === 200 ? await res.text() : (await res.arrayBuffer(), '');
      return { status: res.status, location: res.headers.get('location'), xRobots: res.headers.get('x-robots-tag'), body };
    } catch (err) {
      if (attempt >= 2) return { status: 0, error: err.message, body: '' };
      await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
}

async function pool(items, fn) {
  const out = new Array(items.length);
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
      if (++done % 200 === 0) process.stderr.write(`  ${done}/${items.length}\n`);
    }
  }));
  return out;
}

/** Follow redirects by hand so chain length and every hop are visible. */
async function chase(url, ua) {
  const hops = [];
  let current = url;
  for (let i = 0; i < 10; i++) {
    const r = await get(current, ua);
    hops.push({ url: current, status: r.status });
    if (![301, 302, 307, 308].includes(r.status) || !r.location) return { hops, final: r, finalUrl: current };
    current = new URL(r.location, current).href;
  }
  return { hops, final: { status: 'LOOP', body: '' }, finalUrl: current };
}

async function databaseChecks(sitemapSet, problem) {
  try { require('dotenv').config({ path: '.env.local', quiet: true }); } catch { /* optional */ }
  const url = process.env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) return { skipped: 'no VITE_SUPABASE_URL/ANON_KEY' };
  const { readContentVersion } = require('./content-version.cjs');
  const { fetchRows } = require('./build-fetch.cjs');
  let slugs = [];
  for (let from = 0; ; from += 1000) {
    const page = await fetchRows(`${url}/rest/v1/songs?select=slug&order=id.asc`, { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}` });
    slugs = slugs.concat(page.map(row => row.slug).filter(Boolean));
    if (page.length < 1000) break;
  }
  const missing = slugs.filter(slug => !sitemapSet.has(`${SITE}/song/${slug}`));
  for (const slug of missing) problem('db-song-not-in-sitemap', `${SITE}/song/${slug}`);
  const db = await readContentVersion(url, key);
  const res = await get(`${BASE}/build-info.json`, UA.browser);
  const live = res.status === 200 ? JSON.parse(res.body) : null;
  if (!snapshotMatches(live, db)) problem('stale-snapshot', `${BASE}/build-info.json`, { live, db });
  return { dbSongs: slugs.length, missingFromSitemap: missing.length, live, db };
}

async function main() {
  const report = { base: BASE, at: new Date().toISOString(), problems: [], warnings: [] };
  const problem = (kind, url, detail) => report.problems.push({ kind, url, detail });

  const robots = await get(`${BASE}/robots.txt`);
  report.robots = robots.body;
  if (!/Sitemap: https:\/\/cnlyrics\.app\/sitemap\.xml/.test(robots.body)) problem('robots-sitemap-line', `${BASE}/robots.txt`);

  const sm = await get(`${BASE}/sitemap.xml`);
  const entries = [...sm.body.matchAll(/<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?/g)]
    .map(m => ({ loc: decode(m[1]), lastmod: m[2] || null }));
  const locs = entries.map(e => e.loc);
  report.sitemap = {
    status: sm.status, urls: locs.length, unique: new Set(locs).size,
    songs: locs.filter(l => l.includes('/song/')).length, artists: locs.filter(l => l.includes('/artist/')).length,
    foreignHosts: locs.filter(l => new URL(l).origin !== SITE),
    lastmodDays: entries.reduce((acc, e) => { const d = e.lastmod ? e.lastmod.slice(0, 10) : 'none'; acc[d] = (acc[d] || 0) + 1; return acc; }, {}),
  };
  if (sm.status !== 200 || locs.length < 100) problem('sitemap', `${BASE}/sitemap.xml`, sm.status);
  if (report.sitemap.unique !== locs.length) problem('sitemap-duplicates', `${BASE}/sitemap.xml`, locs.length - report.sitemap.unique);
  for (const l of report.sitemap.foreignHosts) problem('sitemap-foreign-host', l);
  const sitemapSet = new Set(locs);

  console.error(`Checking ${Math.min(locs.length, LIMIT)} sitemap URLs on ${BASE}…`);
  const pages = await pool(locs.slice(0, LIMIT), async loc => {
    const r = await get(onBase(loc));
    const info = r.status === 200 ? inspectHtml(r.body) : {};
    if (r.status !== 200) problem('sitemap-url-not-200', loc, `${r.status} ${r.location || ''}`);
    if (r.xRobots && /noindex|none/i.test(r.xRobots)) problem('x-robots-noindex', loc, r.xRobots);
    if (info.robots && /noindex/i.test(info.robots)) problem('meta-noindex', loc, info.robots);
    if (r.status === 200 && info.canonical !== loc) problem('canonical-mismatch', loc, info.canonical);
    if (info.canonicalCount > 1) problem('multiple-canonicals', loc, info.canonicalCount);
    if (r.status === 200 && !info.h1) problem('no-h1', loc);
    // A short directory or utility page is a review signal, not proof of an indexing failure.
    if (r.status === 200 && info.textLength < 200) report.warnings.push({ kind: 'short-initial-html', url: loc, detail: info.textLength });
    if (loc.includes('/song/')) {
      if (info.prerenderKey !== decodeURIComponent(loc.split('/song/')[1])) problem('song-prerender-key-mismatch', loc, info.prerenderKey);
      if (info.lyricInHtml === false) problem('song-lyrics-missing-from-html', loc);
    }
    return { loc, status: r.status, xRobots: r.xRobots, ...info };
  });
  for (const field of ['title', 'description']) {
    const by = new Map();
    for (const p of pages) if (p[field]) by.set(p[field], [...(by.get(p[field]) || []), p.loc]);
    for (const [value, urls] of by) if (urls.length > 1) problem(`duplicate-${field}`, urls.join(' | '), value.slice(0, 100));
  }
  report.pages = pages;

  // Structured-data targets outside the sitemap (e.g. breadcrumb artists) must not 404.
  const ldTargets = [...new Set(pages.flatMap(p => p.jsonLdUrls || []))].filter(u => u.startsWith(SITE) && !sitemapSet.has(u));
  report.jsonLdTargets = await pool(ldTargets, async u => {
    const r = await get(onBase(u));
    if (r.status !== 200) problem('jsonld-target-not-200', u, r.status);
    return { url: u, status: r.status };
  });

  // These requests test UA handling; they do not impersonate a verified search-engine IP.
  const step = Math.max(1, Math.floor(locs.length / 25));
  const sample = locs.filter((l, i) => i % step === 0 || /hong-kong|falling-tears|ji-hou-feng/.test(l)).slice(0, 40);
  report.uaParity = await pool(sample, async loc => {
    const [googlebot, bingbot, browser] = await Promise.all([
      get(onBase(loc), UA.googlebot), get(onBase(loc), UA.bingbot), get(onBase(loc), UA.browser),
    ]);
    const googleSame = sameCrawlResponse(googlebot, browser);
    const bingSame = sameCrawlResponse(bingbot, browser);
    for (const [crawler, response, same] of [['googlebot', googlebot, googleSame], ['bingbot', bingbot, bingSame]]) {
      if (!same) problem('ua-difference', loc, { crawler, status: response.status, browserStatus: browser.status,
        xRobots: response.xRobots, browserXRobots: browser.xRobots });
    }
    return { loc, same: googleSame && bingSame, googlebot: googleSame, bingbot: bingSame };
  });

  // Search and tracking variants must consolidate to the existing canonical, not become pages.
  const queryPages = [SITE + '/', ...sample.filter(loc => loc.includes('/song/')).slice(0, 2)];
  report.queryVariants = await pool(queryPages.flatMap(loc => ['?utm_source=bing-audit', '?q=music&tab=all'].map(query => ({ loc, query }))), async ({ loc, query }) => {
    const r = await get(onBase(loc) + query, UA.bingbot);
    const canonical = r.status === 200 ? inspectHtml(r.body).canonical : null;
    if (r.status !== 200 || canonical !== loc) problem('query-canonical', loc + query, { status: r.status, canonical });
    return { url: loc + query, status: r.status, canonical };
  });

  if (CHECK_REDIRECTS && fs.existsSync('vercel.json')) {
    const redirects = (JSON.parse(fs.readFileSync('vercel.json', 'utf8')).redirects || []).slice(0, LIMIT);
    const checkAlias = async (origin, { source, destination }) => {
      const { hops, final, finalUrl } = await chase(`${origin}${source}`);
      const kind = origin === OLD_ORIGIN ? 'old-domain-' : '';
      const expected = `${BASE}${destination}`;
      // The old domain hops to cnlyrics.app first, then follows the alias: two permanent hops.
      const maxHops = origin === OLD_ORIGIN ? 3 : 2;
      if (![301, 308].includes(hops[0].status)) problem(`${kind}redirect-not-permanent`, source, hops[0].status);
      if (finalUrl !== expected) problem(`${kind}redirect-wrong-target`, source, finalUrl);
      if (hops.length > maxHops) problem(`${kind}redirect-chain`, source, hops.map(h => `${h.status} ${h.url}`).join(' -> '));
      if (final.status !== 200) problem(`${kind}redirect-target-not-200`, source, final.status);
      else if (inspectHtml(final.body).canonical !== `${SITE}${destination}`) problem(`${kind}redirect-target-canonical`, source, inspectHtml(final.body).canonical);
      if (!kind && !sitemapSet.has(`${SITE}${destination}`)) problem('redirect-target-not-in-sitemap', source, destination);
      return { source, destination, hops: hops.map(h => h.status), finalUrl, finalStatus: final.status };
    };
    console.error(`Checking ${redirects.length} redirects…`);
    report.redirects = await pool(redirects, r => checkAlias(BASE, r));
    if (CHECK_OLD_DOMAIN) {
      console.error(`Checking ${redirects.length} redirects on ${OLD_ORIGIN}…`);
      report.oldDomainRedirects = await pool(redirects, r => checkAlias(OLD_ORIGIN, r));
    }
  }

  const host = new URL(SITE).host;
  report.variants = BASE !== SITE ? 'skipped (preview)' : await pool([
    `http://${host}/`, `https://www.${host}/`, `http://www.${host}/`, `${OLD_ORIGIN}/`,
    `${OLD_ORIGIN}/song/the-weeknd-hong-kong`, `${SITE}/song/the-weeknd-hong-kong/`, `${SITE}/song/the-weeknd-hong-kong.html`, `${SITE}/index.html`,
  ], async u => {
    const { hops, final, finalUrl } = await chase(u);
    if (final.status !== 200 || !finalUrl.startsWith(SITE)) problem('host-variant', u, `${final.status} ${finalUrl}`);
    return { url: u, hops: hops.map(h => h.status), finalUrl, finalStatus: final.status };
  });

  // Bogus paths must be real 404s; a missing song under /song/ reaches the app shell, which
  // marks it noindex once the query confirms nothing is there (checked in the browser tests).
  report.notFound = await pool(['/totally/bogus/path', '/songs/999', '/song', '/karaoke/demo', '/wp-login.php'], async p => {
    const r = await get(`${BASE}${p}`);
    // Any 4xx is a real "not here" (Vercel's firewall answers some probes with 403); 200 would be a soft 404.
    if (r.status < 400 || r.status >= 500) problem('expected-404', `${BASE}${p}`, r.status);
    return { path: p, status: r.status };
  });
  // Client-only routes and not-yet-prerendered pages reach the neutral app shell: 200, no
  // canonical and no homepage content in the initial HTML.
  report.appShell = await pool(['/login', '/add', '/profile', '/song/not-prerendered-audit-probe', '/artist/Not%20Prerendered%20Audit%20Probe'], async p => {
    const r = await get(`${BASE}${p}`);
    const info = r.status === 200 ? inspectHtml(r.body) : {};
    if (r.status !== 200) problem('app-route-not-200', `${BASE}${p}`, r.status);
    else if (info.canonical || info.textLength || info.prerenderKey) problem('app-shell-not-neutral', `${BASE}${p}`, { canonical: info.canonical, text: info.textLength });
    return { path: p, status: r.status, canonical: info.canonical ?? null, textLength: info.textLength ?? null };
  });

  report.database = await databaseChecks(sitemapSet, problem);

  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  const counts = report.problems.reduce((acc, p) => ({ ...acc, [p.kind]: (acc[p.kind] || 0) + 1 }), {});
  console.log(JSON.stringify({ base: BASE, sitemap: report.sitemap, problemCounts: counts, warnings: report.warnings.length, redirects: report.redirects?.length, oldDomainRedirects: report.oldDomainRedirects?.length,
    notFound: report.notFound, appShell: report.appShell, database: report.database, variants: report.variants }, null, 2));
  console.log(`Full report: ${OUT}`);
  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(report => { process.exitCode = report.problems.length ? 1 : 0; })
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
