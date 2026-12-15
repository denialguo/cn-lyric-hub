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
// Page views, feature events and speed measurements all carry a URL.
// Remove queries and fragments, including search text and sign-in callbacks.
export function publicPageEvent(event) {
  let url;
  try { url = new URL(event.url); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  if (/^\/(admin|profile|login|user|add|edit)(\/|$)/i.test(url.pathname)) return null;
  return { ...event, url: url.origin + url.pathname };
}

function featureProperties(name, props) {
  if (name === 'pronunciation' && ['pinyin', 'jyutping'].includes(props.mode)) return { mode: props.mode };
  if (name === 'pinyin_level' && Number.isInteger(props.level) && props.level >= 0 && props.level <= 6) return { level: props.level };
  if (name === 'hear_line' && typeof props.cantonese === 'boolean') return { cantonese: props.cantonese };
  return {};
}
const sent = new Set();

export function trackFeature(name, props = {}, send = track) {
  if (!FEATURE_EVENTS.has(name)) return false;
  const clean = featureProperties(name, props);
  const key = name + JSON.stringify(clean);
  if (sent.has(key)) return false;
  sent.add(key);
  try { send(name, clean); } catch { /* analytics must never break the page */ }
  return true;
}
