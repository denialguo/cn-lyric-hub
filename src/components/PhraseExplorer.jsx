import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { songsContainingPhrase } from '../lib/queries';
import { withExamples } from '../lib/phraseLines';

/** "Where else does this appear?": example lines (with pinyin/English) from songs containing a phrase. */
export default function PhraseExplorer(props) {
  return <PhraseResults key={props.phrase} {...props} />;
}

function PhraseResults({ phrase, display = phrase, onClose, showClose = true }) {
  const [results, setResults] = useState([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState('loading');

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    songsContainingPhrase(phrase, { page }).then(({ songs, hasMore: more, error }) => {
      if (cancelled) return;
      if (error) { setStatus('error'); return; }
      setResults(previous => [...new Map([...previous, ...withExamples(songs, phrase)].map(entry => [String(entry.song.id), entry])).values()]);
      setHasMore(more);
      setStatus('ready');
    }).catch(() => { if (!cancelled) setStatus('error'); });
    return () => { cancelled = true; };
  }, [phrase, page, attempt]);

  return (
    <section aria-label={`Songs containing ${display}`} aria-busy={status === 'loading'} className="mt-6 rounded-xl border border-slate-700 bg-slate-950/60 p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-lg font-bold text-white">“{display}” in the lyrics</h3>
        {showClose && <button type="button" onClick={onClose} aria-label="Close phrase examples" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:text-white"><X size={16} aria-hidden="true" /></button>}
      </div>
      {status === 'loading' && <p role="status" className="text-sm text-slate-400">{results.length ? 'Loading more examples…' : 'Finding examples…'}</p>}
      {status === 'error' && <div role="alert" className="text-sm text-slate-300"><p>Couldn’t load examples.</p><button type="button" onClick={() => { setStatus('loading'); setAttempt(value => value + 1); }} className="min-h-11 px-3 text-primary">Retry examples</button></div>}
      {status === 'ready' && results.length === 0 && <p className="text-sm text-slate-400">No lyric lines found.</p>}
      <ul className="mt-2 divide-y divide-white/10">
        {results.map(({ song, examples }) => (
          <li key={song.id} className="py-3">
            <p className="text-sm">
              <Link to={`/song/${song.slug}`} onClick={onClose} className="font-medium text-primary hover:underline">{song.title_zh || song.title_en}</Link>
              <span className="text-slate-500"> — {song.artist_en || song.artist_zh}</span>
            </p>
            {examples.map(example => (
              <Link key={example.index} to={`/song/${song.slug}${example.hash}`} onClick={onClose} className="mt-2 block rounded-lg px-3 py-2 hover:bg-slate-800/60">
                <span className="block text-lg text-slate-200">{example.parts[0]}<mark className="rounded bg-primary/20 px-0.5 text-white">{example.parts[1]}</mark>{example.parts[2]}</span>
                {example.pinyin && <span className="block text-xs text-slate-400">{example.pinyin}</span>}
                {example.english && <span className="block text-sm text-slate-400">{example.english}</span>}
              </Link>
            ))}
          </li>
        ))}
      </ul>
      {hasMore && status === 'ready' && <div className="mt-3 text-center"><button type="button" onClick={() => { setStatus('loading'); setPage(value => value + 1); }} className="min-h-11 rounded-full border border-slate-700 px-6 text-sm text-slate-300 hover:text-white">Load more songs</button></div>}
    </section>
  );
}
