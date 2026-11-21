/**
 * Client-side "exclude this phrase" for the Most Used Phrases chart. `excluded` is ordered by
 * when each phrase was removed, so Undo is just a pop. Nothing here touches the statistics.
 */
export const TOP_COUNT = 10;
export const CHIP_COUNT = 20;

/** Phrases still shown, in rank order. `compounds` is [[phrase, count], ...] sorted by count. */
export const remainingPhrases = (compounds, excluded) => {
  const hidden = new Set(excluded);
  return compounds.filter(([phrase]) => !hidden.has(phrase));
};

export const excludePhrase = (excluded, phrase) => excluded.includes(phrase) ? excluded : [...excluded, phrase];
export const undoExclusion = excluded => excluded.slice(0, -1);

/** Stored value could be anything; keep strings only and drop duplicates. */
export const sanitizeExcluded = value => Array.isArray(value)
  ? [...new Set(value.filter(item => typeof item === 'string' && item))] : [];
