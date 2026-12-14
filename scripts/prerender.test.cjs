const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { songPage, artistPage, cataloguePages } = require('./prerender.cjs');

// vite build copies the root index.html <head> into dist/index.html unchanged.
const template = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

const robots = (html) => [...html.matchAll(/<meta name="robots" content="([^"]*)"/g)].map((m) => m[1]);
const canonicals = (html) => [...html.matchAll(/<link rel="canonical" href="([^"]*)"/g)].map((m) => m[1]);

test('prerendered song and artist pages are indexable with a self-referencing canonical', () => {
  const songData = {
    slug: 'ru-guo-de-shi', title_zh: '如果的事', artist_en: 'Christine Fan, Angela Chang',
    lyrics_chinese: '如果你是我的传说', lyrics_pinyin: 'rú guǒ nǐ shì wǒ de chuán shuō', lyrics_english: '', year: 2005,
  };
  const song = songPage(template, songData);
  const artist = artistPage(template, '周杰伦', [songData]);

  for (const [html, canonical] of [
    [song, 'https://cnlyrics.app/song/ru-guo-de-shi'],
    [artist, `https://cnlyrics.app/artist/${encodeURIComponent('周杰伦')}`],
  ]) {
    assert.doesNotMatch(html, /noindex|nofollow/i);
    assert.deepEqual(robots(html), ['index, follow']);
    assert.deepEqual(canonicals(html), [canonical]);
    assert.doesNotMatch(html, /cnlyrichub\.vercel\.app/);
    const structuredData = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(match => JSON.parse(match[1]));
    assert.equal(structuredData[0].url, canonical);
    assert.ok(html.includes('content="https://cnlyrics.app/logo.png"'));
  }
});

test('public snapshots escape script terminators and artist HTML includes song links', () => {
  const song = { slug: 'test', title_zh: '测试', lyrics_chinese: '</script><script>bad()</script>' };
  const html = songPage(template, song);
  const payload = html.match(/<script id="prerender-data" type="application\/json">([\s\S]*?)<\/script>/)[1];
  assert.doesNotMatch(payload, /</);
  assert.deepEqual(JSON.parse(payload), { type: 'song', key: 'test', data: song });
  const artist = artistPage(template, '测试', [song]);
  assert.match(artist, /href="\/song\/test">测试<\/a>/);
  assert.doesNotMatch(artist, /lyrics_chinese/);
});

test('ordinary HTML links reach every song through the homepage and paginated directories', async () => {
  const { cataloguePages } = require('./prerender.cjs');
  const songs = Array.from({ length: 205 }, (_, id) => ({
    id, slug: `test-${id}`, title_zh: `歌曲 ${id} <&>`, artist_en: 'Artist A, Artist B', artist_zh: '歌手',
  }));
  songs.push({ id: 999, slug: null, title_zh: 'No public URL' });
  const { pages, catalogue } = await cataloguePages(template, songs);
  const links = html => [...html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').matchAll(/<a\b[^>]*href="([^"]*)"/g)].map(match => match[1]);
  const homeLinks = links(pages.get('index'));
  assert.ok(homeLinks.includes('/songs'));
  assert.ok(homeLinks.includes('/artists'));
  assert.equal(homeLinks.filter(link => link.startsWith('/song/')).length, 6);
  assert.ok(homeLinks.some(link => link.startsWith('/artist/')));
  assert.ok(links(pages.get('artists')).includes('/artist/Artist%20A'));
  assert.ok(links(pages.get('artists')).includes('/artist/Artist%20B'));
  assert.ok(links(pages.get('artists')).includes(`/artist/${encodeURIComponent('歌手')}`));
  assert.ok(links(pages.get('songs')).includes('/songs/2'));
  assert.ok(!links(pages.get('songs')).includes('/songs/1'));
  assert.ok(links(pages.get('songs/2')).includes('/songs'));
  assert.ok(links(pages.get('songs/2')).includes('/songs/3'));
  assert.ok(links(pages.get('songs/3')).includes('/songs/2'));
  assert.ok(!links(pages.get('songs/3')).includes('/songs/4'));
  const reached = new Set();
  const queue = ['/'];
  while (queue.length) {
    const route = queue.shift();
    if (reached.has(route)) continue;
    reached.add(route);
    const html = pages.get(route === '/' ? 'index' : route.slice(1));
    if (html) queue.push(...links(html));
  }
  for (const song of songs.filter(song => song.slug)) assert.ok(reached.has(`/song/${song.slug}`), song.slug);
  assert.equal(catalogue.songs.length, 205);
  const titles = new Set();
  for (const [route, html] of pages) {
    assert.doesNotMatch(html, /noindex|nofollow/i);
    assert.deepEqual(canonicals(html), [`https://cnlyrics.app/${route === 'index' ? '' : route}`]);
    assert.deepEqual(robots(html), ['index, follow']);
    titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
  }
  assert.equal(titles.size, pages.size);
  assert.match(pages.get('songs'), /歌曲 0 &lt;&amp;&gt;/);
  const { cataloguePage, buildCatalogue } = await import('../src/lib/catalogue.js');
  assert.equal(cataloguePage(catalogue, 'songs', 4), null);
  assert.equal(cataloguePage(catalogue, 'songs', 0), null);
  assert.equal(cataloguePage(catalogue, 'songs', NaN), null);
  assert.deepEqual(cataloguePage(buildCatalogue([]), 'songs').items, []);
});

const ld = html => [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
const titleOf = html => html.match(/<title>(.*?)<\/title>/)[1].replaceAll('&amp;', '&');
const ogTitleOf = html => html.match(/property="og:title" content="([^"]*)"/)[1].replaceAll('&amp;', '&');

test('title templates', async () => {
  const song = { slug: 's', title_zh: '歌', artist_en: 'Singer', lyrics_chinese: '你好', lyrics_english: '' };
  const plain = songPage(template, song);
  const translated = songPage(template, { ...song, lyrics_english: 'Hello' });
  assert.equal(titleOf(plain), '歌 — Singer | Lyrics & Pinyin | CN Lyrics');
  assert.equal(titleOf(translated), '歌 — Singer | Lyrics & Pinyin | CN Lyrics');
  assert.equal(titleOf(artistPage(template, 'Singer', [song])), 'Singer Lyrics & Pinyin | CN Lyrics');
  const { pages } = await require('./prerender.cjs').cataloguePages(template, Array.from({ length: 150 }, (_, id) => ({ id, slug: `s${id}`, title_zh: `歌${id}` })));
  assert.equal(titleOf(pages.get('index')), 'CN Lyrics: Chinese Lyrics with Pinyin');
  assert.equal(titleOf(pages.get('songs')), 'Chinese Song Lyrics | CN Lyrics');
  assert.equal(titleOf(pages.get('songs/2')), 'Chinese Song Lyrics — Page 2 | CN Lyrics');
  assert.equal(titleOf(pages.get('artists')), 'Chinese Music Artists | CN Lyrics');
  const { staticMeta } = await import('../src/lib/pageMeta.js');
  assert.equal(staticMeta('stats').title, 'Chinese Lyrics Statistics | CN Lyrics');
  assert.equal(staticMeta('faq').title, 'FAQ | CN Lyrics');
  assert.equal(staticMeta('privacy').title, 'Privacy Policy | CN Lyrics');
  for (const html of [plain, translated, ...pages.values()]) {
    assert.equal(ogTitleOf(html), titleOf(html)); // og:title == <title>
    assert.match(html, /property="og:site_name" content="CN Lyrics"/);
    assert.doesNotMatch(html, /CN Lyric Hub/);
  }
});

test('English-language songs render each line once, and copies of the original are not a translation', () => {
  const song = { slug: 'eng', title_en: 'Song', artist_en: 'Band', lyrics_chinese: 'Baby cry\nOh', lyrics_english: 'Baby cry\nOh' };
  const html = songPage(template, song);
  assert.equal((html.match(/>Baby cry</g) || []).length, 1);
  assert.equal(titleOf(html), 'Song — Band | Lyrics & Pinyin | CN Lyrics');
  const translated = songPage(template, { ...song, lyrics_chinese: '我爱你\nOh', lyrics_english: 'I love you\nOh' });
  assert.match(translated, />I love you</);
  assert.equal((translated.match(/>Oh</g) || []).length, 1);
});

test('homepage has one WebSite node and the shell matches the shared metadata', async () => {
  const { pages } = await require('./prerender.cjs').cataloguePages(template, [{ id: 1, slug: 'a', title_zh: '歌' }]);
  const { HOME_DESCRIPTION, HOME_TITLE } = await import('../src/lib/pageMeta.js');
  const sites = ld(pages.get('index')).filter(d => d['@type'] === 'WebSite');
  assert.deepEqual(sites, [{ '@context': 'https://schema.org', '@type': 'WebSite', name: 'CN Lyrics', alternateName: 'cnlyrics.app', url: 'https://cnlyrics.app/' }]);
  assert.equal(pages.get('index').match(/name="description" content="([^"]*)"/)[1], HOME_DESCRIPTION);
  // The unrendered shell (served for unknown routes) must not drift from the template either.
  assert.equal(titleOf(template), HOME_TITLE);
  assert.match(template, new RegExp(`name="description" content="${HOME_DESCRIPTION.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}"`));
  for (const [route, html] of pages) if (route !== 'index') assert.equal(ld(html).filter(d => d['@type'] === 'WebSite').length, 0);
});

test('favicon declares its real MIME type and stays small', () => {
  const icon = template.match(/<link rel="icon"[^>]*>/)[0];
  assert.match(icon, /type="image\/png"/);
  // Every page fetches it: it used to be the 1050px, 481 KB logo.png.
  const file = path.join(__dirname, '..', 'public', icon.match(/href="\/([^"]+)"/)[1]);
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  assert.ok(bytes.length < 16 * 1024, `${file} is ${bytes.length} bytes`);
});

test('render-blocking third-party font CSS is loaded without blocking first paint', () => {
  // The <noscript> fallbacks are meant to block: without JavaScript the onload swap never runs.
  const head = template.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  for (const link of head.match(/<link rel="stylesheet" href="https:[^>]*>/g)) {
    assert.match(link, /media="print" onload="this\.media='all'"/, link);
  }
  assert.match(template, /<noscript><link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com/);
});

test('no public source contains the old brand', () => {
  const root = path.join(__dirname, '..');
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  const files = [...walk(path.join(root, 'src')), path.join(root, 'index.html'), ...walk(path.join(root, 'public'))]
    .filter(f => /\.(jsx?|html|svg|json|xml|txt)$/.test(f) && !f.endsWith('.test.js'));
  // Built output is covered by check-seo-origin.cjs at the end of `npm run build`.
  for (const file of files) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /CN Lyric Hub/i, file);
});

test('prerendered song pages carry crawlable More by / Related links', () => {
  const song = { slug: 'a', title_zh: '甲', artist_en: 'Faye Wong' };
  const html = songPage(template, song, {
    more: [{ slug: 'b', title_zh: '乙', artist_en: 'Faye Wong' }],
    related: [{ slug: 'c d', title_en: 'Third', artist_en: 'Other' }],
  });
  assert.match(html, /More by Faye Wong/);
  assert.match(html, /href="\/song\/b">乙<\/a>/);
  assert.match(html, /href="\/song\/c%20d">Third<\/a>/);
  assert.doesNotMatch(songPage(template, song), /More by|Related songs/);
});

test('homepage prerender links the newest covered songs under Trending now', async () => {
  const rows = [
    { id: 1, slug: 'old', title_zh: '旧', cover_url: 'c', created_at: '2020-01-01' },
    { id: 2, slug: 'new', title_zh: '新', cover_url: 'c', created_at: '2026-01-01' },
    { id: 3, slug: 'bare', title_zh: '无', cover_url: '', created_at: '2027-01-01' },
  ];
  const { pages } = await require('./prerender.cjs').cataloguePages(template, rows);
  const home = pages.get('index');
  const section = home.slice(home.indexOf('Trending now'), home.indexOf('Songs to explore'));
  assert.ok(section.indexOf('/song/new') < section.indexOf('/song/old'));
  assert.doesNotMatch(section, /\/song\/bare/);
});

test('artist pages link popular, translated and collaborating artists, and report translation coverage', () => {
  const songs = Array.from({ length: 9 }, (_, i) => ({
    id: i + 1, slug: `s${i + 1}`, title_zh: `歌${i + 1}`, created_at: `2026-01-0${i + 1}`,
    lyrics_chinese: '你好', lyrics_english: i < 2 ? 'Hello' : '',
  }));
  const html = artistPage(template, 'Faye Wong', songs, { collaborators: [{ name: 'Eason Chan', count: 2 }] });
  assert.match(html, /2 \/ 9 translated/);
  assert.match(html, /<h2[^>]*>Popular/);
  assert.match(html, /With English translation/);
  assert.match(html, /href="\/artist\/Eason%20Chan">Eason Chan<\/a>/);
  assert.match(html, /All songs/);
  // Small artists get the plain list only.
  assert.doesNotMatch(artistPage(template, 'Solo', songs.slice(0, 2)), /Popular|Collaborations/);
});

test('collaboration breadcrumbs point at a generated individual artist hub, not the combined credit', () => {
  const song = { slug: 'the-weeknd-hong-kong', title_zh: 'Hong Kong', artist_en: 'The Weeknd, Faye Wong', lyrics_chinese: 'Test' };
  const blocks = [...songPage(template, song).matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(m => JSON.parse(m[1]));
  const crumbs = blocks.find(block => block['@type'] === 'BreadcrumbList').itemListElement;
  assert.deepEqual(crumbs[1], { '@type': 'ListItem', position: 2, name: 'The Weeknd', item: 'https://cnlyrics.app/artist/The%20Weeknd' });
  assert.equal(crumbs[2].position, 3);
});

test('English-sung lines are not prerendered twice and do not count as a translation', () => {
  const html = songPage(template, { slug: 'en', title_zh: 'Hong Kong', artist_en: 'The Weeknd',
    lyrics_chinese: "I'm posted in Hong Kong\n那次季候風", lyrics_pinyin: '\nnà cì jì hòu fēng', lyrics_english: "I'm posted in Hong Kong\n" });
  assert.equal(html.split('posted in Hong Kong</p>').length - 1, 1);
  assert.doesNotMatch(html.match(/<title>[^<]*<\/title>/)[0], /Translation/);
});

test('the fallback avatar every comment and profile uses is a real public asset', () => {
  const { DEFAULT_AVATAR } = require('../src/lib/identity.js');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'public', DEFAULT_AVATAR)), `${DEFAULT_AVATAR} is missing from public/`);
});

test('a Chinese-name artist page duplicating the English one points its canonical there and stays out of the IndexNow manifest', () => {
  const { publishedPages } = require('./prerender.cjs');
  publishedPages.clear();
  const songs = [{ id: 1, slug: 'faye-wong-monsoon', title_zh: '季候风', artist_en: 'Faye Wong', artist_zh: '王菲' }];
  const en = artistPage(template, 'Faye Wong', songs, {}, { canonicalName: 'Faye Wong', alias: '王菲' });
  const zh = artistPage(template, '王菲', songs, {}, { canonicalName: 'Faye Wong' });
  assert.deepEqual(canonicals(zh), ['https://cnlyrics.app/artist/Faye%20Wong']);
  assert.deepEqual(canonicals(en), ['https://cnlyrics.app/artist/Faye%20Wong']);
  assert.match(en, /<title>Faye Wong \(王菲\) Lyrics &amp; Pinyin \| CN Lyrics<\/title>/);
  assert.deepEqual(robots(zh), ['index, follow']);
  // Keyed by canonical URL: the duplicate must not overwrite the English page's entry.
  assert.deepEqual([...publishedPages.keys()], ['https://cnlyrics.app/artist/Faye%20Wong']);
  assert.match(JSON.parse(zh.match(/<script id="prerender-data" type="application\/json">([\s\S]*?)<\/script>/)[1]).canonical, /^Faye Wong$/);
});

test('song pages paint the hero (the LCP) from the initial HTML, matching SongPage', () => {
  const cover = 'https://is1-ssl.mzstatic.com/image/thumb/Music3/v4/f5/ec/a.jpg/600x600bb.jpg';
  const small = 'https://is1-ssl.mzstatic.com/image/thumb/Music3/v4/f5/ec/a.jpg/320x320bb.webp';
  const hero = html => html.match(/<div class="relative overflow-hidden" data-song-hero>[\s\S]*?<\/p><\/div><\/div><\/div>/)?.[0] || '';

  const withCover = hero(songPage(template, { slug: 'a', title_zh: '聽海', title_en: 'Listen to the Sea', artist_en: 'A-Mei, Unknown', artist_zh: '張惠妹', cover_url: cover }));
  assert.match(withCover, new RegExp(`<img src="${small}" class="absolute inset-0[^"]*" alt="" decoding="async" fetchpriority="high">`));
  assert.match(withCover, new RegExp(`<img src="${small}" class="w-16 h-16 sm:w-40 sm:h-40[^"]*" alt="Album cover for 听海 by A-Mei, Unknown">`));
  // Same text as SongPage's default (Simplified) render; placeholder credits are not linked.
  assert.match(withCover, /<h1 class="text-2xl sm:text-3xl md:text-5xl[^"]*">听海<\/h1>/);
  assert.match(withCover, /<a [^>]*href="\/artist\/A-Mei">A-Mei<\/a>, <\/span><span>Unknown<\/span>/);
  assert.match(withCover, /<span class="text-slate-300 text-sm ml-2">张惠妹<\/span>/);

  const noCover = hero(songPage(template, { slug: 'b', title_zh: '乙', artist_en: 'B', cover_url: '' }));
  assert.doesNotMatch(noCover, /<img/);
  assert.match(noCover, /<div class="absolute inset-0 bg-slate-900"><\/div>/);
  assert.match(noCover, /lucide-music/);
});

test('only the homepage preloads the self-hosted heading font', async () => {
  const song = { id: 1, slug: 'a', title_zh: '甲', artist_en: 'A', lyrics_chinese: '甲', created_at: '2026-01-01' };
  const { pages } = await cataloguePages(template, [song]);
  const preload = '<link rel="preload" href="/fonts/GeneralSans-Bold.woff2" as="font" type="font/woff2" crossorigin />';
  assert.equal(pages.get('index').split(preload).length, 2);
  assert.ok(!pages.get('songs').includes(preload));
  assert.ok(!songPage(template, song).includes(preload));
});

test('published fingerprints follow content across songs, artists and directories, not build assets or counters', async () => {
  const { publishedPages } = require('./prerender.cjs');
  const song = { id: 1, slug: 'fingerprint-song', title_zh: '音乐', artist_en: 'Artist', lyrics_chinese: '音乐在这里', lyrics_pinyin: 'yīn yuè zài zhè lǐ', lyrics_english: 'Music is here', created_at: '2026-01-01', bio: 'About this song' };
  const snapshots = async (data, shell = template) => {
    publishedPages.clear();
    songPage(shell, data);
    artistPage(shell, 'Artist', [data]);
    await cataloguePages(shell, [data]);
    return new Map(publishedPages);
  };
  const baseline = await snapshots(song);
  const rebuilt = await snapshots({ ...song, views: 500, updated_at: '2026-12-01', source: 'import', submitted_by: 'Other' }, template.replace('</head>', '<script src="/assets/new-hash.js"></script></head>'));
  assert.deepEqual(rebuilt, baseline);
  for (const field of ['lyrics_chinese', 'lyrics_pinyin', 'lyrics_english', 'bio']) {
    const changed = await snapshots({ ...song, [field]: song[field] + ' changed' });
    assert.notEqual(changed.get('https://cnlyrics.app/song/fingerprint-song'), baseline.get('https://cnlyrics.app/song/fingerprint-song'), field);
  }
  const renamed = await snapshots({ ...song, title_zh: '新音乐' });
  for (const url of ['https://cnlyrics.app/song/fingerprint-song', 'https://cnlyrics.app/artist/Artist', 'https://cnlyrics.app/songs', 'https://cnlyrics.app/']) {
    assert.notEqual(renamed.get(url), baseline.get(url), url);
  }
});
