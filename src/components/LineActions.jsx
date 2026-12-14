import React, { useEffect, useId, useRef, useState } from 'react';
import { MoreHorizontal, BookOpen, Copy, Link2, Image as ImageIcon, Volume2 } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { lineCopyText, buildLineHash } from '../lib/lineLinks';
import { useSpeechVoice, speak } from '../lib/speech';
import { isChinese } from '../utils/lyrics';
import { trackFeature } from '../lib/analytics';
import { useTheme } from '../context/ThemeContext';

const item = 'flex w-full min-h-11 items-center gap-2 px-3 text-left text-sm text-slate-200 hover:bg-slate-800 focus:bg-slate-800 outline-none';

/** Speech-synthesis read-out of the line; absent when the device has no voice for the language. */
function HearLine({ text, cantonese }) {
  const voice = useSpeechVoice(cantonese ? 'cantonese' : 'mandarin');
  if (!voice || ![...text].some(isChinese)) return null; // a Chinese voice can't read an English line
  return <button type="button" className={item} onClick={() => { speak(text, voice); trackFeature('hear_line', { cantonese: Boolean(cantonese) }); }}><Volume2 size={14} aria-hidden="true" /> Hear line{cantonese ? ' in Cantonese' : ''} <span className="ml-auto text-xs text-slate-500">synthetic voice</span></button>;
}

/** Per-line share menu: copy the text, copy a deep link, or open the share card. Lives outside the line's own button. */
export default function LineActions({ index, canonicalLines, line, onCard, onNotebook, pronunciationLabel = 'pinyin' }) {
  const { toast } = useToast();
  const { learnerMode } = useTheme();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const away = event => { if (!ref.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const copy = async (text, message) => {
    setOpen(false);
    ref.current?.querySelector('button')?.focus();
    try { await navigator.clipboard.writeText(text); toast.success(message); }
    catch { toast.error('Couldn’t copy. Select the text and copy it manually.'); }
  };
  const url = () => `${window.location.origin}${window.location.pathname}${buildLineHash(canonicalLines, index)}`;

  return (
    <div ref={ref} className="absolute right-1 top-1 z-10" onKeyDown={event => { if (event.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus(); } }}>
      <button type="button" aria-label={`Actions for line ${index + 1}`} aria-expanded={open} aria-controls={open ? menuId : undefined} onClick={() => setOpen(value => !value)}
        className={`inline-flex h-11 w-11 items-center justify-center rounded-full text-slate-400 transition-opacity hover:text-white focus-visible:opacity-100 group-hover/line:opacity-100 ${open ? 'opacity-100' : 'opacity-40 md:opacity-0'}`}>
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>
      {open && (
        <div id={menuId} role="group" aria-label={`Line ${index + 1} actions`} className="absolute right-0 top-full mt-1 w-56 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 py-1 shadow-2xl">
          {onNotebook && <button type="button" className={item} onClick={() => { setOpen(false); ref.current?.querySelector('button')?.focus(); onNotebook(index); }}><BookOpen size={14} aria-hidden="true" /> Save to notebook</button>}
          {learnerMode && <HearLine text={line.original} cantonese={pronunciationLabel === 'Jyutping'} />}
          <button type="button" className={item} onClick={() => copy(lineCopyText(line), 'Line copied')}><Copy size={14} aria-hidden="true" /> Copy line</button>
          <button type="button" className={item} onClick={() => copy(lineCopyText(line, { full: true }), `Line with ${pronunciationLabel} and English copied`)}><Copy size={14} aria-hidden="true" /> Copy with {pronunciationLabel} &amp; English</button>
          <button type="button" className={item} onClick={() => copy(url(), 'Link to this line copied')}><Link2 size={14} aria-hidden="true" /> Copy link to line</button>
          {onCard && <button type="button" className={item} onClick={() => { setOpen(false); ref.current?.querySelector('button')?.focus(); onCard(index); }}><ImageIcon size={14} aria-hidden="true" /> Share card…</button>}
        </div>
      )}
    </div>
  );
}
