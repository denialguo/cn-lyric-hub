// Network/process side of the timing pipeline: LRCLIB search, YouTube probes and captions via
// yt-dlp, and a read-only (anon key) song loader. Nothing here writes to the database.
// yt-dlp is an optional dev dependency (`brew install yt-dlp`); without it only LRCLIB is used.
import dotenv from 'dotenv';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { parseLrc, parseSubtitles } from '../src/lib/lrc.js';
import { rankLrclib } from '../src/lib/lrclibMatch.js';
import { youtubeId } from '../src/lib/youtube.js';
import { buildDraft } from '../src/lib/timingDraft.js';

const run = promisify(execFile);
dotenv.config({ path: '.env.local', quiet: true });

export const SONG_COLUMNS = 'id,slug,title_zh,title_en,artist_en,artist_zh,lyrics_chinese,youtube_url';
export function readClient() {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in .env.local');
  return createClient(url, key, { auth: { persistSession: false } });
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const HEADERS = { 'User-Agent': 'cnlyrics-timing-draft/0.1 (+https://cnlyrics.app)' };

// One shared pacing gate: LRCLIB is a free community service and answers 429 when hammered.
let nextSlot = 0;
const SPACING_MS = 400;
async function pace() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + SPACING_MS;
  if (at > now) await sleep(at - now);
}

async function getJson(url, tries = 6) {
  for (let attempt = 1; ; attempt++) {
    await pace();
    try {
      const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20000) });
      if (response.status === 404) return [];
      if (response.status === 429 || response.status >= 500) {
        const wait = Number(response.headers.get('retry-after')) * 1000 || 4000 * attempt;
        nextSlot = Math.max(nextSlot, Date.now() + wait); // everyone backs off, not just this request
        throw new Error(`LRCLIB ${response.status}`);
      }
      if (!response.ok) throw new Error(`LRCLIB ${response.status}`);
      return await response.json();
    } catch (error) {
      if (attempt >= tries) throw error;
      await sleep(300 * attempt);
    }
  }
}

/** Search LRCLIB: the Chinese title alone, then title + primary artist spellings; de-duplicated by id. */
export async function lrclibSearch(song) {
  const artist = name => String(name ?? '').split(',')[0].trim();
  const queries = new Set();
  for (const title of [song.title_zh, song.title_en].filter(Boolean)) {
    queries.add(`track_name=${encodeURIComponent(title)}`);
    for (const name of [artist(song.artist_en), artist(song.artist_zh)].filter(Boolean)) {
      queries.add(`track_name=${encodeURIComponent(title)}&artist_name=${encodeURIComponent(name)}`);
    }
  }
  // Three requests at most per song, in parallel: enough recall, polite to a free service.
  const lists = await Promise.all([...queries].slice(0, 3).map(query => getJson(`https://lrclib.net/api/search?${query}`)));
  const found = new Map();
  for (const hit of lists.flat()) found.set(hit.id, hit);
  return [...found.values()];
}

async function ytdlp(args, timeout = 90000) {
  const { stdout } = await run('yt-dlp', ['--no-warnings', '--no-playlist', ...args], { timeout, maxBuffer: 32 * 1024 * 1024 });
  return stdout;
}
export async function hasYtDlp() {
  try { await run('yt-dlp', ['--version']); return true; } catch { return false; }
}

/** `{ duration, title, subtitles: [lang], autoCaptions: [lang] }`, or null when unavailable. */
export async function youtubeProbe(videoId) {
  try {
    const info = JSON.parse(await ytdlp(['--skip-download', '-J', `https://www.youtube.com/watch?v=${videoId}`]));
    return {
      duration: Number.isFinite(info.duration) ? info.duration : null,
      title: info.title ?? '',
      subtitles: Object.keys(info.subtitles ?? {}).filter(lang => lang !== 'live_chat'),
      autoCaptions: Object.keys(info.automatic_captions ?? {}),
    };
  } catch { return null; }
}

// Original-language captions only: Chinese variants, plus the languages CN Lyrics also carries.
const LYRIC_LANGS = /^(zh|yue|cmn|ja|ko|en)(-|$)/i;
// Auto-translated tracks (en-zh-Hans …) are not the performed lyric.
const isOriginalTrack = lang => LYRIC_LANGS.test(lang) && lang.split('-').filter(part => /^(zh|en|ja|ko)$/i.test(part)).length <= 1;

/** Download caption tracks (manual first, auto only if there are none) and parse them. */
export async function youtubeCaptions(videoId, probe) {
  const manual = (probe?.subtitles ?? []).filter(isOriginalTrack);
  const auto = (probe?.autoCaptions ?? []).filter(lang => /^(zh|yue|ja|ko|en)(-orig)?$|^zh-(Hans|Hant|CN|TW|HK)$/i.test(lang) && isOriginalTrack(lang)).slice(0, 2);
  const useManual = manual.length > 0 || probe === null;
  const langs = useManual ? (manual.length ? manual : ['zh.*', 'en']) : auto;
  if (!langs.length) return [];
  const dir = await mkdtemp(path.join(tmpdir(), 'cnl-caps-'));
  try {
    await ytdlp(['--skip-download', useManual ? '--write-subs' : '--write-auto-subs', '--sub-langs', langs.join(','), '--sub-format', 'vtt/srt/best', '-o', path.join(dir, '%(id)s'), `https://www.youtube.com/watch?v=${videoId}`]).catch(() => '');
    const out = [];
    for (const file of await readdir(dir)) {
      const lang = file.replace(/^.*?\.(?=[^.]+\.(vtt|srt)$)/, '').replace(/\.(vtt|srt)$/, '');
      const entries = parseSubtitles(await readFile(path.join(dir, file), 'utf8'));
      if (entries.length) out.push({ lang, auto: !useManual, entries });
    }
    return out;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

/**
 * Best draft for one song across LRCLIB and (optionally) YouTube captions.
 * @returns {{ drafts: object[], notes: string[] }} every draft tried, unsorted
 */
export async function draftsForSong(song, { captions = true, lrclib = true, probe: wantProbe = true, only = null, alwaysCaptions = false } = {}) {
  const notes = [];
  const drafts = [];
  let lrclibError = null;
  const videoId = youtubeId(song.youtube_url);
  const ytdlpAvailable = (wantProbe || captions) && videoId ? await hasYtDlp() : false;
  let lrclibPlausible = 0;
  let lrclibSynced = 0;
  const probe = ytdlpAvailable ? await youtubeProbe(videoId) : null;
  if (videoId && ytdlpAvailable && !probe) notes.push('YouTube probe failed (video unavailable or rate-limited)');
  if (!videoId) notes.push('song has no YouTube video; timings cannot be attached to a recording');

  if (lrclib && only !== 'captions') {
    let results = [];
    try { results = await lrclibSearch(song); } catch (error) { lrclibError = error.message; notes.push(`LRCLIB search failed: ${error.message}`); }
    const plausible = rankLrclib(song, results, { duration: probe?.duration ?? undefined, videoTitle: probe?.title, requireSynced: false });
    lrclibPlausible = plausible.length;
    const ranked = plausible.filter(candidate => candidate.synced);
    lrclibSynced = ranked.length;
    if (!ranked.length && results.length) notes.push(`LRCLIB returned ${results.length} result(s), none plausible or synced`);
    for (const candidate of ranked.slice(0, 3)) {
      const lines = parseLrc(candidate.result.syncedLyrics);
      const draft = await buildDraft({ song, videoId, source: 'lrclib', sourceRef: candidate.result.id, sourceLines: lines, duration: candidate.result.duration });
      draft.match = { score: candidate.score, reasons: candidate.reasons, track_duration: candidate.result.duration ?? null, video_duration: probe?.duration ?? null };
      if (Number.isFinite(probe?.duration) && Number.isFinite(candidate.result.duration) && Math.abs(probe.duration - candidate.result.duration) > 3) {
        draft.warnings.push(`video is ${probe.duration}s but the LRCLIB recording is ${candidate.result.duration}s: expect to need an offset`);
      }
      drafts.push(draft);
    }
    if (!results.length && !notes.some(n => /LRCLIB/.test(n))) notes.push('no LRCLIB results');
  }

  // Captions are the fallback: skipped when LRCLIB already produced a high-confidence draft.
  const lrclibHigh = drafts.some(draft => draft.verdict === 'high');
  if (captions && only !== 'lrclib' && videoId && ytdlpAvailable && (alwaysCaptions || !lrclibHigh)) {
    for (const track of await youtubeCaptions(videoId, probe)) {
      const draft = await buildDraft({ song, videoId, source: 'youtube_captions', sourceRef: `${videoId}:${track.lang}${track.auto ? ':auto' : ''}`, sourceLines: track.entries, duration: probe?.duration ?? null });
      if (track.auto) draft.warnings.push('auto-generated captions: lower trust, review every line');
      drafts.push(draft);
    }
  }
  return { drafts, notes, probe, videoId, lrclibPlausible, lrclibSynced, lrclibError };
}
