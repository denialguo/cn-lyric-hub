import { sify, tify } from 'chinese-conv';

const toScript = (text, scriptMode) => (scriptMode === 'traditional' ? tify(text) : sify(text));

/**
 * The song hero's title and artist text. Shared by SongPage and the prerendered hero, which must
 * render the same text at the same size: the hero image is the page's LCP, and a larger hero
 * painted later by React would count as a new, later LCP.
 */
export function songHeading(song, scriptMode = 'simplified') {
  const rawTitle = song.title_zh || song.title_en || '';
  const displayTitle = song.title_zh ? toScript(rawTitle, scriptMode) : rawTitle;
  const primaryArtist = song.artist_en || song.artist_zh || 'Unknown';
  // Artists without a Chinese name leave empty slots ("康熙, "); drop them so no stray comma shows.
  const artistZh = (song.artist_zh || '').split(',').map(name => name.trim()).filter(Boolean).join(', ');
  const displayArtist = artistZh ? toScript(artistZh, scriptMode) : '';
  // Skip the secondary name when it's essentially the primary one.
  const showSecondaryArtist = Boolean(displayArtist && song.artist_en && sify(song.artist_en) !== sify(artistZh));
  return { displayTitle, primaryArtist, displayArtist, showSecondaryArtist, heroArtists: primaryArtist.split(',').map(name => name.trim()) };
}
