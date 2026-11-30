/**
 * Which artist pages exist and which URL each one is canonical to. Pure, and shared by the build
 * (prerender.cjs, generate-sitemap.cjs) and the browser (ArtistPage), so the static HTML, the
 * sitemap and the hydrated head agree.
 *
 * Pages are generated per credited name (artistNames), so one artist with an English and a Chinese
 * credit gets two pages listing the same songs (Jay Chou / 周杰伦). When an `artists` row carries
 * both names, the Chinese-name page is a duplicate and points its canonical at the English page.
 */
import { sify, tify } from 'chinese-conv';
import { artistNames, hasArtistPage } from './related.js';

const variants = name => new Set([name, sify(name), tify(name)]);
const sameName = (a, b) => Boolean(a && b) && sify(a) === sify(b);

/** The artists row a page name belongs to: the match songsByArtist makes (either name, either script, or slug). */
export function findArtistRow(name, rows) {
  const names = variants(name);
  const slug = name.toLowerCase().replace(/\s+/g, '-');
  return rows.find(row => names.has(row.name_en) || names.has(row.name_zh) || row.slug === slug) || null;
}

/**
 * The name whose page `name`'s page is canonical to. Only a Chinese-name page of an artist whose
 * row also has an English name, and only when that English page exists (some of these songs
 * credit it), is consolidated; every other page is its own canonical.
 */
export function canonicalArtistName(name, artist, songs) {
  if (!artist?.name_en || !artist.name_zh || sameName(name, artist.name_en) || !sameName(name, artist.name_zh)) return name;
  if (!hasArtistPage(artist.name_en) || !songs.some(song => artistNames(song).includes(artist.name_en))) return name;
  return artist.name_en;
}

/**
 * Every artist page the build writes: name -> { songs, row, canonical, alias }. `alias` is set on
 * a consolidation target: the Chinese name whose page now points at it.
 */
export function artistPages(songs, rows = []) {
  const pages = new Map();
  for (const song of songs) {
    if (!song.slug) continue;
    for (const name of artistNames(song)) {
      if (!hasArtistPage(name)) continue;
      if (!pages.has(name)) pages.set(name, { songs: [] });
      pages.get(name).songs.push(song);
    }
  }
  for (const [name, page] of pages) {
    page.row = findArtistRow(name, rows);
    page.canonical = canonicalArtistName(name, page.row, page.songs);
  }
  for (const [name, page] of pages) {
    const target = pages.get(page.canonical);
    if (page.canonical !== name && target && !target.alias) target.alias = name;
  }
  return pages;
}
