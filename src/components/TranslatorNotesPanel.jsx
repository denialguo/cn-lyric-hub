import React from 'react';
import { MessageSquareQuote, X, Globe } from 'lucide-react';
import { noteContext } from '../lib/translatorNotes';

/**
 * Reviewer-only translator notes. Deliberately has no way to write into a lyric field:
 * a note can be dismissed, left alone, or marked to publish as a public line comment
 * when the song is published.
 */
export default function TranslatorNotesPanel({ notes, onChange, lyricsChinese, lyricsEnglish, canPublish = true }) {
  if (!notes.length) return null;
  const zh = (lyricsChinese || '').split('\n');
  const en = (lyricsEnglish || '').split('\n');
  const update = (id, patch) => onChange(notes.map(note => note.id === id ? { ...note, ...patch } : note));
  return (
    <section aria-label="Translator notes" className="rounded-2xl border border-sky-500/30 bg-sky-500/5 p-4 sm:p-6">
      <h2 className="flex items-center gap-2 text-lg font-bold text-sky-200"><MessageSquareQuote size={18} aria-hidden="true" /> Translator notes <span className="text-xs font-normal text-slate-400">({notes.length}) · only you see these</span></h2>
      <p className="text-xs text-slate-400 mt-1 mb-4">Use them while checking the translation below. They are not part of the lyrics and are never published unless you mark one as a public comment.</p>
      <ul className="space-y-3">
        {notes.map(note => {
          const ctx = noteContext(note, zh, en);
          return (
            <li key={note.id} className="rounded-xl bg-slate-900/70 border border-slate-800 p-3">
              <p className="text-xs text-slate-500">Line {note.line}{ctx.outOfRange && <span className="text-amber-400"> · no such line in the lyrics</span>}</p>
              {ctx.original && <p className="text-slate-200">{ctx.original}</p>}
              {ctx.english && <p className="text-sm text-slate-400">{ctx.english}</p>}
              <p className="mt-2 text-sm text-sky-100 whitespace-pre-wrap">{note.note}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {canPublish && !ctx.outOfRange && (
                  <button type="button" aria-pressed={note.comment} onClick={() => update(note.id, { comment: !note.comment })}
                    className={`inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full text-xs border transition-colors ${note.comment ? 'bg-primary text-white border-primary' : 'border-slate-700 text-slate-300 hover:border-primary hover:text-primary'}`}>
                    <Globe size={12} aria-hidden="true" /> {note.comment ? 'Will publish as a comment' : 'Publish as comment'}
                  </button>
                )}
                <button type="button" onClick={() => onChange(notes.filter(other => other.id !== note.id))}
                  className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full text-xs border border-slate-700 text-slate-400 hover:border-red-500/50 hover:text-red-400 transition-colors">
                  <X size={12} aria-hidden="true" /> Dismiss
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
