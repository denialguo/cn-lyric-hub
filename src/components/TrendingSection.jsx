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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
        {state.songs.map(song => {
          const raw = song.title_zh || song.title_en || 'Untitled';
          return <SongCard key={song.id}
            song={{ ...song, display_title: scriptMode === 'traditional' ? tify(raw) : sify(raw) }}
            hasTranslation={state.translated.has(song.id)}
            initialLikeCount={song.song_likes?.[0]?.count ?? 0} />;
        })}
      </div>
    </section>
  );
}
