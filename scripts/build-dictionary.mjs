#!/usr/bin/env node
/**
 * Rebuilds data/cedict-lyrics.tsv: CC-CEDICT entries whose headword occurs in a published lyric or title.
 * Read-only (public anon key). Rerun after big imports so new words get glosses.
 *   curl -LO https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz && gunzip cedict_1_0_ts_utf-8_mdbg.txt.gz
 *   node scripts/build-dictionary.mjs cedict_1_0_ts_utf-8_mdbg.txt
 * Output columns: simplified, traditional, tone-marked pinyin, senses joined by "/". CC BY-SA 4.0.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { sify } from 'chinese-conv';
import { numberedToMarks, MAX_WORD } from '../src/lib/dictionary.js';

const require = createRequire(import.meta.url);
require('dotenv').config({ path: '.env.local', quiet: true });
const { createClient } = require('@supabase/supabase-js');
const { readAll } = require('./read-all.cjs');

const [source] = process.argv.slice(2);
if (!source) throw new Error('Pass the path to the unzipped CC-CEDICT file');
const db = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
const songs = await readAll(db, 'songs', 'id, title_zh, lyrics_chinese', ['id']);

const present = new Set();
for (const run of sify(songs.map(song => `${song.title_zh || ''}\n${song.lyrics_chinese || ''}`).join('\n')).match(/\p{Script=Han}+/gu) || []) {
  const chars = [...run];
  for (let i = 0; i < chars.length; i++) for (let n = 1; n <= MAX_WORD && i + n <= chars.length; n++) present.add(chars.slice(i, i + n).join(''));
}

// Senses a learner reading lyrics doesn't need; dropping them keeps shards small.
const NOISE = /^(old |archaic |ancient )?variant of |^(surname|abbr\. for|see also|see) |^CL:|^used in |^\(bound form\)$|^\(old\)$/i;
const lines = [];
for (const line of fs.readFileSync(source, 'utf8').split(/\r?\n/)) {
  const match = line.match(/^(\S+) (\S+) \[([^\]]+)\] \/(.*)\/$/);
  if (!match || !present.has(match[2])) continue;
  const [, trad, simp, numbered, raw] = match;
  const senses = raw.split('/').map(sense => sense.trim()).filter(sense => sense && !NOISE.test(sense) && !sense.includes('\t')).slice(0, 4);
  if (senses.length) lines.push([simp, trad, numberedToMarks(numbered), senses.join('/')].join('\t'));
}
lines.sort();
fs.writeFileSync(new URL('../data/cedict-lyrics.tsv', import.meta.url), lines.join('\n') + '\n');
console.log(`${songs.length} songs, ${lines.length} dictionary entries kept`);
