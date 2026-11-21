import React, { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { sify, tify } from 'chinese-conv';
import SongCard from './SongCard';
import { useTheme } from '../context/ThemeContext';
import { songsByIds } from '../lib/queries';
import { readViewed, clearViewed } from '../lib/recentlyViewed';

/** A scroll row of songs this browser opened lately. Hidden when empty; `excludeSlug` keeps a page from listing itself. */
export default function RecentlyViewed({ excludeSlug }) {
  const { scriptMode } = useTheme();
  const [songs, setSongs] = useState([]);
  useEffect(() => {
    let cancelled = false;
    const ids = readViewed().filter(entry => entry.slug !== excludeSlug).map(entry => entry.id);
    songsByIds(ids).then(rows => { if (!cancelled) setSongs(rows); });
    return () => { cancelled = true; };
  }, [excludeSlug]);
  if (!songs.length) return null;
  return (
    <section aria-labelledby="recent-heading" className="mb-10">
      <div className="flex items-center justify-between gap-4 mb-4">
        <h2 id="recent-heading" className="flex items-center gap-2 text-xl font-semibold text-white tracking-tight"><History size={18} aria-hidden="true" className="text-primary" /> Recently viewed</h2>
        <button type="button" onClick={() => { clearViewed(); setSongs([]); }} className="min-h-11 px-3 text-xs text-slate-400 hover:text-white">Clear</button>
      </div>
      <ul className="flex gap-4 overflow-x-auto snap-x pb-2 -mx-4 px-4 sm:mx-0 sm:px-0">
        {songs.map(song => {
          const raw = song.title_zh || song.title_en || 'Untitled';
          return <li key={song.id} className="w-40 sm:w-44 shrink-0 snap-start">
            <SongCard song={{ ...song, display_title: scriptMode === 'traditional' ? tify(raw) : sify(raw) }} initialLikeCount={song.song_likes?.[0]?.count ?? 0} />
          </li>;
        })}
      </ul>
    </section>
  );
}
