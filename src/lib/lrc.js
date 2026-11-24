/**
 * Parsers for timed-text sources (LRC from LRCLIB, WebVTT/SRT from YouTube captions).
 * Output is always `[{ time, text }]`, seconds, sorted by time (stable). These are used only
 * to derive timing; the text never replaces canonical lyrics.
 */

const TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META = /^\[(?:ar|ti|al|au|by|re|ve|length|offset|la|#):/i;

const fraction = digits => (digits ? Number(`0.${digits}`) : 0);
const byTime = (a, b) => a.time - b.time;

/** Parse LRC text. Handles several timestamps per line, `[offset:+/-ms]`, and ignores metadata tags. */
export function parseLrc(text) {
  if (typeof text !== 'string') return [];
  const offsetMatch = text.match(/^\[offset:\s*([+-]?\d+)\s*\]/im);
  // LRC spec: a positive offset makes lyrics appear sooner, i.e. subtract it from every stamp.
  const offset = offsetMatch ? Number(offsetMatch[1]) / 1000 : 0;
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || META.test(line)) continue;
    const times = [];
    let last = 0;
    for (const match of line.matchAll(TAG)) {
      times.push(Number(match[1]) * 60 + Number(match[2]) + fraction(match[3]));
      last = match.index + match[0].length;
    }
    if (!times.length) continue;
    const body = line.slice(last).replace(/<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g, '').trim();
    for (const time of times) out.push({ time: Math.max(0, time - offset), text: body });
  }
  return out.sort(byTime);
}

const CUE_TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const seconds = (h, m, s, ms) => Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + fraction(ms);
const NOISE = /^[\s♪♫♪♫]*$|^\[[^\]]*\]$|^\([^)]*\)$/;

/**
 * Parse WebVTT or SRT. Inline word-timing/style tags are stripped. Auto-caption "rolling" VTT
 * repeats the previous line as the first row of the next cue; consecutive duplicates collapse
 * onto the first appearance. Pure sound labels ([Music], ♪) are dropped.
 */
export function parseSubtitles(text) {
  if (typeof text !== 'string') return [];
  const out = [];
  const blocks = text.replace(/\r/g, '').split(/\n{2,}/);
  for (const block of blocks) {
    const rows = block.split('\n');
    const at = rows.findIndex(row => CUE_TIME.test(row));
    if (at < 0) continue;
    const m = rows[at].match(CUE_TIME);
    const start = seconds(m[1], m[2], m[3], m[4]);
    const end = seconds(m[5], m[6], m[7], m[8]);
    for (const row of rows.slice(at + 1)) {
      const clean = row.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
      if (!clean || NOISE.test(clean)) continue;
      out.push({ time: start, end, text: clean });
    }
  }
  out.sort(byTime);
  const deduped = [];
  for (const entry of out) {
    const previous = deduped[deduped.length - 1];
    if (previous && previous.text === entry.text && entry.time - previous.end <= 1) { previous.end = Math.max(previous.end, entry.end); continue; }
    // rolling captions: the same text re-appears while still on screen
    if (deduped.slice(-3).some(item => item.text === entry.text && entry.time < item.end + 0.05)) continue;
    deduped.push({ ...entry });
  }
  return deduped.map(({ time, text: body }) => ({ time, text: body }));
}
