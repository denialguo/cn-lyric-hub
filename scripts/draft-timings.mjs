// Read-only timing draft for one song: node scripts/draft-timings.mjs <slug> [--only lrclib|captions] [--out dir] [--no-captions]
// Sources, in order: LRCLIB synced lyrics, then YouTube captions (needs yt-dlp). Never writes to the database;
// the draft is a local JSON file for the karaoke timing editor ("Load draft").
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { draftsForSong, readClient, SONG_COLUMNS } from './timing-sources.mjs';
import { rankDrafts } from '../src/lib/timingDraft.js';

const args = process.argv.slice(2);
const flag = name => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : null; };
const slug = args.find(arg => !arg.startsWith('--') && arg !== flag('--only') && arg !== flag('--out'));
if (!slug) { console.error('usage: node scripts/draft-timings.mjs <slug> [--only lrclib|captions] [--out dir] [--no-captions]'); process.exit(2); }

const { data: song, error } = await readClient().from('songs').select(SONG_COLUMNS).eq('slug', slug).maybeSingle();
if (error) throw error;
if (!song) { console.error(`No song with slug "${slug}"`); process.exit(1); }

const { drafts, notes, probe } = await draftsForSong(song, { captions: !args.includes('--no-captions'), only: flag('--only') });
const [best] = rankDrafts(drafts);
const pct = value => `${(value * 100).toFixed(1)}%`;
const title = song.title_zh || song.title_en;
const artist = song.artist_en || song.artist_zh;
console.log(`Song: ${title} — ${artist}`);
if (probe?.duration) console.log(`Video duration: ${probe.duration}s`);
for (const note of notes) console.log(`Note: ${note}`);
if (!best) { console.log('\nNo timing source found. Left unresolved (forced alignment would be the next step).'); process.exit(0); }

const stats = best.stats;
console.log(`Source: ${best.source === 'lrclib' ? 'LRCLIB' : 'YouTube captions'} (${best.source_ref})`);
if (best.duration) console.log(`Recording duration: ${best.duration}s`);
console.log(`\nCanonical lines: ${stats.canonicalLines}\nSource timed lines: ${stats.sourceLines}\n`);
console.log(`Aligned: ${stats.aligned}\nUncertain: ${stats.uncertain}\nUnmatched: ${stats.unmatched}\n`);
console.log(`Confidence: ${pct(best.confidence)}  (coverage ${pct(best.coverage)}) → ${best.verdict}`);
for (const warning of best.warnings) console.log(`Warning: ${warning}`);
if (drafts.length > 1) console.log(`\nOther candidates: ${rankDrafts(drafts).slice(1).map(d => `${d.source}:${d.source_ref} ${pct(d.confidence)}`).join(', ')}`);

const dir = path.resolve(flag('--out') || 'tmp/timings');
await mkdir(dir, { recursive: true });
const file = path.join(dir, `${song.slug}.json`);
await writeFile(file, `${JSON.stringify(best, null, 2)}\n`);
console.log(`\nDraft:\n${path.relative(process.cwd(), file)}`);
