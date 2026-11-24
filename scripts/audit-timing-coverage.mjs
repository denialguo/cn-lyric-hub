// Read-only: how far do LRCLIB + YouTube captions get us without forced alignment?
//   node scripts/audit-timing-coverage.mjs [--mode popular|random|all] [--limit 200] [--seed 1] [--concurrency 4] [--no-captions]
// Popularity is the like count (the only engagement signal readable with the anon key); ties and the
// random mode use a seeded shuffle. Results (no lyric text) go to tmp/timings/audit-<mode>.json.
import { mkdir, writeFile } from 'node:fs/promises';
import { draftsForSong, readClient, SONG_COLUMNS } from './timing-sources.mjs';
import { rankDrafts } from '../src/lib/timingDraft.js';
import { youtubeId } from '../src/lib/youtube.js';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : fallback; };
const mode = opt('--mode', 'popular');
const limit = Number(opt('--limit', mode === 'all' ? 100000 : 200));
const seed = Number(opt('--seed', 1));
const concurrency = Number(opt('--concurrency', 3));
const captions = !args.includes('--no-captions');

const db = readClient();
const rows = [];
for (let from = 0; ; from += 1000) {
  const { data, error } = await db.from('songs').select(`${SONG_COLUMNS},song_likes(count)`).order('id').range(from, from + 999);
  if (error) throw error;
  rows.push(...data);
  if (data.length < 1000) break;
}
let state = seed >>> 0 || 1;
const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
const shuffled = [...rows].sort(() => random() - 0.5);
const likes = song => song.song_likes?.[0]?.count ?? 0;
const sample = mode === 'popular' ? [...shuffled].sort((a, b) => likes(b) - likes(a)) : shuffled;
const songs = sample.slice(0, limit);

const results = [];
let next = 0;
async function worker() {
  while (next < songs.length) {
    const song = songs[next++];
    let outcome;
    try {
      const { drafts, notes, lrclibPlausible, lrclibSynced, videoId, lrclibError } = await draftsForSong(song, { captions, probe: false });
      // A failed lookup is not "no match": count it as an error so it can never inflate the miss rate.
      if (lrclibError) throw new Error(lrclibError);
      const [best] = rankDrafts(drafts);
      const lrclib = rankDrafts(drafts.filter(d => d.source === 'lrclib'))[0];
      const cap = rankDrafts(drafts.filter(d => d.source === 'youtube_captions'))[0];
      outcome = {
        slug: song.slug, id: song.id, hasVideo: Boolean(videoId), lrclibPlausible, lrclibSynced,
        lrclib: lrclib && { verdict: lrclib.verdict, confidence: lrclib.confidence, coverage: lrclib.coverage },
        captions: cap && { verdict: cap.verdict, confidence: cap.confidence, coverage: cap.coverage },
        best: best ? { source: best.source, verdict: best.verdict, confidence: best.confidence, coverage: best.coverage } : null,
        notes,
      };
    } catch (error) { outcome = { slug: song.slug, id: song.id, hasVideo: Boolean(youtubeId(song.youtube_url)), error: String(error.message || error) }; }
    results.push(outcome);
    if (results.length % 25 === 0) process.stderr.write(`  ${results.length}/${songs.length}\n`);
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));

const count = predicate => results.filter(predicate).length;
const errors = count(r => r.error);
const usable = r => r.best && r.best.verdict !== 'unusable';
const total = results.length;
const pct = n => `${((n / Math.max(1, total)) * 100).toFixed(1)}%`;
const line = (label, n) => console.log(`${label.padEnd(54)} ${String(n).padStart(5)}  ${pct(n)}`);
console.log(`\n${total} songs checked (${mode}${mode === 'random' ? `, seed ${seed}` : ''}); ${rows.length} in the catalogue; ${errors} lookup error(s)\n`);
line('Songs with a YouTube video attached', count(r => r.hasVideo));
line('LRCLIB plausible title/artist matches', count(r => r.lrclibPlausible > 0));
line('LRCLIB with synced lyrics', count(r => r.lrclibSynced > 0));
line('  high-confidence aligned drafts', count(r => r.lrclib?.verdict === 'high'));
line('  reviewable drafts', count(r => r.lrclib?.verdict === 'reviewable'));
line('  unusable LRCLIB drafts', count(r => r.lrclib?.verdict === 'unusable'));
line('YouTube captions produced a usable draft (video only)', count(r => r.captions && r.captions.verdict !== 'unusable'));
line('Usable by either source (high + reviewable)', count(usable));
line('  of which high confidence', count(r => r.best?.verdict === 'high'));
line('No usable source (needs forced alignment)', total - count(usable) - errors);
const withVideo = results.filter(r => r.hasVideo);
console.log(`\nSongs that are timing-ready AND have a video (the only ones karaoke can use today): ${withVideo.filter(usable).length} of ${withVideo.length} with video`);
console.log(`Songs usable but missing a video (a link to add): ${count(r => usable(r) && !r.hasVideo)}`);

await mkdir('tmp/timings', { recursive: true });
await writeFile(`tmp/timings/audit-${mode}.json`, JSON.stringify({ mode, seed, generated_at: new Date().toISOString(), total, results }, null, 1));
console.log(`\nPer-song results: tmp/timings/audit-${mode}.json`);
