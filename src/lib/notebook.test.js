import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTEBOOK_KEY, NOTEBOOK_MAX, importNotebook, notebookBackup, notebookHref, notebookTsv, noteFromLine, parseNotebook, readNotebook, removeNote, saveNote, validNote } from './notebook.js';

const song = { id: 9, slug: 'music', title_zh: '音樂', artist_en: 'Artist', lyrics_chinese: '音樂\n\n音樂\nHello', lyrics_pinyin: 'yīn yuè\n\nyīn yuè\nHello', lyrics_english: 'Music\n\nMusic\nHello' };
const serialize = notes => JSON.stringify({ version: 1, notes });
const note = () => ({ ...noteFromLine(song, 0, '音樂'), id: 'first', createdAt: 1 });

function storage(t) {
  const data = new Map();
  const previousStorage = globalThis.localStorage, previousWindow = globalThis.window;
  globalThis.localStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  globalThis.window = { dispatchEvent: () => {} };
  t.after(() => { globalThis.localStorage = previousStorage; globalThis.window = previousWindow; });
  return data;
}

test('context snapshots retain exact performed script and repeated-line anchors without mutating source', () => {
  const before = JSON.stringify(song);
  const first = noteFromLine(song, 0), repeated = noteFromLine(song, 2);
  assert.ok(validNote(first));
  assert.equal(first.original, '音樂');
  assert.equal(first.pinyin, 'yīn yuè');
  assert.notEqual(first.anchor, repeated.anchor);
  assert.equal(notebookHref(first), '/song/music' + first.anchor);
  assert.equal(noteFromLine(song, 3).english, '');
  assert.equal(noteFromLine(song, 3).pinyin, '');
  assert.equal(noteFromLine(song, 0, '音樂', 'Chosen translation').english, 'Chosen translation');
  const detached = noteFromLine(song, null, '朋友');
  assert.equal(detached.slug, '');
  assert.equal(detached.anchor, '');
  assert.equal(detached.original, '');
  assert.equal(JSON.stringify(song), before);
});

test('unreadable or unsafe notebook backups never erase or overwrite retained data', t => {
  const data = storage(t);
  for (const raw of ['broken JSON', serialize([{ ...note(), slug: 'javascript:alert(1)' }]), serialize([{ ...note(), anchor: '#bad' }]), JSON.stringify({ version: 2, notes: [] })]) {
    data.set(NOTEBOOK_KEY, raw);
    assert.ok(readNotebook().error);
    assert.ok(saveNote(note()).error);
    assert.ok(removeNote('first').error);
    assert.equal(notebookBackup(), raw);
    assert.equal(data.get(NOTEBOOK_KEY), raw);
  }
  assert.ok(parseNotebook(serialize([note(), note()])).error);
});

test('create, edit and remove persist atomically, reject duplicates and retain edits from another tab', t => {
  storage(t);
  const original = note();
  assert.equal(saveNote(original).error, null);
  assert.equal(readNotebook().notes.length, 1);
  assert.ok(saveNote({ ...original, id: 'duplicate', term: '音乐' }).error);
  const edited = { ...original, note: 'New note' };
  assert.equal(saveNote(edited, original).error, null);
  assert.match(saveNote({ ...original, note: 'Stale edit' }, original).error, /another tab/);
  assert.equal(readNotebook().notes[0].note, 'New note');
  assert.equal(removeNote(original.id).error, null);
  assert.deepEqual(readNotebook().notes, []);
  assert.match(saveNote({ ...edited, note: 'Resurrected edit' }, edited).error, /another tab/);
  assert.deepEqual(readNotebook().notes, [], 'Stale editors cannot resurrect a note removed elsewhere');
});

test('imports add distinct entries, keep current notes and reject invalid files or capacity overflow without partial writes', t => {
  const data = storage(t);
  const current = { ...note(), note: 'Current edits' };
  saveNote(current);
  const extra = { ...noteFromLine(song, 3), id: 'second', createdAt: 2 };
  const result = importNotebook(serialize([{ ...current, note: 'Old backup' }, extra]));
  assert.deepEqual(result, { error: null, added: 1, kept: 1 });
  assert.equal(readNotebook().notes.find(item => item.id === current.id).note, 'Current edits');
  const before = data.get(NOTEBOOK_KEY);
  assert.ok(importNotebook('not JSON').error);
  assert.equal(data.get(NOTEBOOK_KEY), before);
  const full = Array.from({ length: NOTEBOOK_MAX }, (_, i) => ({ ...note(), id: `note-${i}`, term: `word ${i}` }));
  data.set(NOTEBOOK_KEY, serialize(full));
  assert.ok(importNotebook(serialize([extra])).error);
  assert.ok(saveNote(extra).error);
  assert.equal(readNotebook().notes.length, NOTEBOOK_MAX);
});

test('failed persistence and excessive text leave existing notes untouched', t => {
  const data = storage(t);
  const current = note();
  saveNote(current);
  const before = data.get(NOTEBOOK_KEY);
  assert.ok(saveNote({ ...current, note: 'x'.repeat(4001) }, current).error);
  globalThis.localStorage.setItem = () => { throw Error('Quota exceeded'); };
  assert.match(saveNote({ ...current, note: 'Replacement' }, current).error, /storage/);
  assert.match(removeNote(current.id).error, /storage/);
  assert.equal(data.get(NOTEBOOK_KEY), before);
});

test('Anki export is UTF-8 text with exactly two quoted fields, preserved notes and HTML disabled', () => {
  const value = { ...note(), term: '音樂\t"quoted"', note: '<img src=x onerror=bad()>\nMy note\twith a tab' };
  const text = notebookTsv([value]);
  assert.ok(text.startsWith('#separator:Tab\n#html:false\n#columns:Front\tBack\n'));
  assert.ok(text.includes('"音樂\t""quoted""\n\n'));
  assert.ok(text.includes('<img src=x onerror=bad()>\nMy note\twith a tab'));
  assert.ok(text.includes('https://cnlyrics.app/song/music#line-'));
  assert.deepEqual(parseNotebook(serialize([value])).notes, [value], 'JSON backup is lossless for tabs, quotes, markup and multilingual notes');
  const firstField = entry => notebookTsv([entry]).split('#columns:Front\tBack\n')[1].split('\t')[0];
  assert.notEqual(firstField(noteFromLine(song, 0, '音樂')), firstField(noteFromLine(song, 2, '音樂')), 'Distinct contexts stay distinct under Anki first-field duplicate matching');
});

test('a notebook source snapshot can retain the chosen Cantonese pronunciation without changing lyrics', () => {
  const entry = noteFromLine(song, 0, undefined, 'Music', 'jam1 ngok6');
  assert.equal(entry.original, '音樂');
  assert.equal(entry.pinyin, 'jam1 ngok6');
  assert.equal(noteFromLine(song, 0).pinyin, 'yīn yuè');
});
