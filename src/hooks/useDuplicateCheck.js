import { useEffect, useState } from 'react';
import { findDuplicateCandidates } from '../lib/queries';
import { findDuplicates } from '../lib/duplicates';

/** Debounced "does this song already exist?" for the Add Song form. Warns only; never blocks. */
export function useDuplicateCheck(titleZh, titleEn, artists) {
  const [matches, setMatches] = useState([]);
  const artistKey = artists.map(a => `${a.name_en || ''}|${a.name_zh || ''}`).join(',');
  useEffect(() => {
    const titles = [titleZh, titleEn].filter(title => title?.trim());
    if (!titles.length) { setMatches([]); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const candidates = await findDuplicateCandidates(titles);
      if (!cancelled) setMatches(findDuplicates({ titles, artists: artists.flatMap(a => [a.name_en, a.name_zh]).filter(Boolean) }, candidates).slice(0, 5));
    }, 500);
    return () => { cancelled = true; clearTimeout(timer); };
    // artistKey stands in for the artists array identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [titleZh, titleEn, artistKey]);
  return matches;
}
