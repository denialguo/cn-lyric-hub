import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Play, Pause, Minus, Plus, AlignCenter, AlignLeft, LayoutPanelLeft, Maximize2, ArrowLeft, ScrollText, Timer } from 'lucide-react';
import { sify, tify } from 'chinese-conv';
import Navbar from '../components/Navbar';
import LyricLine from '../components/LyricLine';
import TimingTools from '../components/TimingTools';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { useYouTubeClock } from '../hooks/useYouTubeClock';
import { useDemoClock } from '../hooks/useDemoClock';
import { isAdmin } from '../lib/identity';
import { readJson, writeJson } from '../lib/storage';
import { youtubeId } from '../lib/youtube';
import { dedupeAdjacentEnglish } from '../lib/multilingual';
import { activeLine, stampLine, nudgeLine, nextUnstamped, cuesToJson, formatTime } from '../lib/timing';
import { DEMO_SLUG, DEMO_SONG, DEMO_DURATION, loadCues, saveCues } from '../lib/timingData';

const DEFAULT_PREFS = { hanzi: true, pinyin: true, english: true, align: 'left', layout: 'split', autoScroll: true };
const noop = () => {};
const toggleClass = on => `inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full border text-xs font-bold transition-colors ${on ? 'bg-primary text-white border-primary' : 'border-slate-700 text-slate-400 hover:border-primary hover:text-primary'}`;

// One player per page: the demo has no video, real songs use the official YouTube embed.
function Player({ song, videoId, onClock }) {
  const demo = useDemoClock(DEMO_DURATION);
  const youtube = useYouTubeClock(videoId);
  const clock = song.slug === DEMO_SLUG ? demo : youtube;
  useEffect(() => { onClock(clock); });
  if (song.slug === DEMO_SLUG) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-3">
        <p className="text-xs text-slate-400">Demo clock (no video). Press play, or drag to jump around and watch the lines follow.</p>
        <input type="range" min="0" max={DEMO_DURATION} step="0.1" value={clock.time} onChange={event => clock.seek(Number(event.target.value))} aria-label="Seek" className="w-full min-h-11 accent-[rgb(var(--color-primary-rgb))]" />
      </div>
    );
  }
  return (
    <div className="aspect-video bg-black rounded-xl overflow-hidden border border-slate-800">
      <div ref={youtube.containerRef} className="w-full h-full [&>iframe]:w-full [&>iframe]:h-full" />
    </div>
  );
}

export default function KaraokePage() {
  const { slug: routeSlug } = useParams();
  const slug = routeSlug ?? DEMO_SLUG;
  const { user, profile } = useAuth();
  const { scriptMode, lyricColors } = useTheme();
  const { toast, confirm } = useToast();

  const [song, setSong] = useState(slug === DEMO_SLUG ? DEMO_SONG : null);
  const [status, setStatus] = useState(slug === DEMO_SLUG ? 'ready' : 'loading');
  const [prefs, setPrefs] = useState(() => ({ ...DEFAULT_PREFS, ...readJson('karaoke_prefs', {}) }));
  // Same key and shape SongPage uses, so Appearance choices carry over.
  const [fontSettings, setFontSettings] = useState(() => readJson('lyric_font_settings', { pinyin: 3, zh: 5, en: 3 }));
  const [cues, setCues] = useState([]);
  const [editing, setEditing] = useState(false);
  const [pointer, setPointer] = useState(0);
  const clockRef = useRef({ time: 0, playing: false, ready: false, seek: noop, toggle: noop });
  const [clockState, setClockState] = useState(clockRef.current);
  const listRef = useRef(null);
  const lastManualScroll = useRef(0);

  useEffect(() => { writeJson('karaoke_prefs', prefs); }, [prefs]);
  useEffect(() => { writeJson('lyric_font_settings', fontSettings); }, [fontSettings]);
  const setPref = (key, value) => setPrefs(prev => ({ ...prev, [key]: value }));

  // Load the song (the demo is bundled).
  useEffect(() => {
    if (slug === DEMO_SLUG) { setSong(DEMO_SONG); setStatus('ready'); return; }
    let cancelled = false;
    setStatus('loading');
    supabase.from('songs').select('id, slug, title_zh, title_en, artist_en, artist_zh, lyrics_chinese, lyrics_pinyin, lyrics_english, youtube_url')
      .eq('slug', slug).maybeSingle().then(({ data, error }) => {
        if (cancelled) return;
        setSong(data ?? null);
        setStatus(error ? 'error' : data ? 'ready' : 'missing');
      });
    return () => { cancelled = true; };
  }, [slug]);

  const canonical = useMemo(() => (song?.lyrics_chinese || '').split('\n'), [song]);
  useEffect(() => {
    if (!song) return;
    const loaded = loadCues(slug, canonical.length);
    setCues(loaded);
    setPointer(nextUnstamped(loaded, canonical, 0));
  }, [song, slug, canonical]);

  const videoId = youtubeId(song?.youtube_url);
  const canEdit = isAdmin(user, profile) || import.meta.env.DEV;
  const canSync = slug === DEMO_SLUG || Boolean(videoId);

  // Keep the latest clock in state without re-creating the player.
  const handleClock = useCallback(next => {
    clockRef.current = next;
    setClockState(prev => (prev.time === next.time && prev.playing === next.playing && prev.ready === next.ready && prev.error === next.error ? prev : { time: next.time, playing: next.playing, ready: next.ready, error: next.error, seek: next.seek, toggle: next.toggle }));
  }, []);
  const clock = clockState;
  const active = cues.length ? activeLine(cues, clock.time) : -1;

  // Follow the active line, unless the reader just scrolled by hand.
  useEffect(() => {
    if (!prefs.autoScroll || active < 0 || Date.now() - lastManualScroll.current < 4000) return;
    const row = listRef.current?.querySelector(`[data-line="${active}"]`);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }, [active, prefs.autoScroll]);

  const updateCues = next => { setCues(next); saveCues(slug, next); };
  const stamp = useCallback(() => {
    if (pointer < 0 || !clockRef.current.ready) return;
    const next = stampLine(cues, pointer, clockRef.current.time);
    updateCues(next);
    setPointer(nextUnstamped(next, canonical, pointer + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cues, pointer, canonical, slug]);
  useEffect(() => {
    if (!editing) return;
    const onKey = event => {
      if (event.key.toLowerCase() !== 't' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable) return;
      event.preventDefault();
      stamp();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, stamp]);

  const copyJson = async () => {
    try { await navigator.clipboard.writeText(cuesToJson(cues)); toast.success('Timing JSON copied'); }
    catch { toast.error('Couldn’t copy. Try again.'); }
  };
  const clearCues = async () => {
    if (!await confirm('Clear all timing for this song in this browser?', { destructive: true, confirmLabel: 'Clear' })) return;
    updateCues([]);
    setPointer(nextUnstamped([], canonical, 0));
  };

  const adjustSize = delta => setFontSettings(prev => {
    const clamp = value => Math.min(6, Math.max(0, (Number.isInteger(value) ? value : 3) + delta));
    return { ...prev, zh: clamp(prev.zh), en: clamp(prev.en), pinyin: prev.pinyin < 0 ? prev.pinyin : clamp(prev.pinyin) };
  });

  if (status !== 'ready') {
    return (
      <div className="min-h-screen bg-slate-950"><Navbar />
        <div className="max-w-2xl mx-auto px-6 py-20 text-slate-400">
          {status === 'loading' ? 'Loading…' : status === 'error' ? 'Couldn’t load this song. Check your connection and try again.' : 'We couldn’t find that song.'}
          {status !== 'loading' && <p className="mt-6"><Link to="/" className="text-primary hover:underline">Back to the library</Link></p>}
        </div>
      </div>
    );
  }

  const convert = text => scriptMode === 'traditional' ? tify(text) : sify(text);
  const zhLines = convert(song.lyrics_chinese || '').split('\n');
  const pyLines = (song.lyrics_pinyin || '').split('\n');
  const enLines = dedupeAdjacentEnglish((song.lyrics_english || '').split('\n'));
  const count = Math.max(zhLines.length, pyLines.length, enLines.length);
  const centered = prefs.align === 'center';
  const focus = prefs.layout === 'focus';
  const title = song.title_zh ? convert(song.title_zh) : song.title_en;
  const lineFont = { ...fontSettings, pinyin: prefs.pinyin && prefs.hanzi ? fontSettings.pinyin : -1 };
  const syncLabel = !canSync ? 'This song has no video to sync with.' : cues.length ? '' : 'Not synced yet.';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 pb-16">
      <Helmet>
        <title>{`${title} — Karaoke | CN Lyrics`}</title>
        <meta name="robots" content="noindex, follow" />
      </Helmet>
      {!focus && <Navbar />}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="min-w-0">
            {slug !== DEMO_SLUG && <Link to={`/song/${song.slug}`} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white min-h-11"><ArrowLeft size={14} aria-hidden="true" /> Back to song page</Link>}
            <h1 className="text-xl sm:text-2xl font-black text-white truncate">{title} <span className="text-sm font-medium text-slate-400">Karaoke {slug === DEMO_SLUG && '(demo)'}</span></h1>
          </div>
        </div>

        <div role="group" aria-label="Karaoke display" className="flex flex-wrap gap-2 mb-4">
          <button type="button" aria-pressed={prefs.hanzi} onClick={() => setPref('hanzi', !prefs.hanzi)} className={toggleClass(prefs.hanzi)}>Original</button>
          <button type="button" aria-pressed={prefs.pinyin && prefs.hanzi} disabled={!prefs.hanzi} onClick={() => setPref('pinyin', !prefs.pinyin)} className={`${toggleClass(prefs.pinyin && prefs.hanzi)} disabled:opacity-40`}>Pinyin</button>
          <button type="button" aria-pressed={prefs.english} onClick={() => setPref('english', !prefs.english)} className={toggleClass(prefs.english)}>English</button>
          <span className="inline-flex items-center rounded-full border border-slate-700">
            <button type="button" onClick={() => adjustSize(-1)} aria-label="Smaller text" className="min-h-11 min-w-11 inline-flex items-center justify-center text-slate-400 hover:text-white"><Minus size={14} /></button>
            <span className="text-xs text-slate-500 px-1">Size</span>
            <button type="button" onClick={() => adjustSize(1)} aria-label="Larger text" className="min-h-11 min-w-11 inline-flex items-center justify-center text-slate-400 hover:text-white"><Plus size={14} /></button>
          </span>
          <button type="button" aria-pressed={centered} onClick={() => setPref('align', centered ? 'left' : 'center')} className={toggleClass(centered)}>{centered ? <AlignCenter size={14} /> : <AlignLeft size={14} />} {centered ? 'Centered' : 'Left'}</button>
          <button type="button" aria-pressed={prefs.autoScroll} onClick={() => setPref('autoScroll', !prefs.autoScroll)} className={toggleClass(prefs.autoScroll)}><ScrollText size={14} aria-hidden="true" /> Auto-scroll</button>
          <button type="button" aria-pressed={focus} onClick={() => setPref('layout', focus ? 'split' : 'focus')} className={toggleClass(focus)}>{focus ? <LayoutPanelLeft size={14} /> : <Maximize2 size={14} />} {focus ? 'Split view' : 'Focus view'}</button>
          {canEdit && canSync && <button type="button" aria-pressed={editing} onClick={() => setEditing(value => !value)} className={toggleClass(editing)}><Timer size={14} aria-hidden="true" /> Timing</button>}
        </div>

        <div className={focus ? 'space-y-4' : 'grid grid-cols-1 lg:grid-cols-5 gap-6 items-start'}>
          <div className={`${focus ? 'max-w-sm mx-auto' : 'lg:col-span-2 lg:sticky lg:top-20'} sticky top-0 z-20 bg-slate-950/95 py-2 space-y-3`}>
            {canSync && <Player song={song} videoId={videoId} onClock={handleClock} />}
            {canSync && (
              <div className="flex items-center gap-3">
                {slug === DEMO_SLUG && (
                  <button type="button" onClick={clock.toggle} aria-label={clock.playing ? 'Pause' : 'Play'} className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-full bg-primary text-white">{clock.playing ? <Pause size={18} /> : <Play size={18} />}</button>
                )}
                <span className="text-xs text-slate-400 tabular-nums" aria-label="Current time">{formatTime(clock.time)}</span>
                {clock.error && <span role="alert" className="text-xs text-red-400">The video couldn’t load.</span>}
                {syncLabel && <span className="text-xs text-slate-500">{syncLabel}</span>}
              </div>
            )}
            {editing && canEdit && canSync && (
              <TimingTools clock={clock} pointerLine={pointer} lyricLines={canonical} cues={cues} onStamp={stamp} onCopy={copyJson} onClear={clearCues} />
            )}
          </div>

          <div
            ref={listRef}
            onWheel={() => { lastManualScroll.current = Date.now(); }}
            onTouchMove={() => { lastManualScroll.current = Date.now(); }}
            data-lyric-font={fontSettings.family}
            data-pinyin-room={fontSettings.roomy ? 'true' : undefined}
            style={{ '--pinyin-room': `${Number.isFinite(fontSettings.roomAmount) ? fontSettings.roomAmount : 0.45}em` }}
            className={`${focus ? 'max-w-3xl mx-auto w-full' : 'lg:col-span-3 lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto'} ${centered ? 'text-center [&>div>div]:justify-center' : ''} space-y-2 min-w-0 pb-[40vh]`}
          >
            {Array.from({ length: count }, (_, i) => {
              const line = zhLines[i] || '';
              const english = prefs.english ? enLines[i] || '' : '';
              if (!line.trim() && !english.trim()) return <div key={i} className="h-6" />;
              const time = cues.find(cue => cue.line === i)?.time;
              return (
                <div key={i} data-line={i} className={centered ? 'flex flex-col items-center' : undefined}>
                  <LyricLine
                    index={i}
                    originalText={prefs.hanzi ? line : ''}
                    pinyin={pyLines[i] || ''}
                    translatedText={english}
                    isActive={active === i}
                    fontSettings={lineFont}
                    lyricColors={lyricColors}
                    popup={false}
                    label={`Line ${i + 1}: ${line}${time !== undefined ? '. Jump to this line' : ''}`}
                    onClick={() => { if (time !== undefined) clockRef.current.seek(time); }}
                  />
                  {editing && canEdit && line.trim() && (
                    <div className="flex flex-wrap items-center gap-1 px-4 pb-1 text-xs text-slate-400">
                      <span className="tabular-nums w-14">{time !== undefined ? formatTime(time) : '—'}</span>
                      <button type="button" disabled={time === undefined} onClick={() => updateCues(nudgeLine(cues, i, -0.1))} className="min-h-11 px-3 rounded-full border border-slate-700 hover:text-white disabled:opacity-30">−0.1</button>
                      <button type="button" disabled={time === undefined} onClick={() => updateCues(nudgeLine(cues, i, 0.1))} className="min-h-11 px-3 rounded-full border border-slate-700 hover:text-white disabled:opacity-30">+0.1</button>
                      <button type="button" onClick={() => setPointer(i)} className={`min-h-11 px-3 rounded-full border ${pointer === i ? 'border-primary text-primary' : 'border-slate-700 hover:text-white'}`}>{pointer === i ? 'Next to stamp' : 'Stamp next'}</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
