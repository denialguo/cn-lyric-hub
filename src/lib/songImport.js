import { isPlainEnglishLine } from './multilingual.js';
import { youtubeId } from './youtube.js';
import { MAX_NOTES, MAX_NOTE_LENGTH } from './translatorNotes.js';

// Pure helpers for "Import JSON" on AddSongPage. They only turn pasted JSON into form
// values; validation, pinyin alignment and submission stay with the existing form.

// One definition of the form's fields, so imports can't produce keys the insert doesn't have.
export const EMPTY_FORM = {
  title_zh: '', title_en: '', cover_url: '', youtube_url: '',
  lyrics_chinese: '', lyrics_pinyin: '', lyrics_english: '', bio: '', credits: '', year: '',
};

const OPTIONAL = ['album', 'release_date', 'featured_artists', 'lyricist', 'composer'];
// Top-level keys this importer understands; anything else is reported, never silently used.
const KNOWN = new Set(['title', 'artist', 'lines', 'year', 'bio', 'description', 'credits', 'youtube_url', 'cover_url', 'tags', 'translator_notes', ...OPTIONAL]);

// Credits and section markers pasted into the lyric body are the classic way metadata
// becomes lyrics ("作词 : Fanko", "[Chorus]"). Reject them with a pointer to where they belong.
const CREDIT_LINE = /^\s*(作词|作曲|编曲|詞|曲|词|制作人|监制|混音|录音|母带|歌手|演唱|lyrics?|lyricist|composer|arranger|producer|written by|composed by|music by|words by|lyrics by|vocals?)\s*[:：]/i;
const SECTION_LINE = /^\s*[[【(（]\s*(verse|chorus|pre-?chorus|bridge|intro|outro|hook|refrain|interlude|主歌|副歌|间奏|前奏|尾奏|桥段)[^\]】)）]*[\]】)）]\s*$/i;
export const metadataLineReason = text =>
  CREDIT_LINE.test(text) ? 'looks like a credit (put it in "credits", not the lyrics)'
    : SECTION_LINE.test(text) ? 'looks like a section marker such as [Chorus] (remove it, since only sung lines belong in "lines")'
    : null;
const isText = value => typeof value === 'string' && value.trim() !== '';
const oneLine = value => value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
const fail = error => ({ ok: false, error });

/** Strictly parse and validate pasted JSON. Returns { ok, song } or { ok: false, error }. */
export function parseSongJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    const multiple = /}\s*{/.test(String(text));
    return fail(multiple
      ? 'Paste exactly one JSON object. It looks like there is more than one, or extra text after the first.'
      : `That isn't valid JSON (${error.message}).`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('The JSON must be a single object, like { "title": …, "artist": …, "lines": […] }.');
  if (!isText(data.title)) return fail('"title" must be a non-empty string.');
  if (!isText(data.artist)) return fail('"artist" must be a non-empty string.');
  if (!Array.isArray(data.lines) || data.lines.length === 0) return fail('"lines" must be a non-empty array.');
  for (const key of OPTIONAL) {
    if (data[key] != null && typeof data[key] !== 'string') return fail(`"${key}" must be a string or null.`);
  }
  const lines = [];
  const notes = [];
  for (const [index, line] of data.lines.entries()) {
    const at = `Line ${index + 1}`;
    if (!line || typeof line !== 'object' || Array.isArray(line)) return fail(`${at} must be an object.`);
    if (!isText(line.original)) return fail(`${at} needs a non-empty "original" string.`);
    for (const key of ['pinyin', 'translation']) {
      if (line[key] != null && typeof line[key] !== 'string') return fail(`${at}: "${key}" must be a string or null.`);
    }
    const reason = metadataLineReason(line.original);
    if (reason) return fail(`${at} ${reason}: "${line.original.trim().slice(0, 40)}".`);
    if (line.note != null) {
      if (!isText(line.note)) return fail(`${at}: "note" must be a non-empty string.`);
      notes.push({ line: index + 1, note: line.note.trim() });
    }
    lines.push({ original: oneLine(line.original), pinyin: oneLine(line.pinyin ?? ''), translation: oneLine(line.translation ?? '') });
  }
  for (const key of ['bio', 'description', 'credits']) {
    if (data[key] != null && typeof data[key] !== 'string') return fail(`"${key}" must be a string or null.`);
  }
  if (isText(data.cover_url) && !/^https?:\/\//i.test(data.cover_url.trim())) return fail('"cover_url" must be an http(s) URL.');
  if (isText(data.youtube_url) && !youtubeId(data.youtube_url)) return fail('"youtube_url" is not a recognisable YouTube link.');
  if (data.tags != null && !(Array.isArray(data.tags) && data.tags.every(isText))) return fail('"tags" must be an array of non-empty strings.');
  if (data.year != null && !/^(1[89]|20)\d{2}$/.test(String(data.year).trim())) return fail('"year" must be a four-digit year.');
  if (data.translator_notes != null) {
    if (!Array.isArray(data.translator_notes)) return fail('"translator_notes" must be an array of { "line": number, "note": string }.');
    for (const [index, entry] of data.translator_notes.entries()) {
      const at = `translator_notes[${index}]`;
      if (!entry || typeof entry !== 'object') return fail(`${at} must be an object.`);
      if (!Number.isInteger(entry.line) || entry.line < 1 || entry.line > lines.length) return fail(`${at}: "line" must be a 1-based line number between 1 and ${lines.length}.`);
      if (!isText(entry.note)) return fail(`${at}: "note" must be a non-empty string.`);
      notes.push({ line: entry.line, note: entry.note.trim() });
    }
  }
  if (notes.some(entry => entry.note.length > MAX_NOTE_LENGTH)) return fail(`A translator note is longer than ${MAX_NOTE_LENGTH} characters.`);
  if (notes.length > MAX_NOTES) return fail(`Too many translator notes (max ${MAX_NOTES}).`);
  const song = { title: data.title.trim(), artist: data.artist.trim(), lines };
  for (const key of OPTIONAL) song[key] = isText(data[key]) ? data[key].trim() : null;
  const str = key => isText(data[key]) ? data[key].trim() : '';
  Object.assign(song, {
    year: data.year != null ? String(data.year).trim() : '', bio: str('bio') || str('description'), credits: str('credits'),
    youtube_url: str('youtube_url'), cover_url: str('cover_url'), tags: (data.tags || []).map(tag => tag.trim()),
    translator_notes: notes.sort((a, b) => a.line - b.line),
  });
  return { ok: true, song, ignored: Object.keys(data).filter(key => !KNOWN.has(key)) };
}

const CJK = /[㐀-鿿豈-﫿]+/g;

/** "Kang Xi 康熙, Other" → artist objects in the shape ArtistSearch produces for a new artist. */
export function artistsFrom(text) {
  return text.split(/[,，、]/).map(name => name.trim()).filter(Boolean).map(name => ({
    id: null,
    name_en: name.replace(CJK, '').replace(/\s+/g, ' ').trim() || name,
    name_zh: (name.match(CJK) || []).join(''),
    isNew: true,
  }));
}

/**
 * A supplied translation is never touched. A purely English original with no translation is
 * copied into the English column (the "sung in English" convention); mixed Chinese/English
 * lines are not. Empty when nothing would be filled, so untranslated songs stay untranslated.
 */
function englishColumn(lines) {
  const column = lines.map(line => line.translation || (isPlainEnglishLine(line.original) ? line.original : ''));
  return column.some(Boolean) ? column.join('\n') : '';
}

/** Map a validated song onto the form. Only fields the import supplies are returned. */
export function songToForm(song) {
  const patch = {
    title_zh: song.title,
    lyrics_chinese: song.lines.map(line => line.original).join('\n'),
    // Parallel columns must stay line-for-line; absent values become empty lines.
    lyrics_pinyin: song.lines.some(line => line.pinyin) ? song.lines.map(line => line.pinyin).join('\n') : '',
    lyrics_english: englishColumn(song.lines),
  };
  const year = song.year || song.release_date?.match(/\b(?:19|20)\d{2}\b/)?.[0];
  if (year) patch.year = year;
  for (const key of ['bio', 'youtube_url', 'cover_url']) if (song[key]) patch[key] = song[key];
  const credits = [
    song.album && `Album: ${song.album}`,
    song.release_date && !year && `Released: ${song.release_date}`,
    song.featured_artists && `Featured: ${song.featured_artists}`,
    song.lyricist && `Lyrics by ${song.lyricist}`,
    song.composer && `Composed by ${song.composer}`,
    song.credits,
  ].filter(Boolean).join('\n');
  if (credits) patch.credits = credits;
  return { patch, artists: artistsFrom(song.artist), tags: song.tags || [], translatorNotes: song.translator_notes || [] };
}
