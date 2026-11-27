#!/usr/bin/env node
/**
 * Repair legacy pinyin that no longer aligns with the Chinese lyrics.
 *
 *   npm run backfill:pinyin                 dry run (default): reads only, writes a report
 *   npm run backfill:pinyin -- --song 12    limit to one song (or --song 12,13)
 *   npm run backfill:pinyin -- --write      update lyrics_pinyin on AUTO candidates only
 *
 * Only songs.lyrics_pinyin is ever written, and only for AUTO songs: bad pinyin that
 * regeneration fixes, with no contributions attached and no user submission/edit.
 * Run `npm run backup` before --write. reports/pinyin-backfill.json holds the old and new
 * pinyin of every candidate, which is the rollback data. reports/ is gitignored.
 */
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: '.env.local', quiet: true });
require('dotenv').config({ quiet: true });
const { createClient } = require('@supabase/supabase-js');
const { readAll: read } = require('./read-all.cjs');

const REPORT = path.join('reports', 'pinyin-backfill.json');

async function main() {
  const lib = await import('../src/lib/pinyinBackfill.js');
  const { auditCatalogue } = await import('../src/lib/catalogueAudit.js');
  const options = lib.parseArgs(process.argv.slice(2));

  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Need VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local');
  const db = createClient(url, key, { auth: { persistSession: false } });
  const readAll = (table, columns, order) => read(db, table, columns, order);

  const [allSongs, lineTranslations, lineComments, songComments] = await Promise.all([
    readAll('songs', '*', ['id']),
    readAll('line_translations', 'id,song_id', ['id']),
    readAll('line_comments', 'id,song_id', ['id']),
    readAll('comments', 'id,song_id', ['id']),
  ]);
  const records = auditCatalogue({ songs: allSongs, lineTranslations, lineComments, songComments });
  const songs = options.songs ? allSongs.filter(song => options.songs.has(song.id)) : allSongs;
  if (options.songs && songs.length !== options.songs.size) {
    throw new Error(`No song with id ${[...options.songs].filter(id => !songs.some(song => song.id === id)).join(', ')}`);
  }

  const recordById = new Map(records.map(record => [record.id, record]));
  const plans = [];
  for (const song of songs) plans.push(await lib.planSong(song, recordById.get(song.id)));
  const summary = lib.summarizePlans(plans);

  for (const status of ['AUTO', 'REVIEW', 'FAILED']) {
    for (const plan of plans.filter(candidate => candidate.status === status)) console.log(lib.formatPlanLine(plan));
  }
  console.log(`\n${lib.formatPlanSummary(summary, options)}`);

  if (options.write) console.log('\nWriting AUTO candidates (took a backup first? `npm run backup`)...');
  const result = await lib.applyBackfill({ db, plans, write: options.write });

  const candidates = plans.filter(plan => plan.status !== 'HEALTHY').map(({ chinese, ...plan }) => plan);
  fs.mkdirSync(path.dirname(REPORT), { recursive: true });
  fs.writeFileSync(REPORT, JSON.stringify({
    generated_at: new Date().toISOString(), mode: options.write ? 'write' : 'dry-run',
    filter: options.songs ? [...options.songs] : null, summary, result, candidates,
  }, null, 2));

  if (options.write) {
    console.log(`Modified ${result.written.length} songs: ${result.written.join(', ') || 'none'}`);
    for (const skipped of result.skipped) console.log(`Skipped #${skipped.id}: ${skipped.reason}`);
    if (result.error) {
      console.error(`❌ Stopped at #${result.error.id}: ${result.error.message}. Songs after it were not touched.`);
      process.exitCode = 1;
    }
  } else {
    console.log('\nDry run: nothing was written. Pass --write to apply AUTO candidates.');
  }
  console.log(`Full report: ${REPORT}`);
}

main().catch(error => {
  console.error('❌ Backfill failed:', error.message);
  process.exit(1);
});
