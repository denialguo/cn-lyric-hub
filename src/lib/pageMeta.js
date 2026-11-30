/**
 * The one place that decides page titles and descriptions. Imported by the React
 * pages (Helmet) AND scripts/prerender.cjs, so the static HTML and the hydrated
 * head cannot drift into different templates.
 */
import { repeatsOriginal } from './multilingual.js';

export const SITE_NAME = 'CN Lyrics';
export const withSite = title => `${title} | ${SITE_NAME}`;

export const HOME_TITLE = `${SITE_NAME}: Chinese Lyrics with Pinyin`;
export const HOME_DESCRIPTION =
  'Read Chinese song lyrics with character-by-character pinyin, Simplified/Traditional text, and English translations. Find songs by title or artist.';

// Plain-text page metadata for the static pages (title is the page name only).
export const STATIC_PAGES = {
  faq: {
    name: 'FAQ',
    description: 'How pinyin works, switching between Simplified and Traditional, translations, adding songs, and DMCA takedown requests.',
  },
  stats: {
    name: 'Chinese Lyrics Statistics',
    description: 'Character frequency, tone distribution, rhyme patterns and vocabulary diversity across the Chinese lyrics on CN Lyrics.',
  },
  privacy: {
    name: 'Privacy Policy',
    description: 'What data CN Lyrics collects, how it is stored, and how to have it deleted. No ads, no data sales, no advertising trackers.',
  },
  terms: {
    name: 'Terms of Service',
    description: 'The terms for using CN Lyrics: contributed translations and comments, acceptable use, content moderation, and the absence of any warranty.',
  },
};

export const staticMeta = key => ({ title: withSite(STATIC_PAGES[key].name), description: STATIC_PAGES[key].description });

export const songNames = song => ({
  title: song.title_zh || song.title_en || 'Untitled',
  artist: song.artist_en || song.artist_zh || 'Unknown',
});

/** The one translation test: lines that merely repeat the original (sung in English) don't count. */
export function hasTranslation(song) {
  const originals = (song.lyrics_chinese || '').split('\n');
  return (song.lyrics_english || '').split('\n').some((line, i) => line.trim() && !repeatsOriginal(originals[i], line));
}

// Approximate display width: Han and other wide glyphs use two Latin character cells.
export const metaWidth = text => Array.from(text).reduce((n, char) => n + (char.codePointAt(0) > 0x2ff ? 2 : 1), 0);

export function songMeta(song) {
  const { title, artist } = songNames(song);
  const translated = hasTranslation(song);
  // These existing catalogue entries share a title and artist; preserve their URLs and content.
  const edition = {
    'beyond-all-for-love': 'All for Love',
    'teresa-teng-shi-bu-liang-li': 'alternate entry',
    'teresa-teng-yue-liang-dai-biao-wo-de-xin-1212': '2000',
  }[song.slug];
  const identity = `${title}${edition ? ` (${edition})` : ''} — ${artist}`;
  const titles = [
    `${identity} | Lyrics & Pinyin | ${SITE_NAME}`,
    `${identity} | Lyrics & Pinyin`,
    `${identity} | Lyrics`,
  ];
  // Keep the complete title and artist even when identity alone exceeds the guideline.
  const documentTitle = titles.find(value => Array.from(value).length <= 60 && metaWidth(value) <= 68) || titles.at(-1);
  const intro = `Read ${title}${edition ? ` (${edition})` : ''} by ${artist} with pinyin${translated ? ' and English translation' : ''}.`;
  const descriptions = [
    `${intro} Follow the original lyrics in Simplified or Traditional Chinese on ${SITE_NAME}.`,
    `${intro} Follow the original lyrics in Simplified or Traditional Chinese.`,
    `${intro} Explore the original lyrics on ${SITE_NAME}.`,
    `${intro} Follow the original song lyrics with pronunciation help on ${SITE_NAME}.`,
    `${intro} Read the original lyrics.`,
    intro,
  ];
  const fits = value => Array.from(value).length <= 160 && metaWidth(value) <= 180;
  const description = descriptions.find(value => Array.from(value).length >= 120 && fits(value)) || descriptions.find(fits) || intro;
  return { hasTranslation: translated, title: documentTitle, description };
}

/**
 * `alias` is the Chinese name of an artist whose Chinese-name page is canonical to this one, so the
 * consolidated page still names the artist both ways (when that fits the title guideline).
 */
export const artistMeta = (name, alias = null) => ({
  title: [alias && `${name} (${alias}) Lyrics & Pinyin | ${SITE_NAME}`, `${name} Lyrics & Pinyin | ${SITE_NAME}`]
    .find(value => value && Array.from(value).length <= 60 && metaWidth(value) <= 68) || `${name} Lyrics & Pinyin | ${SITE_NAME}`,
  description: `Read Chinese song lyrics by ${name} with pinyin and English translations where available. Switch between Simplified and Traditional.`,
});

export const websiteJsonLd = origin => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: SITE_NAME,
  alternateName: new URL(origin).host,
  url: `${origin}/`,
});
