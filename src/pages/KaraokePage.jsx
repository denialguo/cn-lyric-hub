import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Play, Pause, Minus, Plus, AlignCenter, AlignLeft, LayoutPanelLeft, Maximize2, ArrowLeft, ScrollText, Timer } from 'lucide-react';
import { sify, tify } from 'chinese-conv';
import Navbar from '../components/Navbar';
import LyricLine from '../components/LyricLine';
import { recordingFor } from '../lib/recordings';
import useSongPronunciation from '../hooks/useSongPronunciation';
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
import { activeLine, stampLine, nudgeLine, nextUnstamped, cuesToJson, formatTime, applyOffset, clampOffset, markManual, lineStatus, nextReviewLine, reviewCounts, parseDraft, draftToJson, buildTimingRow, rowToPlayback } from '../lib/timing';
import { DEMO_SLUG, DEMO_SONG, DEMO_DURATION, loadCues, saveCues, loadReviewState, saveReviewState } from '../lib/timingData';
import { songTiming, saveSongTiming } from '../lib/queries';

const NO_REVIEW = { meta: {}, offsetMs: 0, source: 'manual', sourceRef: null, confidence: null };
const STATUS_MARK = { ok: ['✓', 'text-emerald-400', 'matched'], uncertain: ['~', 'text-amber-400', 'uncertain'], none: ['?', 'text-slate-500', 'not stamped'] };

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

export default function KaraokePage({ localReview = null, onLocalVerify, onLocalChange }) {
  const { slug: routeSlug } = useParams();
  const slug = localReview?.song.slug ?? routeSlug ?? DEMO_SLUG;
  const localKey = localReview?.storageKey || slug;
  const { user, profile } = useAuth();
  const { scriptMode, lyricColors } = useTheme();
  const { toast, confirm } = useToast();

  const [song, setSong] = useState(localReview?.song ?? (slug === DEMO_SLUG ? DEMO_SONG : null));
  const [status, setStatus] = useState(localReview || slug === DEMO_SLUG ? 'ready' : 'loading');
  const [prefs, setPrefs] = useState(() => ({ ...DEFAULT_PREFS, ...readJson('karaoke_prefs', {}) }));
  // Same key and shape SongPage uses, so Appearance choices carry over.
  const [fontSettings, setFontSettings] = useState(() => readJson('lyric_font_settings', { pinyin: 3, zh: 5, en: 3 }));
  const [cues, setCues] = useState([]);
  const [review, setReview] = useState(NO_REVIEW);
  const [origin, setOrigin] = useState(null);
  const [reviewCursor, setReviewCursor] = useState(-1);
  const [saving, setSaving] = useState(false);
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
    if (localReview) { setSong(localReview.song); setStatus('ready'); return; }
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
  }, [slug, localReview]);

  const recording = useMemo(() => recordingFor(song), [song]);
  const pronunciation = useSongPronunciation(song, recording);
  const canonical = useMemo(() => (song?.lyrics_chinese || '').split('\n'), [song]);
  const videoId = youtubeId(song?.youtube_url);
  const canEdit = Boolean(localReview) || isAdmin(user, profile) || import.meta.env.DEV;
  const canSync = slug === DEMO_SLUG || Boolean(videoId);

  // Where timing comes from: reviewers resume their local draft, else see what the database has
  // (drafts included); everyone else gets only a verified set for the song's current video.
  useEffect(() => {
    if (!song) return;
    let cancelled = false;
    const apply = (nextCues, nextReview, nextOrigin) => {
      setCues(nextCues); setReview(nextReview); setOrigin(nextOrigin); setReviewCursor(-1);
      setPointer(nextUnstamped(nextCues, canonical, 0));
    };
    if (localReview) {
      const stored = loadCues(localKey, canonical.length);
      if (stored.length) { apply(stored, { ...NO_REVIEW, ...loadReviewState(localKey) }, 'local'); return; }
      const parsed = parseDraft(JSON.stringify(localReview.draft), canonical.length, { songId: song.id, videoId });
      if (parsed.ok) apply(parsed.cues, { meta: parsed.meta, offsetMs: parsed.offsetMs, source: parsed.source, sourceRef: parsed.sourceRef, confidence: parsed.confidence }, 'draft-file');
      return;
    }
    if (slug === DEMO_SLUG) { apply(loadCues(slug, canonical.length), NO_REVIEW, 'demo'); return; }
    const local = canEdit ? loadCues(slug, canonical.length) : [];
    if (local.length) { apply(local, { ...NO_REVIEW, ...loadReviewState(slug) }, 'local'); return; }
    apply([], NO_REVIEW, null);
    if (!videoId) return;
    songTiming(song.id, videoId, { verifiedOnly: !canEdit }).then(row => {
      if (cancelled || !row) return;
      const playback = rowToPlayback(row, canonical.length);
      if (!playback.cues.length) return;
      apply(playback.cues, { meta: {}, offsetMs: playback.offsetMs, source: row.source, sourceRef: row.source_ref, confidence: row.confidence }, row.verified ? 'verified' : 'database-draft');
    });
    return () => { cancelled = true; };
  }, [song, slug, canonical, videoId, canEdit, localReview, localKey]);

  // Keep the latest clock in state without re-creating the player.
  const handleClock = useCallback(next => {
    clockRef.current = next;
    setClockState(prev => (prev.time === next.time && prev.playing === next.playing && prev.ready === next.ready && prev.error === next.error ? prev : { time: next.time, playing: next.playing, ready: next.ready, error: next.error, seek: next.seek, toggle: next.toggle }));
  }, []);
  const clock = clockState;
  const playCues = useMemo(() => applyOffset(cues, review.offsetMs), [cues, review.offsetMs]);
  const active = playCues.length ? activeLine(playCues, clock.time) : -1;

  // Follow the active line, unless the reader just scrolled by hand.
  useEffect(() => {
    if (!prefs.autoScroll || active < 0 || Date.now() - lastManualScroll.current < 4000) return;
    const row = listRef.current?.querySelector(`[data-line="${active}"]`);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    row?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }, [active, prefs.autoScroll]);

  // Every edit is kept in this browser; nothing reaches the database until a reviewer verifies.
  const commit = (nextCues, nextReview = review) => {
    setCues(nextCues); setReview(nextReview);
    if (localReview) onLocalChange?.();
    saveCues(localKey, nextCues); saveReviewState(localKey, nextReview);
    if (origin !== 'demo') setOrigin('local');
  };
  const stamp = useCallback(() => {
    if (pointer < 0 || !clockRef.current.ready) return;
    // The stored time is un-offset, so the stamp lands exactly where the video is now.
    const time = Math.max(0, clockRef.current.time - review.offsetMs / 1000);
    const next = stampLine(cues, pointer, time);
    commit(next, { ...review, meta: markManual(review.meta, pointer) });
    setPointer(nextUnstamped(next, canonical, pointer + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cues, pointer, canonical, slug, review, onLocalChange]);
  const nudge = (line, delta) => commit(nudgeLine(cues, line, delta), { ...review, meta: markManual(review.meta, line) });
  const clearLine = line => {
    const meta = { ...review.meta };
    delete meta[line];
    commit(cues.filter(cue => cue.line !== line), { ...review, meta });
    setPointer(line);
  };
  const setOffset = ms => commit(cues, { ...review, offsetMs: clampOffset(ms) });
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
    commit([], NO_REVIEW);
    setPointer(nextUnstamped([], canonical, 0));
  };
  const downloadDraft = () => {
    const text = draftToJson({ songId: song.id, slug, videoId, cues, meta: review.meta, offsetMs: review.offsetMs, source: review.source, sourceRef: review.sourceRef, confidence: review.confidence });
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = Object.assign(document.createElement('a'), { href: url, download: `${slug}-timing.json` });
    link.click();
    URL.revokeObjectURL(url);
  };
  const loadDraft = async file => {
    if (!file) return;
    const parsed = parseDraft(await file.text(), canonical.length, { songId: song.id, videoId });
    if (!parsed.ok) { toast.error(parsed.error); return; }
    if (cues.length && !await confirm('Replace the timing in this browser with that draft?', { destructive: true, confirmLabel: 'Replace' })) return;
    commit(parsed.cues, { meta: parsed.meta, offsetMs: parsed.offsetMs, source: parsed.source, sourceRef: parsed.sourceRef, confidence: parsed.confidence });
    setOrigin('draft-file');
    setReviewCursor(-1);
    setPointer(nextReviewLine(parsed.cues, parsed.meta, canonical, -1));
    parsed.warnings.forEach(message => toast.warning(message));
    toast.success(`Loaded ${parsed.cues.length} cues`);
  };
  const nextToReview = () => {
    const line = nextReviewLine(cues, review.meta, canonical, reviewCursor);
    if (line < 0) { toast.success('Nothing left to review.'); return; }
    setReviewCursor(line);
    setPointer(line);
    lastManualScroll.current = Date.now();
    listRef.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const at = playCues.find(cue => cue.line === line)?.time;
    if (at !== undefined) clockRef.current.seek(Math.max(0, at - 1.5)); // a beat of lead-in
  };
  const verify = async () => {
    const counts = reviewCounts(cues, review.meta, canonical);
    const row = buildTimingRow({ songId: song.id, videoId, cues, offsetMs: review.offsetMs, source: review.source, sourceRef: review.sourceRef, confidence: review.confidence, verified: true, lineCount: canonical.length });
    if (!row) { toast.error('Nothing to save yet: stamp some lines against this song’s video first.'); return; }
    if (localReview) {
      if (!onLocalVerify) { toast.warning('Accept the recording before approving timing.'); return; }
      if (!await confirm('Have you checked every line and the global offset against this video? This only prepares a local payload.', { confirmLabel: 'Approve timing locally' })) return;
      onLocalVerify?.({ ...row, verified: false });
      toast.success('Timing approval prepared locally');
      return;
    }
    const caveat = counts.uncertain || counts.none ? ` ${counts.uncertain} uncertain and ${counts.none} unstamped line(s) remain.` : '';
    if (!await confirm(`Publish this timing so every listener gets karaoke for this video?${caveat}`, { confirmLabel: 'Verify and publish' })) return;
    setSaving(true);
    const { error } = await saveSongTiming(row);
    setSaving(false);
    if (error) { toast.error(error.message || 'Couldn’t save the timing.'); return; }
    setOrigin('verified');
    toast.success('Timing verified and published');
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
  const pyLines = pronunciation.lines;
  const enLines = (song.lyrics_english || '').split('\n');
  const count = Math.max(zhLines.length, pyLines.length, enLines.length);
  const centered = prefs.align === 'center';
  const focus = prefs.layout === 'focus';
  const title = song.title_zh ? convert(song.title_zh) : song.title_en;
  const lineFont = { ...fontSettings, pinyin: prefs.pinyin && prefs.hanzi ? fontSettings.pinyin : -1 };
  const syncLabel = !canSync ? 'This song has no video to sync with.' : cues.length ? '' : canEdit ? 'Not synced yet.' : 'Synced lyrics for this video aren’t available yet.';

  return (
    <div className={`${localReview ? '' : 'min-h-screen pb-16'} bg-slate-950 text-slate-200`}>
      <Helmet>
        <title>{`${title} — Karaoke | CN Lyrics`}</title>
        <meta name="robots" content="noindex, follow" />
      </Helmet>
      {!focus && !localReview && <Navbar />}
      <div className={localReview ? 'w-full' : 'max-w-6xl mx-auto px-4 sm:px-6 pt-4'}>
        {!localReview && <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="min-w-0">
            {slug !== DEMO_SLUG && !localReview && <Link to={`/song/${song.slug}`} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white min-h-11"><ArrowLeft size={14} aria-hidden="true" /> Back to song page</Link>}
            <h1 className="text-xl sm:text-2xl font-black text-white truncate">{title} <span className="text-sm font-medium text-slate-400">Karaoke {slug === DEMO_SLUG && '(demo)'}</span></h1>
          </div>
        </div>}

        <div role="group" aria-label="Karaoke display" className="flex flex-wrap gap-2 mb-4">
          <button type="button" aria-pressed={prefs.hanzi} onClick={() => setPref('hanzi', !prefs.hanzi)} className={toggleClass(prefs.hanzi)}>Original</button>
          <button type="button" aria-pressed={prefs.pinyin && prefs.hanzi} disabled={!prefs.hanzi} onClick={() => setPref('pinyin', !prefs.pinyin)} className={`${toggleClass(prefs.pinyin && prefs.hanzi)} disabled:opacity-40`}>{pronunciation.mode === 'jyutping' ? 'Jyutping' : 'Pinyin'}</button>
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
              <TimingTools
                clock={clock} pointerLine={pointer} lyricLines={canonical} cues={cues} meta={review.meta}
                offsetMs={review.offsetMs} onOffset={setOffset} origin={origin} saving={saving}
                onStamp={stamp} onCopy={copyJson} onClear={clearCues} onLoadDraft={loadDraft}
                onDownload={downloadDraft} onNextReview={nextToReview} onVerify={verify} verifyLabel={localReview && !onLocalVerify ? 'Accept video to approve timing' : localReview ? 'Approve timing locally' : 'Verify'} verifyDisabled={Boolean(localReview && !onLocalVerify)}
              />
            )}
          </div>

          {pronunciation.error && <p role="alert">Couldn’t load Jyutping. <button className="min-h-11 text-primary" onClick={() => pronunciation.choose('pinyin')}>Use Mandarin pinyin</button></p>}
          <div
            ref={listRef}
            onWheel={() => { lastManualScroll.current = Date.now(); }}
            onTouchMove={() => { lastManualScroll.current = Date.now(); }}
            data-lyric-font={fontSettings.family}
            data-pinyin-room={(fontSettings.roomy ?? pronunciation.mode === 'jyutping') ? 'true' : undefined}
            style={{ '--pinyin-room': `${Number.isFinite(fontSettings.roomAmount) ? fontSettings.roomAmount : 0.45}em` }}
            className={`${focus ? 'max-w-3xl mx-auto w-full' : 'lg:col-span-3 lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto'} ${centered ? 'text-center [&>div>div]:justify-center' : ''} space-y-2 min-w-0 pb-[40vh]`}
          >
            {Array.from({ length: count }, (_, i) => {
              const line = zhLines[i] || '';
              const english = prefs.english ? enLines[i] || '' : '';
              if (!line.trim() && !english.trim()) return <div key={i} className="h-6" />;
              const time = playCues.find(cue => cue.line === i)?.time;
              const [mark, markClass, markText] = STATUS_MARK[lineStatus(cues, review.meta, i)];
              return (
                <div key={i} data-line={i} className={centered ? 'flex flex-col items-center' : undefined}>
                  <LyricLine
                    index={i}
                    originalText={prefs.hanzi ? line : ''}
                    pinyin={pyLines[i] || ''}
                    characterPronunciation={pronunciation.syllables?.[i] ?? (pronunciation.mode === 'jyutping' ? [] : undefined)}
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
                      <span role="img" aria-label={markText} title={markText} className={`w-4 text-center font-bold ${markClass}`}>{mark}</span>
                      <span className="tabular-nums w-14">{time !== undefined ? formatTime(time) : '—'}</span>
                      <button type="button" disabled={time === undefined} onClick={() => nudge(i, -0.1)} className="min-h-11 px-3 rounded-full border border-slate-700 hover:text-white disabled:opacity-30">−0.1</button>
                      <button type="button" disabled={time === undefined} onClick={() => nudge(i, 0.1)} className="min-h-11 px-3 rounded-full border border-slate-700 hover:text-white disabled:opacity-30">+0.1</button>
                      <button type="button" disabled={time === undefined} onClick={() => clearLine(i)} className="min-h-11 px-3 rounded-full border border-slate-700 hover:text-red-400 disabled:opacity-30">Clear</button>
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
