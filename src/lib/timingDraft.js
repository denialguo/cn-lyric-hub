import { alignLyrics, classifyAlignment } from './lyricAlign.js';

/**
 * Turn one timed source (LRCLIB lines or caption lines) into a reviewable draft for a song.
 * The draft keeps cues, per-line confidence and diagnostics, never the source's text.
 */
export async function buildDraft({ song, videoId = null, source, sourceRef = null, sourceLines, duration = null }) {
  const canonical = String(song.lyrics_chinese ?? '').split('\n');
  const alignment = await alignLyrics(canonical, sourceLines, { duration: duration ?? undefined });
  return {
    version: 1,
    song_id: song.id,
    slug: song.slug,
    youtube_video_id: videoId,
    source,
    source_ref: sourceRef == null ? null : String(sourceRef),
    duration: Number.isFinite(duration) ? duration : null,
    offset_ms: 0,
    confidence: alignment.stats.confidence,
    coverage: alignment.stats.coverage,
    verdict: classifyAlignment(alignment),
    cues: alignment.cues,
    unmatched: alignment.unmatched,
    uncertain: alignment.uncertain,
    warnings: alignment.warnings,
    stats: alignment.stats,
    generated_at: new Date().toISOString(),
  };
}

const rank = { high: 2, reviewable: 1, unusable: 0 };
/** Best draft first: verdict, then confidence, then coverage. Skips nulls. */
export const rankDrafts = drafts => drafts.filter(Boolean)
  .sort((a, b) => rank[b.verdict] - rank[a.verdict] || b.confidence - a.confidence || b.coverage - a.coverage);
