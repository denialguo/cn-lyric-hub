import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { DUPLICATE_LABELS } from '../lib/duplicates';

/** Possible existing matches. Links open in a new tab so the draft is never lost. */
export default function DuplicateWarning({ matches }) {
  if (!matches.length) return null;
  return (
    <div role="status" className="lg:col-span-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
      <p className="flex items-center gap-2 text-sm font-bold text-amber-300"><AlertTriangle size={16} aria-hidden="true" /> This song may already exist</p>
      <ul className="mt-2 space-y-1 text-sm">
        {matches.map(({ song, kind }) => (
          <li key={song.id} className="flex flex-wrap items-baseline gap-x-2">
            <a href={`/song/${encodeURIComponent(song.slug)}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              {song.title_zh || song.title_en} <span className="text-slate-400">— {song.artist_en || song.artist_zh}</span>
            </a>
            <span className="text-xs text-slate-400">{DUPLICATE_LABELS[kind]}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-400">Remixes, covers and live versions are fine to add as their own song.</p>
    </div>
  );
}
