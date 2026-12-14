import React, { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, Copy, Search } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import PhraseExplorer from './PhraseExplorer';
import Dialog from './Dialog';
import { selectionPhrase, typedPhrase, MAX_SELECTION } from '../lib/selectionPhrase';
import { generateJyutping } from '../utils/jyutping';
import { generatePinyin } from '../utils/lyrics';
import { trackFeature } from '../lib/analytics';

/** A typed alternative to text selection makes contextual examples usable with keyboard and touch. */
export default function SelectionLookup({ containerSelector, onSavePhrase, checkedReadings, pronunciationMode = 'pinyin' }) {
  const { toast } = useToast();
  const id = useId();
  const trigger = useRef(null);
  const compositionEnd = useRef(null);
  const [phrase, setPhrase] = useState('');
  const [sourceIndex, setSourceIndex] = useState(null);
  const [pinyin, setPinyin] = useState('');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) return;
    let timer;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const selection = window.getSelection();
        const container = document.querySelector(containerSelector);
        const inside = selection && !selection.isCollapsed && container?.contains(selection.anchorNode) && container.contains(selection.focusNode);
        setPhrase(inside ? selectionPhrase(selection.toString()) : '');
        const lineOf = node => (node?.nodeType === 1 ? node : node?.parentElement)?.closest('[data-lyric-index]');
        const start = inside ? lineOf(selection.anchorNode) : null;
        const end = inside ? lineOf(selection.focusNode) : null;
        setSourceIndex(start && start === end ? Number(start.dataset.lyricIndex) : null);
      }, 250);
    };
    document.addEventListener('selectionchange', update);
    return () => { document.removeEventListener('selectionchange', update); clearTimeout(timer); };
  }, [containerSelector, open]);

  useEffect(() => {
    let cancelled = false;
    setPinyin('');
    if (phrase) (pronunciationMode === 'jyutping' ? generateJyutping(phrase, checkedReadings).then(lines => lines[0].text) : generatePinyin(phrase)).then(value => { if (!cancelled) setPinyin(value); }).catch(() => {});
    return () => { cancelled = true; };
  }, [phrase, pronunciationMode, checkedReadings]);

  const explore = selected => {
    setDraft(selected); setQuery(selected); setError('');
    // Use the persistent trigger as the invoker; text-selection controls may disappear on close.
    trigger.current?.focus();
    setOpen(true);
    trackFeature('phrase_lookup');
  };
  const submit = event => {
    event.preventDefault();
    const next = typedPhrase(draft);
    if (!next) { setError(`Enter 1–${MAX_SELECTION} Chinese characters.`); return; }
    setError(''); setQuery(next);
  };
  const savePhrase = (term, index) => { trigger.current?.focus(); setOpen(false); setPhrase(''); onSavePhrase(term, index); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(phrase); toast.success('Copied'); } catch { toast.error('Couldn’t copy.'); }
  };
  const button = 'inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm text-slate-200 hover:text-primary';
  return (
    <>
      <button ref={trigger} type="button" onClick={() => explore('')} className="inline-flex min-h-11 items-center gap-1.5 text-xs text-slate-400 hover:text-primary">
        <Search size={16} aria-hidden="true" /><span>Find<span className="sr-only sm:not-sr-only"> a phrase</span></span>
      </button>
      {phrase && (
        <div role="region" aria-label="Selected text" className="fixed bottom-20 left-1/2 z-[150] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 shadow-2xl">
          <span className="px-2 text-lg text-white">{phrase}</span>
          {pinyin && <span className="hidden text-sm text-cyan-300 sm:inline">{pinyin}</span>}
          {onSavePhrase && <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => savePhrase(phrase, sourceIndex)} className={button}><BookOpen size={14} aria-hidden="true" /> Save phrase</button>}
          <button type="button" onMouseDown={event => event.preventDefault()} onClick={copy} className={button}><Copy size={14} aria-hidden="true" /> Copy</button>
          <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => explore(phrase)} className={button}><Search size={14} aria-hidden="true" /> Other songs</button>
        </div>
      )}
      <Dialog open={open} onClose={() => { setOpen(false); setPhrase(''); }} title="Find a phrase">
        <form onSubmit={submit}>
          <label htmlFor={id} className="mb-2 block text-sm text-slate-300">Chinese phrase</label>
          <p id={`${id}-hint`} className="mb-3 text-xs text-slate-400">Find lyric examples across songs. Enter 1–{MAX_SELECTION} Chinese characters in either script.</p>
          <div className="flex gap-2">
            <input id={id} value={draft} onChange={event => { setDraft(event.target.value); setError(''); }}
              onCompositionEnd={event => { compositionEnd.current = event.timeStamp; }}
              onKeyDown={event => {
                if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229 || (compositionEnd.current !== null && Math.abs(event.timeStamp - compositionEnd.current) < 50))) event.preventDefault();
              }}
              aria-describedby={`${id}-hint${error ? ` ${id}-error` : ''}`} aria-invalid={Boolean(error)} autoComplete="off" spellCheck={false}
              className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 text-base text-white" />
            <button type="submit" className="min-h-11 rounded-lg border border-slate-700 px-4 text-sm hover:text-primary">Find</button>
          </div>
          {error && <p id={`${id}-error`} role="alert" className="mt-2 text-sm text-rose-300">{error}</p>}
        </form>
        {query && onSavePhrase && <button type="button" onClick={() => savePhrase(query, query === phrase ? sourceIndex : null)} className="mt-3 inline-flex min-h-11 items-center gap-2 text-sm text-primary"><BookOpen size={14} aria-hidden="true" /> Save phrase</button>}
        {query && <PhraseExplorer phrase={query} showClose={false} onClose={() => { setOpen(false); setPhrase(''); }} />}
      </Dialog>
    </>
  );
}
