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
  const total = Math.max(0, seconds);
  return `${Math.floor(total / 60)}:${(total % 60).toFixed(1).padStart(4, '0')}`;
};
