/**
 * Prerender song and artist pages to real HTML at build time.
 *
 * Why this exists: the app is a client-rendered SPA, so every URL used to serve
 * the same 915-byte shell — identical <title>, identical description, an empty
 * <div id="root">, and no lyrics. react-helmet-async only sets those tags AFTER
 * JavaScript runs. Googlebot dedupes byte-identical HTML, so 1600+ song pages
 * collapsed into one and the rest sat in "Crawled – currently not indexed".
 * Two pages were indexed in total.
 *
 * This writes dist/song/<slug>.html per song with a unique title,
 * description, canonical, Open Graph tags, JSON-LD, and the actual lyrics in the
 * markup. Vercel resolves static files before `rewrites`, so these are served
 * instead of the SPA shell, and the SPA still handles anything not prerendered.
 *
 * This is prerendering, not cloaking: every visitor gets this same HTML, and the
 * React app renders the same content over it.
 *
 * Runs after `vite build` (it needs dist/index.html as the template).
 */

const fs = require('fs');
const { fingerprint, buildManifest } = require('./indexnow-manifest.cjs');
const publishedPages = new Map();
const path = require('path');
const { fetchRows } = require('./build-fetch.cjs');
const { readContentVersion } = require('./content-version.cjs');
require('dotenv').config({ path: '.env.local' });
require('dotenv').config();

const { origin: DOMAIN } = require('../src/lib/site.json');
// Titles/descriptions are shared with the React pages (Node >=20.19 can require ESM).
const meta = require('../src/lib/pageMeta.js');
const { recordingFor } = require('../src/lib/recordings.js');
const { jyutpingLines } = require('../src/utils/jyutping.js');
const { repeatsOriginal } = require('../src/lib/multilingual.js');
const { pickTrending, resolveCurated } = require('../src/lib/trending.js');
const { rankPopular, collaborators } = require('../src/lib/artistHub.js');
const { moreByArtist, relatedSongs, primaryArtistName, artistNames, hasArtistPage } = require('../src/lib/related.js');
const { songHeading } = require('../src/lib/songHeading.js');
const { coverSrc } = require('../src/lib/covers.js');
const { artistPages } = require('../src/lib/artistPages.js');
const { songBreadcrumbs } = require('../src/lib/seo.js');
const { youtubeId, videoPosterFrame, videoPosterImage, videoPosterUrl } = require('../src/lib/youtube.js');
const DIST = './dist';
// SPA fallback target: vercel.json rewrites app routes without a static file here. cleanUrls
// serves dist/app-shell.html as "/app-shell" (a rewrite to "*.html" 404s), and it must not be
// index.html, which becomes the prerendered homepage with canonical "/".
const APP_SHELL = 'app-shell';

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_ANON_KEY;

const TEMPLATE_PATH = path.join(DIST, 'index.html');

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// JSON-LD sits inside <script>, so only </script> and the JSON itself matter.
const jsonLd = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c');

/** PostgREST caps every response at 1000 rows — page or silently lose the tail. */
async function fetchAll(select, extra = '') {
  const PAGE = 1000;
  let all = [];
  for (let from = 0; ; from += PAGE) {
    const rows = await fetchRows(`${url}/rest/v1/songs?select=${select}&order=id.asc${extra}`, {
      apikey: key,
      Authorization: `Bearer ${key}`,
      Range: `${from}-${from + PAGE - 1}`,
    });
    all = all.concat(rows);
    if (rows.length < PAGE) break;
  }
  return all;
}

/** Any small table, paged. Used for the artist junction (structured collaborations). */
async function fetchTable(table, select) {
  let all = [];
  for (let from = 0; ; from += 1000) {
    const rows = await fetchRows(`${url}/rest/v1/${table}?select=${select}&order=id.asc`, {
      apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}`,
    });
    all = all.concat(rows);
    if (rows.length < 1000) break;
  }
  return all;
}

/**
 * Replace the <head> tags Helmet would have set, and fill #root with real content.
 * `data-rh="true"` on the description lets Helmet replace ours rather than append
 * a second one once the app mounts.
 */
function render(template, { title, description, canonical, ogImage, ogType, structuredData, body, noindex, duplicate, pageData, preload = '' }) {
  // The manifest is keyed by canonical URL: a page canonical to another (a duplicate artist page)
  // is not a page of its own and must not overwrite the canonical page's entry.
  if (!noindex && !duplicate) publishedPages.set(canonical, fingerprint({ title, description, ogImage, ogType, structuredData, body, pageData }));
  let html = template;

  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`);
  html = html.replace(
    /<meta data-rh="true" name="description"[^>]*>/,
    `<meta data-rh="true" name="description" content="${esc(description)}" />`
  );

  const head = [
    preload,
    `<link rel="canonical" href="${esc(canonical)}" data-rh="true" />`,
    `<meta property="og:site_name" content="${esc(meta.SITE_NAME)}" data-rh="true" />`,
    `<meta property="og:title" content="${esc(title)}" data-rh="true" />`,
    `<meta property="og:description" content="${esc(description)}" data-rh="true" />`,
    `<meta property="og:type" content="${ogType}" data-rh="true" />`,
    `<meta property="og:url" content="${esc(canonical)}" data-rh="true" />`,
    ogImage ? `<meta property="og:image" content="${esc(ogImage)}" data-rh="true" />` : '',
    `<meta name="twitter:title" content="${esc(title)}" data-rh="true" />`,
    `<meta name="twitter:description" content="${esc(description)}" data-rh="true" />`,
    `<meta name="twitter:card" content="summary_large_image" data-rh="true" />`,
    noindex ? `<meta name="robots" content="noindex, follow" />` : '',
    pageData ? `<script id="prerender-data" type="application/json">${jsonLd(pageData)}</script>` : '',
    ...structuredData.map((d) => `<script type="application/ld+json" data-rh="true">${jsonLd(d)}</script>`),
  ]
    .filter(Boolean)
    .join('\n    ');

  html = html.replace('</head>', `  ${head}\n  </head>`);
  html = html.replace('<div id="root"></div>', `<div id="root">${body}</div>`);
  return html;
}

/** Crawlable "More by" / "Related" link lists; the SPA renders the same sections as cards. */
function relatedSection(heading, songs) {
  if (!songs || !songs.length) return '';
  return `<section class="mt-12"><h2 class="text-xl font-bold mb-4">${esc(heading)}</h2><ul class="space-y-2">` +
    songs.map(s => `<li><a class="text-primary" href="/song/${esc(encodeURIComponent(s.slug))}">${esc(s.title_zh || s.title_en || 'Untitled')}</a>` +
      `<span class="text-slate-400"> — ${esc(s.artist_en || s.artist_zh || '')}</span></li>`).join('') +
    `</ul></section>`;
}

// lucide-react's Music icon, as SongPage renders it in the no-cover placeholder.
const MUSIC_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-music w-16 h-16 text-slate-600" aria-hidden="true"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>';

/**
 * SongPage's hero, markup for markup. Its cover backdrop is the page's LCP: painted here, from
 * the initial HTML, it no longer waits for the JS bundle. React then replaces it with an
 * identical hero, which (not being larger) is not a new LCP candidate. The browser test checks
 * both render at the same size; change one, change the other.
 */
function songHero(song) {
  const { displayTitle, primaryArtist, displayArtist, showSecondaryArtist, heroArtists } = songHeading(song);
  const cover = song.cover_url ? esc(coverSrc(song.cover_url, 320)) : '';
  const artists = heroArtists.map((name, i) =>
    `<span>${hasArtistPage(name) ? `<a class="text-primary hover:underline transition-colors" href="/artist/${esc(encodeURIComponent(name))}">${esc(name)}</a>` : esc(name)}` +
    `${i < heroArtists.length - 1 ? ', ' : ''}</span>`).join('');
  return (
    `<div class="relative overflow-hidden" data-song-hero>` +
    `<div class="absolute inset-0 bg-gradient-to-b from-slate-900/50 to-slate-950 hero-gradient z-10 pointer-events-none"></div>` +
    (cover
      ? `<img src="${cover}" class="absolute inset-0 w-full h-full object-cover opacity-30 blur-xl scale-110" alt="" decoding="async" fetchpriority="high">`
      : `<div class="absolute inset-0 bg-slate-900"></div>`) +
    `<div class="relative z-20 px-4 py-4 sm:px-6 sm:py-8 md:py-12 w-full max-w-5xl mx-auto flex items-center gap-4 md:gap-8">` +
    (cover
      ? `<img src="${cover}" class="w-16 h-16 sm:w-40 sm:h-40 shrink-0 rounded-xl shadow-2xl border border-white/10" alt="${esc(`Album cover for ${displayTitle} by ${primaryArtist}`)}">`
      : `<div class="w-16 h-16 sm:w-40 sm:h-40 shrink-0 rounded-xl shadow-2xl border border-white/10 bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center">${MUSIC_ICON}</div>`) +
    `<div class="min-w-0 flex-1">` +
    `<h1 class="text-2xl sm:text-3xl md:text-5xl font-black mb-1 sm:mb-2 tracking-tight text-white [overflow-wrap:anywhere]">${esc(displayTitle)}</h1>` +
    (song.title_en && song.title_en !== song.title_zh ? `<p class="text-sm sm:text-xl text-slate-400 font-medium mb-1 sm:mb-3 italic">${esc(song.title_en)}</p>` : '') +
    `<p class="text-base sm:text-xl font-medium">${artists}` +
    (showSecondaryArtist ? `<span class="text-slate-300 text-sm ml-2">${esc(displayArtist)}</span>` : '') +
    `</p></div></div></div>`
  );
}

// lucide-react's Play icon, as VideoEmbed renders it.
const PLAY_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-play w-7 h-7 ml-1" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';

/**
 * VideoEmbed's thumbnail in SongPage's grid slot. On songs with a video it is larger than the
 * hero, so it is the LCP: injected by the bundle it waited ~4 s on a throttled phone. Painted
 * from the HTML, React's identical box is not a later candidate. The browser test checks both
 * boxes match; change one, change the other.
 */
function videoPoster(videoId) {
  return (
    `<div class="contents lg:block lg:order-2"><div class="contents lg:block lg:sticky lg:top-24 lg:space-y-6">` +
    `<div class="order-1 overflow-hidden rounded-xl bg-slate-900/50" data-video-poster>` +
    `<div class="${videoPosterFrame}">` +
    `<img src="${esc(videoPosterUrl(videoId))}" alt="" width="480" height="360" decoding="async" fetchpriority="high" class="${videoPosterImage}">` +
    `<span class="absolute inset-0 flex items-center justify-center"><span class="flex items-center justify-center w-16 h-16 rounded-full bg-black/70 text-white">${PLAY_ICON}</span></span>` +
    `</div></div></div></div>`
  );
}

/** { id: gloss stems } for every published song with a Chinese title. */
async function titleMeanings(songs, load) {
  const { titleMeaning } = await import('../src/lib/titleMeaning.js');
  const out = {};
  for (const song of songs) {
    if (!song.slug || !/\p{Script=Han}/u.test(song.title_zh || '')) continue;
    const meaning = await titleMeaning(song.title_zh, load);
    if (meaning) out[song.id] = meaning;
  }
  return out;
}

function recordingGuide(recording) {
  if (!recording) return '';
  const { language, year, version, note, sources, links, sections, inferred } = recording;
  return '<section aria-label="Recording" class="mx-auto max-w-5xl px-4 sm:px-6">' +
    '<details><summary class="flex items-center min-h-11 text-sm text-slate-300">' +
    `${inferred ? 'Likely ' : ''}${esc(language)} · ${year}<span class="ml-auto text-xs text-slate-400">Recording notes</span></summary>` +
    `<p>${esc(version)}</p><p>${esc(note)}</p>` +
    links.map(link => `<a href="${esc(link.href)}">${esc(link.relation)} · ${esc(link.title)}</a>`).join(' ') +
    `<p>${esc(recording.readingNote)}</p>` +
    (recording.checks.length ? '<details><summary>Checked Jyutping</summary><dl>' +
      recording.checks.map(([phrase, reading]) => `<dt lang="yue">${esc(phrase)}</dt><dd>${esc(reading)}</dd>`).join('') +
      '</dl></details>' : '') +
    Object.entries(sources).map(([name, url]) => `<a href="${esc(url)}">${esc(name)}</a>`).join(' · ') +
    '</details><nav aria-label="Lyric sections" class="flex flex-wrap items-center gap-x-4">' +
    sections.map(section => `<a class="inline-flex min-h-11 items-center text-sm text-primary" href="${section.hash}">${esc(section.label)}</a>`).join('') +
    '</nav></section>';
}

function songBody(song, chineseLines, pinyinLines, englishLines, related = {}, recording) {

  const videoId = youtubeId(song.youtube_url);
  const lines = [];
  const count = Math.max(chineseLines.length, pinyinLines.length, englishLines.length);
  for (let i = 0; i < count; i++) {
    const zh = (chineseLines[i] || '').trim();
    const py = (pinyinLines[i] || '').trim();
    const en = (englishLines[i] || '').trim();
    if (!zh && !en) continue;
    const section = recording?.sections.find(item => item.index === i);
    lines.push(
      (section ? `<h2 id="${section.hash.slice(1)}">${esc(section.label)}</h2>` : '') +
      (section ? recording.links.filter(link => link.section === section.label).map(link =>
        `<a class="inline-flex items-center min-h-11 text-primary" href="${esc(link.href)}">${esc(link.relation)} · ${esc(link.title)}</a>`).join('') : '') +
      `<div class="p-4">` +
        (zh ? `<p class="text-2xl font-medium text-slate-200">${esc(zh)}</p>` : '') +
        (py && !repeatsOriginal(zh, py) ? `<p class="text-sm text-slate-400">${esc(py)}</p>` : '') +
        // No "translation unavailable" filler — an absent translation renders nothing.
        (en && !repeatsOriginal(zh, en) ? `<p class="text-sm text-slate-400">${esc(en)}</p>` : '') +
        `</div>`
    );
  }

  return (
    `<div class="min-h-screen bg-slate-950 text-white">` +
    // Holds the hero where it sits under the app's 64px navbar, so it doesn't jump on mount.
    `<div class="border-b border-white/5" aria-hidden="true"><div class="h-16"></div></div>` +
    songHero(song) + recordingGuide(recording) +
    (videoId
      // Same grid as SongPage so the poster lands where React draws it; lyrics sit in its column.
      ? `<div class="max-w-5xl mx-auto px-4 sm:px-6 mt-2 sm:mt-6 grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-6 lg:gap-10 relative"><main class="order-2 lg:order-1 lg:col-span-2 min-w-0 pb-12">`
      : `<main class="max-w-5xl mx-auto px-6 py-12">`) +
    (!recording && song.year ? `<p class="text-sm text-slate-500 mb-6">Released ${esc(song.year)}</p>` : '') +
    `<div class="space-y-4">${lines.join('')}</div>` +
    // overflow-wrap: long source URLs in bios/credits otherwise force horizontal scroll on mobile.
    (song.bio ? `<section class="mt-16"><h2 class="text-xl font-bold mb-4">About This Song</h2><p class="text-slate-300 whitespace-pre-wrap [overflow-wrap:anywhere]">${esc(song.bio)}</p></section>` : '') +
    (song.credits ? `<section class="mt-10"><h2 class="text-xl font-bold mb-4">Credits</h2><p class="text-slate-300 whitespace-pre-wrap [overflow-wrap:anywhere]">${esc(song.credits)}</p></section>` : '') +
    relatedSection(`More by ${primaryArtistName(song)}`, related.more) +
    relatedSection('Related songs', related.related) +
    `</main>` +
    (videoId ? `${videoPoster(videoId)}</div>` : '') +
    `</div>`
  );
}

const { hasTranslation } = meta;

function songPage(template, song, related) {
  const chineseLines = (song.lyrics_chinese || '').split('\n');
  const recording = recordingFor(song);
  const pinyinLines = recording?.mode === 'jyutping'
    ? jyutpingLines(song.lyrics_chinese, require('to-jyutping').getJyutpingList, recording.checked).map(line => line.text)
    : (song.lyrics_pinyin || '').split('\n');
  const englishLines = (song.lyrics_english || '').split('\n');

  const canonical = `${DOMAIN}/song/${song.slug}`;
  // Unique, non-boilerplate description — this is what stops Google collapsing
  // the whole catalogue into one page.
  const { title, description } = meta.songMeta(song, recording);

  return render(template, {
    title,
    description,
    canonical,
    ogImage: song.cover_url || `${DOMAIN}/logo.png`,
    ogType: 'music.song',
    structuredData: [
      meta.songStructuredData(song, DOMAIN, recording),
      songBreadcrumbs(song, DOMAIN),
    ],
    body: songBody(song, chineseLines, pinyinLines, englishLines, related, recording),
    pageData: { type: 'song', key: song.slug, data: song },
  });
}

const songLinks = list => `<ul class="mt-3 space-y-2">${list.map(song =>
  `<li><a class="text-primary" href="/song/${esc(encodeURIComponent(song.slug))}">${esc(song.title_zh || song.title_en)}</a></li>`).join('')}</ul>`;

/**
 * `hub` is optional: { collaborators: [{name, count}] } from song_artists. Without it (tests, a
 * failed junction fetch) the page still lists every song. `canonicalName` and `alias` come from
 * artistPages(): a Chinese-name duplicate points at its English page, which names it in its title.
 */
function artistPage(template, name, songs, hub = {}, { canonicalName = name, alias = null } = {}) {
  // Artist snapshots need cards, not another copy of every song's lyrics.
  const cards = songs.map(({ id, slug, title_zh, title_en, artist_en, artist_zh, cover_url, tags, created_at, lyrics_english, lyrics_chinese }) =>
    ({ id, slug, title_zh, title_en, artist_en, artist_zh, cover_url, tags, created_at,
       hasTranslation: hasTranslation({ lyrics_english, lyrics_chinese }) })
  ).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  const songCount = cards.length;
  const translated = cards.filter(card => card.hasTranslation);
  const canonical = `${DOMAIN}/artist/${encodeURIComponent(canonicalName)}`;
  const popular = songCount >= 8 ? rankPopular(cards, new Set(translated.map(card => card.id)), 6) : [];
  const collabs = hub.collaborators || [];
  return render(template, {
    ...meta.artistMeta(name, alias),
    canonical,
    duplicate: canonicalName !== name,
    ogType: 'profile',
    ogImage: `${DOMAIN}/logo.png`,
    structuredData: [
      { '@context': 'https://schema.org', '@type': 'MusicGroup', name, url: canonical },
    ],
    body:
      `<div class="min-h-screen bg-slate-950 text-white"><main class="max-w-6xl mx-auto px-6 py-12">` +
      `<h1 class="text-4xl font-black mb-2">${esc(name)}</h1>` +
      `<p class="text-slate-400">${songCount} song${songCount === 1 ? '' : 's'} with Pinyin and English translations.` +
      (translated.length ? ` ${translated.length} / ${songCount} translated.` : '') + `</p>` +
      (popular.length ? `<section><h2 class="text-xl font-bold mt-8">Popular</h2>${songLinks(popular)}</section>` : '') +
      (songCount >= 8 && translated.length ? `<section><h2 class="text-xl font-bold mt-8">With English translation</h2>${songLinks(translated.slice(0, 6))}</section>` : '') +
      (collabs.length ? `<section><h2 class="text-xl font-bold mt-8">Collaborations</h2><ul class="mt-3 space-y-2">${collabs.map(c =>
        `<li><a class="text-primary" href="/artist/${esc(encodeURIComponent(c.name))}">${esc(c.name)}</a> <span class="text-slate-400">${c.count} song${c.count === 1 ? '' : 's'}</span></li>`).join('')}</ul></section>` : '') +
      `<section><h2 class="text-xl font-bold mt-8">All songs</h2>${songLinks(cards)}</section>` +
      `</main></div>`,
    pageData: { type: 'artist', key: name, data: cards, canonical: canonicalName, alias },
  });
}

function catalogueNav() {
  return '<nav aria-label="Catalogue" class="flex flex-wrap gap-x-6 gap-y-2 mb-6 text-primary">' +
    [['/', 'Home'], ['/songs', 'Song directory'], ['/artists', 'Artist directory']].map(([href, label]) =>
      `<a class="inline-flex min-h-11 items-center hover:underline" href="${href}">${label}</a>`).join('') + '</nav>';
}

/** Homepage Trending as plain links: curated slugs, then the newest songs that have covers. */
function trendingLinks(rows) {
  const live = rows.filter(song => song.slug);
  const recent = [...live].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  const picks = pickTrending({ curated: resolveCurated(live), recent });
  if (!picks.length) return '';
  return '<h3 class="text-lg font-semibold mb-2">Trending now</h3>' + catalogueLinks(picks.map(song => ({
    href: `/song/${encodeURIComponent(song.slug)}`,
    label: song.title_zh || song.title_en || 'Untitled',
    detail: song.artist_en || song.artist_zh || '',
  }))) + '<div class="mb-8"></div>';
}

function catalogueLinks(items) {
  return '<ul class="grid grid-cols-1 sm:grid-cols-2 gap-x-8">' + items.map(item =>
    `<li class="min-w-0 border-b border-white/10"><a class="block py-3 hover:text-primary break-words" href="${esc(item.href)}">` +
    `<span class="font-medium">${esc(item.label)}</span>` +
    (item.detail ? `<span class="block text-sm text-slate-400">${esc(item.detail)}</span>` : '') + '</a></li>'
  ).join('') + '</ul>';
}

async function cataloguePages(template, songs) {
  const { buildCatalogue, cataloguePage, CATALOGUE_PAGE_SIZE } = await import('../src/lib/catalogue.js');
  const catalogue = buildCatalogue(songs);
  const pages = new Map();
  const wrap = body => `<div class="min-h-screen bg-slate-950 text-slate-200"><main class="max-w-6xl mx-auto px-6 py-12">${body}</main></div>`;
  // The homepage heading is its LCP. Same wrapper, spacer and markup as HomePage's intro, so it
  // paints from the HTML and React's identical heading isn't a larger, later LCP candidate.
  const homeWrap = body => `<div class="home-page min-h-screen bg-slate-950 text-slate-200 relative">` +
    `<div class="border-b border-white/5" aria-hidden="true"><div class="h-16"></div></div>` +
    `<main class="max-w-7xl mx-auto px-4 sm:px-6 pb-12">` +
    `<section class="home-intro" aria-labelledby="home-heading"><div class="min-w-0">` +
    `<h1 id="home-heading" class="home-heading">Find a song.<br>Follow every word.</h1>` +
    `<p class="home-description">Read Chinese lyrics with pinyin and English translations.</p>` +
    `</div></section>${body}</main></div>`;
  const makePage = (key, data, body, structuredData = []) => render(template, {
    title: data.documentTitle ?? meta.withSite(data.title), description: data.description,
    canonical: `${DOMAIN}${data.path}`, ogType: 'website', ogImage: `${DOMAIN}/logo.png`,
    structuredData, body: (key === 'home/1' ? homeWrap : wrap)(body), pageData: { type: 'catalogue', key, data },
    // Only the homepage heading uses General Sans (scripts/fetch-font.cjs).
    preload: key === 'home/1' ? '<link rel="preload" href="/fonts/GeneralSans-Bold.woff2" as="font" type="font/woff2" crossorigin />' : '',
  });
  const home = cataloguePage(catalogue, 'home');
  pages.set('index', makePage('home/1', {
    documentTitle: meta.HOME_TITLE, path: '/', description: meta.HOME_DESCRIPTION,
    ...home,
  }, '<section aria-labelledby="catalogue-heading"><h2 id="catalogue-heading" class="text-2xl font-semibold text-white mb-3">Explore the catalogue</h2>' +
    catalogueNav() + trendingLinks(songs) + '<div class="grid grid-cols-1 lg:grid-cols-2 gap-10">' +
    '<div><h3 class="text-lg font-semibold mb-2">Songs to explore</h3>' + catalogueLinks(home.songs) + '</div>' +
    '<div><h3 class="text-lg font-semibold mb-2">Artists to explore</h3>' + catalogueLinks(home.artists) + '</div></div></section>',
  [meta.websiteJsonLd(DOMAIN)]));
  const count = Math.max(1, Math.ceil(catalogue.songs.length / CATALOGUE_PAGE_SIZE));
  for (const [kind, number] of [['artists', 1], ...Array.from({ length: count }, (_, i) => ['songs', i + 1])]) {
    const data = cataloguePage(catalogue, kind, number);
    const pagination = data.pages > 1 ? '<nav aria-label="Song directory pages" class="flex flex-wrap items-center gap-6 mt-8">' +
      (data.previous ? `<a class="min-h-11 inline-flex items-center text-primary hover:underline" href="${data.previous}" rel="prev">Previous page</a>` : '') +
      `<span class="text-slate-400">Page ${data.page} of ${data.pages}</span>` +
      (data.next ? `<a class="min-h-11 inline-flex items-center text-primary hover:underline" href="${data.next}" rel="next">Next page</a>` : '') + '</nav>' : '';
    pages.set(data.path.slice(1), makePage(`${kind}/${number}`, data, catalogueNav() +
      `<h1 class="text-4xl font-bold tracking-tight text-white mb-4">${esc(data.title)}</h1>` +
      `<p class="text-slate-400 mb-8">${esc(data.description)}</p>` + catalogueLinks(data.items) + pagination));
  }
  return { pages, catalogue };
}

/**
 * Write as `<route>.html`, NOT `<route>/index.html`.
 *
 * Directory-index resolution only matches with a trailing slash on some static
 * servers (vite preview included), and our canonicals and sitemap use the
 * slash-less form — which is what Googlebot requests. Vercel serves `foo.html`
 * at the extensionless path `/foo`, made explicit by `cleanUrls: true` in
 * vercel.json. A route with no file falls through to the SPA rewrite, so
 * newly-added songs still work before the next deploy.
 */
function writePage(routePath, html) {
  const target = path.join(DIST, `${routePath}.html`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html);
}

// Static routes serve the same shell as the homepage, so they were duplicates of
// each other too. The real page renders over this once React mounts.
const STATIC_ROUTES = [
  { route: 'faq', h1: 'Frequently Asked Questions' },
  { route: 'stats', h1: meta.STATIC_PAGES.stats.name },
  { route: 'privacy', h1: 'Privacy Policy' },
  { route: 'terms', h1: 'Terms of Service' },
];

function prerenderStaticRoutes(template) {
  for (const page of STATIC_ROUTES) {
    const canonical = `${DOMAIN}/${page.route}`;
    writePage(
      page.route,
      render(template, {
        ...meta.staticMeta(page.route),
        canonical,
        ogType: 'website',
        ogImage: `${DOMAIN}/logo.png`,
        structuredData: [],
        body:
          `<div class="min-h-screen bg-slate-950 text-white"><main class="max-w-3xl mx-auto px-6 py-16">` +
          `<h1 class="text-4xl font-black mb-4">${esc(page.h1)}</h1>` +
          `<p class="text-slate-400">${esc(meta.STATIC_PAGES[page.route].description)}</p>` +
          `</main></div>`,
      })
    );
  }
  return STATIC_ROUTES.length;
}

async function main() {
  if (!fs.existsSync(TEMPLATE_PATH)) {
    console.error('❌ dist/index.html missing — run vite build first.');
    process.exit(1);
  }
  const template = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  writePage(APP_SHELL, template); // untouched Vite shell, before index.html becomes the homepage
  const staticCount = prerenderStaticRoutes(template);
  // Fingerprint read BEFORE the songs: an edit landing mid-build then looks newer than this
  // build, so publish-check rebuilds instead of believing the snapshot is current.
  const version = await readContentVersion(url, key);
  const songs = await fetchAll(
    'id,slug,title_zh,title_en,artist_en,artist_zh,lyrics_chinese,lyrics_pinyin,lyrics_english,cover_url,year,bio,credits,source,youtube_url,tags,created_at,user_id,submitted_by,last_edited_by'
  );
  console.log(`Prerendering ${songs.length} songs…`);

  let done = 0;
  const artists = new Map(); // name -> songs

  for (const song of songs) {
    if (!song.slug) continue;
    for (const name of artistNames(song)) {
      if (!artists.has(name)) artists.set(name, []);
      artists.get(name).push(song);
    }
  }

  // Link scoring needs the whole catalogue, so it runs after the artist index exists.
  const flagged = songs.filter(song => song.slug).map(song => ({
    ...song,
    hasTranslation: hasTranslation(song),
  }));
  for (const song of flagged) {
    const more = moreByArtist(song, artists.get(primaryArtistName(song)) || []);
    const related = relatedSongs(song, flagged, { exclude: more.map(m => m.id) });
    writePage(path.join('song', song.slug), songPage(template, song, { more, related }));
    done++;
  }

  // Structured artist links (song_artists), not name strings, decide collaborations.
  const [artistRows, linkRows] = await Promise.all([fetchTable('artists', 'id,name_en,name_zh,slug'), fetchTable('song_artists', 'id,song_id,artist_id')]);
  const artistById = new Map(artistRows.map(row => [row.id, row]));
  const links = linkRows.map(link => ({ ...link, artists: artistById.get(link.artist_id) || null }));
  const hubFor = (name, artistSongs) => {
    const row = artistRows.find(item => item.name_en === name || item.name_zh === name);
    if (!row) return {};
    const songIds = new Set(artistSongs.map(song => song.id));
    const relevant = links.filter(link => songIds.has(link.song_id));
    return { collaborators: collaborators(relevant, row.id) };
  };

  // Artist pages have the same duplicate-shell problem.
  let artistCount = 0;
  // The file must be named with the RAW name, not the percent-encoded one: a server
  // percent-decodes the request path before matching the filesystem, so
  // "/artist/%E5%91%A8%E6%9D%B0%E4%BC%A6" looks for "artist/周杰伦.html". artistPages() skips
  // names that can't be a path segment and placeholder credits, and decides canonicals.
  for (const [name, page] of artistPages(songs, artistRows)) {
    writePage(path.join('artist', name), artistPage(template, name, page.songs, hubFor(name, page.songs), { canonicalName: page.canonical, alias: page.alias }));
    artistCount++;
  }

  const { pages, catalogue } = await cataloguePages(template, songs);
  for (const [route, html] of pages) writePage(route, html);
  fs.writeFileSync(path.join(DIST, 'catalogue.json'), jsonLd(catalogue));
  // [id, HSK band] for every published Chinese lyric: powers the homepage reading-level filter.
  const { readingLevel } = await import('../src/lib/readingLevel.js');
  const levels = songs.filter(song => song.slug).map(song => [song.id, readingLevel(song.lyrics_chinese)?.level]).filter(([, level]) => level);
  fs.writeFileSync(path.join(DIST, 'song-levels.json'), JSON.stringify(levels));
  // Word glosses: the pruned CC-CEDICT split into shards (src/lib/dictionary.js).
  const { buildShards } = await import('../src/lib/dictionary.js');
  fs.mkdirSync(path.join(DIST, 'dict'), { recursive: true });
  const shards = buildShards(fs.readFileSync(path.join(__dirname, '../data/cedict-lyrics.tsv'), 'utf8'));
  shards.forEach((shard, id) => fs.writeFileSync(path.join(DIST, 'dict', `${id}.json`), JSON.stringify(shard)));
  // English keywords for each Chinese title, so "red roses" finds 红玫瑰 (src/lib/titleMeaning.js).
  fs.writeFileSync(path.join(DIST, 'title-meanings.json'), JSON.stringify(await titleMeanings(songs, async id => shards[id])));
  const manifest = buildManifest(Object.fromEntries(publishedPages));
  fs.writeFileSync(path.join(DIST, 'indexnow-manifest.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(DIST, 'build-info.json'), JSON.stringify({ generatedAt: new Date().toISOString(), ...version, deployment: manifest.deployment, manifestId: manifest.id }));

  console.log(`✅ Prerendered ${done} songs + ${artistCount} artists + ${staticCount} static pages + ${pages.size} catalogue/home pages`);
}

module.exports = { songPage, artistPage, cataloguePages, titleMeanings, APP_SHELL, publishedPages };

if (require.main === module) {
  if (!url || !key) {
    const productionBuild = process.env.npm_lifecycle_event === 'build' ||
      process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
    if (productionBuild) {
      console.error('❌ Supabase configuration missing — cannot build crawlable static pages.');
      process.exit(1);
    }
    console.warn('⚠️  No Supabase env — skipping local prerender.');
    process.exit(0);
  }
  main().catch((err) => {
    console.error('❌ Prerender failed:', err.message);
    process.exit(1);
  });
}
