import { sify } from 'chinese-conv';
import { romanizeHan } from '../utils/lyrics.js';

/**
 * Align a timed external source (LRC / captions) to CN Lyrics' canonical lines.
 *
 * Global sequence alignment (Needleman–Wunsch style DP) over *sung* canonical lines and
 * non-credit source lines. Order is enforced by construction, so a repeated chorus can never
 * map onto its earlier copy. Operations: 1:1 pair, 1 canonical ↔ 2 source (merge), 2 canonical
 * ↔ 1 source (split), skip a canonical line, skip a source line.
 *
 * Comparison strings are normalised copies (NFKC, lowercase, Simplified, letters/digits only).
 * Canonical text is never modified, and external text is never returned: only canonical line
 * indices, times and confidences leave this module.
 */

const GAP_CANONICAL = -0.4;   // a sung line the source never mentions
const GAP_SOURCE = -0.25;     // extra source line (credits, translation, ad-lib)
const COMBINE_PENALTY = 0.15; // merge/split are allowed only for near-exact concatenations
const COMBINE_MIN_SIM = 0.8;
const STAMP_MIN_SIM = 0.5;    // below this a paired line is reported unmatched, not stamped
export const STRONG = 0.95;
export const USABLE = 0.8;

const CREDIT = /^(作[词詞曲]|[词詞曲]|編曲|编曲|制作人?|製作人?|监制|監製|混音|录音|錄音|母带|母帶|和声|和聲|吉他|贝斯|貝斯|鼓|企划|企劃|发行|發行|lyrics?|lyricist|composer|composed|written|arranged|arrangement|producer|produced|mixed|mastered|words|music|vocals?)\s*(?:by)?\s*[:：]/i;

const PARENS = /[(（[【][^)）\]】]*[)）\]】]/g;
export const normalizeForMatch = text => sify(String(text ?? '').normalize('NFKC').toLowerCase()).replace(/[^\p{L}\p{N}]/gu, '');

/** Comparison forms for one line. `bare` ignores parenthetical ad-libs. */
export function lineForms(text) {
  const raw = String(text ?? '');
  const full = normalizeForMatch(raw);
  const stripped = normalizeForMatch(raw.replace(PARENS, ' '));
  return { raw: raw.trim(), full, bare: stripped, pin: '', han: /\p{Script=Han}/u.test(raw) };
}

function levenshtein(a, b) {
  const x = [...a];
  const y = [...b];
  let previous = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const row = [i];
    for (let j = 1; j <= y.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    previous = row;
  }
  return previous[y.length];
}

/** Edit-distance similarity in [0,1]; a length-ratio bound skips hopeless pairs cheaply. */
export function charSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const la = [...a].length;
  const lb = [...b].length;
  const max = Math.max(la, lb);
  if (1 - Math.abs(la - lb) / max < 0.4) return 0;
  return 1 - levenshtein(a, b) / max;
}

/** Best similarity between two forms and which signal produced it. */
export function formSimilarity(x, y) {
  let sim = charSimilarity(x.full, y.full);
  let kind = sim === 1 ? 'exact' : 'fuzzy';
  const tryScore = (score, nextKind) => { if (score > sim) { sim = score; kind = nextKind; } };
  if (x.bare !== x.full || y.bare !== y.full) {
    // ad-libs present in one source but not the other
    tryScore(charSimilarity(x.bare, y.bare) * 0.98, 'fuzzy');
    tryScore(charSimilarity(x.full, y.bare) * 0.97, 'fuzzy');
    tryScore(charSimilarity(x.bare, y.full) * 0.97, 'fuzzy');
    if (sim >= 0.97 && kind === 'fuzzy') kind = 'exact';
  }
  if (sim < 1 && x.pin && y.pin) tryScore(charSimilarity(x.pin, y.pin) * 0.9, 'pinyin');
  return { sim, kind };
}

const combine = (a, b) => ({ raw: `${a.raw} ${b.raw}`, full: a.full + b.full, bare: a.bare + b.bare, pin: '', han: a.han || b.han });
const gain = sim => 2 * sim - 1;

async function withPinyin(forms) {
  await Promise.all(forms.map(async form => {
    if (!form.han) return;
    try { form.pin = (await romanizeHan(form.raw)).toLowerCase().replace(/[^a-z0-9]/g, ''); } catch { form.pin = ''; }
  }));
  return forms;
}

/**
 * @param {string[]} canonicalLines  songs.lyrics_chinese split on '\n' (blank lines allowed)
 * @param {{time:number,text:string}[]} sourceLines timed lines, any order
 * @param {{duration?:number}} [options] recording length in seconds, if known
 */
export async function alignLyrics(canonicalLines, sourceLines, { duration } = {}) {
  const warnings = [];
  const sungIndex = [];
  canonicalLines.forEach((line, index) => { if (String(line).trim()) sungIndex.push(index); });
  const result = {
    cues: [], unmatched: sungIndex.slice(), uncertain: [], warnings,
    stats: { canonicalLines: sungIndex.length, sourceLines: 0, aligned: 0, uncertain: 0, unmatched: sungIndex.length, merges: 0, splits: 0, confidence: 0, coverage: 0 },
  };

  const timed = (Array.isArray(sourceLines) ? sourceLines : [])
    .filter(entry => entry && Number.isFinite(entry.time) && entry.time >= 0 && String(entry.text ?? '').trim());
  const sorted = timed.map((entry, order) => ({ ...entry, order })).sort((a, b) => a.time - b.time || a.order - b.order);
  if (sorted.some((entry, i) => timed[i] !== undefined && entry.order !== i)) warnings.push('source timestamps were out of order and have been sorted');
  const source = sorted.filter(entry => !CREDIT.test(entry.text.trim()));
  if (source.length < sorted.length) warnings.push(`${sorted.length - source.length} credit line(s) in the source were ignored`);
  result.stats.sourceLines = source.length;
  if (!sungIndex.length) { warnings.push('song has no lyric lines'); return result; }
  if (!source.length) { warnings.push('source has no timed lines'); return result; }

  const times = new Map();
  for (const entry of source) times.set(entry.time, (times.get(entry.time) || 0) + 1);

  const C = await withPinyin(sungIndex.map(index => lineForms(canonicalLines[index])));
  const S = await withPinyin(source.map(entry => lineForms(entry.text)));
  const n = C.length;
  const m = S.length;

  // dp[i][j]: best score aligning the first i canonical and first j source lines.
  const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const op = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1)); // 1 pair 2 skipC 3 skipS 4 merge(1C,2S) 5 split(2C,1S)
  const pairCache = new Map();
  const pairSim = (i, j) => {
    const key = i * (m + 1) + j;
    let hit = pairCache.get(key);
    if (!hit) { hit = formSimilarity(C[i], S[j]); pairCache.set(key, hit); }
    return hit;
  };
  for (let i = 1; i <= n; i++) { dp[i][0] = dp[i - 1][0] + GAP_CANONICAL; op[i][0] = 2; }
  for (let j = 1; j <= m; j++) { dp[0][j] = dp[0][j - 1] + GAP_SOURCE; op[0][j] = 3; }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      let best = dp[i - 1][j - 1] + gain(pairSim(i - 1, j - 1).sim);
      let choice = 1;
      const skipC = dp[i - 1][j] + GAP_CANONICAL;
      if (skipC > best) { best = skipC; choice = 2; }
      const skipS = dp[i][j - 1] + GAP_SOURCE;
      if (skipS > best) { best = skipS; choice = 3; }
      if (j >= 2) {
        const sim = charSimilarity(C[i - 1].full, S[j - 2].full + S[j - 1].full);
        if (sim >= COMBINE_MIN_SIM) {
          const score = dp[i - 1][j - 2] + gain(sim) - COMBINE_PENALTY;
          if (score > best) { best = score; choice = 4; }
        }
      }
      if (i >= 2) {
        const sim = charSimilarity(C[i - 2].full + C[i - 1].full, S[j - 1].full);
        if (sim >= COMBINE_MIN_SIM) {
          const score = dp[i - 2][j - 1] + gain(sim) - COMBINE_PENALTY;
          if (score > best) { best = score; choice = 5; }
        }
      }
      dp[i][j] = best;
      op[i][j] = choice;
    }
  }

  // Trace back into forward-ordered steps.
  const steps = [];
  for (let i = n, j = m; i > 0 || j > 0;) {
    const choice = op[i][j];
    if (choice === 1) { steps.push({ type: 'pair', c: i - 1, s: j - 1 }); i--; j--; }
    else if (choice === 2) { steps.push({ type: 'skipC', c: i - 1 }); i--; }
    else if (choice === 3) { steps.push({ type: 'skipS', s: j - 1 }); j--; }
    else if (choice === 4) { steps.push({ type: 'merge', c: i - 1, s: j - 2 }); i--; j -= 2; }
    else { steps.push({ type: 'split', c: i - 2, s: j - 1 }); i -= 2; j--; }
  }
  steps.reverse();

  const sungCounts = new Map();
  for (const form of C) if (form.full) sungCounts.set(form.full, (sungCounts.get(form.full) || 0) + 1);
  // Is a nearby skipped line (either side) a copy of this line? Then which copy was dropped is a guess.
  const repeatAmbiguous = (k, form) => {
    if (!form.full || sungCounts.get(form.full) < 2) return false;
    for (let d = -2; d <= 2; d++) {
      const near = steps[k + d];
      if (!near || d === 0) continue;
      const skipped = near.type === 'skipC' ? C[near.c] : near.type === 'skipS' ? S[near.s] : null;
      if (skipped && formSimilarity(form, skipped).sim >= 0.8) return true;
    }
    return false;
  };

  const stamped = new Map(); // canonical sung position -> cue
  const put = (c, time, confidence, match, extra = {}) => {
    stamped.set(c, { line: sungIndex[c], time: Math.round(time * 1000) / 1000, confidence: Math.round(Math.min(1, confidence) * 1000) / 1000, match, ...extra });
  };
  steps.forEach((step, k) => {
    if (step.type === 'pair') {
      const { sim, kind } = pairSim(step.c, step.s);
      if (sim < STAMP_MIN_SIM) return;
      let confidence = sim === 1 && C[step.c].raw !== S[step.s].raw ? 0.99 : sim;
      if (repeatAmbiguous(k, C[step.c])) confidence *= 0.75;
      put(step.c, source[step.s].time, confidence, kind, repeatAmbiguous(k, C[step.c]) ? { repeat: true } : {});
    } else if (step.type === 'merge') {
      result.stats.merges++;
      put(step.c, source[step.s].time, charSimilarity(C[step.c].full, S[step.s].full + S[step.s + 1].full) * 0.92, 'merge');
    } else if (step.type === 'split') {
      result.stats.splits++;
      const next = source[step.s + 1];
      const start = source[step.s].time;
      const first = C[step.c];
      const second = C[step.c + 1];
      const sim = charSimilarity(first.full + second.full, S[step.s].full);
      put(step.c, start, sim * 0.9, 'split');
      if (next && next.time > start) {
        const share = first.full.length / Math.max(1, first.full.length + second.full.length);
        put(step.c + 1, start + (next.time - start) * share, Math.min(0.6, sim * 0.6), 'split', { estimated: true });
      }
    }
  });

  // Whole-source checks: cues past the recording, simultaneous cues, cues crowded together.
  let cues = [...stamped.values()].sort((a, b) => a.time - b.time || a.line - b.line);
  if (Number.isFinite(duration) && duration > 0) {
    const kept = cues.filter(cue => cue.time <= duration + 2);
    if (kept.length < cues.length) warnings.push(`${cues.length - kept.length} cue(s) fall after the end of the recording and were dropped`);
    cues = kept;
  }
  const sharedTime = cues.filter(cue => (times.get(cue.time) || 0) > 1).length;
  if (sharedTime) warnings.push(`${sharedTime} cue(s) share a timestamp with another source line`);
  cues.forEach((cue, i) => {
    if ((times.get(cue.time) || 0) > 1) cue.confidence = Math.round(cue.confidence * 0.5 * 1000) / 1000;
    const near = cues[i + 1] && cues[i + 1].time - cue.time < 0.3;
    if (near) cue.confidence = Math.round(cue.confidence * 0.7 * 1000) / 1000;
  });

  const done = new Set(cues.map(cue => cue.line));
  result.cues = cues;
  result.unmatched = sungIndex.filter(index => !done.has(index));
  result.uncertain = cues.filter(cue => cue.confidence < USABLE).map(cue => cue.line);
  const total = cues.reduce((sum, cue) => sum + cue.confidence, 0);
  Object.assign(result.stats, {
    aligned: cues.length - result.uncertain.length,
    uncertain: result.uncertain.length,
    unmatched: result.unmatched.length,
    confidence: Math.round((total / sungIndex.length) * 1000) / 1000,
    coverage: Math.round((cues.length / sungIndex.length) * 1000) / 1000,
  });
  return result;
}

/** high: usable almost as-is; reviewable: a person can finish it; unusable: wrong source or too sparse. */
export function classifyAlignment({ stats }) {
  if (stats.confidence >= 0.9 && stats.coverage >= 0.9) return 'high';
  if (stats.confidence >= 0.55 && stats.coverage >= 0.6) return 'reviewable';
  return 'unusable';
}
