import { lineHash, parseLineHash, resolveLine, buildLineHash } from './lineLinks.js';

// An entry describes one performance. The opening fingerprint guards against a
// different lyric version replacing the song in place. Section hashes include
// occurrence counts so a repeated chorus can't drift onto another repeat.
const monsoonCredits = {
  'Universal Music Canada': 'https://www.universalmusic.ca/2026/10/31/as-the-hong-kong-tour-dates-come-to-an-end-the-weeknd-gifts-fans-the-song-hong-kong-feat-%E7%8E%8B%E8%8F%B2%E5%AD%A3%E5%80%99%E9%A2%A8-a-love-letter-to-the-region/',
  'Monsoon pronunciation guide': 'https://jihoufeng.org/en/lyrics/',
  'CantoDict · 彷彿': 'https://cantonese.sheik.co.uk/dictionary/words/10072/',
};
const tenYears = 'https://chinaalbums.com/shi-nian-eason-chan/';
const fuji = 'https://chinaalbums.com/fu-shi-shan-xia-eason-chan/';

// Only these individual readings have been checked against the references.
// Keep variant glyphs in the stored text, including 埸 in the repeated refrain.
const monsoonReadings = {
  '季候風': 'gwai3 hau6 fung1',
  '季候风': 'gwai3 hau6 fung1',
  '這次季候風': 'ze2 ci3 gwai3 hau6 fung1',
  '这次季候风': 'ze2 ci3 gwai3 hau6 fung1',
  '彷佛': 'fong2 fat1',
  '彷彿': 'fong2 fat1',
  '抵挡计划': 'dai2 dong2 gai3 waak6',
  '抵擋計劃': 'dai2 dong2 gai3 waak6',
  '然後是場空': 'jin4 hau6 si6 coeng4 hung1',
  '然后是场空': 'jin4 hau6 si6 coeng4 hung1',
  '然后是埸空': 'jin4 hau6 si6 coeng4 hung1',
};

export const recordings = {
  'the-weeknd-hong-kong': {
    id: 1866, opening: '12ee74', year: 2026, title: 'Hong Kong',
    languages: ['en', 'yue'], version: 'Single',
    note: 'The Weeknd sings in English. The Cantonese chorus samples Faye Wong’s 1993 recording of 季候風 (Monsoon).',
    sections: { 'Cantonese chorus': '#line-12-a83c8b-1-2', 'Final chorus': '#line-25-a83c8b-2-2' },
    checked: monsoonReadings, sources: monsoonCredits,
  },
  'faye-wong-monsoon': {
    id: 1069, opening: '779b40', year: 1993, title: '季候風 · Monsoon',
    languages: ['yue'], version: 'Cantonese adaptation · 執迷不悔',
    note: 'Faye Wong sings new words to the melody of 張瓊瑤’s Mandarin song 有一天我會. The Weeknd sampled Wong’s first chorus. Listen for the change from “that time” to “this time” in her next chorus.',
    aliases: ['gwai hau fung', 'gwai3 hau6 fung1', 'seasonal wind'],
    sections: { 'Sampled chorus': '#line-10-806baf', 'Next chorus': '#line-28-fd66f2-1-3' },
    checked: monsoonReadings,
    sources: { ...monsoonCredits, 'U Lifestyle · Mandarin original': 'https://hk.ulifestyle.com.hk/topic/detail/20115935' },
  },
  'faye-wong-meng-zhong-ren': {
    id: 1128, opening: '6258ab', year: 1994, title: '夢中人',
    languages: ['yue'], version: 'Cantonese cover',
    note: 'Faye Wong sings a Cantonese adaptation of Dreams by The Cranberries in Chungking Express.',
    aliases: ['mung zung jan', 'dream lover'],
    sections: { 'Refrain': '#line-7-d2ac09-1-2', 'Title returns': '#line-14-6258ab-2-3' },
    sources: { 'Apple Music': 'https://music.apple.com/us/song/1488066990', 'Norient': 'https://norient.com/index.php/academic/the-future-in-chungking-express' },
  },
  'beyond-hai-kuo-tian-kong': {
    id: 428, opening: 'e699d1', year: 1993, title: '海闊天空',
    languages: ['yue'], version: 'Cantonese recording',
    note: 'The title sounds like hoi2 fut3 tin1 hung1 in Cantonese. The chorus begins with a request for forgiveness.',
    aliases: ['hoi fut tin hung', 'hoi2 fut3 tin1 hung1'],
    sections: { 'Chorus': '#line-15-111924-1-4', 'Bridge': '#line-35-c87c17' },
    sources: { 'Apple Music': 'https://music.apple.com/us/song/540088144', 'Cantonese readings': 'https://www.feitsui.com/zh-hant/lyrics/8' },
  },
  'beyond-guang-hui-sui-yue': {
    id: 306, opening: 'a96d81', year: 1991, title: '光輝歲月',
    languages: ['cmn'], version: 'Mandarin adaptation',
    note: 'The opening question about a long journey identifies the Mandarin lyrics. The Cantonese recording has a different opening.',
    sections: { 'Chorus': '#line-9-47676a-1-5', 'Repeated refrain': '#line-30-47676a-3-5' },
    sources: { 'Cinepoly · Mandarin audio': 'https://www.youtube.com/watch?v=6vzBHdW6Ds8', 'Mandarin lyrics': 'https://www.mulanci.org/lyric/tl210878/' },
  },
  'beyond-qing-ren': {
    id: 374, opening: '46c4ab', year: 1998, title: '情人',
    languages: ['cmn'], version: 'Mandarin adaptation',
    note: 'These words match the 1998 Mandarin recording on 這裡那裡. Beyond’s 1993 Cantonese version uses different lyrics.',
    sections: { 'Chorus': '#line-7-7e5ae1-1-3', 'Bridge': '#line-21-d14575' },
    sources: { 'Official Mandarin video': 'https://www.youtube.com/watch?v=kCSqwtZKNIk', 'Version history': 'https://www.maigoo.com/citiao/104961.html' },
  },
  'eason-chan-ming-nian-jin-ri': {
    id: 1672, opening: 'fa83bf', year: 2002, title: '明年今日',
    languages: ['yue'], version: 'Cantonese original',
    note: 'The chorus imagines this day a year from now. In 十年, the same melody carries a ten-year story in Mandarin.',
    sections: { 'Chorus': '#line-12-1c3ee5-1-2', 'Next chorus': '#line-23-1c3ee5-2-2' },
    sources: { 'ChinaAlbums · both versions': tenYears },
  },
  'eason-chan-shi-nian': {
    id: 1533, opening: '42b86c', year: 2003, title: '十年',
    languages: ['cmn'], version: 'Mandarin adaptation',
    note: 'Eason Chan first sang this melody in Cantonese as 明年今日. The Mandarin chorus moves from ten years before to ten years after.',
    sections: { 'Ten years before': '#line-10-d60f3c-1-2', 'Ten years after': '#line-14-190633-1-2' },
    sources: { 'Apple Music': 'https://music.apple.com/us/song/651456011', 'ChinaAlbums · both versions': tenYears },
  },
  'eason-chan-fu-shi-shan-xia': {
    id: 1594, opening: 'e58dcd', year: 2006, title: '富士山下',
    languages: ['yue'], version: 'Cantonese original',
    note: 'Listen for Mount Fuji in the chorus. The later Mandarin song 愛情轉移 sets different words to this melody.',
    sections: { 'Chorus': '#line-13-eafb26-1-3', 'Next chorus': '#line-41-eafb26-2-3' },
    sources: { 'ChinaAlbums · both versions': fuji },
  },
  'eason-chan-ai-qing-zhuan-yi': {
    id: 1716, opening: 'e3fa26', year: 2007, title: '愛情轉移',
    languages: ['cmn'], version: 'Mandarin adaptation',
    note: 'Compare the question about holding on in 富士山下 with the image of passing warmth from one person to another here.',
    sections: { 'Chorus': '#line-13-e03a8d-1-3', 'Next chorus': '#line-38-e03a8d-2-3' },
    sources: { 'Apple Music': 'https://music.apple.com/us/song/1443352465', 'ChinaAlbums · both versions': fuji },
  },
  'kang-xi-luo-lei-falling-tears': {
    id: 1865, opening: 'e2e65c', year: 2023, title: '落淚',
    languages: ['cmn'], version: 'Single', inferred: true,
    note: 'The opening question repeats three times. Follow the change in rhythm in the verse, then return to the hook.',
    sections: { 'First verse': '#line-17-54c121', 'Final hook': '#line-40-e2e65c-5-6' },
    sources: { 'Apple Music': 'https://music.apple.com/us/song/1708565424' },
  },
  'jay-chou-listen-to-mothers-words': {
    id: 735, opening: '13a3e8', year: 2006, title: '聽媽媽的話',
    languages: ['cmn'], version: 'Still Fantasy',
    note: 'Listen for the change from the fast opening questions to the slower title phrase in the chorus.',
    sections: { 'Chorus': '#line-11-517293-1-4', 'Next chorus': '#line-27-517293-2-4' },
    sources: { 'Apple Music': 'https://music.apple.com/us/song/1721454264', 'Music video': 'https://www.youtube.com/watch?v=_B8RaLCNUZw' },
  },
};

// Both directions point at named passages, independent of display order.
const relationships = [
  { type: 'sample', from: 'the-weeknd-hong-kong', fromSection: 'Cantonese chorus', to: 'faye-wong-monsoon', toSection: 'Sampled chorus' },
  { type: 'adaptation', from: 'eason-chan-shi-nian', fromSection: 'Ten years before', to: 'eason-chan-ming-nian-jin-ri', toSection: 'Chorus' },
  { type: 'adaptation', from: 'eason-chan-ai-qing-zhuan-yi', fromSection: 'Chorus', to: 'eason-chan-fu-shi-shan-xia', toSection: 'Chorus' },
];

const languageNames = { cmn: 'Mandarin', yue: 'Cantonese', en: 'English' };

export function recordingFor(song) {
  const entry = recordings[song?.slug];
  if (!entry || entry.id !== Number(song.id)) return null;
  const lines = (song.lyrics_chinese || '').split('\n');
  if (lineHash(lines.find(line => line.trim())) !== entry.opening) return null;

  const sections = [];
  for (const [label, hash] of Object.entries(entry.sections)) {
    const found = resolveLine(lines, parseLineHash(hash));
    if (found?.exact) sections.push({ label, index: found.index, hash: buildLineHash(lines, found.index) });
  }
  const links = [];
  for (const edge of relationships) {
    const forward = edge.from === song.slug;
    if (!forward && edge.to !== song.slug) continue;
    const slug = forward ? edge.to : edge.from;
    const target = recordings[slug];
    const section = forward ? edge.fromSection : edge.toSection;
    const hash = target.sections[forward ? edge.toSection : edge.fromSection];
    const relation = edge.type === 'sample'
      ? (forward ? 'Sample from' : 'Sampled in')
      : target.version;
    links.push({ relation, section, title: target.title, href: '/song/' + slug + hash });
  }
  // Show only checks that apply to the words in this recording.
  const checks = Object.entries(entry.checked ?? {}).filter(([phrase]) => song.lyrics_chinese.includes(phrase));
  return {
    ...entry, sections, links, checks,
    readingNote: checks.length
      ? 'Only the listed Jyutping readings were checked against the sources. Other readings are automatic.'
      : 'Pronunciation is generated automatically.',
    language: entry.languages.map(code => languageNames[code]).join(' + '),
    mode: entry.languages.includes('yue') ? 'jyutping' : 'pinyin',
  };
}
