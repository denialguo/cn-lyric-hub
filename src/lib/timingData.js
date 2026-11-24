import { readJson, readString, writeJson, writeString } from './storage';
import { parseCues, cuesToJson } from './timing';

/**
 * Where cue lists come from. Only the development demo is bundled; real songs have timings
 * only if someone stamped them in this browser (localStorage) — nothing is written to the
 * database, and no song gets invented timings.
 */
export const DEMO_SLUG = 'demo';

// Public-domain poem (Li Bai, 静夜思) with hand-set cues for a 20s simulated clock.
export const DEMO_SONG = {
  id: 'demo', slug: DEMO_SLUG, title_zh: '静夜思', title_en: 'Quiet Night Thought', artist_en: 'Li Bai', artist_zh: '李白',
  lyrics_chinese: '床前明月光\n疑是地上霜\n举头望明月\n低头思故乡',
  lyrics_pinyin: 'chuáng qián míng yuè guāng\nyí shì dì shàng shuāng\njǔ tóu wàng míng yuè\ndī tóu sī gù xiāng',
  lyrics_english: 'Moonlight falls before my bed\nI wonder if it is frost on the ground\nI lift my head and gaze at the bright moon\nI bow my head and think of home',
  youtube_url: '',
};
export const DEMO_DURATION = 20;
const DEMO_CUES = [{ time: 1, line: 0 }, { time: 6, line: 1 }, { time: 11, line: 2 }, { time: 16, line: 3 }];

const key = slug => `karaoke_timing_${slug}`;

export function loadCues(slug, lineCount) {
  if (slug === DEMO_SLUG) return DEMO_CUES;
  return parseCues(readString(key(slug), '[]'), lineCount);
}
export const saveCues = (slug, cues) => { if (slug !== DEMO_SLUG) writeString(key(slug), cuesToJson(cues)); };

// Review state for a generated draft: per-line confidence, the global offset and where it came
// from. Cues themselves stay in the key above so the plain "Copy JSON" flow is unchanged.
const metaKey = slug => `karaoke_timing_meta_${slug}`;

export function loadReviewState(slug) {
  const stored = readJson(metaKey(slug), {});
  return {
    meta: stored.meta && typeof stored.meta === 'object' ? stored.meta : {},
    offsetMs: Number.isFinite(stored.offsetMs) ? stored.offsetMs : 0,
    source: typeof stored.source === 'string' ? stored.source : 'manual',
    sourceRef: typeof stored.sourceRef === 'string' ? stored.sourceRef : null,
    confidence: Number.isFinite(stored.confidence) ? stored.confidence : null,
  };
}
export const saveReviewState = (slug, state) => { if (slug !== DEMO_SLUG) writeJson(metaKey(slug), state); };
export const hasLocalCues = (slug, lineCount) => slug !== DEMO_SLUG && loadCues(slug, lineCount).length > 0;
