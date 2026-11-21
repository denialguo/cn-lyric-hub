import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { sify, tify } from 'chinese-conv';
import SongCard from './SongCard';
import { useTheme } from '../context/ThemeContext';
import { relatedCandidates } from '../lib/queries';
import { moreByArtist, relatedSongs, primaryArtistName } from '../lib/related';

const Grid = ({ title, songs, scriptMode, translated, action }) => songs.length === 0 ? null : (
  <section className="mt-12" aria-label={title}>
    <div className="flex items-baseline justify-between gap-4 mb-4">
      <h2 className="text-xl font-bold text-white">{title}</h2>
      {action}
    </div>
    <div className="grid grid-cols-2 md:grid-cols-3 gap-4 sm:gap-6">
      {songs.map(song => {
        const raw = song.title_zh || song.title_en || 'Untitled';
        return <SongCard key={song.id}
          song={{ ...song, display_title: scriptMode === 'traditional' ? tify(raw) : sify(raw) }}
          hasTranslation={translated.has(song.id)}
          initialLikeCount={song.song_likes?.[0]?.count ?? 0} />;
      })}
    </div>
  </section>
);

/** "More by {artist}" and "Related songs" for the bottom of a song page. Renders nothing while loading or on failure. */
export default function RelatedSongs({ song }) {
  const { scriptMode } = useTheme();
  const [state, setState] = useState(null);
  const songId = song.id;

  useEffect(() => {
    let cancelled = false;
    setState(null);
    relatedCandidates(song).then(data => { if (!cancelled) setState(data); }).catch(() => {});
    return () => { cancelled = true; };
    // song is reloaded as a new object on every fetch; the id is the real identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songId]);

  if (!state) return null;
  const withFlag = list => list.map(s => ({ ...s, hasTranslation: state.translated.has(s.id) }));
  const more = moreByArtist(song, withFlag(state.artistSongs));
  const related = relatedSongs(song, withFlag(state.pool), { exclude: more.map(s => s.id) });
  const artist = primaryArtistName(song);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6">
      <Grid title={`More by ${artist}`} songs={more} scriptMode={scriptMode} translated={state.translated}
        action={<Link to={`/artist/${encodeURIComponent(artist)}`} className="text-sm text-primary hover:underline min-h-11 inline-flex items-center">All songs</Link>} />
      <Grid title="Related songs" songs={related} scriptMode={scriptMode} translated={state.translated} />
    </div>
  );
}
