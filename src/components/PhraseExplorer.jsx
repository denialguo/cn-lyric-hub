import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { songsContainingPhrase } from '../lib/queries';
import { withExamples } from '../lib/phraseLines';

/** "Where else does this appear?": example lines (with pinyin/English) from songs containing a phrase. */
export default function PhraseExplorer({ phrase, display = phrase, onClose }) {
  const [results, setResults] = useState([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState('loading');

  useEffect(() => { setResults([]); setPage(0); setStatus('loading'); }, [phrase]);
  useEffect(() => {
    let cancelled = false;
    songsContainingPhrase(phrase, { page }).then(({ songs, hasMore: more, error }) => {
      if (cancelled) return;
      if (error) { setStatus('error'); return; }
      setResults(previous => [...previous, ...withExamples(songs, phrase)]);
      setHasMore(more);
      setStatus('ready');
    });
    return () => { cancelled = true; };
  }, [phrase, page]);

  return (
    <section aria-label={`Songs containing ${display}`} className="mt-6 rounded-xl border border-slate-700 bg-slate-950/60 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-bold text-white">“{display}” in the lyrics</h3>
        <button type="button" onClick={onClose} aria-label="Close phrase examples" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:text-white"><X size={16} /></button>
      </div>
      {status === 'loading' && results.length === 0 && <p role="status" className="text-sm text-slate-400">Finding examples…</p>}
      {status === 'error' && <p role="alert" className="text-sm text-slate-300">Couldn’t load examples. Try again in a moment.</p>}
      {status === 'ready' && results.length === 0 && <p className="text-sm text-slate-400">No lyric lines found.</p>}
      <ul className="mt-2 divide-y divide-white/10">
        {results.map(({ song, examples }) => (
          <li key={song.id} className="py-3">
            <p className="text-sm">
              <Link to={`/song/${song.slug}`} className="font-medium text-primary hover:underline">{song.title_zh || song.title_en}</Link>
              <span className="text-slate-500"> — {song.artist_en || song.artist_zh}</span>
            </p>
            {examples.map(example => (
              <Link key={example.index} to={`/song/${song.slug}${example.hash}`} className="mt-2 block rounded-lg px-3 py-2 hover:bg-slate-800/60">
                <span className="block text-lg text-slate-200">{example.parts[0]}<mark className="rounded bg-primary/25 px-0.5 text-white">{example.parts[1]}</mark>{example.parts[2]}</span>
                {example.pinyin && <span className="block text-xs text-slate-400">{example.pinyin}</span>}
                {example.english && <span className="block text-sm text-slate-400">{example.english}</span>}
              </Link>
            ))}
          </li>
        ))}
      </ul>
      {hasMore && <div className="mt-3 text-center"><button type="button" onClick={() => setPage(value => value + 1)} className="min-h-11 rounded-full border border-slate-700 px-6 text-sm text-slate-300 hover:text-white">Load more songs</button></div>}
    </section>
  );
}
