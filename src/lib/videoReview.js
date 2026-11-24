import { buildDraft } from './timingDraft.js';
import { parseDraft, clampOffset } from './timing.js';

export function validateVideoBatch(batch) {
  if (batch?.version !== 1 || !Array.isArray(batch.songs) || !batch.songs.length || batch.songs.length > 100) throw new Error('Choose a video candidate batch (1–100 songs).');
  const seen = new Set();
  for (const entry of batch.songs) {
    if (!entry.song || String(entry.song_id) !== String(entry.song.id) || entry.slug !== entry.song.slug || !entry.slug || seen.has(entry.slug)) throw new Error('Batch contains invalid or duplicate song identities.');
    if (typeof entry.song.lyrics_chinese !== 'string' || entry.song.youtube_url?.trim() || !Array.isArray(entry.candidates)) throw new Error('Batch must contain lyric snapshots of songs without videos.');
    seen.add(entry.slug);
    for (const candidate of entry.candidates) {
      if (!/^[\w-]{11}$/.test(candidate.video_id) || !Number.isFinite(candidate.confidence) || !['high', 'reviewable'].includes(candidate.match)) throw new Error('Invalid video candidate.');
      const draft = candidate.timing_draft;
      if (!draft || String(draft.song_id) !== String(entry.song_id) || draft.youtube_video_id !== candidate.video_id || !parseDraft(JSON.stringify(draft), entry.song.lyrics_chinese.split('\n').length, { songId: entry.song_id, videoId: candidate.video_id }).ok) throw new Error('Timing draft does not belong to this song and video.');
    }
  }
  return batch;
}

export function prepareVideoReview(entry, candidate) {
  validateVideoBatch({ version: 1, songs: [entry] });
  if (!entry.candidates.includes(candidate)) throw new Error('Candidate not in this song’s batch.');
  return { storageKey: `${entry.slug}@${candidate.video_id}@${entry.source_hash}`, song: { ...entry.song, youtube_url: `https://www.youtube.com/watch?v=${candidate.video_id}` }, draft: candidate.timing_draft };
}

export function recordingDecision(entry, candidate) {
  prepareVideoReview(entry, candidate);
  return { song_id: entry.song_id, slug: entry.slug, source_hash: entry.source_hash,
    expected_source_hash: entry.original_source_hash || entry.source_hash,
    lyric_corrections: entry.lyric_corrections || [],
    expected_youtube_url: entry.song.youtube_url || '', proposed_youtube_url: `https://www.youtube.com/watch?v=${candidate.video_id}`,
    video_id: candidate.video_id, recording_reviewed_at: new Date().toISOString(), timing_reviewed_at: null,
    timing: null, publishable: false, requires_live_source_recheck: true };
}

export function approveLocalTiming(decision, row) {
  if (!decision?.recording_reviewed_at || !row?.cues?.length || String(row.song_id) !== String(decision.song_id) || row.youtube_video_id !== decision.video_id) throw new Error('Accept this recording before reviewing its timing.');
  return { ...decision, timing: { ...row, verified: false }, timing_reviewed_at: new Date().toISOString(), publishable: false };
}

/** Re-run the existing timing engine after recording selection, entirely locally. */
export async function generateVideoReview(entry, candidate) {
  const review = prepareVideoReview(entry, candidate);
  if (!Array.isArray(entry.timing_source?.lines) || !entry.timing_source.lines.length) throw new Error('Regenerate this batch with timing source data before accepting a recording.');
  const source = entry.timing_source;
  const draft = await buildDraft({ song: review.song, videoId: candidate.video_id, source: 'lrclib',
    sourceRef: source.source_ref, sourceLines: source.lines, duration: source.duration });
  if (draft.verdict === 'unusable') throw new Error('Selected recording has no usable timing draft.');
  draft.offset_ms = clampOffset(candidate.timing_draft.offset_ms);
  draft.warnings.push(...candidate.warnings);
  return { ...review, draft };
}

/** Only one recording per song can retain an approval in the exported handoff. */
export function applyReviewDecision(decisions, key, value) {
  const next = { ...decisions };
  if (value.recording_reviewed_at) {
    for (const [otherKey, other] of Object.entries(next)) {
      if (otherKey !== key && String(other.song_id) === String(value.song_id) && other.recording_reviewed_at) {
        next[otherKey] = { ...other, recording_reviewed_at: null, timing_reviewed_at: null, timing: null, superseded_at: new Date().toISOString() };
      }
    }
  }
  next[key] = value;
  return next;
}
