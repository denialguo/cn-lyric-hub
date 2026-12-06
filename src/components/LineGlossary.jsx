import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { glossLine } from '../lib/dictionary';
import { alignSyllables } from '../utils/lyrics';

const SHOWN_SENSES = 3;

/** "Words" tab of the line panel: each dictionary word in the line with its reading and meanings. */
export default function LineGlossary({ text, pinyin }) {
  const [state, setState] = useState({ status: 'loading', words: [] });
  const [attempt, setAttempt] = useState(0);
  const listRef = useRef(null);
  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading', words: [] });
    glossLine(text, alignSyllables(text || '', pinyin || ''))
      .then(words => { if (!cancelled) setState({ status: 'ready', words }); })
      .catch(() => { if (!cancelled) setState({ status: 'error', words: [] }); });
    return () => { cancelled = true; };
  }, [text, pinyin, attempt]);
  // The retry button vanishes on success; keep focus inside the panel so Escape and Tab still work.
  useEffect(() => { if (attempt && state.status === 'ready') listRef.current?.focus(); }, [attempt, state.status]);

  if (state.status === 'loading') return <div role="status" className="flex justify-center py-10"><Loader2 className="animate-spin text-slate-500" aria-hidden="true" /><span className="sr-only">Looking up words…</span></div>;
  if (state.status === 'error') return <div role="alert" className="text-sm text-slate-300"><p>Couldn’t load the dictionary.</p><button type="button" onClick={() => setAttempt(n => n + 1)} className="min-h-11 text-primary">Try again</button></div>;
  if (!state.words.length) return <p className="text-sm text-slate-400">No Chinese words on this line.</p>;
  return (
    <div className="space-y-4">
      <ol ref={listRef} tabIndex={-1} className="space-y-3 outline-none" aria-label="Words in this line">
        {state.words.map((item, index) => {
          const [main, ...others] = item.entries;
          return (
            <li key={`${index}:${item.word}`} className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span lang="zh" className="text-xl text-white">{item.original}</span>
                <span lang="zh-Latn-pinyin" className="text-sm text-primary">{main?.pinyin || item.songReading || ''}</span>
              </div>
              {main ? <p className="mt-1 text-sm text-slate-300">{main.senses.slice(0, SHOWN_SENSES).join('; ')}</p>
                : <p className="mt-1 text-sm text-slate-400">Not in the dictionary.</p>}
              {others.length > 0 && <details className="mt-1 text-sm">
                <summary className="min-h-11 cursor-pointer py-2 text-slate-400 hover:text-slate-200">{others.length === 1 ? 'Another reading' : `${others.length} other readings`}</summary>
                <ul className="space-y-1">
                  {others.map(entry => <li key={entry.pinyin + entry.trad} className="text-slate-400"><span lang="zh-Latn-pinyin" className="text-slate-300">{entry.pinyin}</span> {entry.senses.slice(0, SHOWN_SENSES).join('; ')}</li>)}
                </ul>
              </details>}
            </li>
          );
        })}
      </ol>
      <p className="text-xs text-slate-500">Words are split automatically and may not match the lyricist’s phrasing. Definitions: <a href="/licenses/cc-cedict.txt" className="underline hover:text-slate-300">CC-CEDICT</a> (CC BY-SA 4.0).</p>
    </div>
  );
}
