import config from './trending.json' with { type: 'json' };

export const TRENDING_LIMIT = 4;
export const curatedSlugs = config.curatedSlugs || [];

/**
 * Trending = hand-picked slugs first (config order), then the caller's `recent` list (the newest
 * admin-published songs, never user activity: see trendingNow), covers only. Pure so the browser and the build agree; swapping in a
 * real automatic signal later means changing what `recent` is, not this function.
 */
export function pickTrending({ curated = [], recent = [], limit = TRENDING_LIMIT } = {}) {
  const seen = new Set();
  const out = [];
  const add = song => {
    if (out.length >= limit || !song?.slug || seen.has(song.id ?? song.slug)) return;
    seen.add(song.id ?? song.slug);
    out.push(song);
  };
  curated.forEach(add);
  recent.filter(song => song.cover_url).forEach(add);
  return out;
}

/** Resolve configured slugs against a list of songs, preserving config order. */
export const resolveCurated = (songs, slugs = curatedSlugs) =>
  slugs.map(slug => songs.find(song => song.slug === slug)).filter(Boolean);
