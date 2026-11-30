const fs = require('fs');
const { fetchRows } = require('./build-fetch.cjs');
// Prefer .env.local (the project's convention); Vercel injects real env vars so this is a no-op there
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const { origin: DOMAIN } = require('../src/lib/site.json');

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;

// Supabase caps each request at 1000 rows — page through with Range to get every row
async function fetchAll(path) {
  const PAGE = 1000;
  let all = [];
  for (let from = 0; ; from += PAGE) {
    const data = await fetchRows(`${url}/rest/v1/${path}`, { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + PAGE - 1}` });
    all = all.concat(data || []);
    if (!data || data.length < PAGE) break;
  }
  return all;
}

/**
 * lastmod = the song's last CONTENT change. song_revisions is written by the songs_snapshot
 * trigger for content columns only, so cover/year backfills (which bump updated_at) don't
 * mark a page modified. A song never edited since it was added uses created_at.
 */
function contentLastmod(song, latestRevisionAt) {
  const times = [song.created_at, latestRevisionAt].map(t => Date.parse(t || '')).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times)).toISOString() : undefined;
}

function latestRevisionBySong(revisions) {
  const latest = new Map();
  for (const { song_id, revised_at } of revisions) {
    if (!latest.has(song_id) || Date.parse(revised_at) > Date.parse(latest.get(song_id))) latest.set(song_id, revised_at);
  }
  return latest;
}

function xmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function urlTag(loc, { lastmod, changefreq, priority } = {}) {
  return `<url>
    <loc>${xmlEscape(loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}${changefreq ? `\n    <changefreq>${changefreq}</changefreq>` : ''}${priority ? `\n    <priority>${priority}</priority>` : ''}
  </url>`;
}

async function generateSitemap() {
  if (!url || !key) {
    console.warn('⚠️  Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY — skipping sitemap generation.');
    console.warn('   Add these to your Vercel Environment Variables if building on Vercel.');
    // Write a basic sitemap with just the homepage; prerender then fails a production build.
    fs.writeFileSync('./public/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${DOMAIN}/</loc><priority>1.0</priority></url>
</urlset>`);
    return;
  }
  // Timeout so the build never hangs
  const timeout = setTimeout(() => {
    console.error('❌ Sitemap generation timed out after 120s');
    process.exit(1);
  }, 120000);

  console.log('Fetching songs...');
  let songs, revisions, artistRows;
  try {
    [songs, revisions, artistRows] = await Promise.all([
      fetchAll('songs?select=id,slug,created_at,artist_en,artist_zh&order=id.asc'),
      fetchAll('song_revisions?select=song_id,revised_at&order=id.asc'),
      fetchAll('artists?select=id,name_en,name_zh,slug&order=id.asc'),
    ]);
  } catch (err) {
    console.error('Error fetching songs:', err.message);
    clearTimeout(timeout);
    process.exit(1);
  }
  const latest = latestRevisionBySong(revisions);

  // Exactly the artist pages prerender writes, minus duplicates canonical to another page
  // (a Chinese-name page of an artist whose English page lists the same songs).
  const { artistPages } = require('../src/lib/artistPages.js');
  const artists = new Set([...artistPages(songs, artistRows)].filter(([name, page]) => page.canonical === name).map(([name]) => name));

  const { CATALOGUE_PAGE_SIZE, songDirectoryPath } = await import('../src/lib/catalogue.js');
  const publicSongs = songs.filter(song => song.slug);
  const directoryUrls = Array.from({ length: Math.max(1, Math.ceil(publicSongs.length / CATALOGUE_PAGE_SIZE)) }, (_, i) =>
    urlTag(`${DOMAIN}${songDirectoryPath(i + 1)}`, { changefreq: 'weekly', priority: '0.7' }));

  const staticUrls = [
    ...directoryUrls,
    urlTag(`${DOMAIN}/artists`, { changefreq: 'weekly', priority: '0.7' }),
    urlTag(`${DOMAIN}/`, { changefreq: 'daily', priority: '1.0' }),
    urlTag(`${DOMAIN}/faq`, { changefreq: 'monthly', priority: '0.5' }),
    urlTag(`${DOMAIN}/stats`, { changefreq: 'weekly', priority: '0.5' }),
    urlTag(`${DOMAIN}/privacy`, { changefreq: 'yearly', priority: '0.3' }),
    urlTag(`${DOMAIN}/terms`, { changefreq: 'yearly', priority: '0.3' }),
  ];

  const songUrls = publicSongs.map(song => urlTag(`${DOMAIN}/song/${song.slug}`, {
    lastmod: contentLastmod(song, latest.get(song.id)),
    changefreq: 'weekly',
    priority: '0.8',
  }));

  const artistUrls = [...artists].map(name => urlTag(`${DOMAIN}/artist/${encodeURIComponent(name)}`, {
    changefreq: 'weekly',
    priority: '0.6',
  }));

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  ${[...staticUrls, ...songUrls, ...artistUrls].join('\n  ')}
</urlset>`;

  fs.writeFileSync('./public/sitemap.xml', sitemap);
  console.log(`✅ Sitemap generated: ${songs.length} songs, ${artists.size} artists, ${staticUrls.length} static pages`);
  clearTimeout(timeout);
}

module.exports = { contentLastmod, latestRevisionBySong };

if (require.main === module) generateSitemap();
