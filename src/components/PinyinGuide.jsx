import React, { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { sify, tify } from 'chinese-conv';
import { safeIsolatedReading } from '../lib/tones';
import { pinyinGuide } from '../lib/pinyinGuide';
import { useSpeechVoice, speak } from '../lib/speech';
import { trackFeature } from '../lib/analytics';

/** "How to read the pinyin": only the spellings this song uses that people tend to misread. */
export default function PinyinGuide({ chinese, pinyin, scriptMode }) {
  const [tips, setTips] = useState([]);
  useEffect(() => {
    let cancelled = false;
    Promise.all([pinyinGuide(chinese, pinyin), import('pinyin-pro')]).then(([next, { polyphonic }]) => {
      const readings = char => polyphonic(sify(char), { type: 'array', toneType: 'symbol' })[0] || [];
      if (!cancelled) setTips(next.map(tip => ({ ...tip, examples: tip.examples.map(example => ({
        ...example, canSpeak: safeIsolatedReading(example.char, example.syllable, readings),
      })) })));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [chinese, pinyin]);
  const voice = useSpeechVoice('mandarin');
  if (!tips.length) return null;
  const show = char => scriptMode === 'traditional' ? tify(char) : sify(char);
  return (
    <details onToggle={event => event.currentTarget.open && trackFeature('pinyin_guide')} className="group max-w-prose text-sm text-slate-300">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-slate-400 hover:text-primary">How to read the pinyin in this song</summary>
      <ul className="mt-1 space-y-3">
        {tips.map(tip => (
          <li key={tip.id}>
            <p>{tip.tip}</p>
            <div role="group" className="mt-1 flex flex-wrap gap-2" aria-label="Examples from this song">
              {tip.examples.map(({ char, syllable, canSpeak }) => voice && canSpeak
                ? <button key={syllable} type="button" onClick={() => speak(char, voice, { rate: 0.75 })} aria-label={`Hear ${show(char)}, ${syllable}`}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-700 px-3 hover:text-primary">
                  <span lang="zh">{show(char)}</span> <span lang="zh-Latn-pinyin">{syllable}</span> <Volume2 size={14} aria-hidden="true" />
                </button>
                : <span key={syllable} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-800 px-3"><span lang="zh">{show(char)}</span> <span lang="zh-Latn-pinyin">{syllable}</span></span>)}
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">English comparisons are approximate. Marks over vowels show the tone.</p>
    </details>
  );
}
