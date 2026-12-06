// Kept apart from readingLevel.js so the homepage filter doesn't bundle the HSK character table.
/** Homepage filter bands; HSK 1–2 hold too few songs to browse on their own. */
export const READING_LEVELS = [3, 4, 5, 6];
export const browseLevel = level => Math.max(READING_LEVELS[0], level);
export const levelLabel = level => level <= 6 ? `HSK ${level}` : level === 7 ? 'HSK 7–9' : 'Beyond HSK';
