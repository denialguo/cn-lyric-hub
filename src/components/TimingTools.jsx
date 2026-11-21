import React from 'react';
import { Timer, Copy, Trash2 } from 'lucide-react';
import { formatTime } from '../lib/timing';

/** Stamp panel for the timing editor: one big button (or the T key) stamps the next line at the current time. */
export default function TimingTools({ clock, pointerLine, lyricLines, cues, onStamp, onCopy, onClear }) {
  const done = pointerLine < 0;
  return (
    <section aria-label="Timing editor" className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
      <p className="flex items-center gap-2 text-sm font-bold text-amber-200"><Timer size={16} aria-hidden="true" /> Timing editor <span className="text-xs font-normal text-slate-400">saved in this browser only</span></p>
      <p className="text-xs text-slate-400">Play the video. When the highlighted line starts, press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">T</kbd> or the button. Click any line to hear it again; use ±0.1 to fine-tune.</p>
      <div className="rounded-lg bg-slate-900 p-3 min-h-[3.5rem]">
        {done ? <p className="text-sm text-emerald-300">Every line is stamped. Copy the JSON to keep it.</p>
          : <><p className="text-xs text-slate-500">Next: line {pointerLine + 1}</p><p className="text-slate-100">{lyricLines[pointerLine]}</p></>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onStamp} disabled={done || !clock.ready} className="min-h-11 px-5 rounded-full bg-primary text-white text-sm font-bold disabled:opacity-40">Stamp line at {formatTime(clock.time)}</button>
        <button type="button" onClick={onCopy} disabled={!cues.length} className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-slate-700 text-sm text-slate-300 hover:border-primary hover:text-primary disabled:opacity-40"><Copy size={14} aria-hidden="true" /> Copy JSON</button>
        <button type="button" onClick={onClear} disabled={!cues.length} className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-slate-700 text-sm text-slate-400 hover:border-red-500/50 hover:text-red-400 disabled:opacity-40"><Trash2 size={14} aria-hidden="true" /> Clear</button>
        <span className="text-xs text-slate-500">{cues.length}/{lyricLines.filter(line => line.trim()).length} lines stamped</span>
      </div>
    </section>
  );
}
