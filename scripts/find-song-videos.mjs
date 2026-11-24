// Read-only catalogue discovery. Requires yt-dlp. No write/publish mode exists.
// node scripts/find-song-videos.mjs [--limit 75] [--audit tmp/timings/audit-all.json] [--out tmp/video-candidates] [--refresh]
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readClient, SONG_COLUMNS, lrclibSearch, hasYtDlp } from './timing-sources.mjs';
import { rankLrclib } from '../src/lib/lrclibMatch.js';
import { parseLrc } from '../src/lib/lrc.js';
import { buildDraft, rankDrafts } from '../src/lib/timingDraft.js';
import { priorityForSong, scoreVideo, rankVideos, batchMetrics } from '../src/lib/videoCandidates.js';

const args = process.argv.slice(2);
const allowed = new Set(['--limit', '--audit', '--out', '--refresh']);
for (const arg of args.filter(arg => arg.startsWith('--'))) if (!allowed.has(arg)) throw new Error(`Unknown option: ${arg}. Discovery has no database write mode.`);
const refresh = args.includes('--refresh');
const opt = (name, fallback) => { const at = args.indexOf(name); return at < 0 ? fallback : args[at + 1]; };
const limit = Number(opt('--limit', 75));
if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('--limit must be 1–100 for a review batch');
const dir = path.resolve(opt('--out', 'tmp/video-candidates'));
const audit = JSON.parse(await readFile(opt('--audit', 'tmp/timings/audit-all.json'), 'utf8'));
const curated = JSON.parse(await readFile('src/lib/trending.json', 'utf8')).curatedSlugs || [];
const usable = new Set(audit.results.filter(row => ['high', 'reviewable'].includes(row.lrclib?.verdict)).map(row => String(row.id)));
if (!await hasYtDlp()) throw new Error('Install yt-dlp before discovery; no results fabricated');
const db = readClient();
const rows = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await db.from('songs').select(`${SONG_COLUMNS},lyrics_pinyin,lyrics_english,cover_url,created_at`).order('id').range(from, from + 999);
  if (error) throw error;
  rows.push(...data);
  if (data.length < 1000) break;
}
const eligible = rows.filter(song => !song.youtube_url?.trim() && usable.has(String(song.id)))
  .map(song => ({ ...song, priority: priorityForSong(song, curated) }))
  .sort((a, b) => b.priority.score - a.priority.score || String(b.created_at).localeCompare(String(a.created_at)) || a.id - b.id);
// Cap each artist in the first pass; then fill remaining slots by the same measured priority.
const artistCounts = new Map();
const chosen = [];
for (const song of eligible) {
  const artist = song.artist_en || song.artist_zh;
  if ((artistCounts.get(artist) || 0) >= 10) continue;
  chosen.push(song); artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
  if (chosen.length === limit) break;
}
for (const song of eligible) { if (chosen.length >= limit) break; if (!chosen.includes(song)) chosen.push(song); }
await mkdir(path.join(dir, 'cache'), { recursive: true });
const run = promisify(execFile);
async function search(query) {
  const cache = path.join(dir, 'cache', `${createHash('sha256').update(query).digest('hex')}.json`);
  try { if (refresh) throw new Error('refresh'); return JSON.parse(await readFile(cache, 'utf8')); } catch { /* first lookup */ }
  const { stdout } = await run('yt-dlp', ['--ignore-config', '--no-warnings', '--flat-playlist', '--dump-single-json', '--playlist-end', '6', '--socket-timeout', '20', `ytsearch6:${query}`], { timeout: 90000, maxBuffer: 16 * 1024 * 1024 });
  const info = JSON.parse(stdout);
  if (!Array.isArray(info.entries)) throw new Error('YouTube search returned no entries array');
  const result = { query, fetched_at: new Date().toISOString(), entries: info.entries.map(video => ({
    video_id: video.id, title: video.title, channel: video.channel || video.uploader,
    channel_id: video.channel_id, channel_url: video.channel_url, channel_is_verified: video.channel_is_verified,
    duration: video.duration, description: video.description || '', description_scope: 'search snippet',
    view_count: video.view_count, live_status: video.live_status, is_live: video.is_live,
  })) };
  await writeFile(cache, JSON.stringify(result, null, 2));
  return result;
}
async function inspect(video) {
  const cache = path.join(dir, 'cache', `video-${video.video_id}.json`);
  try { if (refresh) throw new Error('refresh'); return JSON.parse(await readFile(cache, 'utf8')); } catch { /* first inspection */ }
  try {
    const { stdout } = await run('yt-dlp', ['--ignore-config', '--no-warnings', '--no-playlist', '--skip-download', '--ignore-no-formats-error', '--dump-single-json', '--socket-timeout', '15', '--retries', '1', `https://www.youtube.com/watch?v=${video.video_id}`], { timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
    const info = JSON.parse(stdout);
    if (info.id !== video.video_id) throw new Error('YouTube returned a different video');
    const detail = { ...video, title: info.title, channel: info.channel || info.uploader, channel_id: info.channel_id,
      channel_url: info.channel_url, channel_is_verified: info.channel_is_verified, duration: info.duration,
      description: info.description || '', description_scope: 'full video metadata', view_count: info.view_count,
      availability: info.availability, playable_in_embed: info.playable_in_embed, live_status: info.live_status,
      inspected_at: new Date().toISOString() };
    await writeFile(cache, JSON.stringify(detail, null, 2));
    return detail;
  } catch (error) { return { ...video, inspection_error: error.message.split('\n')[0] }; }
}
const batch = { version: 1, generated_at: new Date().toISOString(), catalogue_count: rows.length, eligible_count: eligible.length,
  audit_generated_at: audit.generated_at, policy: 'Local proposals only. No recording or timing is approved. Scores are heuristics, not probabilities. Re-read live song before any future publish.', songs: [] };
async function checkpoint() {
  batch.metrics = batchMetrics(batch.songs);
  const file = path.join(dir, 'batch.json');
  await writeFile(`${file}.tmp`, `${JSON.stringify(batch, null, 2)}\n`);
  await rename(`${file}.tmp`, file);
}
for (const song of chosen) {
  const result = { song_id: song.id, slug: song.slug, title: song.title_zh || song.title_en, artist: song.artist_en || song.artist_zh,
    priority: song.priority, song, source_hash: createHash('sha256').update(song.lyrics_chinese || '').digest('hex'),
    lrclib_timing_available: false, candidates: [], rejected_candidates: [], warnings: [] };
  try {
    const sourceCache = path.join(dir, 'cache', `lrclib-${song.id}.json`);
    let sources;
    try { if (refresh) throw new Error('refresh'); sources = JSON.parse(await readFile(sourceCache, 'utf8')); }
    catch { sources = await lrclibSearch(song); await writeFile(sourceCache, JSON.stringify(sources)); }
    const matches = rankLrclib(song, sources);
    const aligned = [];
    for (const match of matches.slice(0, 3)) {
      const draft = await buildDraft({ song, source: 'lrclib', sourceRef: match.result.id, sourceLines: parseLrc(match.result.syncedLyrics), duration: match.result.duration });
      aligned.push({ draft, match });
    }
    const [best] = rankDrafts(aligned.map(item => item.draft));
    if (!best || best.verdict === 'unusable') {
      result.warnings.push('Fresh LRCLIB alignment is unusable; omitted from video discovery.');
    } else {
      result.lrclib_timing_available = true;
      result.lrclib = { source_ref: best.source_ref, duration: best.duration, confidence: best.confidence, coverage: best.coverage, verdict: best.verdict,
        track: aligned.find(item => item.draft === best).match.result.trackName, artist: aligned.find(item => item.draft === best).match.result.artistName };
      const source = aligned.find(item => item.draft === best).match.result;
      result.timing_source = { source_ref: String(source.id), duration: source.duration, lines: parseLrc(source.syncedLyrics) };
      const query = `${song.artist_zh || song.artist_en} ${song.title_zh || song.title_en} official`;
      const searches = [await search(query)];
      let ranked = rankVideos(searches.flatMap(search => search.entries).map(video => scoreVideo(song, video, best.duration)));
      // A second spelling/audio search can find a duration-compatible official release behind an MV.
      if (!ranked.some(video => video.match === 'high')) {
        const second = `${song.artist_en || song.artist_zh} ${song.title_zh || song.title_en} official audio`;
        searches.push(await search(second));
        const unique = new Map(searches.flatMap(search => search.entries).map(video => [video.video_id, video]));
        ranked = rankVideos([...unique.values()].map(video => scoreVideo(song, video, best.duration)));
      }
      result.searches = searches.map(({ query, fetched_at }) => ({ query, fetched_at }));
      const inspected = await Promise.all(ranked.filter(video => video.match !== 'unsafe').slice(0, 4).map(inspect));
      ranked = rankVideos([...inspected.map(video => scoreVideo(song, video, best.duration)), ...ranked.filter(video => video.match === 'unsafe')]);
      for (const candidate of ranked.filter(video => video.match !== 'unsafe').slice(0, 3)) {
        // The existing timing engine produces a separate draft bound to each proposed recording.
        const draft = await buildDraft({ song: { ...song, youtube_url: candidate.youtube_url }, videoId: candidate.video_id,
          source: 'lrclib', sourceRef: source.id, sourceLines: parseLrc(source.syncedLyrics), duration: source.duration });
        draft.match = { track_duration: best.duration, video_duration: candidate.duration };
        draft.warnings.push(...candidate.warnings);
        result.candidates.push({ ...candidate, timing_draft: draft });
      }
      result.rejected_candidates = ranked.filter(video => video.match === 'unsafe');
    }
  } catch (error) { result.error = error.message; }
  batch.songs.push(result);
  await checkpoint();
  console.log(`${batch.songs.length}/${chosen.length} ${result.artist} — ${result.title}: ${result.error || result.candidates[0]?.match || 'no safe candidate'}`);
}
console.log(JSON.stringify(batch.metrics, null, 2));
console.log(`Review: ${path.join(dir, 'batch.json')} — npm run dev → /admin/video-review`);
