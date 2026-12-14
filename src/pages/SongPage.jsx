import site from '../lib/site.json';
import { selectedLineTranslation, matchesLine } from '../lib/lineAnchors';
import React, { useEffect, useMemo, useState, useRef } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { Music, Info, Type, Plus, Minus, RotateCcw, ArrowUp, X, ChevronDown } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { tify, sify } from 'chinese-conv'; 
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext'; 
import { Helmet } from 'react-helmet-async'; 
import { AnimatePresence } from 'motion/react';
import * as M from 'motion/react-m';
import CommentsSection from '../components/CommentsSection';
import Navbar from '../components/Navbar';
import LyricLine from '../components/LyricLine';
import VideoEmbed from '../components/VideoEmbed';
import LineSidebar from '../components/LineSidebar';
import RelatedSongs from '../components/RelatedSongs';
import LineActions from '../components/LineActions';
import ShareCardDialog from '../components/ShareCardDialog';
import SelectionLookup from '../components/SelectionLookup';
import SongShare from '../components/SongShare';
import SongPrint from '../components/SongPrint';
import NotebookEditor from '../components/NotebookEditor';
import { noteFromLine } from '../lib/notebook';
import { SaveSongButton } from '../components/SavedSongs';
import { lineElementId, parseLineHash, resolveLine, buildLineHash } from '../lib/lineLinks';
import { youtubeId } from '../lib/youtube';
import { loadCues } from '../lib/timingData';
import { recordView } from '../lib/recentlyViewed';
import { isAdmin } from '../lib/identity';
import { readJson, writeJson, readString, writeString } from '../lib/storage';
import { isConfirmedMissing, readPrerenderedPage, songBreadcrumbs } from '../lib/seo';
import { SITE_NAME, songMeta, songStructuredData, withSite } from '../lib/pageMeta';
import { repeatsOriginal } from '../lib/multilingual';
import RecordingGuide, { RecordingLinks } from '../components/RecordingGuide';
import { recordingFor } from '../lib/recordings';
import useSongPronunciation from '../hooks/useSongPronunciation';
import { readingHints, pinyinAboveLevel } from '../lib/readingHints';
import { isChinese } from '../utils/lyrics';
import { songHeading } from '../lib/songHeading';
import { coverSrc } from '../lib/covers';
import { hasArtistPage } from '../lib/related';
import TonePractice from '../components/TonePractice';
import PinyinGuide from '../components/PinyinGuide';
import { trackFeature } from '../lib/analytics';
// Below the fold and carries the HSK table, so it loads after the lyrics.
const ReadingLevel = React.lazy(() => import('../components/ReadingLevel'));

// Color swatches for the picker
const colorSwatches = [
  { id: 'default', hex: null, label: 'Default' },
  { id: 'cyan',    hex: '#06b6d4', label: 'Cyan' },
  { id: 'rose',    hex: '#f43f5e', label: 'Rose' },
  { id: 'violet',  hex: '#8b5cf6', label: 'Violet' },
  { id: 'amber',   hex: '#f59e0b', label: 'Amber' },
  { id: 'emerald', hex: '#10b981', label: 'Emerald' },
  { id: 'blue',    hex: '#3b82f6', label: 'Blue' },
  { id: 'pink',    hex: '#ec4899', label: 'Pink' },
];

// Defined at module scope on purpose: declaring these inside SongPage's body made
// them a new component type every render, remounting the panel on each keystroke.
const SizeControl = ({ label, type, fontSettings, updateSize }) => (
  <div className="flex items-center justify-between gap-4 mb-2">
    <span className="text-slate-400 text-xs font-bold uppercase tracking-wider w-16">{label}</span>
    <div className="flex items-center gap-3 bg-slate-950 rounded-lg p-1 border border-slate-700">
      <button type="button" onClick={() => updateSize(type, -1)} className="p-2.5 hover:text-white text-slate-400 transition-colors" disabled={fontSettings[type] <= 0} aria-label={`Decrease ${label} size`}>
        <Minus size={14} />
      </button>
      <div className="flex gap-1">
        {[0, 1, 2, 3, 4, 5, 6].map(i => (
          <div key={i} className={`w-1.5 h-3 rounded-full ${i <= fontSettings[type] ? 'bg-primary' : 'bg-slate-800'}`} />
        ))}
      </div>
      <button type="button" onClick={() => updateSize(type, 1)} className="p-2.5 hover:text-white text-slate-400 transition-colors" disabled={fontSettings[type] >= 6} aria-label={`Increase ${label} size`}>
        <Plus size={14} />
      </button>
    </div>
  </div>
);

const ColorRow = ({ label, type, lyricColors, updateColor }) => {
  const current = lyricColors[type];
  return (
    <div className="mb-3">
      <span className="block mb-2 text-slate-400 text-xs font-bold uppercase tracking-wider">{label}</span>
      <div className="flex items-center justify-between">
        {colorSwatches.map(sw => {
          const isSelected = sw.hex ? current === sw.hex : current === 'default';
          return (
            <button
              key={sw.id}
              type="button"
              onClick={() => updateColor(type, sw)}
              title={sw.label}
              aria-pressed={isSelected}
              aria-label={`${label} colour: ${sw.label}`}
              className={`w-6 h-6 shrink-0 rounded-full transition-all ${
                isSelected
                  ? 'ring-2 ring-white ring-offset-1 ring-offset-slate-900 scale-110'
                  : 'opacity-60 hover:opacity-100 hover:scale-105'
              }`}
              style={{ backgroundColor: sw.hex || 'transparent', border: !sw.hex ? '2px dashed rgb(71 85 105)' : 'none' }}
            />
          );
        })}
      </div>
    </div>
  );
};

// Same row shape as SizeControl: uppercase label left, control right.
const SwitchRow = ({ id, label, checked, onChange, title }) => (
  <div className="flex items-center justify-between gap-4 mb-2 min-h-11">
    <span id={id} className="text-slate-400 text-xs font-bold uppercase tracking-wider">{label}</span>
    <button type="button" role="switch" aria-checked={checked} aria-labelledby={id} title={title} onClick={() => onChange(!checked)}
      className="inline-flex h-11 items-center px-1">
      <span className={`relative w-9 h-5 rounded-full transition-colors ${checked ? 'bg-primary' : 'bg-slate-700'}`}>
        <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${checked ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  </div>
);

const SongPage = () => {
  const { slug } = useParams();
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const { hash, key: locationKey } = useLocation();
  const [flashLine, setFlashLine] = useState(null);
  const [cardLine, setCardLine] = useState(null);
  const [notebookEntry, setNotebookEntry] = useState(null);
  useEffect(() => { setNotebookEntry(null); }, [slug]);
  const [showTop, setShowTop] = useState(false);
  const { scriptMode, toggleScript, lyricColors, setLyricColors, learnerMode, setLearnerMode } = useTheme(); 
  
  const [song, setSong] = useState(() => readPrerenderedPage('song', slug));
  const recording = useMemo(() => recordingFor(song), [song]);
  const pronunciation = useSongPronunciation(song, recording);
  const [loading, setLoading] = useState(!song);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [fontSettings, setFontSettings] = useState(() =>
    readJson('lyric_font_settings', { pinyin: 3, zh: window.matchMedia('(max-width: 639px)').matches ? 4 : 5, en: 3 })
  );
  const lyricFont = ['serif', 'system', 'kai', 'mono', 'brush', 'cursive', 'hand', 'round', 'elegant'].includes(fontSettings.family) ? fontSettings.family : 'default';

  const roomy = typeof fontSettings.roomy === 'boolean' ? fontSettings.roomy : pronunciation.mode === 'jyutping';
  const pinyinRoom = Number.isFinite(fontSettings.roomAmount) ? Math.min(1.2, Math.max(0, fontSettings.roomAmount)) : 0.45;
  const [hints, setHints] = useState(() => readingHints(readJson('reading-hints', null)));
  const [revealedLines, setRevealedLines] = useState(new Set());
  useEffect(() => { writeJson('reading-hints', hints); setRevealedLines(new Set()); }, [hints]);
  useEffect(() => { setRevealedLines(new Set()); }, [slug]);
  // The HSK table is only fetched once someone limits pinyin by level; until then every character keeps it.
  const [charLevel, setCharLevel] = useState(null);
  useEffect(() => {
    if (learnerMode && hints.pinyinAbove && !charLevel) import('../lib/readingLevel').then(module => setCharLevel(() => module.charLevel)).catch(() => {});
  }, [learnerMode, hints.pinyinAbove, charLevel]);
  const pinyinFor = useMemo(() => learnerMode && hints.pinyinAbove && charLevel ? pinyinAboveLevel(hints.pinyinAbove, charLevel) : undefined, [learnerMode, hints.pinyinAbove, charLevel]);
  const [showSettings, setShowSettings] = useState(false);
  const [toolsOpened, setToolsOpened] = useState(false);
  // One-time pointer to the appearance panel; most visitors never find it on their own.
  const [appearanceSeen, setAppearanceSeen] = useState(() => readString('appearance-seen', '') === '1');
  const [hasEarlier, setHasEarlier] = useState(false);
  const settingsRef = useRef(null);
  
  const [selectedLine, setSelectedLine] = useState(null);
  const commentReturnRef = useRef(null);
  const [customTranslations, setCustomTranslations] = useState({});

  // If the user switches lyric lines while focused, the nested sidebar viewer
  // unmounts. The song page remains alive and restores the original line when
  // browser Back returns to the single focus-history entry.
  useEffect(() => {
    const handleCommentReturn = event => {
      const snapshot = event.state?.cnlyricsCommentReturn;
      if (!snapshot || snapshot.songId !== song?.id) return;
      commentReturnRef.current = snapshot;
      setSelectedLine(snapshot.sidebarOpen && Number.isInteger(snapshot.selectedLineId)
        ? snapshot.selectedLineId : null);
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: snapshot.scrollY ?? 0, left: 0, behavior: 'instant' });
      });
    };
    window.addEventListener('popstate', handleCommentReturn);
    return () => window.removeEventListener('popstate', handleCommentReturn);
  }, [song?.id]);

  useEffect(() => {
    const snapshot = commentReturnRef.current;
    if (!snapshot || snapshot.selectedLineId !== selectedLine) return;
    if (!snapshot.sidebarOpen) { commentReturnRef.current = null; return; }
    let frame;
    let attempts = 0;
    const scrollToSidebar = () => {
      const panel = document.querySelector('[data-lyric-comment-scroll]');
      if (!panel && ++attempts < 45) {
        frame = window.requestAnimationFrame(scrollToSidebar);
        return;
      }
      if (panel) panel.scrollTop = snapshot.sidebarScrollTop ?? 0;
      commentReturnRef.current = null;
    };
    frame = window.requestAnimationFrame(scrollToSidebar);
    return () => window.cancelAnimationFrame(frame);
  }, [selectedLine]);
  const [submitterUsername, setSubmitterUsername] = useState(null);
  const [coverFailed, setCoverFailed] = useState(false);

  // Reload per-song line preferences whenever the slug changes. This must be an
  // effect, not a useState initializer — an initializer runs once per mount, and
  // SongPage stays mounted while navigating between songs.
  useEffect(() => {
    setCustomTranslations(readJson(`prefs_${slug}`, {}));
  }, [slug]);

  useEffect(() => {
    // Don't persist the empty object the slug-change reset briefly holds, or it
    // would wipe the stored prefs for the song we're navigating to.
    if (Object.keys(customTranslations).length) writeJson(`prefs_${slug}`, customTranslations);
  }, [customTranslations, slug]);

  useEffect(() => {
    writeJson('lyric_font_settings', fontSettings);
  }, [fontSettings]);

  useEffect(() => {
    if (showSettings && !appearanceSeen) { setAppearanceSeen(true); writeString('appearance-seen', '1'); }
  }, [showSettings, appearanceSeen]);

  // Only offer "Earlier contributions" when this song has some: rows whose lyric line was since edited.
  const songId = song?.id;
  const songLyrics = song?.lyrics_chinese;
  useEffect(() => {
    if (!songId) return;
    let cancelled = false;
    const lines = (songLyrics || '').split('\n');
    Promise.all(['line_translations', 'line_comments'].map(table =>
      supabase.from(table).select('line_index, original_line').eq('song_id', songId)
    )).then(results => {
      if (!cancelled) setHasEarlier(results.some(({ data }) => data?.some(row => !matchesLine(row, lines))));
    });
    return () => { cancelled = true; };
  }, [songId, songLyrics]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target)) {
        setShowSettings(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    // Guard against a slow response for an old slug landing after a newer one
    let cancelled = false;
    // Only this route's build snapshot can survive a failed refresh.
    const fallback = readPrerenderedPage('song', slug);
    setSong(fallback);
    setSelectedLine(null);
    setCoverFailed(false);
    setLoading(!fallback);
    setLoadError(false);
    const fetchSong = async () => {
      let { data, error } = await supabase.from('songs').select('*').eq('slug', slug).maybeSingle();
      if (cancelled) return;
      if (!data && !error) {
        // An old slug (the 301 in vercel.json covers crawlers; this covers a redirect not yet deployed).
        const { data: alias } = await supabase.from('song_slug_aliases').select('songs(slug)').eq('old_slug', slug).maybeSingle();
        if (cancelled) return;
        if (alias?.songs?.slug) { navigate(`/song/${alias.songs.slug}`, { replace: true }); return; }
      }
      if (error) console.error('Song fetch failed:', error.message);
      setLoadError(Boolean(error));
      setSong(error ? fallback : data ?? null);
      setLoading(false);
    };
    fetchSong();
    return () => { cancelled = true; };
  }, [slug, reloadKey, navigate]);

  // Resolve the submitter to a real profile so we only ever link somewhere that
  // exists. songs.user_id references auth.users, not profiles, so there is no FK
  // to embed through — this is a deliberate second query.
  useEffect(() => {
    if (!song?.user_id) { setSubmitterUsername(null); return; }
    let cancelled = false;
    supabase.from('profiles').select('username').eq('id', song.user_id).maybeSingle()
      .then(({ data }) => { if (!cancelled) setSubmitterUsername(data?.username ?? null); });
    return () => { cancelled = true; };
  }, [song?.user_id]);

  // "Back to top" only once the page is long enough to need it.
  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 900);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Only a real, loaded song counts as viewed.
  useEffect(() => { if (song?.slug && song.slug === slug) recordView(song); }, [song, slug]);

  // Deep link (#line-14-ab12): scroll to the line once the lyrics are on screen and flash it.
  useEffect(() => {
    setFlashLine(null);
    const parsed = parseLineHash(hash);
    if (!parsed || song?.slug !== slug || !songLyrics || pronunciation.loading) return;
    const found = resolveLine(songLyrics.split('\n'), parsed);
    if (!found) return;
    let timer;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(lineElementId(found.index));
      if (!target) return;
      if (found.exact) target.querySelector('[role="button"]')?.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      // An inexact match (the line was edited) scrolls near it but never highlights a guess.
      if (!found.exact) return;
      setFlashLine(found.index);
      timer = setTimeout(() => setFlashLine(null), 2800);
    });
    return () => { window.cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [hash, locationKey, songLyrics, song?.slug, slug, pronunciation.loading]);

  const updateSize = (type, increment) => {
    setFontSettings(prev => {
        const next = prev[type] + increment;
        if (next < 0 || next > 6) return prev;
        return { ...prev, [type]: next };
    });
  };

  const updateColor = (type, swatch) => {
    setLyricColors(prev => ({ ...prev, [type]: swatch.hex || 'default' }));
  };

  const handleLineClick = (index) => {
    setSelectedLine(prev => prev === index ? null : index);
  };

  const handleSelectTranslation = (newText) => {
    setCustomTranslations(prev => ({ ...prev, [selectedLine]: newText === null ? null : { content: newText, original_line: (song.lyrics_chinese || '').split('\n')[selectedLine] } }));
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950">
        <Navbar />
        <div className="max-w-5xl mx-auto px-6 py-20 text-slate-500">Loading lyrics…</div>
      </div>
    );
  }

  if (!song) {
    return (
      <div className="min-h-screen bg-slate-950">
        {/* Bad slugs must not be indexed as thin duplicates of each other. On a load
            error, leave the prerendered head (title, canonical, robots) untouched. */}
        {isConfirmedMissing({ loading, error: loadError, found: song }) && (
          <Helmet>
            <title>{withSite('Song not found')}</title>
            <meta name="robots" content="noindex, follow" />
          </Helmet>
        )}
        <Navbar />
        <div className="max-w-2xl mx-auto px-6 py-24 text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-slate-900 rounded-full border border-slate-800 mb-6">
            <Music className="w-7 h-7 text-slate-600" />
          </div>
          <h1 className="text-2xl font-bold text-white mb-2">{loadError ? 'Couldn’t load the lyrics' : 'We couldn’t find that song'}</h1>
          <p className="text-slate-400 mb-8">{loadError ? 'Check your connection and try again.' : 'The link may be out of date, or the song may have been removed.'}</p>
          {loadError && <button onClick={() => setReloadKey(key => key + 1)} className="block mx-auto mb-6 min-h-11 px-6 text-primary">Try again</button>}
          <Link to="/" className="inline-flex items-center gap-2 bg-primary text-white font-bold px-6 py-3 rounded-full hover:opacity-90 transition-opacity">
            Browse the library
          </Link>
        </div>
      </div>
    );
  }

  const videoId = youtubeId(song.youtube_url);
  const rawChinese = song.lyrics_chinese || "";
  const canonicalLines = rawChinese.split('\n');
  const convertedChinese = scriptMode === 'traditional' ? tify(rawChinese) : sify(rawChinese);
  const chineseLines = convertedChinese.split('\n');
  const pinyinLines = pronunciation.lines;
  const englishLines = song.lyrics_english ? song.lyrics_english.split('\n') : [];
  const maxLines = Math.max(chineseLines.length, pinyinLines.length, englishLines.length);
  const lines = Array.from({ length: maxLines });
  const effectiveEnglish = lines.map((_, i) => selectedLineTranslation(customTranslations[i], canonicalLines[i]) ?? (englishLines[i] || ""));

  // Same text as the prerendered hero (scripts/prerender.cjs songHero), so both render at one size.
  const { displayTitle, primaryArtist, displayArtist, showSecondaryArtist, heroArtists } = songHeading(song, scriptMode);
  const heroCover = coverSrc(song.cover_url, 320);
  const releaseYear = recording?.year ?? song.year;
  const seo = songMeta(song, recording); // same templates as the prerender, so head tags agree


  return (
    <div className="min-h-screen bg-slate-950 text-slate-900 dark:text-white pb-20">
      <Helmet>
        <title>{seo.title}</title>
        <meta name="description" content={seo.description} />
        <link rel="canonical" href={`${site.origin}/song/${song.slug}`} />
        <meta property="og:site_name" content={SITE_NAME} />
        <meta property="og:title" content={seo.title} />
        <meta name="twitter:title" content={seo.title} />
        <meta property="og:description" content={seo.description} />
        <meta name="twitter:description" content={seo.description} />
        <meta property="og:image" content={song.cover_url || `${site.origin}/logo.png`} />
        <meta property="og:type" content="music.song" />
        <meta property="og:url" content={`${site.origin}/song/${song.slug}`} />
        <meta name="twitter:card" content="summary_large_image" />
        <script type="application/ld+json">{JSON.stringify(songStructuredData(song, site.origin, recording))}</script>
        <script type="application/ld+json">{JSON.stringify(songBreadcrumbs(song, site.origin))}</script>
      </Helmet>

      <Navbar />

      {/* HERO SECTION */}
      <main>
      <div className="relative overflow-hidden" data-song-hero>
        <div className="absolute inset-0 bg-gradient-to-b from-slate-900/50 to-slate-950 hero-gradient z-10 pointer-events-none" />
        {song.cover_url && !coverFailed ? (
          <img src={heroCover} className="absolute inset-0 w-full h-full object-cover opacity-30 blur-xl scale-110" alt="" decoding="async" fetchPriority="high" onError={() => setCoverFailed(true)} />
        ) : (
          <div className="absolute inset-0 bg-slate-900" />
        )}
        <div className="relative z-20 px-4 py-4 sm:px-6 sm:py-8 md:py-12 w-full max-w-5xl mx-auto flex items-center gap-4 md:gap-8">
          {song.cover_url && !coverFailed ? (
            <img src={heroCover} className="w-16 h-16 sm:w-40 sm:h-40 shrink-0 rounded-xl shadow-2xl border border-white/10" alt={`Album cover for ${displayTitle} by ${primaryArtist}`} onError={() => setCoverFailed(true)} />
          ) : (
            <div className="w-16 h-16 sm:w-40 sm:h-40 shrink-0 rounded-xl shadow-2xl border border-white/10 bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center">
              <Music className="w-16 h-16 text-slate-600" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl sm:text-3xl md:text-5xl font-black mb-1 sm:mb-2 tracking-tight text-white [overflow-wrap:anywhere]">{displayTitle}</h1>
            {song.title_en && song.title_en !== song.title_zh && (
              <p className="text-sm sm:text-xl text-slate-400 font-medium mb-1 sm:mb-3 italic">{song.title_en}</p>
            )}
            <p className="text-base sm:text-xl font-medium">
              {heroArtists.map((artist, i, arr) => (
                <span key={i}>
                  {/* Placeholder credits ("Unknown") have no artist page to link to. */}
                  {hasArtistPage(artist) ? (
                    <Link to={`/artist/${encodeURIComponent(artist)}`} className="text-primary hover:underline transition-colors">
                      {artist}
                    </Link>
                  ) : artist}
                  {i < arr.length - 1 && ', '}
                </span>
              ))}
              {showSecondaryArtist && (
                <span className="text-slate-300 text-sm ml-2">
                  {displayArtist}
                </span>
              )}
            </p>
          </div>
        </div>
      </div>

      {recording && <RecordingGuide key={song.slug} recording={recording} pronunciation={pronunciation} scriptMode={scriptMode} />}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 mt-2 sm:mt-6 grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-6 lg:gap-10 relative">
        
        {/* LYRICS COLUMN */}
        <div className="order-2 lg:order-1 lg:col-span-2 min-w-0 space-y-4">
           
           {/* Controls Header */}
           <div className="flex flex-wrap justify-between items-center gap-1 sm:gap-2 mb-2 sm:mb-4 relative z-50">
             <h2 className="sr-only sm:not-sr-only sm:flex text-xl font-bold text-slate-500 dark:text-slate-400 items-center gap-2">
              <Music className="w-5 h-5" /> Lyrics
             </h2>
             <div className="flex flex-wrap w-full sm:w-auto gap-1 sm:gap-3 items-center justify-between">
                 
                 {/* SETTINGS DROPDOWN */}
                 <div ref={settingsRef}>
                    <button 
                      onClick={() => setShowSettings(!showSettings)}
                      aria-expanded={showSettings}
                      aria-controls="lyric-appearance"
                      className={`flex items-center gap-2 text-xs font-bold px-3 min-h-11 rounded-full border transition-all ${showSettings ? 'bg-primary text-white border-primary' : 'border-slate-700 text-slate-400 hover:border-primary hover:text-primary'}`}
                    >
                      <Type className="w-3 h-3" /> Appearance
                    </button>
                    {!appearanceSeen && !showSettings && (
                      <span className="relative hidden sm:block">
                      <M.span
                        aria-hidden="true"
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: .8, duration: .3 }}
                        className="appearance-hint"
                      >10 fonts, sizes &amp; colors</M.span>
                      </span>
                    )}
                    
                    <AnimatePresence>
                    {showSettings && (
                      <M.div initial={{ opacity: 0, y: -8, scale: .97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: .97 }} transition={{ type: 'spring', duration: .25, bounce: .15 }} style={{ transformOrigin: 'top right' }} id="lyric-appearance" onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); setShowSettings(false); settingsRef.current?.querySelector('button')?.focus(); } }} className="fixed z-10 right-4 top-20 sm:absolute sm:right-0 sm:top-full mt-3 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-4 w-80 max-w-[calc(100vw-2rem)] sm:max-w-full max-h-[calc(100dvh-7rem)] sm:max-h-[70dvh] overflow-y-auto">
                          
                          <div className="-mt-2 -mr-2 mb-2 flex items-center justify-between">
                            <p className="text-sm font-bold text-white">Appearance</p>
                            <button type="button" aria-label="Close appearance" onClick={() => { setShowSettings(false); settingsRef.current?.querySelector('button')?.focus(); }} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:text-white"><X size={18} aria-hidden="true" /></button>
                          </div>
                          <SwitchRow id="show-pinyin-label" label={`Show ${pronunciation.label}`} checked={hints.pinyin}
                            onChange={value => setHints(previous => ({ ...previous, pinyin: value }))} />
                          {englishLines.some((line, i) => line.trim() && !repeatsOriginal(canonicalLines[i], line)) && (
                            <SwitchRow id="show-english-label" label="Show English" checked={hints.english}
                              onChange={value => setHints(previous => ({ ...previous, english: value }))} />
                          )}
                          <div className="h-px bg-slate-800 my-4" />
                          <label htmlFor="lyric-font" className="text-xs text-slate-400 block mb-2">Lyric font</label>
                          <select
                            id="lyric-font"
                            name="lyric-font"
                            value={lyricFont}
                            onChange={event => setFontSettings(prev => ({ ...prev, family: event.target.value }))}
                            className="w-full min-h-11 bg-slate-950 text-slate-200 border border-slate-700 rounded-lg px-3 text-base sm:text-sm"
                          >
                            <option value="default">Default</option>
                            <option value="serif">Serif</option>
                            <option value="system">System</option>
                            <option value="kai">Kai — calligraphic</option>
                            <option value="brush">Brush — bold calligraphy</option>
                            <option value="cursive">Cursive — flowing script</option>
                            <option value="hand">Handwritten — casual</option>
                            <option value="round">Rounded — playful</option>
                            <option value="elegant">Elegant — display serif</option>
                            <option value="mono">Monospace — typewriter</option>
                          </select>
                          <p className="text-xs text-slate-400 mt-2">Fonts vary by device. If one isn’t available, a similar font is used.</p>
                          <label htmlFor="lyric-pronunciation" className="text-xs text-slate-400 block mt-4 mb-2">Pronunciation</label>
                          <select id="lyric-pronunciation" value={pronunciation.mode} onChange={event => { pronunciation.choose(event.target.value); trackFeature('pronunciation', { mode: event.target.value }); }}
                            className="w-full min-h-11 bg-slate-950 text-slate-200 border border-slate-700 rounded-lg px-3 text-base sm:text-sm">
                            <option value="pinyin">Mandarin pinyin</option>
                            <option value="jyutping">Cantonese Jyutping</option>
                          </select>
                          {pronunciation.mode === 'jyutping' && !pronunciation.error && <p className="text-xs text-slate-400 mt-2">Tone numbers 1–6. {recording?.checks.length ? 'Selected phrases have been checked. Other readings are automatic.' : 'Readings are automatic, so check them against the recording.'}</p>}
                          <div className="h-px bg-slate-800 my-4" />

                          {/* SIZE CONTROLS */}
                          <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider mb-3">Size</p>
                          <SizeControl label={pronunciation.label} type="pinyin" fontSettings={fontSettings} updateSize={updateSize} />
                          <SizeControl label="Hanzi" type="zh" fontSettings={fontSettings} updateSize={updateSize} />
                          <SizeControl label="English" type="en" fontSettings={fontSettings} updateSize={updateSize} />
                          <SwitchRow id="pinyin-room-label" label={`${pronunciation.label} spacing`} checked={roomy}
                            title={`Gives every ${pronunciation.label} syllable room, even if characters sit further apart`}
                            onChange={value => setFontSettings(prev => ({ ...prev, roomy: value }))} />
                          {roomy && (
                            <div className="flex items-center justify-between gap-4 mb-2">
                              <label htmlFor="pinyin-room" className="text-slate-400 text-xs font-bold uppercase tracking-wider w-16">Gap</label>
                              <input id="pinyin-room" type="range" min="0" max="1.2" step="0.05" value={pinyinRoom} onChange={event => setFontSettings(prev => ({ ...prev, roomAmount: Number(event.target.value) }))} className="flex-1 min-h-11 accent-[rgb(var(--color-primary-rgb))]" />
                            </div>
                          )}
                          
                          <div className="h-px bg-slate-800 my-4" />
                          
                          {/* COLOR CONTROLS */}
                          <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider mb-3">Colors</p>
                          <ColorRow label={pronunciation.label} type="pinyin" lyricColors={lyricColors} updateColor={updateColor} />
                          <ColorRow label="Hanzi" type="hanzi" lyricColors={lyricColors} updateColor={updateColor} />
                          <ColorRow label="English" type="english" lyricColors={lyricColors} updateColor={updateColor} />

                          {/* Reset colors */}
                          {(lyricColors.pinyin !== 'default' || lyricColors.hanzi !== 'default' || lyricColors.english !== 'default') && (
                            <button 
                              onClick={() => setLyricColors({ pinyin: 'default', hanzi: 'default', english: 'default' })}
                              className="w-full mt-2 text-[10px] text-slate-500 hover:text-white flex items-center justify-center gap-1 py-1 transition-colors"
                            >
                              <RotateCcw size={10} /> Reset colors
                            </button>
                          )}

                          <div className="h-px bg-slate-800 my-4" />
                          
                          {/* SCRIPT TOGGLE */}
                          <div className="flex justify-between items-center">
                              <span className="text-slate-400 text-xs font-bold uppercase tracking-wider">Script</span>
                              <button onClick={toggleScript} className="text-sm bg-slate-950 border border-slate-700 px-4 py-1.5 rounded-lg text-white hover:border-primary hover:text-primary transition-colors font-medium">
                                {scriptMode === 'simplified' ? '简体字' : '繁体字'}
                              </button>
                          </div>
                          <div className="h-px bg-slate-800 my-4" />
                          <SwitchRow id="learner-mode-label" label="Learner tools" checked={learnerMode}
                            title="HSK levels, word meanings, tone practice, vocabulary notebook"
                            onChange={value => { setLearnerMode(value); if (value) trackFeature('learner_mode'); }} />
                          <p className="text-xs text-slate-400">HSK levels, word meanings, tone practice and a vocabulary notebook.</p>
                      </M.div>
                    )}
                    </AnimatePresence>
                 </div>

                 <SaveSongButton song={song} />
                 <SelectionLookup checkedReadings={recording?.checked} pronunciationMode={pronunciation.mode} containerSelector="[data-lyric-list]" onSavePhrase={learnerMode ? (term, index) => setNotebookEntry(noteFromLine(song, index, term, effectiveEnglish[index], pinyinLines[index] || '')) : undefined} />
                 <SongShare title={displayTitle} artist={primaryArtist} slug={song.slug} />
                 {videoId && (isAdmin(user, profile) || loadCues(song.slug, Infinity).length > 0) && (
                   <Link to={`/song/${song.slug}/karaoke`} className="min-h-11 inline-flex items-center text-xs text-slate-400 hover:text-primary">Karaoke</Link>
                 )}
             </div>
           </div>

           {/* Learner tools stay one tap away so phones reach the lyrics first. */}
           {learnerMode && <details onToggle={event => { if (event.currentTarget.open) { setToolsOpened(true); trackFeature('study_tools'); } }} className="group/tools rounded-xl border border-slate-800 text-sm text-slate-300">
             <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-slate-400 hover:text-slate-200 [&::-webkit-details-marker]:hidden">
               <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open/tools:rotate-180" /> Study tools
               {(pronunciation.mode === 'jyutping' || hints.pinyinAbove > 0) && <span className="text-xs text-primary">{[pronunciation.mode === 'jyutping' && 'Jyutping', hints.pinyinAbove > 0 && `${pronunciation.label} for HSK ${hints.pinyinAbove + 1}+`].filter(Boolean).join(' · ')}</span>}
             </summary>
             <div className="space-y-3 border-t border-slate-800 p-3">
               <label className="flex flex-wrap items-center gap-x-3 gap-y-1">
                 Show {pronunciation.label} for
                 <select value={hints.pinyinAbove} onChange={event => { setHints(previous => ({ ...previous, pinyinAbove: Number(event.target.value) })); trackFeature('pinyin_level', { level: Number(event.target.value) }); }} className="min-h-11 max-w-full rounded-lg border border-slate-600 bg-slate-900 px-3 text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                   <option value={0}>all characters</option>
                   {[1, 2, 3, 4, 5, 6].map(level => <option key={level} value={level}>HSK {level + 1}+ characters</option>)}
                 </select>
               </label>
               {/* Mounted on first open: the guide loads pinyin-pro (~140 KB gzip). */}
               {toolsOpened && pronunciation.mode === 'pinyin' && <PinyinGuide chinese={song.lyrics_chinese} pinyin={song.lyrics_pinyin} scriptMode={scriptMode} />}
               <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                 {pronunciation.mode !== 'jyutping' && <TonePractice chinese={song.lyrics_chinese} pinyin={song.lyrics_pinyin} scriptMode={scriptMode} />}
                 <SongPrint pronunciationLabel={pronunciation.label} slug={song.slug} title={displayTitle} artist={primaryArtist} original={chineseLines} pinyin={pinyinLines} english={effectiveEnglish} />
               </div>
             </div>
           </details>}
           {pronunciation.loading && <p role="status" className="text-xs text-slate-400">Loading Jyutping…</p>}
           {pronunciation.error && <div role="alert" className="flex flex-wrap items-center gap-x-3 text-sm text-rose-300"><p>Couldn’t load Jyutping.</p><button type="button" onClick={() => pronunciation.choose('pinyin')} className="min-h-11 text-primary hover:underline">Use Mandarin pinyin</button></div>}
           {learnerMode && (!hints.pinyin || !hints.english || hints.pinyinAbove > 0) && <p className="text-xs text-slate-400">Try reading a line, then reveal its hints to check yourself.</p>}
           <p className="sr-only sm:not-sr-only text-xs text-slate-400">Select a line to compare translations or join the discussion.</p>
           {/* LYRICS LIST */}
           <div className="space-y-1 sm:space-y-4" data-lyric-list data-lyric-font={lyricFont} data-pinyin-room={roomy ? 'true' : undefined} style={{ '--pinyin-room': `${pinyinRoom}em` }}>
            {(() => {
              const effective = effectiveEnglish;
              return lines.map((_, index) => {
              const line = chineseLines[index] || ""; 
              const py = pinyinLines[index] || ""; 
              const activeTranslation = effective[index];

              if (!line.trim() && !activeTranslation.trim()) return <div key={index} className="h-6"></div>;

              const section = recording?.sections.find(item => item.index === index);
              return (
                <div key={index} id={lineElementId(index)} data-lyric-index={index} className={`group/line relative scroll-mt-3 rounded-xl transition-shadow duration-700 ${flashLine === index ? 'ring-2 ring-primary has-[:focus-visible]:ring-0 shadow-[0_0_0_6px_rgb(var(--color-primary-rgb)/0.15)]' : ''}`}>
                  {section && (
                    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 border-t border-slate-800 px-2 text-sm font-semibold text-slate-300">
                      <h3>{section.label}</h3>
                      <RecordingLinks recording={recording} section={section.label} scriptMode={scriptMode} />
                    </div>
                  )}
                  <div className="relative">
                    <LyricLine
                      index={index}
                      originalText={line}
                      pinyin={py}
                      characterPronunciation={pronunciation.syllables?.[index] ?? (pronunciation.mode === 'jyutping' ? [] : undefined)}
                      translatedText={activeTranslation}
                      isActive={selectedLine === index}
                      fontSettings={fontSettings}
                      showPinyin={(hints.pinyin || revealedLines.has(index)) && !pronunciation.loading && !pronunciation.error}
                      showEnglish={hints.english || revealedLines.has(index)}
                      pinyinFor={revealedLines.has(index) ? undefined : pinyinFor}
                      lyricColors={lyricColors}
                      onClick={handleLineClick}
                    />
                    {learnerMode && (((!hints.pinyin || pinyinFor) && [...line].some(char => isChinese(char) && !(hints.pinyin && pinyinFor(char)))) || (!hints.english && activeTranslation.trim() && !repeatsOriginal(line, activeTranslation))) && (
                      <button type="button" aria-label={`${revealedLines.has(index) ? 'Hide' : 'Reveal'} hints for line ${index + 1}`} aria-expanded={revealedLines.has(index)}
                        onClick={() => { trackFeature('reveal_hints'); setRevealedLines(previous => { const next = new Set(previous); if (next.has(index)) next.delete(index); else next.add(index); return next; }); }}
                        className="ml-4 min-h-11 px-2 text-xs text-slate-400 hover:text-primary">
                        {revealedLines.has(index) ? 'Hide hints' : 'Reveal hints'}
                      </button>
                    )}
                    <LineActions pronunciationLabel={pronunciation.label} index={index} canonicalLines={canonicalLines}
                      line={{ original: line, pinyin: fontSettings.pinyin >= 0 ? py : '', english: activeTranslation }}
                      onCard={setCardLine} onNotebook={learnerMode ? lineIndex => setNotebookEntry(noteFromLine(song, lineIndex, undefined, effectiveEnglish[lineIndex], pinyinLines[lineIndex] || '')) : undefined} />
                  </div>
                </div>
              );
            });
            })()}
           </div>
           <p className="mt-6 text-xs text-slate-400">Spot a mistake? <button type="button" onClick={() => navigate(`/edit/${song.id}`)} className="min-h-11 text-primary hover:underline">Suggest Edit</button></p>
           {hasEarlier && <button onClick={() => setSelectedLine(-1)} className="mt-6 min-h-11 text-xs text-slate-400 hover:text-primary">Earlier contributions from previous lyric versions</button>}

           {/* Bio */}
           {song.bio && (
             <div className="mt-16 pt-10 border-t border-slate-800/50">
               <h2 className="text-xl font-bold text-slate-400 flex items-center gap-2 mb-6"><Info className="w-5 h-5" /> About This Song</h2>
               <div className="bg-slate-900/40 p-6 rounded-2xl border border-slate-800 text-slate-300 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{song.bio}</div>
             </div>
           )}

           {/* Credits */}
           {song.credits && (
             <div className="mt-10 pt-10 border-t border-slate-800/50">
               <h2 className="text-xl font-bold text-slate-400 flex items-center gap-2 mb-6"><Info className="w-5 h-5" /> Credits</h2>
               <div className="bg-slate-900/40 p-6 rounded-2xl border border-slate-800 text-slate-300 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{song.credits}</div>
             </div>
           )}

           <div className="mt-16 border-t border-slate-800 pt-12">
              <CommentsSection songId={song.id} />
           </div>
        </div>

        {/* SIDEBAR */}
        <div className="contents lg:block lg:order-2">
          <div className="contents lg:block lg:sticky lg:top-24 lg:space-y-6">
            {videoId && <div className="order-1 overflow-hidden rounded-xl bg-slate-900/50">
              <VideoEmbed videoId={videoId} title={`${displayTitle} music video`} />
            </div>}
             <div className="order-3 bg-slate-900/50 p-6 rounded-2xl border border-slate-800">
                <h2 className="font-bold text-white mb-4">Song Details</h2>
                <div className="space-y-3 text-sm">
                   <div className="flex justify-between text-slate-400">
                     <span>Added</span>
                     <span className="text-slate-300">{new Date(song.created_at).toLocaleDateString()}</span>
                   </div>
                   {releaseYear && (
                     <div className="flex justify-between text-slate-400">
                       <span>Released</span>
                       <span className="text-slate-300">{releaseYear}</span>
                     </div>
                   )}
                   {song.source !== 'import' && (
                   <div className="flex justify-between text-slate-400">
                     <span>Source</span>
                     {/* submitted_by holds free-text display names ('Anonymous', 'admin'),
                         not usernames, so linking it blindly produced ~1600 dead links
                         to "User not found". Link only a confirmed profile. */}
                     {submitterUsername ? (
                       <Link to={`/user/${encodeURIComponent(submitterUsername)}`} className="text-primary hover:underline">
                         {submitterUsername}
                       </Link>
                     ) : (
                       <span className="text-slate-300">{song.submitted_by || 'Community'}</span>
                     )}
                   </div>
                   )}
                   {song.last_edited_by && (
                     <div className="flex justify-between text-slate-400">
                       <span>Last edited by</span>
                       <span className="text-slate-300">{song.last_edited_by}</span>
                     </div>
                   )}
                   <div className="flex justify-between text-slate-400">
                     <span>Lines</span>
                     <span className="text-slate-300">{chineseLines.filter(l => l.trim()).length}</span>
                   </div>
                   {learnerMode && <React.Suspense fallback={null}><ReadingLevel song={song} scriptMode={scriptMode} /></React.Suspense>}
                   {englishLines.some((l, i) => l.trim() && !repeatsOriginal(canonicalLines[i], l)) && (
                     <div className="flex justify-between text-slate-400">
                       <span>Translation</span>
                       <span className="text-primary text-xs font-bold">Available</span>
                     </div>
                   )}
                   {song.tags && song.tags.length > 0 && (
                     <>
                       <div className="h-px bg-slate-800 my-1" />
                       <div className="flex flex-wrap gap-2">
                         {song.tags.map((tag, i) => <Link key={i} to={`/?topic=${encodeURIComponent(tag)}&tab=all`} className="inline-flex min-h-11 items-center text-xs bg-slate-800 text-primary px-3 py-1 rounded border border-slate-700 hover:text-white">#{tag}</Link>)}
                       </div>
                     </>
                   )}
                </div>
            </div>
          </div>
        </div>

        {/* wait: the outgoing panel's cleanup restores focus, so it must finish before the next opens. */}
        <AnimatePresence mode="wait">
        {selectedLine !== null && (
            <LineSidebar
                key={`${song.id}:${selectedLine}:${canonicalLines[selectedLine] ?? ''}:${user?.id || 'guest'}`}
                selectedTranslation={selectedLineTranslation(customTranslations[selectedLine], canonicalLines[selectedLine])}
                canonicalLines={canonicalLines}
                songId={song.id}
                lineIndex={selectedLine}
                originalContent={chineseLines[selectedLine]}
                pinyinContent={pinyinLines[selectedLine]}
                mandarinPinyin={song.lyrics_pinyin?.split('\n')[selectedLine]}
                pronunciationLabel={pronunciation.label}
                defaultTranslation={repeatsOriginal(canonicalLines[selectedLine], englishLines[selectedLine]) ? '' : englishLines[selectedLine] || ''} 
                onClose={() => setSelectedLine(null)}
                onSelectTranslation={handleSelectTranslation}
            />
        )}
        </AnimatePresence>
      </div>
      <RelatedSongs song={song} />
      </main>
      {showTop && <button type="button" aria-label="Back to top" onClick={() => window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
        className="fixed bottom-4 right-4 z-40 inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-700 bg-slate-900/90 text-slate-300 shadow-lg hover:text-white"><ArrowUp size={18} aria-hidden="true" /></button>}
      {notebookEntry && <NotebookEditor entry={notebookEntry} onClose={() => setNotebookEntry(null)} />}
      {cardLine !== null && <ShareCardDialog onClose={() => setCardLine(null)} data={{
        title: displayTitle, artist: primaryArtist,
        original: chineseLines[cardLine] || '', pinyin: fontSettings.pinyin >= 0 ? pinyinLines[cardLine] || '' : '',
        english: effectiveEnglish[cardLine] || '',
        url: `${window.location.origin}/song/${song.slug}${buildLineHash(canonicalLines, cardLine)}`,
      }} />}
    </div>
  );
};

export default SongPage;
