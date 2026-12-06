import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, Clock, Mic2, Music } from 'lucide-react';
import { getSearchIndex } from '../lib/searchIndex';
import { searchIndex, highlight } from '../lib/search';
import { readRecent, saveRecent, clearRecent } from '../lib/searchHistory';

const Marked = ({ text, query }) => highlight(text, query).map((part, i) =>
  part.hit ? <mark key={i} className="bg-transparent text-primary font-semibold">{part.text}</mark> : <span key={i}>{part.text}</span>);

/**
 * Search field with a keyboard-navigable results dropdown. Typing still drives the page's own
 * results (the parent owns `value`); the dropdown is the quick-jump to a song or artist.
 */
export default function SearchBox({ value, onChange, topic = '' }) {
  const navigate = useNavigate();
  const id = useId();
  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const composing = useRef(false);
  const compositionEnd = useRef(null);
  const [draft, setDraft] = useState(value);
  const [isComposing, setIsComposing] = useState(false);
  const [index, setIndex] = useState(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [recent, setRecent] = useState([]);
  const query = value.trim();
  useEffect(() => { if (!composing.current) setDraft(value); }, [value]);

  // Load the index when the field is first used, not on every page view.
  const ensureIndex = () => { if (!index) getSearchIndex().then(setIndex); };

  const options = useMemo(() => {
    if (!index || !query) return query ? [] : recent.map(text => ({ kind: 'recent', key: `r:${text}`, text }));
    const found = searchIndex(index, query, { limit: 6, topic });
    return [
      ...found.artists.slice(0, 2).map(artist => ({ kind: 'artist', key: `a:${artist.name}`, artist })),
      ...found.songs.map(hit => ({ kind: 'song', key: `s:${hit.song.id}`, song: hit.song })),
    ];
  }, [index, query, recent, topic]);

  useEffect(() => { setActive(-1); }, [query]);
  useEffect(() => {
    const away = event => { if (!boxRef.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, []);

  const choose = option => {
    setOpen(false);
    if (option.kind === 'recent') { onChange(option.text); return; }
    saveRecent(query);
    navigate(option.kind === 'artist' ? `/artist/${encodeURIComponent(option.artist.name)}` : `/song/${option.song.slug}`);
  };

  const onKeyDown = event => {
    if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229 ||
      (event.key === 'Enter' && compositionEnd.current !== null && Math.abs(event.timeStamp - compositionEnd.current) < 50)) return;
    if (event.key === 'Escape') { setOpen(false); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!options.length) return;
      event.preventDefault();
      setOpen(true);
      setActive(current => (event.key === 'ArrowDown' ? (current + 1) % options.length : (current - 1 + options.length) % options.length));
    } else if (event.key === 'Enter') {
      if (open && active >= 0 && options[active]) { event.preventDefault(); choose(options[active]); }
      else if (query) { saveRecent(query); setOpen(false); }
    }
  };

  const listId = `${id}-list`;
  const showList = open && !isComposing && options.length > 0;
  return (
    <div ref={boxRef} className="relative" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <Search aria-hidden="true" size={20} className="absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input
        ref={inputRef} id="song-search" name="q" type="search" enterKeyHint="search" autoComplete="off" spellCheck={false}
        role="combobox" aria-expanded={showList} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${id}-opt-${active}` : undefined}
        value={draft}
        onCompositionStart={() => { composing.current = true; setIsComposing(true); setOpen(false); }}
        onCompositionEnd={event => {
          composing.current = false; setIsComposing(false); compositionEnd.current = event.timeStamp;
          setDraft(event.currentTarget.value); onChange(event.currentTarget.value); setOpen(true); ensureIndex();
        }}
        onChange={event => { setDraft(event.target.value); if (!composing.current) { onChange(event.target.value); setOpen(true); ensureIndex(); } }}
        onFocus={() => { setRecent(readRecent()); setOpen(true); ensureIndex(); }}
        onKeyDown={onKeyDown}
        placeholder="Search songs, artists or pinyin…"
      />
      {draft && <button type="button" aria-label="Clear search" onClick={() => { setDraft(''); onChange(''); setOpen(false); inputRef.current?.focus(); }} className="absolute right-1 top-1/2 -translate-y-1/2 p-3"><X size={20} /></button>}
      {showList && (
        <ul id={listId} role="listbox" aria-label={query ? 'Search suggestions' : 'Recent searches'} className="absolute left-0 right-0 top-full mt-2 z-40 max-h-[70dvh] overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 shadow-2xl py-1 text-left">
          {!query && <li role="presentation" className="flex items-center justify-between px-4 py-1 text-xs text-slate-400">Recent searches
            <button type="button" onMouseDown={event => event.preventDefault()} onClick={() => { clearRecent(); setRecent([]); }} className="min-h-11 px-2 hover:text-white">Clear</button></li>}
          {options.map((option, i) => (
            <li key={option.key} id={`${id}-opt-${i}`} role="option" aria-selected={i === active}
              onMouseDown={event => event.preventDefault()} onClick={() => choose(option)} onMouseEnter={() => setActive(i)}
              className={`flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 ${i === active ? 'bg-slate-800' : ''}`}>
              {option.kind === 'recent' && <><Clock size={16} aria-hidden="true" className="shrink-0 text-slate-500" /><span className="text-slate-200">{option.text}</span></>}
              {option.kind === 'artist' && <><Mic2 size={16} aria-hidden="true" className="shrink-0 text-slate-500" />
                <span className="min-w-0 truncate text-slate-200"><Marked text={option.artist.name} query={query} /> <span className="text-xs text-slate-500">Artist · {option.artist.count} {option.artist.count === 1 ? 'song' : 'songs'}</span></span></>}
              {option.kind === 'song' && <><Music size={16} aria-hidden="true" className="shrink-0 text-slate-500" />
                <span className="min-w-0 truncate text-slate-200"><Marked text={option.song.title_zh || option.song.title_en} query={query} />
                  <span className="text-xs text-slate-500"> — <Marked text={option.song.artist_en || option.song.artist_zh || ''} query={query} /></span></span></>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
