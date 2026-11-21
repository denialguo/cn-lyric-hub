import React, { useEffect, useState } from 'react';
import { Flame } from 'lucide-react';
import { sify, tify } from 'chinese-conv';
import SongCard from './SongCard';
import { useTheme } from '../context/ThemeContext';
import { trendingNow } from '../lib/queries';

/** A short "what people are reading now" row. Renders nothing until it has songs. */
export default function TrendingSection() {
  const { scriptMode } = useTheme();
  const [state, setState] = useState(null);
  useEffect(() => {
    let cancelled = false;
    trendingNow().then(data => { if (!cancelled) setState(data); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  if (!state?.songs.length) return null;
  return (
    <section aria-labelledby="trending-heading" className="mb-10">
      <h2 id="trending-heading" className="flex items-center gap-2 text-xl sm:text-2xl font-semibold text-white tracking-tight mb-4">
        <Flame size={20} aria-hidden="true" className="text-primary" /> Trending now
      </h2>
      {/* One scrolling row on phones (a 2x2 grid pushed the library two screens down); a 4-up grid from sm. */}
      <ul className="flex gap-4 overflow-x-auto snap-x pb-2 -mx-4 px-4 sm:mx-0 sm:px-0 sm:grid sm:grid-cols-4 sm:gap-6 sm:overflow-visible">
        {state.songs.map(song => {
          const raw = song.title_zh || song.title_en || 'Untitled';
          return <li key={song.id} className="w-40 shrink-0 snap-start sm:w-auto">
            <SongCard
              song={{ ...song, display_title: scriptMode === 'traditional' ? tify(raw) : sify(raw) }}
              hasTranslation={state.translated.has(song.id)}
              initialLikeCount={song.song_likes?.[0]?.count ?? 0} />
          </li>;
        })}
      </ul>
    </section>
  );
}
