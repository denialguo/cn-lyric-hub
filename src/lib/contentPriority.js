/**
 * "What should I fix next?" Turns catalogueAudit records into a ranked worklist.
 *
 * Priority = how much the song matters (value) x how much it is missing (gap). Value uses only
 * signals that exist in the database: likes, attached contributions, how prominent its artist
 * is in the catalogue, and recency. There is no traffic data in the DB, so none is implied.
 */

export const ISSUES = {
  translation: { label: 'No translation', weight: 3 },
  cover: { label: 'No cover', weight: 1.5 },
  video: { label: 'No video', weight: 1 },
  bio: { label: 'No description', weight: 1 },
  credits: { label: 'No credits', weight: 0.5 },
  data: { label: 'Data issue', weight: 2 },
  version: { label: 'Version?', weight: 0.5 },
};

const DATA_FLAGS = new Set([
  'missing_lyrics', 'missing_title', 'missing_artist', 'no_linked_artist', 'artist_link_mismatch',
  'missing_pinyin', 'pinyin_line_count_mismatch', 'translation_line_count_differs',
]);
// Alignment failures and word-grouped pinyin are legitimate (see CLAUDE.md), so they are not "issues".
const FORMATTING = /^(chinese|pinyin|english)_(carriage_return|mixed_newlines|leading_blank_lines|trailing_blank_lines|repeated_blank_lines|trailing_whitespace|lrc_timestamp|html_markup|long_line|possible_duplicated_block)$/;
const VERSION_TITLE = /(\blive\b|remix|\bcover\b|\bver\.?(?:\s|$)|version|demo|acoustic|instrumental|现场|現場|翻唱|混音|伴奏)/i;

export function issuesOf(record) {
  const flags = new Set(record.flags);
  const issues = [];
  if (flags.has('missing_translation')) issues.push('translation');
  if (flags.has('missing_cover')) issues.push('cover');
  if (flags.has('missing_youtube')) issues.push('video');
  if (flags.has('missing_bio')) issues.push('bio');
  if (flags.has('missing_credits')) issues.push('credits');
  if (record.flags.some(flag => DATA_FLAGS.has(flag) || FORMATTING.test(flag))) issues.push('data');
  if (VERSION_TITLE.test(record.title || '')) issues.push('version');
  return issues;
}

const log = value => Math.log2(1 + value);
const primaryArtist = artist => String(artist || '').split(/[,，、]/)[0].trim().toLowerCase();
const DAY = 86400000;

/**
 * @param records audit records (auditCatalogue output)
 * @param likes Map<songId, count>
 * @returns songs with at least one issue, highest priority first
 */
export function rankWork(records, { likes = new Map(), now = Date.now() } = {}) {
  const perArtist = new Map();
  for (const record of records) {
    const key = primaryArtist(record.artist);
    if (key) perArtist.set(key, (perArtist.get(key) || 0) + 1);
  }
  return records.map(record => {
    const issues = issuesOf(record);
    const gap = issues.reduce((sum, issue) => sum + ISSUES[issue].weight, 0);
    const likeCount = likes.get(record.id) || 0;
    const contributions = record.contributions.line_translations + record.contributions.line_comments + record.contributions.song_comments;
    const artistSongs = perArtist.get(primaryArtist(record.artist)) || 0;
    const created = Date.parse(record.provenance.created_at);
    const recent = Number.isFinite(created) && now - created < 90 * DAY ? 1 : 0;
    const value = 1 + 1.5 * log(likeCount) + log(contributions) + 0.5 * log(artistSongs) + recent;
    return { ...record, issues, likes: likeCount, artistSongs, priority: Math.round(value * gap * 10) / 10 };
  }).filter(row => row.issues.length)
    .sort((a, b) => b.priority - a.priority || String(a.id).localeCompare(String(b.id), undefined, { numeric: true }));
}

/** Counts per issue over ranked rows, for the filter bar. */
export const issueCounts = rows => Object.fromEntries(Object.keys(ISSUES).map(key => [key, rows.filter(row => row.issues.includes(key)).length]));
