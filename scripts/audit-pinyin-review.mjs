#!/usr/bin/env node
// Read only local prerender snapshots. Write review JSON to stdout; this tool has no DB access.
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { alignSyllables, generatePinyin, pronouncedHan } from '../src/utils/lyrics.js';
import { buildShards, glossLine } from '../src/lib/dictionary.js';
import { baseSyllable } from '../src/lib/tones.js';

const [directory = 'dist/song'] = process.argv.slice(2);
const dictionary = await readFile(new URL('../data/cedict-lyrics.tsv', import.meta.url), 'utf8');
const shards = buildShards(dictionary);
const load = async id => shards[id];
const hash = value => createHash('sha256').update(value).digest('hex');
const compact = value => value.normalize('NFC').toLowerCase().replace(/[\p{P}\s]/gu, '');
const filenames = (await readdir(directory)).filter(name => name.endsWith('.html')).sort();
if (!filenames.length) throw new Error('No prerendered songs found');

const snapshot = [];
const lines = [];
let hanLines = 0;
let lexicalOccurrences = 0;
const lexicalPatterns = new Set();
for (const filename of filenames) {
  const html = await readFile(path.join(directory, filename), 'utf8');
  const match = html.match(/<script id="prerender-data" type="application\/json">([\s\S]*?)<\/script>/);
  const song = match && JSON.parse(match[1]).data;
  if (!song?.slug || !song.id) throw new Error('Missing song snapshot: ' + filename);
  const { id, slug, lyrics_chinese, lyrics_pinyin } = song;
  snapshot.push({ id, slug, lyrics_chinese, lyrics_pinyin });
  const original = (lyrics_chinese || '').split('\n'), stored = (lyrics_pinyin || '').split('\n');
  for (let index = 0; index < original.length; index++) {
    const source = original[index];
    if (!pronouncedHan(source).length) continue;
    hanLines++;
    const old = stored[index] ?? '';
    const aligned = alignSyllables(source, old);
    const entry = { id: String(id), slug, line: index + 1, source, stored: old, sourceSha256: hash(source), storedSha256: hash(old) };
    if (!aligned) {
      const generated = await generatePinyin(source);
      const candidate = alignSyllables(source, generated) ? generated : null;
      const verdict = !candidate ? 'unresolved' : compact(candidate) === compact(old) ? 'format-only'
        : baseSyllable(compact(candidate)) === baseSyllable(compact(old)) ? 'tone-review' : 'text-review';
      lines.push({ ...entry, verdict, candidate, evidence: 'Stored pinyin did not align to ruby slots. Joined orthographic words are valid.' });
      continue;
    }

    // Ignore lines containing literal Zhuyin in this lexical scan. Its solfège 一 is not Mandarin.
    if (/[\u3100-\u312f\u31a0-\u31bf]/u.test(source)) continue;
    let offset = 0;
    const words = [];
    for (const word of await glossLine(source, null, load)) {
      const length = [...word.original].length;
      const reading = aligned.slice(offset, offset += length).join(' ');
      const alternatives = [...new Set(word.entries.map(entry => entry.pinyin))];
      if (length < 2 || !reading || !alternatives.length || alternatives.some(value => baseSyllable(compact(value)) === baseSyllable(compact(reading)))) continue;
      lexicalOccurrences++;
      lexicalPatterns.add(JSON.stringify([word.word, reading, alternatives]));
      words.push({ word: word.original, storedReading: reading, dictionaryReadings: alternatives });
    }
    if (words.length) lines.push({ ...entry, verdict: 'dictionary-review', candidate: null, words, evidence: 'Greedy word-boundary or pronunciation mismatch. Review the recording before proposing a change.' });
  }
}
snapshot.sort((a, b) => BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
const statuses = {};
for (const { verdict } of lines) statuses[verdict] = (statuses[verdict] || 0) + 1;
process.stdout.write(JSON.stringify({
  version: 1, songs: snapshot.length, hanLines, catalogueSha256: hash(JSON.stringify(snapshot)),
  dictionarySha256: hash(dictionary), lexicalPatterns: lexicalPatterns.size, lexicalOccurrences, statuses,
  purpose: 'Line-level review only. No automatically approved corrections. Compare source and stored hashes before considering any change.',
  lines,
}, null, 2) + '\n');
