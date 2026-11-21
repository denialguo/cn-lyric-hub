/**
 * Translator notes: reviewer-only annotations tied to a lyric line. They are stored beside a
 * submission (never in a lyric column) and only become public when a reviewer chooses to
 * publish one as an ordinary line comment.
 */
export const MAX_NOTES = 200;
export const MAX_NOTE_LENGTH = 1000;

/** Defensive: the jsonb column could hold anything, so keep only well-formed entries. */
export const toReviewNotes = raw => (Array.isArray(raw) ? raw : [])
  .filter(entry => entry && Number.isInteger(entry.line) && entry.line >= 1 && typeof entry.note === 'string' && entry.note.trim())
  .slice(0, MAX_NOTES)
  .map((entry, index) => ({ id: index, line: entry.line, note: entry.note.trim().slice(0, MAX_NOTE_LENGTH), comment: false }));

/** Storage shape for a submission row: no ids, no UI flags. */
export const notesForStorage = notes => notes.map(({ line, note }) => ({ line, note }));

/** The lyric a note refers to, so a mismatched line number is visible to the reviewer. */
export function noteContext(note, chineseLines, englishLines) {
  const original = chineseLines[note.line - 1];
  return { original: original ?? '', english: englishLines[note.line - 1] ?? '', outOfRange: original === undefined };
}

/** line_comments rows for the notes the reviewer flagged. Skips notes whose line no longer exists. */
export function noteCommentRows(songId, userId, notes, lyricsChinese) {
  const lines = (lyricsChinese || '').split('\n');
  return notes.filter(note => note.comment && lines[note.line - 1]?.trim()).map(note => ({
    song_id: songId,
    line_index: note.line - 1,
    original_line: lines[note.line - 1],
    user_id: userId,
    content: `Translator's note: ${note.note}`.slice(0, 2000),
  }));
}

/**
 * PostgREST's "unknown column" failure (PGRST204) for `column`. Before the translator_notes
 * migration is applied, inserting that column into song_submissions fails this way.
 */
export const isMissingColumnError = (error, column) =>
  error?.code === 'PGRST204' && String(error.message ?? '').includes(column);
