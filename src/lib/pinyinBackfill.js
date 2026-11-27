// Planning and applying the legacy-pinyin backfill. Reuses the canonical generator
// (generatePinyin) and the audit's alignment check; neither is reimplemented here.
// The only thing this module can ever write is songs.lyrics_pinyin.
import { generatePinyin, isChinese } from '../utils/lyrics.js';
import { auditLyrics, lyricLines, userMade } from './catalogueAudit.js';

const BAD = new Set(['alignment_failures', 'line_count_mismatch', 'missing']);
const hanLines = text => lyricLines(text).filter(line => [...line].some(isChinese)).length;

export function parseArgs(argv) {
  const options = { write: false, songs: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--write') options.write = true;
    else if (arg === '--song' || arg.startsWith('--song=')) {
      const value = arg === '--song' ? argv[++i] : arg.slice(7);
      const ids = String(value ?? '').split(',').map(id => id.trim());
      if (!ids.length || ids.some(id => !/^\d+$/.test(id))) throw new Error('--song needs one or more numeric song ids, e.g. --song 12 or --song 12,13');
      options.songs = new Set([...(options.songs || []), ...ids.map(Number)]);
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  return options;
}

// Labels why a song needs a human before anything is written. updated_at is never consulted.
function reviewReasons(record) {
  const reasons = [];
  if (record.has_user_contributions) reasons.push('has contributions');
  if (userMade(record)) {
    if (record.provenance.source === 'user') reasons.push('user-submitted');
    if (record.provenance.last_edited_by) reasons.push('user-edited');
  }
  return reasons;
}

/**
 * Plan one song. `record` is the catalogue audit record for it (health, counts, contributions,
 * provenance), so "unhealthy" and "user-made" mean exactly what they mean in the audit.
 * Status: HEALTHY (skip), AUTO (safe to write), REVIEW (valid fix, needs a human), FAILED (candidate unusable).
 */
export async function planSong(song, record, generate = generatePinyin) {
  const plan = { id: song.id, slug: song.slug ?? null, title: record.title, status: 'HEALTHY', reasons: [], before: 0, after: 0 };
  const state = record.health.pinyin;
  if (!BAD.has(state)) return plan;

  const chinese = song.lyrics_chinese;
  const oldPinyin = song.lyrics_pinyin ?? '';
  plan.before = state === 'alignment_failures' ? record.counts.pinyin_alignment_failures : hanLines(chinese);
  plan.after = plan.before; // stays "still bad" unless the candidate proves otherwise
  plan.chinese = chinese;
  plan.old_pinyin = oldPinyin;

  const problems = [];
  let candidate = '';
  try {
    candidate = await generate(chinese);
  } catch (error) {
    problems.push(`generation error: ${error.message}`);
  }
  if (!problems.length) {
    if (typeof candidate !== 'string' || !candidate.trim()) problems.push('generated pinyin is empty');
    else if (candidate.split('\n').length !== String(chinese).split('\n').length || lyricLines(candidate).length !== lyricLines(chinese).length) {
      problems.push('line count differs from the Chinese lyrics');
    } else {
      const check = auditLyrics({ chinese, pinyin: candidate, english: '' });
      plan.after = check.health.pinyin === 'ok' ? 0 : check.counts.pinyin_alignment_failures || plan.before;
      if (check.health.pinyin !== 'ok') problems.push(`${plan.after} lines still fail alignment`);
    }
  }
  plan.new_pinyin = candidate;
  if (problems.length) return { ...plan, status: 'FAILED', reasons: problems };
  const reasons = reviewReasons(record);
  return { ...plan, status: reasons.length ? 'REVIEW' : 'AUTO', reasons };
}

export function summarizePlans(plans) {
  const count = status => plans.filter(plan => plan.status === status).length;
  const bad = plans.filter(plan => plan.status !== 'HEALTHY');
  return {
    songs_scanned: plans.length,
    healthy: count('HEALTHY'),
    bad_pinyin: bad.length,
    auto: count('AUTO'),
    review: count('REVIEW'),
    failed: count('FAILED'),
    regeneration_fixes: count('AUTO') + count('REVIEW'),
    regeneration_still_fails: count('FAILED'),
    affected_lines_before: bad.reduce((sum, plan) => sum + plan.before, 0),
    affected_lines_after: bad.reduce((sum, plan) => sum + plan.after, 0),
  };
}

export function formatPlanLine(plan) {
  const detail = plan.status === 'AUTO' ? '' : `${plan.reasons.join(', ')}, `;
  return `${plan.status.padEnd(6)} #${plan.id} ${plan.title}: ${detail}${plan.before} bad lines -> ${plan.after}`;
}

export function formatPlanSummary(summary, { write }) {
  const row = (label, value) => `${`${label}:`.padEnd(44)}${value.toLocaleString('en-US').padStart(7)}`;
  return [
    `Pinyin backfill (${write ? 'WRITE' : 'dry run'})`, '-----------------------',
    row('Songs scanned', summary.songs_scanned),
    row('Currently healthy', summary.healthy),
    row('Songs with bad pinyin', summary.bad_pinyin),
    row('AUTO candidates', summary.auto),
    row('REVIEW candidates', summary.review),
    row('Regeneration fixes', summary.regeneration_fixes),
    row('Regeneration still fails', summary.regeneration_still_fails),
    row('Affected lines before', summary.affected_lines_before),
    row('Affected lines after regeneration', summary.affected_lines_after),
  ].join('\n');
}

/**
 * Write AUTO plans, one song at a time. Without `write` this never touches `db`.
 * Each song is re-read first and skipped if its Chinese or pinyin changed since the scan.
 * The first database error stops the run; the result says exactly what was written before it.
 */
export async function applyBackfill({ db, plans, write }) {
  const result = { written: [], skipped: [], error: null };
  if (!write) return result;
  for (const plan of plans.filter(candidate => candidate.status === 'AUTO')) {
    const { data: row, error: readError } = await db.from('songs').select('id,lyrics_chinese,lyrics_pinyin').eq('id', plan.id).single();
    if (readError) { result.error = { id: plan.id, message: `re-read failed: ${readError.message}` }; break; }
    if (row.lyrics_chinese !== plan.chinese || (row.lyrics_pinyin ?? '') !== plan.old_pinyin) {
      result.skipped.push({ id: plan.id, reason: 'changed since the scan' });
      continue;
    }
    const { data, error } = await db.from('songs').update({ lyrics_pinyin: plan.new_pinyin }).eq('id', plan.id).select('id');
    if (error) { result.error = { id: plan.id, message: error.message }; break; }
    if (!data || data.length !== 1) { result.error = { id: plan.id, message: `update touched ${data ? data.length : 0} rows, expected 1` }; break; }
    result.written.push(plan.id);
  }
  return result;
}
