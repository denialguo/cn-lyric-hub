import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { sify, tify } from 'chinese-conv';
import { readingLevel, levelLabel, harderCharacterReadings, browseLevel } from '../lib/readingLevel';
import { generateCharacterPinyin } from '../utils/lyrics';

const SHOWN = 12;

/** "Song Details" row: HSK reading level, plus the characters above it with this song's readings. */
export default function ReadingLevel({ song, scriptMode }) {
  const result = useMemo(() => readingLevel(song.lyrics_chinese), [song.lyrics_chinese]);
  const readings = useMemo(() => result ? harderCharacterReadings(song.lyrics_chinese, song.lyrics_pinyin, result.harder.slice(0, SHOWN)) : [], [result, song.lyrics_chinese, song.lyrics_pinyin]);
  const [fallback, setFallback] = useState({});
  useEffect(() => {
    let cancelled = false;
    const missing = readings.filter(item => !item.pinyin).map(item => item.char);
    if (!missing.length) return;
    generateCharacterPinyin(missing.join('')).then(list => {
      if (!cancelled) setFallback(Object.fromEntries(missing.map((char, i) => [char, list[i]])));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [readings]);
  if (!result) return null;
  const show = char => scriptMode === 'traditional' ? tify(char) : sify(char);
  const percent = Math.floor(result.coverage * 100);
  const band = result.level === 1 ? 'HSK 1' : result.level <= 7 ? `HSK 1–${result.level <= 6 ? result.level : '9'}` : null;
  return (
    <details className="group text-slate-400">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span>Reading level</span>
        <span className="text-slate-300 underline decoration-slate-600 decoration-dotted underline-offset-4 group-open:decoration-primary">{levelLabel(result.level)}</span>
      </summary>
      <div className="mt-1 space-y-3 text-xs leading-relaxed">
        <p>{band ? `${percent}% of this song’s characters are ${band}.` : 'More than 5% of this song’s characters are outside the HSK lists.'} Based on characters, not words or listening difficulty.</p>
        {readings.length > 0 && <div>
          <p className="mb-2 text-slate-300">{result.level >= 8 ? 'Characters outside HSK' : `Characters above ${levelLabel(result.level)}`}</p>
          <ul className="flex flex-wrap gap-2" lang="zh">
            {readings.map(item => <li key={item.char} className="rounded border border-slate-700 px-2 py-1 text-center">
              <span className="block text-base text-white">{show(item.original)}</span>
              <span className="block text-[11px] text-slate-400" lang="zh-Latn-pinyin">{item.pinyin || fallback[item.char] || ''}</span>
            </li>)}
          </ul>
          {result.harder.length > SHOWN && <p className="mt-2">and {result.harder.length - SHOWN} more</p>}
        </div>}
        {result.level <= 6 && <Link to={`/?level=${browseLevel(result.level)}&tab=all`} className="inline-flex min-h-11 items-center text-primary hover:underline">More songs up to {levelLabel(browseLevel(result.level))}</Link>}
      </div>
    </details>
  );
}
