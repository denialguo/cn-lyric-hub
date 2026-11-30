import { primaryArtistName, hasArtistPage } from './related.js';

/**
 * Whether a data-backed page should carry `noindex`: only once the query has
 * succeeded and confirmed there is nothing there.
 *
 * A failed fetch does not establish that public content is missing.
 */
export const isConfirmedMissing = ({ loading, error, found }) => !loading && !error && !found;

// Artist hubs are generated per individual name, never for the comma-joined credit,
// so "The Weeknd, Faye Wong" must point at /artist/The%20Weeknd (the combined page 404s).
export function songBreadcrumbs(song, origin) {
  const artist = primaryArtistName(song);
  const hasArtist = hasArtistPage(artist);
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${origin}/` },
      ...(hasArtist ? [{ '@type': 'ListItem', position: 2, name: artist, item: `${origin}/artist/${encodeURIComponent(artist)}` }] : []),
      { '@type': 'ListItem', position: hasArtist ? 3 : 2, name: song.title_zh || song.title_en || 'Untitled', item: `${origin}/song/${song.slug}` },
    ],
  };
}

// The snapshot lives outside #root so React cannot erase it on mount. Match the
// route explicitly: client-side navigation must never reuse another page's data.
export function readPrerenderedSnapshot(type, key) {
  try {
    const page = JSON.parse(document.getElementById('prerender-data')?.textContent || 'null');
    return page?.type === type && page.key === key ? page : null;
  } catch {
    return null;
  }
}

export const readPrerenderedPage = (type, key) => readPrerenderedSnapshot(type, key)?.data ?? null;
