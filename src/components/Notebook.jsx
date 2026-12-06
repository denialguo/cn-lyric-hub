import { useState } from 'react';
import { Link } from 'react-router-dom';
import { sify } from 'chinese-conv';
import { useNotebook } from '../hooks/useNotebook';
import { importNotebook, notebookBackup, notebookHref, notebookTsv, noteFromLine, removeNote } from '../lib/notebook';
import NotebookEditor from './NotebookEditor';

function download(text, name, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function Notebook({ onNavigate }) {
  const { notes, error } = useNotebook();
  const [message, setMessage] = useState(null);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null);
  const [importing, setImporting] = useState(false);
  const key = sify(query.trim()).toLowerCase();
  const shown = notes.filter(note => [note.term, note.note, note.original, note.title, note.artist].some(value => sify(value).toLowerCase().includes(key)));
  const action = 'inline-flex min-h-11 items-center rounded-lg border border-slate-700 px-3 text-xs text-slate-300 hover:text-primary';
  return <section aria-label="Vocabulary notebook">
    <div className="mb-4 flex flex-wrap gap-2">
      <button type="button" className={action} onClick={() => { setMessage(null); setEditing(noteFromLine(null, null, '')); }}>Add entry</button>
      <button type="button" className={action} onClick={() => download(notebookBackup(), 'cnlyrics-notebook.json', 'application/json;charset=utf-8')}>Download backup</button>
      {notes.length > 0 && <button type="button" className={action} onClick={() => download(notebookTsv(notes), 'cnlyrics-notebook.tsv', 'text/tab-separated-values;charset=utf-8')}>Export all for Anki</button>}
      <label className={`${action} cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[rgb(var(--color-primary-rgb))]`}>Import backup<input type="file" accept=".json,application/json" disabled={importing} className="sr-only" onChange={async event => {
        const file = event.target.files?.[0]; event.target.value = '';
        if (!file) return;
        setMessage(null);
        if (file.size > 50 * 1024 * 1024) { setMessage({ kind: 'alert', text: 'Choose a notebook backup smaller than 50 MB.' }); return; }
        setImporting(true);
        try {
          const result = importNotebook(await file.text());
          if (result.error) setMessage({ kind: 'alert', text: result.error });
          else setMessage({ kind: 'status', text: `${result.added} ${result.added === 1 ? 'entry' : 'entries'} added${result.kept ? `; ${result.kept} existing ${result.kept === 1 ? 'entry' : 'entries'} kept` : ''}` });
        } catch { setMessage({ kind: 'alert', text: 'Couldn’t read that backup. No notes were changed.' }); }
        finally { setImporting(false); }
      }} /></label>
    </div>
    {notes.length > 0 && <details className="mb-4 text-xs text-slate-400"><summary className="inline-flex min-h-11 cursor-pointer items-center">Import into Anki</summary><p>Backups add missing entries and keep existing notes. Import the TSV as two fields: Front and Back. The front keeps the word or line with its source context; the back contains your notes, pronunciation and translation. HTML is disabled.</p></details>}
    {message && <p role={message.kind} className={`mb-3 text-sm ${message.kind === 'alert' ? 'text-rose-300' : 'text-slate-300'}`}>{message.text}</p>}
    {importing && <p role="status" className="mb-3 text-sm text-slate-400">Importing backup…</p>}
    {error && <p role="alert" className="mb-4 text-sm text-rose-300">{error}</p>}
    {notes.length > 0 && <label className="mb-3 block text-sm text-slate-400">Find saved words or lines<input type="search" value={query} onChange={event => setQuery(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-base text-white" /></label>}
    {!notes.length && !error && <p className="py-4 text-sm text-slate-300">Save a phrase or use a line’s actions to start your notebook.</p>}
    {notes.length > 0 && !shown.length && <p role="status" className="py-4 text-sm text-slate-400">No matching entries.</p>}
    <ul className="divide-y divide-slate-800">
      {shown.map(note => <li key={note.id} className="py-4 [overflow-wrap:anywhere]">
        <h3 className="text-lg font-medium text-white">{note.term}</h3>
        {note.note && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-slate-300">{note.note}</p>}
        {note.original && note.original !== note.term && <p className="mt-2 text-sm text-slate-400">{note.original}</p>}
        {notebookHref(note) && <Link to={notebookHref(note)} onClick={onNavigate} className="mt-1 inline-flex min-h-11 items-center text-xs text-primary hover:underline">{note.title} — {note.artist} · Source line</Link>}
        <div className="flex gap-2"><button type="button" className="min-h-11 px-2 text-xs text-slate-400 hover:text-primary" onClick={() => { setMessage(null); setEditing(note); }}>Edit entry</button><button type="button" className="min-h-11 px-2 text-xs text-slate-400 hover:text-white" onClick={() => { const result = removeNote(note.id); if (result.error) setMessage({ kind: 'alert', text: result.error }); else setMessage({ kind: 'status', text: 'Entry removed.' }); }} aria-label={`Remove ${note.term} from notebook`}>Remove</button></div>
      </li>)}
    </ul>
    {editing && <NotebookEditor entry={editing} onClose={() => setEditing(null)} onSaved={() => setMessage({ kind: 'status', text: 'Entry saved.' })} />}
  </section>;
}
