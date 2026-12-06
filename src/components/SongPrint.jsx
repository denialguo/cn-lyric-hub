import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import Dialog from './Dialog';
import { studySheetLines } from '../lib/studySheet';
import site from '../lib/site.json';
import { trackFeature } from '../lib/analytics';

export default function SongPrint({ slug, title, artist, original, pinyin, english, pronunciationLabel = 'pinyin' }) {
  const [open, setOpen] = useState(false);
  const [includePinyin, setIncludePinyin] = useState(true);
  const [includeEnglish, setIncludeEnglish] = useState(true);
  const [notes, setNotes] = useState(false);
  const rows = studySheetLines(original, pinyin, english);
  return <>
    <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center gap-1.5 text-xs text-slate-400 hover:text-primary"><Printer size={14} aria-hidden="true" /> Print lyrics</button>
    <Dialog open={open} onClose={() => setOpen(false)} title="Print lyrics">
      <p className="mb-4 break-words font-medium text-white">{title} <span className="font-normal text-slate-400">— {artist}</span></p>
      <fieldset className="space-y-2 text-sm text-slate-300">
        <legend className="sr-only">Study sheet options</legend>
        {rows.some(row => row.pinyin) && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={includePinyin} onChange={event => setIncludePinyin(event.target.checked)} className="h-4 w-4 accent-[rgb(var(--color-primary-rgb))]" /> Include {pronunciationLabel}</label>}
        {rows.some(row => row.english) && <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={includeEnglish} onChange={event => setIncludeEnglish(event.target.checked)} className="h-4 w-4 accent-[rgb(var(--color-primary-rgb))]" /> Include English</label>}
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={notes} onChange={event => setNotes(event.target.checked)} className="h-4 w-4 accent-[rgb(var(--color-primary-rgb))]" /> Leave space for notes</label>
      </fieldset>
      <button type="button" onClick={() => { trackFeature('print'); window.print(); }} className="mt-5 min-h-11 rounded-lg border border-slate-600 px-4 text-sm text-white hover:text-primary">Print / Save PDF</button>
    </Dialog>
    {createPortal(<article data-print-lyrics className="print-lyrics">
      <header><p className="print-brand">CN Lyrics · Study sheet</p><h1>{title}</h1><p>{artist}</p><a href={`${site.origin}/song/${slug}`}>{`${site.origin}/song/${slug}`}</a></header>
      <ol className="print-lines">
        {rows.map(row => {
          if (!row.original.trim() && !row.english.trim()) return <li key={row.index} className="print-stanza" aria-hidden="true" />;
          return <li key={row.index} value={row.index + 1} className="print-line">
            <p className="print-original">{row.original}</p>
            {includePinyin && row.pinyin && <p className="print-pinyin">{row.pinyin}</p>}
            {includeEnglish && row.english && <p className="print-english">{row.english}</p>}
            {notes && <div className="print-notes" aria-label={`Notes for line ${row.index + 1}`} />}
          </li>;
        })}
      </ol>
    </article>, document.body)}
  </>;
}
