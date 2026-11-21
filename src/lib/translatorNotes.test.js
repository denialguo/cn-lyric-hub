import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toReviewNotes, notesForStorage, noteContext, noteCommentRows } from './translatorNotes.js';

test('toReviewNotes keeps only well-formed notes and never returns UI state into storage', () => {
  const notes = toReviewNotes([{ line: 2, note: ' Idiom ' }, { line: 0, note: 'x' }, { line: 1, note: ' ' }, null, { line: 'a', note: 'x' }]);
  assert.deepEqual(notes, [{ id: 0, line: 2, note: 'Idiom', comment: false }]);
  assert.deepEqual(notesForStorage(notes), [{ line: 2, note: 'Idiom' }]);
  assert.deepEqual(toReviewNotes('nope'), []);
});

test('noteContext shows the referenced line and flags out-of-range numbers', () => {
  assert.deepEqual(noteContext({ line: 2 }, ['a', 'b'], ['x', 'y']), { original: 'b', english: 'y', outOfRange: false });
  assert.equal(noteContext({ line: 9 }, ['a'], []).outOfRange, true);
});

test('only flagged notes become comments, anchored to the published lyric line', () => {
  const notes = [
    { line: 2, note: 'Pun', comment: true }, { line: 1, note: 'Skip me', comment: false },
    { line: 9, note: 'Gone', comment: true }, { line: 3, note: 'Blank line', comment: true },
  ];
  assert.deepEqual(noteCommentRows(7, 'u1', notes, 'a\nb\n'), [
    { song_id: 7, line_index: 1, original_line: 'b', user_id: 'u1', content: "Translator's note: Pun" },
  ]);
});
