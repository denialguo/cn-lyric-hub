import React, { useEffect, useState } from 'react';
import { Copy, Search, X } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import PhraseExplorer from './PhraseExplorer';
import { selectionPhrase } from '../lib/selectionPhrase';
import { generatePinyin } from '../utils/lyrics';

/**
 * Select 1-8 characters in the lyrics to see their pinyin, copy them, or find other songs that
 * use them. Selection-based on purpose: no word segmentation, so it never guesses wrong.
 */
export default function SelectionLookup({ containerSelector }) {
  const { toast } = useToast();
  const [phrase, setPhrase] = useState('');
  const [pinyin, setPinyin] = useState('');
  const [exploring, setExploring] = useState(false);

  useEffect(() => {
    let timer;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const selection = window.getSelection();
        const container = document.querySelector(containerSelector);
        const inside = selection && !selection.isCollapsed && container?.contains(selection.anchorNode) && container.contains(selection.focusNode);
        setPhrase(inside ? selectionPhrase(selection.toString()) : '');
      }, 250);
    };
    document.addEventListener('selectionchange', update);
    return () => { document.removeEventListener('selectionchange', update); clearTimeout(timer); };
  }, [containerSelector]);

  useEffect(() => {
    let cancelled = false;
    setPinyin('');
    if (phrase) generatePinyin(phrase).then(value => { if (!cancelled) setPinyin(value); }).catch(() => {});
    return () => { cancelled = true; };
  }, [phrase]);

  if (!phrase && !exploring) return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(phrase); toast.success('Copied'); } catch { toast.error('Couldn’t copy.'); }
  };
  const button = 'inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm text-slate-200 hover:text-primary';
  return (
    <>
      {phrase && !exploring && (
        <div role="region" aria-label="Selected text" className="fixed bottom-20 left-1/2 z-[150] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 rounded-full border border-slate-700 bg-slate-900/95 px-3 shadow-2xl backdrop-blur">
          <span className="px-2 text-lg text-white">{phrase}</span>
          {pinyin && <span className="hidden text-sm text-cyan-300 sm:inline">{pinyin}</span>}
          <button type="button" onMouseDown={event => event.preventDefault()} onClick={copy} className={button}><Copy size={14} aria-hidden="true" /> Copy</button>
          <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => setExploring(true)} className={button}><Search size={14} aria-hidden="true" /> Other songs</button>
        </div>
      )}
      {exploring && (
        <div className="fixed inset-0 z-[300] flex items-end justify-center bg-black/70 p-4 sm:items-center" onMouseDown={event => { if (event.target === event.currentTarget) setExploring(false); }}>
          <div role="dialog" aria-modal="true" aria-label={`Songs containing ${phrase}`} className="max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4">
            <div className="mb-2 flex items-center justify-between"><p className="text-sm text-slate-400">{pinyin}</p>
              <button type="button" onClick={() => setExploring(false)} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:text-white"><X size={18} /></button></div>
            <PhraseExplorer phrase={phrase} onClose={() => setExploring(false)} />
          </div>
        </div>
      )}
    </>
  );
}
