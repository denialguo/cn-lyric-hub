import { sify } from 'chinese-conv';
import { artistNames } from './related.js';

/**
 * Likely-duplicate detection for the Add Song form. It only ever *warns*: remixes,
 * covers, live versions and re-recordings are legitimate separate pages.
 */

const BRACKETS = /[(（[【][^)）\]】]*[)）\]】]/g;
// Keep letters, digits and Han; drop spacing/punctuation so "Hong Kong!" ≈ "hong kong".
const keep = text => text.replace(/[^\p{L}\p{N}]+/gu, '');

/** Script- and punctuation-insensitive title with any "(Live)"-style bracket removed. */
export const baseTitle = title => keep(sify(String(title ?? '')).toLowerCase().replace(BRACKETS, ''));
/** Same, but bracketed version notes are kept so "X (Live)" ≠ "X". */
const fullTitle = title => keep(sify(String(title ?? '')).toLowerCase());
const nameKey = name => keep(sify(String(name ?? '')).toLowerCase());

const RANK = { duplicate: 0, version: 1, 'same-title': 2, similar: 3 };
export const DUPLICATE_LABELS = {
  duplicate: 'Looks like the same song',
  version: 'Same song, possibly another version',
  'same-title': 'Same title, different artist',
  similar: 'Similar title, same artist',
};

/**
 * @param draft { titles: string[], artists: string[] } what the user has typed so far
 * @param candidates rows with title_zh/title_en/artist_en/artist_zh/slug/id
 * @returns [{ song, kind }] strongest first; empty when the draft has no title
 */
export function findDuplicates(draft, candidates) {
  const titles = (draft.titles || []).map(baseTitle).filter(Boolean);
  const fulls = (draft.titles || []).map(fullTitle).filter(Boolean);
  const artists = new Set((draft.artists || []).flatMap(name => String(name).split(',')).map(nameKey).filter(Boolean));
  if (!titles.length) return [];

  const found = [];
  for (const song of candidates) {
    const theirs = [song.title_zh, song.title_en].map(baseTitle).filter(Boolean);
    const theirFulls = [song.title_zh, song.title_en].map(fullTitle).filter(Boolean);
    const sameArtist = artistNames(song).some(name => artists.has(nameKey(name)));
    const exact = titles.some(title => theirs.includes(title));
    const near = !exact && sameArtist && titles.some(title => theirs.some(other =>
      Math.min(title.length, other.length) >= 3 && (title.includes(other) || other.includes(title))));
    let kind = null;
    if (exact && sameArtist) {
      const identical = fulls.some(title => theirFulls.includes(title));
      kind = identical ? 'duplicate' : 'version';
    } else if (exact) kind = 'same-title';
    else if (near) kind = 'similar';
    if (kind) found.push({ song, kind });
  }
  return found.sort((a, b) => RANK[a.kind] - RANK[b.kind]);
}
