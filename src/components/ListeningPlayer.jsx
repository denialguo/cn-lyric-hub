import { useEffect, useId, useState } from 'react';
import { useYouTubeClock } from '../hooks/useYouTubeClock';
import { practiceRange } from '../lib/listeningPractice';
import { formatTime } from '../lib/timing';

const action = 'inline-flex min-h-11 items-center justify-center rounded-lg border border-slate-600 px-3 text-sm text-slate-200 hover:text-primary disabled:opacity-40';

/** User-marked audio practice, independent of lyric timing or contribution indices. */
export default function ListeningPlayer({ videoId, title, onRetry }) {
  const clock = useYouTubeClock(videoId, { autoplay: true });
  const [a, setA] = useState('0:00.0');
  const [b, setB] = useState('');
  const [repeating, setRepeating] = useState(false);
  const [playingOnce, setPlayingOnce] = useState(false);
  const id = useId();
  const { start, end, error } = practiceRange(a, b, clock.duration);
  const { ready, playing, ended, time, pause, seek, toggle } = clock;
  const usable = ready && !clock.error;
  useEffect(() => {
    const iframe = clock.containerRef.current?.querySelector('iframe');
    if (iframe) iframe.title = title;
  }, [clock.containerRef, ready, title]);
  useEffect(() => {
    if ((!repeating && !playingOnce) || !usable || error || (!playing && !ended) || time < end) return;
    if (repeating) {
      seek(start);
      if (ended) toggle();
    } else {
      if (playing) pause();
      setPlayingOnce(false);
    }
  }, [repeating, playingOnce, usable, error, playing, ended, time, start, end, pause, seek, toggle]);

  const stopPractice = () => { setRepeating(false); setPlayingOnce(false); };
  const change = (setter, value) => { stopPractice(); setter(value); };
  return <>
    <div className="aspect-video min-h-[202px] overflow-hidden rounded-xl border border-slate-800 bg-black">
      <div ref={clock.containerRef} className="h-full min-h-[200px] w-full [&>iframe]:h-full [&>iframe]:min-h-[200px] [&>iframe]:w-full" />
    </div>
    {clock.error ? <div role="alert" className="p-3 text-sm text-slate-300">
      <p>Couldn’t load this video.</p>
      <div className="mt-2 flex flex-wrap gap-2"><button type="button" className={action} onClick={onRetry}>Retry video</button><a className={action} href={`https://www.youtube.com/watch?v=${videoId}`} target="_blank" rel="noopener noreferrer">Watch on YouTube</a></div>
    </div> : <>
      {!ready && <p role="status" className="px-3 py-2 text-xs text-slate-400">Loading video…</p>}
      <details className="px-3 text-sm text-slate-300" onToggle={event => { if (!event.currentTarget.open) stopPractice(); }}>
        <summary className="min-h-11 cursor-pointer content-center text-slate-300 hover:text-primary">Repeat a section</summary>
        <form aria-label="Listening practice" onSubmit={event => { event.preventDefault(); if (!usable || error) return; setPlayingOnce(!repeating); seek(start); if (!playing) toggle(); }} className="space-y-3 pb-3">
          <p id={`${id}-help`} className="text-xs text-slate-400">Mark A and B while listening, or enter M:SS. Lyrics stay in place.</p>
          <fieldset disabled={!usable} aria-describedby={`${id}-help ${id}-range`}>
            <legend className="sr-only">Section boundaries</legend>
            <div className="grid grid-cols-2 gap-3">
              {[['A · Start', a, setA, 'Set A here'], ['B · End', b, setB, 'Set B here']].map(([label, value, setter, mark]) => <div key={mark} className="min-w-0 space-y-1">
                <label className="block text-xs text-slate-400">{label}<input name={mark === 'Set A here' ? 'start' : 'end'} type="text" value={value} onChange={event => change(setter, event.target.value)} maxLength={12} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-2 text-base tabular-nums text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary" /></label>
                <button type="button" className={`${action} w-full`} onClick={() => change(setter, formatTime(time))}>{mark}</button>
              </div>)}
            </div>
          </fieldset>
          <p id={`${id}-range`} className="text-xs text-slate-400">{error || `${formatTime(start)} – ${formatTime(end)}`}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={action} disabled={!usable || Boolean(error)}>Replay A–B</button>
            <label className="inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={repeating && !error} disabled={!usable || Boolean(error)} onChange={event => { setPlayingOnce(false); setRepeating(event.target.checked); }} className="h-4 w-4 accent-[rgb(var(--color-primary-rgb))]" /> Repeat section</label>
          </div>
          <output aria-label="Playback position" aria-live="off" className="block text-xs tabular-nums text-slate-400">{formatTime(time)}{clock.duration > 0 ? ` / ${formatTime(clock.duration)}` : ''}</output>
        </form>
      </details>
    </>}
  </>;
}
