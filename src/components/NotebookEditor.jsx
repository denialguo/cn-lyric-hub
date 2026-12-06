import { useId, useState } from 'react';
import Dialog from './Dialog';
import { readNotebook, saveNote, notebookIdentity } from '../lib/notebook';
import { useToast } from '../context/ToastContext';

export default function NotebookEditor({ entry, onClose, onSaved }) {
  const id = useId();
  const [previous] = useState(() => readNotebook().notes.find(item => item.id === entry.id || notebookIdentity(item) === notebookIdentity(entry)) || null);
  const initial = previous || entry;
  const [term, setTerm] = useState(initial.term);
  const [note, setNote] = useState(initial.note);
  const [error, setError] = useState('');
  const { toast } = useToast();
  const existing = Boolean(previous);
  return <Dialog open onClose={onClose} title={existing ? 'Edit notebook entry' : 'Save to notebook'}>
    <form onSubmit={event => {
      event.preventDefault();
      const result = saveNote({ ...initial, term: term.trim(), note }, previous);
      if (result.error) { setError(result.error); return; }
      if (onSaved) onSaved(); else toast.success('Saved in your notebook');
      onClose();
    }}>
      <label htmlFor={`${id}-term`} className="mb-1 block text-sm text-slate-300">Word or line</label>
      <input id={`${id}-term`} name="term" value={term} onChange={event => { setTerm(event.target.value); setError(''); }} required maxLength={500}
        className="mb-4 min-h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-base text-white" />
      {initial.original && <blockquote className="mb-4 border-l-2 border-slate-600 pl-3 text-sm text-slate-400 [overflow-wrap:anywhere]">
        <p className="text-slate-200">{initial.original}</p>{initial.pinyin && <p>{initial.pinyin}</p>}{initial.english && <p>{initial.english}</p>}
      </blockquote>}
      <label htmlFor={`${id}-note`} className="mb-1 block text-sm text-slate-300">Your notes (optional)</label>
      <textarea id={`${id}-note`} name="note" value={note} onChange={event => { setNote(event.target.value); setError(''); }} maxLength={4000} rows={4}
        className="w-full rounded-lg border border-slate-700 bg-slate-950 p-3 text-base text-white" />
      {error && <p role="alert" className="mt-2 text-sm text-rose-300">{error}</p>}
      <div className="mt-4 flex gap-3"><button type="submit" className="min-h-11 rounded-lg border border-slate-600 px-4 text-sm text-white hover:text-primary">Save entry</button><button type="button" onClick={onClose} className="min-h-11 px-3 text-sm text-slate-400 hover:text-white">Cancel</button></div>
    </form>
  </Dialog>;
}
