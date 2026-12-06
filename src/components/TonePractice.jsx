import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, Volume2 } from 'lucide-react';
import { tify, sify } from 'chinese-conv';
import Dialog from './Dialog';
import { useSpeechVoices, speak } from '../lib/speech';
import { toneItems, pickRound, withTone } from '../lib/tones';
import { trackFeature } from '../lib/analytics';

const ROUND = 10;
const TONE_NAMES = ['first', 'second', 'third', 'fourth'];

/**
 * Hear a character from this song, pick its tone. Identification training with several talkers improved
 * learners' tone perception (Wang et al. 1999); here the talkers are the device's Mandarin voices.
 */
export default function TonePractice({ chinese, pinyin, scriptMode }) {
  // Mainland voices only: the answer key uses Putonghua readings, and Taiwan voices say 微 wéi, 夕 xì.
  const voices = useSpeechVoices('mandarin').filter(voice => /^(zh-cn|cmn)/i.test(voice.lang.replace('_', '-')));
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ status: 'idle' });
  const [round, setRound] = useState([]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState([]);
  const nextRef = useRef(null);
  // After answering, the tone buttons are disabled; move focus to Next so Enter continues.
  useEffect(() => { if (answers.length) nextRef.current?.focus(); }, [answers.length]);
  // Next unmounts once used; keep focus in the dialog so 1–4 and R keep working.
  const playRef = useRef(null);
  const resultRef = useRef(null);
  useEffect(() => { if (index) (playRef.current || resultRef.current)?.focus(); }, [index]);
  useEffect(() => { if (round.length) playRef.current?.focus(); }, [round]);
  if (!voices.length) return null;

  const item = round[index];
  const answered = answers.length > index;
  const finished = round.length > 0 && index >= round.length;
  const play = (target = item, at = index) => target && speak(target.char, voices[at % voices.length], { rate: 0.8 });

  const start = async () => {
    trackFeature('tone_practice');
    setState({ status: 'loading' });
    try {
      const { polyphonic } = await import('pinyin-pro');
      const items = toneItems(chinese, pinyin, char => polyphonic(char, { type: 'array', toneType: 'symbol' })[0] || []);
      const next = pickRound(items, ROUND);
      setRound(next); setIndex(0); setAnswers([]);
      setState({ status: next.length >= 4 ? 'ready' : 'too-few' });
      // No autoplay here: after the async load, iOS no longer treats this as the tap that may start speech.
    } catch {
      setState({ status: 'error' });
    }
  };
  const answer = tone => {
    if (answered || !item) return;
    setAnswers(list => [...list, tone]);
  };
  const next = () => {
    const at = index + 1;
    setIndex(at);
    if (at === round.length) trackFeature('tone_practice_done', { correct: answers.filter((tone, i) => round[i] && tone === round[i].tone).length, of: round.length });
    if (at < round.length) play(round[at], at);
  };
  const show = char => scriptMode === 'traditional' ? tify(char) : sify(char);
  const correct = answers.filter((tone, i) => round[i] && tone === round[i].tone).length;

  return (
    <>
      <button type="button" onClick={() => { setOpen(true); start(); }} className="inline-flex min-h-11 items-center gap-1.5 text-xs text-slate-400 hover:text-primary"><AudioLines size={14} aria-hidden="true" /> Tone practice</button>
      <Dialog open={open} onClose={() => { setOpen(false); window.speechSynthesis?.cancel(); }} title="Tone practice">
        <div onKeyDown={event => {
          if (state.status !== 'ready' || finished) return;
          if (/^[1-4]$/.test(event.key)) { event.preventDefault(); answer(Number(event.key)); }
          else if (event.key.toLowerCase() === 'r') { event.preventDefault(); play(); }
        }}>
          {state.status === 'loading' && <p role="status" className="text-sm text-slate-400">Choosing sounds from this song…</p>}
          {state.status === 'error' && <div role="alert" className="text-sm text-slate-300"><p>Couldn’t prepare the practice.</p><button type="button" onClick={start} className="min-h-11 text-primary">Try again</button></div>}
          {state.status === 'too-few' && <p className="text-sm text-slate-300">This song doesn’t have enough single-reading characters to practise. Try another song.</p>}
          {state.status === 'ready' && !finished && item && <div className="space-y-4">
            <p className="text-sm text-slate-400">Sound {index + 1} of {round.length} · press 1–4 to answer, R to replay</p>
            <button ref={playRef} type="button" onClick={() => play()} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-600 px-4 text-sm text-white hover:text-primary"><Volume2 size={16} aria-hidden="true" /> Play sound</button>
            <fieldset>
              <legend className="mb-2 text-sm text-slate-300">Which tone did you hear?</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[1, 2, 3, 4].map(tone => {
                  const look = !answered ? '' : tone === item.tone ? 'border-emerald-400 text-emerald-300' : tone === answers[index] ? 'border-rose-400 text-rose-300' : 'opacity-60';
                  return <button key={tone} type="button" disabled={answered} onClick={() => answer(tone)} aria-label={`${TONE_NAMES[tone - 1]} tone, ${withTone(item.base, tone)}`}
                    className={`min-h-14 rounded-lg border border-slate-700 bg-slate-950 px-3 text-left disabled:cursor-default ${look}`}>
                    <span className="block text-xs text-slate-400">{tone}</span>
                    <span lang="zh-Latn-pinyin" className="text-lg">{withTone(item.base, tone)}</span>
                  </button>;
                })}
              </div>
            </fieldset>
            <div aria-live="polite" className="min-h-6 text-sm">
              {answered && <p>{answers[index] === item.tone ? 'Correct' : 'Not quite'}: <span lang="zh" className="text-lg text-white">{show(item.char)}</span> <span lang="zh-Latn-pinyin">{item.syllable}</span>, {TONE_NAMES[item.tone - 1]} tone.</p>}
            </div>
            {answered && <button ref={nextRef} type="button" onClick={next} className="min-h-11 rounded-lg bg-slate-800 px-4 text-sm text-white hover:text-primary">{index + 1 < round.length ? 'Next sound' : 'See results'}</button>}
          </div>}
          {finished && <div className="space-y-4">
            <p ref={resultRef} tabIndex={-1} className="text-lg text-white outline-none">{correct} of {round.length} correct</p>
            {correct < round.length && <ul className="space-y-1 text-sm text-slate-300" aria-label="Sounds to review">
              {round.map((entry, i) => answers[i] !== entry.tone && <li key={entry.char}><span lang="zh" className="text-white">{show(entry.char)}</span> <span lang="zh-Latn-pinyin">{entry.syllable}</span> — {TONE_NAMES[entry.tone - 1]} tone, you chose {TONE_NAMES[answers[i] - 1]}</li>)}
            </ul>}
            <button type="button" onClick={start} className="min-h-11 rounded-lg border border-slate-600 px-4 text-sm text-white hover:text-primary">Practise another round</button>
          </div>}
          <p className="mt-5 text-xs text-slate-500">Uses your device’s synthetic Mandarin voice{voices.length > 1 ? `s (${voices.length}, rotated)` : ''}. Characters with more than one reading are left out.</p>
        </div>
      </Dialog>
    </>
  );
}
