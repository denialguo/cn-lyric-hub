import site from '../lib/site.json';
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { songsByArtist, likedSongIds, translatedSongIds, artistCollaborators } from '../lib/queries';
import { rankPopular, applyFilter } from '../lib/artistHub';
import { ArrowLeft, Mic2, Disc, Users } from 'lucide-react';
import SongCard from '../components/SongCard';
import { isConfirmedMissing, readPrerenderedPage, readPrerenderedSnapshot } from '../lib/seo';
import { canonicalArtistName } from '../lib/artistPages';
import { SITE_NAME, artistMeta } from '../lib/pageMeta';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/Navbar';

const Row = ({ title, songs, likedIds, action }) => (
  <section aria-label={title} className="mb-12">
    <div className="flex items-baseline justify-between gap-4 mb-4"><h2 className="text-xl font-bold">{title}</h2>{action}</div>
    <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
      {songs.map(song => <SongCard key={song.id} song={song} initialLikeCount={song.song_likes ? song.song_likes[0]?.count || 0 : undefined} initialIsLiked={likedIds.has(song.id)} />)}
    </div>
  </section>
);

const ArtistPage = () => {
  const { name } = useParams(); // Gets 'Jay Chou' from url
  const navigate = useNavigate();
  const { user } = useAuth();
  const [likedIds, setLikedIds] = useState(new Set());
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Decode the URL (e.g., "Jay%20Chou" -> "Jay Chou"). A malformed escape such as
  // "/artist/%" makes decodeURIComponent throw, which would take out the route.
  let artistName = name;
  try {
    artistName = decodeURIComponent(name);
  } catch {
    artistName = name;
  }

  const [songs, setSongs] = useState(() => readPrerenderedPage('artist', artistName) ?? []);
  const [translated, setTranslated] = useState(() => new Set((readPrerenderedPage('artist', artistName) ?? []).filter(song => song.hasTranslation).map(song => song.id)));
  const [collabs, setCollabs] = useState([]);
  const [artistRow, setArtistRow] = useState(null);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(songs.length === 0);

  useEffect(() => {
    let cancelled = false;
    const fallback = readPrerenderedPage('artist', artistName);
    setSongs(fallback ?? []);
    setLoading(!fallback);
    setLoadError(false);
    setCollabs([]);
    setArtistRow(null);
    setFilter('all');
    songsByArtist(artistName).then(({ songs: found, artist, error }) => {
      if (cancelled) return;
      setSongs(error ? fallback ?? [] : found);
      setLoadError(Boolean(error));
      setLoading(false);
      setArtistRow(artist ?? null);
      if (error || !found.length) return;
      // Two batched lookups for the whole page, never one per card.
      const ids = found.map(song => song.id);
      translatedSongIds(ids).then(set => { if (!cancelled) setTranslated(set); });
      if (artist) artistCollaborators(artist.id, ids).then(list => { if (!cancelled) setCollabs(list); });
    });
    return () => { cancelled = true; };
  }, [artistName, reloadKey]);

  // One batched query instead of SongCard firing two per card
  useEffect(() => {
    let cancelled = false;
    if (!user) { setLikedIds(new Set()); return; }
    likedSongIds(user.id).then((ids) => { if (!cancelled) setLikedIds(ids); });
    return () => { cancelled = true; };
  }, [user]);

  // A prerendered page carries the build's decision (artistPages), so static and hydrated heads
  // agree; otherwise apply the same rule to the loaded artist row and songs.
  const snapshot = readPrerenderedSnapshot('artist', artistName);
  const canonicalName = snapshot?.canonical ?? (artistRow ? canonicalArtistName(artistName, artistRow, songs) : artistName);
  const head = artistMeta(artistName, snapshot?.alias ?? null);

  return (
    <div className="min-h-screen bg-slate-950 text-white">
      <Helmet>
        <title>{head.title}</title>
        <meta name="description" content={head.description} />
        <meta property="og:site_name" content={SITE_NAME} />
        <meta property="og:title" content={head.title} />
        <meta name="twitter:title" content={head.title} />
        <meta property="og:description" content={head.description} />
        <meta name="twitter:description" content={head.description} />
        <link rel="canonical" href={`${site.origin}/artist/${encodeURIComponent(canonicalName)}`} />
        {/* Any URL can reach this route, so an artist with no songs must not be
            indexed as a thin near-duplicate of every other empty artist page. A failed
            fetch proves nothing, so it must not noindex a real artist. */}
        {isConfirmedMissing({ loading, error: loadError, found: songs.length }) && <meta name="robots" content="noindex, follow" />}
      </Helmet>
      <Navbar />
      <div role="main" className="max-w-6xl mx-auto p-6 md:p-12">

        <button onClick={() => navigate('/')} className="flex items-center text-slate-400 hover:text-white mb-8 transition-colors">
          <ArrowLeft className="w-5 h-5 mr-2" /> Back to Library
        </button>

        {/* ARTIST HEADER */}
        <div className="flex items-end gap-6 mb-12 border-b border-slate-800 pb-8">
            <div className="w-32 h-32 bg-slate-800 rounded-full flex items-center justify-center border-4 border-slate-700 shadow-2xl">
                <Mic2 size={48} className="text-slate-500" />
            </div>
            <div>
                <h1 className="text-4xl md:text-5xl font-black tracking-tight mb-2">{artistName}</h1>
                {((!loading && !loadError) || songs.length > 0) && <p className="text-slate-400 font-medium flex items-center gap-2">
                    <Disc size={18} /> {songs.length} {songs.length === 1 ? 'song' : 'songs'}
                    {translated.size > 0 && <button type="button" onClick={() => { setFilter('translated'); document.getElementById('artist-all-songs')?.scrollIntoView({ behavior: 'smooth' }); }} className="min-h-11 text-slate-500 hover:text-primary" title="Show only translated songs">· {translated.size} / {songs.length} translated</button>}
                </p>}
                {songs.length > 0 && translated.size > 0 && (
                  <div className="mt-3 h-1.5 w-48 max-w-full rounded-full bg-slate-800" role="img" aria-label={`${translated.size} of ${songs.length} songs have an English translation`}>
                    <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((translated.size / songs.length) * 100)}%` }} />
                  </div>
                )}
            </div>
        </div>

        {/* SONG GRID */}
        {loading ? (
            <div className="text-slate-500">Loading discography...</div>
        ) : loadError && songs.length === 0 ? (
            <div className="text-center py-16">
              <p role="status" className="text-slate-400 mb-2">Couldn’t load the songs.</p>
              <button onClick={() => setReloadKey(key => key + 1)} className="min-h-11 px-6 text-primary">Try again</button>
            </div>
        ) : songs.length === 0 ? (
            <div className="text-center py-16 bg-slate-900/50 rounded-2xl border border-white/5 border-dashed">
              <p className="text-slate-400 mb-2">We don't have any songs for “{artistName}” yet.</p>
              <button onClick={() => navigate('/')} className="text-primary hover:underline text-sm font-medium">Browse the library</button>
            </div>
        ) : (
          <>
            {songs.length >= 8 && <Row title="Popular" songs={rankPopular(songs, translated)} likedIds={likedIds} />}
            {collabs.length > 0 && (
              <section aria-label="Collaborations" className="mb-12">
                <h2 className="flex items-center gap-2 text-xl font-bold mb-4"><Users size={18} aria-hidden="true" /> Collaborations</h2>
                <ul className="flex flex-wrap gap-2">
                  {collabs.map(artist => (
                    <li key={artist.id}><Link to={`/artist/${encodeURIComponent(artist.name)}`} className="inline-flex items-center min-h-11 px-4 rounded-full border border-slate-700 text-slate-200 hover:border-primary hover:text-primary transition-colors">
                      {artist.name} <span className="ml-2 text-xs text-slate-500">{artist.count} {artist.count === 1 ? 'song' : 'songs'}</span>
                    </Link></li>
                  ))}
                </ul>
              </section>
            )}
            <section id="artist-all-songs" aria-label="All songs" className="scroll-mt-20">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h2 className="text-xl font-bold">All songs</h2>
                {songs.length > 3 && <div role="group" aria-label="Filter songs" className="flex gap-1 rounded-full border border-slate-800 p-1">
                  {[['all', 'All'], ['translated', 'Translated'], ['popular', 'Most popular'], ['newest', 'Newest']]
                    .filter(([id]) => id !== 'translated' || translated.size > 0)
                    .map(([id, label]) => (
                      <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}
                        className={`min-h-11 px-3 sm:px-4 rounded-full text-sm transition-colors ${filter === id ? 'bg-primary text-white' : 'text-slate-400 hover:text-white'}`}>{label}</button>
                    ))}
                </div>}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {applyFilter(songs, filter, translated).map(song => (
                  <SongCard key={song.id} song={song} hasTranslation={translated.has(song.id)}
                    initialLikeCount={song.song_likes ? song.song_likes[0]?.count || 0 : undefined}
                    initialIsLiked={likedIds.has(song.id)} />
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};

export default ArtistPage;
