/**
 * Karaoke timing: a sorted list of cues `{ time, line }` — at `time` seconds, lyric line
 * `line` (0-based, the same index the three lyric columns and contributions use) becomes
 * current. Pure functions only; players just supply the current time.
 */

/** Keep valid cues (finite time >= 0, integer line in range), one per line (last wins), sorted by time. */
export function sanitizeCues(raw, lineCount = Infinity) {
  if (!Array.isArray(raw)) return [];
  const byLine = new Map();
  for (const cue of raw) {
    if (cue && Number.isFinite(cue.time) && cue.time >= 0 && Number.isInteger(cue.line) && cue.line >= 0 && cue.line < lineCount) {
      byLine.set(cue.line, { time: Math.round(cue.time * 1000) / 1000, line: cue.line });
    }
  }
  return [...byLine.values()].sort((a, b) => a.time - b.time || a.line - b.line);
}

/** The line current at `time`, or -1 before the first cue. Binary search; cues must be sorted. */
export function activeLine(cues, time) {
  let low = 0;
  let high = cues.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (cues[mid].time <= time) { found = mid; low = mid + 1; } else high = mid - 1;
  }
  return found < 0 ? -1 : cues[found].line;
}

/** Set (or replace) the cue for `line`. */
export const stampLine = (cues, line, time) =>
  sanitizeCues([...cues.filter(cue => cue.line !== line), { time, line }]);

/** Move one cue by `delta` seconds, never below zero. */
export const nudgeLine = (cues, line, delta) => {
  const cue = cues.find(item => item.line === line);
  return cue ? stampLine(cues, line, Math.max(0, cue.time + delta)) : cues;
};

/** First lyric line at or after `from` that has text and no cue yet; -1 when everything is stamped. */
export function nextUnstamped(cues, lyricLines, from = 0) {
  const stamped = new Set(cues.map(cue => cue.line));
  for (let i = Math.max(0, from); i < lyricLines.length; i++) {
    if (lyricLines[i].trim() && !stamped.has(i)) return i;
  }
  return -1;
}

export const cuesToJson = cues => JSON.stringify(cues.map(({ time, line }) => ({ time, line })), null, 2);

/** Parse pasted/stored JSON into valid cues; never throws. */
export function parseCues(text, lineCount) {
  try { return sanitizeCues(JSON.parse(text), lineCount); } catch { return []; }
}

export const formatTime = seconds => {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
};

// ---------------------------------------------------------------------------
// Reviewing generated drafts (scripts/draft-timings.mjs -> "Load draft" in the timing editor).
// `cues` stay the plain `{ time, line }` list everything above works on; per-line confidence
// lives beside them in `meta[line] = { confidence, match }` and the global shift in `offsetMs`.
// ---------------------------------------------------------------------------

/** Cues below this confidence are flagged for a reviewer. */
export const REVIEW_BELOW = 0.8;
export const MAX_OFFSET_MS = 120000;
export const TIMING_SOURCES = ['lrclib', 'youtube_captions', 'manual', 'forced_alignment'];

const round3 = value => Math.round(value * 1000) / 1000;
export const clampOffset = ms => Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, Math.round(Number(ms) || 0)));

/** Effective cue times: stored time plus the global offset (never below 0). */
export const applyOffset = (cues, offsetMs) =>
  offsetMs ? cues.map(cue => ({ line: cue.line, time: Math.max(0, round3(cue.time + offsetMs / 1000)) })) : cues;

/** A line the reviewer typed in themselves is as good as verified. */
export const markManual = (meta, line) => ({ ...meta, [line]: { confidence: 1, match: 'manual' } });

/** `'ok'` (stamped, confident), `'uncertain'` (stamped, low confidence), or `'none'`. */
export function lineStatus(cues, meta, line) {
  if (!cues.some(cue => cue.line === line)) return 'none';
  const confidence = meta?.[line]?.confidence;
  return Number.isFinite(confidence) && confidence < REVIEW_BELOW ? 'uncertain' : 'ok';
}

/** The next line after `from` (wrapping round) that is unstamped or uncertain, or -1 when all is well. */
export function nextReviewLine(cues, meta, lyricLines, from = -1) {
  const total = lyricLines.length;
  for (let step = 1; step <= total; step++) {
    const line = (((from + step) % total) + total) % total;
    if (lyricLines[line].trim() && lineStatus(cues, meta, line) !== 'ok') return line;
  }
  return -1;
}

export const reviewCounts = (cues, meta, lyricLines) => {
  let uncertain = 0;
  let none = 0;
  lyricLines.forEach((text, line) => {
    if (!text.trim()) return;
    const status = lineStatus(cues, meta, line);
    if (status === 'uncertain') uncertain++;
    else if (status === 'none') none++;
  });
  return { uncertain, none };
};

/**
 * Read a draft file produced by scripts/draft-timings.mjs (or a plain `[{time,line}]` list).
 * Never throws. `expect` rejects a draft made for another song and flags another recording.
 * @returns {{ ok: true, cues, meta, offsetMs, source, sourceRef, confidence, videoId, warnings } | { ok: false, error: string }}
 */
export function parseDraft(text, lineCount, expect = {}) {
  let raw;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'That file isn’t valid JSON.' }; }
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.cues) ? raw.cues : null;
  if (!list) return { ok: false, error: 'No cues found in that file.' };
  if (!Array.isArray(raw) && expect.songId != null && raw.song_id != null && String(raw.song_id) !== String(expect.songId)) {
    return { ok: false, error: 'That draft is for a different song.' };
  }
  const cues = sanitizeCues(list, lineCount);
  if (!cues.length) return { ok: false, error: 'None of the cues fit this song’s lines.' };
  const meta = {};
  for (const item of list) {
    if (item && Number.isInteger(item.line) && cues.some(cue => cue.line === item.line) && Number.isFinite(item.confidence)) {
      meta[item.line] = { confidence: Math.max(0, Math.min(1, item.confidence)), match: typeof item.match === 'string' ? item.match.slice(0, 16) : '' };
    }
  }
  const warnings = [];
  const videoId = typeof raw?.youtube_video_id === 'string' ? raw.youtube_video_id : null;
  if (videoId && expect.videoId && videoId !== expect.videoId) warnings.push('This draft was made for a different video, so timings may not line up.');
  const dropped = list.length - cues.length;
  if (dropped > 0) warnings.push(`${dropped} cue(s) didn’t fit this song and were skipped.`);
  return {
    ok: true, cues, meta,
    offsetMs: clampOffset(raw?.offset_ms),
    source: TIMING_SOURCES.includes(raw?.source) ? raw.source : 'manual',
    sourceRef: typeof raw?.source_ref === 'string' ? raw.source_ref.slice(0, 200) : null,
    confidence: Number.isFinite(raw?.confidence) ? Math.max(0, Math.min(1, raw.confidence)) : null,
    videoId, warnings,
  };
}

/** The reviewer's working state as a downloadable draft (same shape parseDraft reads). */
export const draftToJson = ({ songId, slug, videoId, cues, meta, offsetMs, source, sourceRef, confidence }) => JSON.stringify({
  version: 1, song_id: songId, slug, youtube_video_id: videoId, source, source_ref: sourceRef, offset_ms: offsetMs, confidence,
  cues: cues.map(({ time, line }) => ({ line, time, ...(meta[line] ? { confidence: meta[line].confidence, match: meta[line].match } : {}) })),
}, null, 2);

/**
 * The song_timings row for a reviewed set. Raw (un-offset) cue times plus offset_ms, exactly what
 * playback applies. Returns null when there is nothing valid to save.
 */
export function buildTimingRow({ songId, videoId, cues, offsetMs = 0, source = 'manual', sourceRef = null, confidence = null, verified = true, lineCount }) {
  const clean = sanitizeCues(cues, lineCount);
  if (!clean.length || songId == null || !/^[A-Za-z0-9_-]{11}$/.test(videoId || '')) return null;
  return {
    song_id: songId, youtube_video_id: videoId, cues: clean.map(({ time, line }) => ({ time, line })),
    source: TIMING_SOURCES.includes(source) ? source : 'manual', source_ref: sourceRef, offset_ms: clampOffset(offsetMs),
    confidence: Number.isFinite(confidence) ? confidence : null, verified: Boolean(verified),
  };
}

/** Cues as a database row stores them, ready for playback: sanitised and shifted by the offset. */
export const rowToPlayback = (row, lineCount) => ({
  cues: sanitizeCues(row?.cues, lineCount),
  offsetMs: clampOffset(row?.offset_ms),
});
