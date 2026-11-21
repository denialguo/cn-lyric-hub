import { youtubeId } from './youtube.js';

const lineCount = text => (text || '').replace(/\n+$/, '').split('\n').length;

/**
 * Publish-readiness checklist for the Add Song preview. `problem` items are things that
 * will render wrongly (the three lyric columns must be line-for-line parallel); the rest
 * are optional polish. Nothing here blocks submitting.
 */
export function draftChecklist(form, artists = []) {
  const zh = (form.lyrics_chinese || '').trim();
  const parallel = key => !form[key]?.trim() || lineCount(form[key]) === lineCount(form.lyrics_chinese);
  return [
    { key: 'title', label: 'Title', done: Boolean((form.title_zh || form.title_en || '').trim()) },
    { key: 'artist', label: 'Artist', done: artists.length > 0 },
    { key: 'lyrics', label: 'Original lyrics', done: Boolean(zh) },
    { key: 'pinyin', label: 'Pinyin', done: Boolean(form.lyrics_pinyin?.trim()) },
    { key: 'english', label: 'English translation', done: Boolean(form.lyrics_english?.trim()) },
    { key: 'bio', label: 'About this song', done: Boolean(form.bio?.trim()) },
    { key: 'credits', label: 'Credits', done: Boolean(form.credits?.trim()) },
    { key: 'cover', label: 'Cover', done: Boolean(form.cover_url?.trim()) },
    { key: 'youtube', label: 'YouTube video', done: Boolean(youtubeId(form.youtube_url)) },
  ].map(item => ({ ...item, problem: item.key === 'pinyin' && !parallel('lyrics_pinyin') ? `Pinyin has ${lineCount(form.lyrics_pinyin)} lines, lyrics have ${lineCount(form.lyrics_chinese)}`
    : item.key === 'english' && !parallel('lyrics_english') ? `Translation has ${lineCount(form.lyrics_english)} lines, lyrics have ${lineCount(form.lyrics_chinese)}`
    : item.key === 'youtube' && form.youtube_url?.trim() && !youtubeId(form.youtube_url) ? 'Not a recognisable YouTube link' : '' }));
}
