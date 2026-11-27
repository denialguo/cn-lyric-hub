import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditCatalogue, auditLyrics, auditSong, artistLinkMismatch, formattingFlags, formatSummary, summarize } from './catalogueAudit.js';
import { generatePinyin } from '../utils/lyrics.js';

const ZH = '音乐在这里\n我们一起听';
const PY = 'yīn yuè zài zhè lǐ\nwǒ men yī qǐ tīng';

test('aligned lyrics and pinyin are ok, with no failures', async () => {
  const result = auditLyrics({ chinese: ZH, pinyin: await generatePinyin(ZH), english: 'Music is here\nWe listen together' });
  assert.deepEqual(result.health, { lyrics: true, pinyin: 'ok', translation: 'ok' });
  assert.equal(result.counts.pinyin_alignment_failures, 0);
  assert.deepEqual(result.flags, []);
});

test('a trailing newline alone does not fake a line-count mismatch', () => {
  const result = auditLyrics({ chinese: ZH + '\n', pinyin: PY, english: '' });
  assert.equal(result.health.pinyin, 'ok');
  assert.ok(result.flags.includes('chinese_trailing_blank_lines'));
});

test('pinyin line-count mismatch is reported without guessing at alignment', () => {
  const result = auditLyrics({ chinese: ZH, pinyin: 'yīn yuè zài zhè lǐ', english: '' });
  assert.equal(result.health.pinyin, 'line_count_mismatch');
  assert.ok(result.flags.includes('pinyin_line_count_mismatch'));
  assert.equal(result.counts.pinyin_alignment_failures, 0);
});

test('missing pinyin, and missing English as incompleteness rather than corruption', () => {
  const result = auditLyrics({ chinese: ZH, pinyin: '  ', english: null });
  assert.equal(result.health.pinyin, 'missing');
  assert.equal(result.health.translation, 'missing');
  assert.ok(result.flags.includes('missing_pinyin') && result.flags.includes('missing_translation'));
  assert.deepEqual(auditSong({ id: 1, title_zh: 'x', artist_en: 'a', lyrics_chinese: ZH, lyrics_pinyin: PY, cover_url: 'c', year: 2000, youtube_url: 'y' },
    { linkedArtists: [{ name_en: 'a' }] }).problem_categories, []);
});

test('a translation with a different line count is a neutral review note, not corruption', () => {
  const result = auditLyrics({ chinese: ZH, pinyin: PY, english: 'Music is here' });
  assert.equal(result.health.translation, 'review');
  assert.deepEqual(result.flags, ['translation_line_count_differs']);
  assert.deepEqual(auditSong({ id: 1, title_zh: 'x', artist_en: 'a', lyrics_chinese: ZH, lyrics_pinyin: PY, lyrics_english: 'Music is here', cover_url: 'c', year: 2000 },
    { linkedArtists: [{ name_en: 'a' }] }).problem_categories, []);
});

test('English lines identical to the original are valid multilingual lyrics', () => {
  const sung = auditLyrics({ chinese: 'Baby don\'t cry\nOh\n\nGoodbye', pinyin: '', english: 'Baby don\'t cry\nOh\n\nGoodbye' });
  assert.deepEqual(sung.flags, []);
  assert.deepEqual(sung.health, { lyrics: true, pinyin: 'not_applicable', translation: 'original_language' });
  assert.equal(sung.counts.same_as_original_lines, 3);
  // Whitespace-only differences are still the same line; blank English lines stay valid.
  const spaced = auditLyrics({ chinese: 'Oh \nYeah', pinyin: '', english: ' Oh\n' });
  assert.equal(spaced.health.translation, 'original_language');
  assert.ok(!spaced.flags.some(flag => /translation/.test(flag)));
  // Chinese lines with a real translation next to a repeated English line are ordinary.
  const mixed = auditLyrics({ chinese: '我爱你\nOh', pinyin: 'wǒ ài nǐ\n', english: 'I love you\nOh' });
  assert.equal(mixed.health.translation, 'ok');
  assert.equal(mixed.counts.same_as_original_lines, 1);
  // A Chinese song whose only English text is copies of its English lines is still untranslated.
  assert.equal(auditLyrics({ chinese: '我爱你\nOh', pinyin: 'wǒ ài nǐ\n', english: '\nOh' }).health.translation, 'missing');
  // Blank English lines (sparse column) are valid and never a formatting flag.
  const sparse = auditLyrics({ chinese: 'Hi\n我爱你\n你好\n\nOh', pinyin: '\nwǒ ài nǐ\nnǐ hǎo\n\n', english: 'Hi\n\n\n\nOh\n\n' });
  assert.ok(!sparse.flags.some(flag => flag.startsWith('english_')), sparse.flags.join());
  // Case or punctuation differences are different lines, so this is a real (if odd) translation.
  assert.equal(auditLyrics({ chinese: 'Oh', pinyin: '', english: 'oh' }).health.translation, 'ok');
});

test('alignment failures are counted per line, and word-grouped pinyin is spotted', () => {
  const result = auditLyrics({ chinese: '我爱吃苹果\n你好', pinyin: 'wǒ ài chī píngguǒ\nnǐ hǎo', english: '' });
  assert.equal(result.counts.pinyin_alignment_failures, 1);
  assert.deepEqual(result.samples.alignment_failure_lines, [1]);
  assert.equal(result.counts.word_grouped_lines, 1);
  assert.ok(result.flags.includes('pinyin_alignment_failure') && result.flags.includes('word_grouped_pinyin'));
  // Wrong syllable count that is not word-grouped fails alignment but is not labelled grouped.
  const short = auditLyrics({ chinese: '我爱你', pinyin: 'wǒ ài', english: '' });
  assert.equal(short.counts.pinyin_alignment_failures, 1);
  assert.equal(short.counts.word_grouped_lines, 0);
});

test('English words inside a lyric line are not mistaken for word-grouped pinyin', () => {
  const result = auditLyrics({ chinese: 'Forever 爱你', pinyin: 'Forever ài nǐ', english: '' });
  assert.equal(result.health.pinyin, 'ok');
  // Known ceiling: a grouped word of six letters or fewer fails alignment but is not labelled word-grouped.
  const short = auditLyrics({ chinese: 'Forever 爱你', pinyin: 'Forever àinǐ', english: '' });
  assert.equal(short.counts.pinyin_alignment_failures, 1);
  assert.equal(short.counts.word_grouped_lines, 0);
});

test('LRC timestamps and HTML markup are flagged', () => {
  assert.deepEqual(formattingFlags('[00:32.12]我爱你'), ['lrc_timestamp']);
  assert.deepEqual(formattingFlags('[1:05]我爱你'), ['lrc_timestamp']);
  assert.ok(formattingFlags('我爱你<br>你好').includes('html_markup'));
  assert.ok(formattingFlags('我爱你&nbsp;你好').includes('html_markup'));
  assert.deepEqual(formattingFlags('I <3 you, a < b and c > d'), []);
});

test('whitespace and newline issues are flagged but never altered', () => {
  const input = '\n\n我爱你  \r\n你好\n\n\n\n再见\n';
  const before = input;
  const flags = formattingFlags(input);
  for (const expected of ['carriage_return', 'mixed_newlines', 'leading_blank_lines', 'trailing_blank_lines', 'repeated_blank_lines', 'trailing_whitespace']) {
    assert.ok(flags.includes(expected), expected);
  }
  assert.equal(input, before);
  assert.deepEqual(formattingFlags('我爱你\n你好\n\n再见'), []);
  assert.ok(formattingFlags('x'.repeat(200), { checkLongLines: true }).includes('long_line'));
  assert.deepEqual(formattingFlags('x'.repeat(200)), []);
});

test('a harmless repeated chorus is not marked as corruption', () => {
  const chorus = '我爱你\n你爱我\n我们在一起\n永远不分离';
  const song = `${chorus}\n\n主歌一\n主歌二\n\n${chorus}\n\n${chorus}\n你好\n你好`;
  assert.deepEqual(formattingFlags(song, { checkDuplicates: true }), []);
  // Even a back-to-back chorus with no blank line stays under the block threshold.
  assert.deepEqual(formattingFlags(`${chorus}\n${chorus}`, { checkDuplicates: true }), []);
});

test('a long verse/chorus repeated back to back inside a longer song is ordinary', () => {
  const chorus = Array.from({ length: 12 }, (_, i) => `副歌第${i}句`);
  const rest = Array.from({ length: 20 }, (_, i) => `主歌第${i}句`);
  assert.deepEqual(formattingFlags([...rest, ...chorus, ...chorus, '尾声'].join('\n'), { checkDuplicates: true }), []);
});

test('a whole lyric pasted twice in a row is flagged as a possible duplicate', () => {
  const lines = Array.from({ length: 10 }, (_, i) => `第${i}句歌词`);
  assert.ok(formattingFlags(`${lines.join('\n')}\n${lines.join('\n')}`, { checkDuplicates: true }).includes('possible_duplicated_block'));
  assert.ok(formattingFlags(`${lines.join('\n')}\n\n${lines.join('\n')}`, { checkDuplicates: true }).includes('possible_duplicated_block'));
  assert.deepEqual(formattingFlags(lines.join('\n'), { checkDuplicates: true }), []);
});

test('artist linkage compares names; collaborations with several links are fine', () => {
  const song = { artist_en: 'Kang Xi, TOYOKI', artist_zh: '康熙' };
  assert.equal(artistLinkMismatch(song, [{ name_en: 'Kang Xi', name_zh: '康熙' }, { name_en: 'TOYOKI', name_zh: '' }]), false);
  assert.equal(artistLinkMismatch(song, [{ name_en: 'Kang Xi', name_zh: '康熙' }]), true); // TOYOKI unlinked
  assert.equal(artistLinkMismatch({ artist_en: 'SING' }, [{ name_en: 'SING' }, { name_en: 'Silence Wang' }]), true); // stray link
  assert.equal(artistLinkMismatch({ artist_en: 'Jay' }, []), false); // reported separately as no_linked_artist
  assert.equal(artistLinkMismatch({ artist_zh: '周杰倫' }, [{ name_en: 'Jay Chou', name_zh: '周杰伦' }]), false); // Traditional vs Simplified
});

test('auditCatalogue joins other tables and reports contributions, provenance and no-link songs', () => {
  const songs = [
    { id: 1, slug: 'a', title_zh: '甲', artist_en: 'A', lyrics_chinese: ZH, lyrics_pinyin: PY, cover_url: 'c', year: 2000, source: 'user', last_edited_by: 'ed' },
    { id: 2, slug: 'b', title_zh: '乙', artist_en: 'B', lyrics_chinese: ZH, lyrics_pinyin: '', cover_url: '', year: null },
  ];
  const records = auditCatalogue({
    songs, artists: [{ id: 'x', name_en: 'A', name_zh: '' }],
    songArtists: [{ id: 'l', song_id: 1, artist_id: 'x', role: 'main' }],
    lineTranslations: [{ song_id: 1 }, { song_id: 1 }], lineComments: [], songComments: [{ song_id: 1 }], submissions: [{ original_song_id: 2 }, { original_song_id: null }],
  });
  assert.equal(records[0].has_user_contributions, true);
  assert.deepEqual(records[0].contributions, { line_translations: 2, line_comments: 0, song_comments: 1, submissions_for_song: 0 });
  assert.equal(records[0].health.artist_link, true);
  assert.equal(records[1].has_user_contributions, false);
  assert.equal(records[1].contributions.submissions_for_song, 1);
  assert.ok(records[1].flags.includes('no_linked_artist') && records[1].flags.includes('missing_pinyin'));
  assert.throws(() => auditCatalogue({ songs, artists: [], songArtists: [{ id: 'l', song_id: 1, artist_id: 'gone' }] }), /missing artist/);
});

test('summary counts, intersections and the printed table come from the flags', () => {
  const base = { artist_en: 'A', title_zh: 't', lyrics_chinese: ZH, lyrics_pinyin: PY, lyrics_english: 'a\nb', cover_url: 'c', year: 2000, youtube_url: 'y', bio: 'b', credits: 'c' };
  const linked = [{ name_en: 'A' }];
  const records = [
    auditSong({ id: 1, ...base }, { linkedArtists: linked }),
    auditSong({ id: 2, ...base, lyrics_english: '' }, { linkedArtists: linked }),
    auditSong({ id: 3, ...base, cover_url: '' }, { linkedArtists: linked }),
    auditSong({ id: 4, ...base, lyrics_pinyin: '' }, { linkedArtists: linked, contributions: { line_translations: 1 } }),
    auditSong({ id: 5, ...base, lyrics_pinyin: '', year: null }, { linkedArtists: linked }),
  ];
  const summary = summarize(records);
  assert.equal(summary.songs_audited, 5);
  assert.equal(summary.totals.missing_pinyin, 2);
  assert.equal(summary.totals.missing_translation, 1);
  assert.equal(summary.intersections.bad_pinyin_with_user_contributions, 1);
  assert.equal(summary.intersections.bad_pinyin_no_user_contributions, 1);
  assert.equal(summary.intersections.missing_cover_only, 1);
  assert.equal(summary.intersections.healthy_but_missing_translation, 1);
  assert.equal(summary.intersections.multiple_problem_categories, 1);
  assert.equal(summary.intersections.fully_healthy, 2);
  assert.match(formatSummary(summary), /Songs audited:\s+5\n/);
  assert.equal(summarize([]).songs_audited, 0);
});
