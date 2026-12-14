import { track } from '@vercel/analytics';

/**
 * Feature-adoption events through the cookieless Vercel Analytics already on the page. No ids, no
 * lyric text, no search queries: only an allowlisted event name and short enum-like values, at most
 * once per name+values per page load, so the numbers read as "how many visits used it".
 * ponytail: Vercel's Hobby plan doesn't report custom events; they show up once the plan allows,
 * or swap `track` for a Supabase counter if that's cheaper.
 */
export const FEATURE_EVENTS = new Set(['study_tools', 'learner_mode', 'pronunciation', 'pinyin_level', 'pinyin_guide', 'hear_line', 'tone_practice',
  'tone_practice_done', 'words_tab', 'reveal_hints', 'search_meaning', 'video_play', 'save_song', 'phrase_lookup', 'print']);
const SAFE = value => typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && /^[a-z0-9-]{1,20}$/.test(value));
const sent = new Set();

export function trackFeature(name, props = {}, send = track) {
  if (!FEATURE_EVENTS.has(name)) return false;
  const clean = Object.fromEntries(Object.entries(props).filter(([, value]) => SAFE(value)));
  const key = name + JSON.stringify(clean);
  if (sent.has(key)) return false;
  sent.add(key);
  try { send(name, clean); } catch { /* analytics must never break the page */ }
  return true;
}
