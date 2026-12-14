import React, { useRef } from 'react';
import { Timer, Copy, Trash2, Upload, Download, SkipForward, BadgeCheck } from 'lucide-react';
import { formatTime, reviewCounts } from '../lib/timing';

const ORIGIN = {
  local: 'Draft in this browser',
  'draft-file': 'Loaded from a draft file',
  'database-draft': 'Unverified draft from the database',
  verified: 'Verified timing',
};
const pill = 'inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-slate-700 text-sm text-slate-300 hover:border-primary hover:text-primary disabled:opacity-40';

/**
 * Reviewer panel for the timing editor: stamp lines, review a generated draft (uncertain lines,
 * global offset), and verify. Reviewer-only: public karaoke never renders this.
 */
export default function TimingTools({
  clock, pointerLine, lyricLines, cues, meta = {}, offsetMs = 0, origin, saving = false,
  onStamp, onCopy, onClear, onOffset, onLoadDraft, onDownload, onNextReview, onVerify, verifyLabel = 'Verify', verifyDisabled = false,
}) {
  const fileRef = useRef(null);
  const done = pointerLine < 0;
  const { uncertain, none } = reviewCounts(cues, meta, lyricLines);
  const sung = lyricLines.filter(line => line.trim()).length;
  const sign = offsetMs < 0 ? '−' : '+';
  const originLabel = ORIGIN[origin];
  return (
    <section aria-label="Timing editor" className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3">
      <p className="flex flex-wrap items-center gap-x-2 text-sm font-bold text-amber-200">
        <span className="inline-flex items-center gap-2"><Timer size={16} aria-hidden="true" /> Timing editor</span>
        <span className="text-xs font-normal text-slate-400">{originLabel || 'edits are kept in this browser until you verify'}</span>
      </p>
      <p className="text-xs text-slate-400">Play the video. When the highlighted line starts, press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">T</kbd> or the button. Click any line to hear it again, and use ±0.1 to fine-tune. <span className="text-emerald-400">✓</span> matched, <span className="text-amber-400">~</span> uncertain, <span className="text-slate-500">?</span> not stamped.</p>
      <div className="rounded-lg bg-slate-900 p-3 min-h-[3.5rem]">
        {done ? <p className="text-sm text-emerald-300">Every line is stamped. Review, then verify.</p>
          : <><p className="text-xs text-slate-500">Next: line {pointerLine + 1}</p><p className="text-slate-100">{lyricLines[pointerLine]}</p></>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onStamp} disabled={done || !clock.ready} className="min-h-11 px-5 rounded-full bg-primary text-white text-sm font-bold disabled:opacity-40">Stamp line at {formatTime(clock.time)}</button>
        <button type="button" onClick={onNextReview} disabled={!uncertain && !none} className={pill}><SkipForward size={14} aria-hidden="true" /> Next to review</button>
        <span className="text-xs text-slate-500" aria-live="polite">{cues.length}/{sung} stamped{uncertain ? ` · ${uncertain} uncertain` : ''}{none ? ` · ${none} missing` : ''}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Global offset">
        <span className="text-sm text-slate-300">Offset: <span className="tabular-nums font-bold" data-testid="offset-value">{sign}{(Math.abs(offsetMs) / 1000).toFixed(2)}s</span></span>
        <button type="button" onClick={() => onOffset(offsetMs - 100)} className="min-h-11 min-w-11 rounded-full border border-slate-700 text-slate-300 hover:border-primary hover:text-primary" aria-label="Offset −0.1 seconds">−0.1</button>
        <button type="button" onClick={() => onOffset(offsetMs + 100)} className="min-h-11 min-w-11 rounded-full border border-slate-700 text-slate-300 hover:border-primary hover:text-primary" aria-label="Offset +0.1 seconds">+0.1</button>
        <button type="button" onClick={() => onOffset(0)} disabled={!offsetMs} className="min-h-11 px-3 rounded-full border border-slate-700 text-xs text-slate-400 hover:text-white disabled:opacity-30">Reset</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept="application/json,.json" aria-label="Load draft file" className="sr-only" onChange={event => { onLoadDraft(event.target.files?.[0]); event.target.value = ''; }} />
        <button type="button" onClick={() => fileRef.current?.click()} className={pill}><Upload size={14} aria-hidden="true" /> Load draft</button>
        <button type="button" onClick={onDownload} disabled={!cues.length} className={pill}><Download size={14} aria-hidden="true" /> Download</button>
        <button type="button" onClick={onCopy} disabled={!cues.length} className={pill}><Copy size={14} aria-hidden="true" /> Copy JSON</button>
        <button type="button" onClick={onClear} disabled={!cues.length} className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full border border-slate-700 text-sm text-slate-400 hover:border-red-500/50 hover:text-red-400 disabled:opacity-40"><Trash2 size={14} aria-hidden="true" /> Clear</button>
        <button type="button" onClick={onVerify} disabled={!cues.length || saving || verifyDisabled} className="inline-flex items-center gap-1.5 min-h-11 px-4 rounded-full bg-emerald-600 text-white text-sm font-bold disabled:opacity-40"><BadgeCheck size={14} aria-hidden="true" /> {saving ? 'Saving…' : verifyLabel}</button>
      </div>
    </section>
  );
}
