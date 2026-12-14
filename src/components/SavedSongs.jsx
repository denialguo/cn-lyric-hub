import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Check, X } from 'lucide-react';
import { sify, tify } from 'chinese-conv';
import { useSavedSongs } from '../hooks/useSavedSongs';
import { toggleSavedSong } from '../lib/savedSongs';
import { useToast } from '../context/ToastContext';
import { useTheme } from '../context/ThemeContext';
import Dialog from './Dialog';
import { trackFeature } from '../lib/analytics';

const Notebook = lazy(() => import('./Notebook'));

export function SaveSongButton({ song }) {
  const songs = useSavedSongs();
  const saved = songs.some(item => item.id === String(song.id));
  const { toast } = useToast();
  return <button type="button" aria-pressed={saved} onClick={() => {
    const result = toggleSavedSong(song);
    if (result.error) toast.error(result.error);
    else { toast.success(result.saved ? 'Saved on this browser' : 'Song removed from saved songs'); if (result.saved) trackFeature('save_song'); }
  }} title={saved ? 'Saved song' : 'Save song'} className="inline-flex min-h-11 min-w-11 justify-center items-center gap-2 text-xs text-slate-400 hover:text-primary">
    {saved ? <Check size={17} aria-hidden="true" /> : <Bookmark size={17} aria-hidden="true" />}
    <span className="sr-only sm:not-sr-only">{saved ? 'Saved song' : 'Save song'}</span>
  </button>;
}

export default function SavedSongs() {
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState('songs');
  const songs = useSavedSongs();
  const { scriptMode, learnerMode } = useTheme();
  const { toast } = useToast();
  const display = text => scriptMode === 'traditional' ? tify(text) : sify(text);
  return <>
    <button type="button" aria-label="Your library" onClick={() => setOpen(true)} className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white">
      <Bookmark size={20} aria-hidden="true" />
    </button>
    <Dialog open={open} onClose={() => setOpen(false)} title="Your library">
      <p className="mb-3 text-sm text-slate-400">Kept on this browser. No sign-in needed.</p>
      {learnerMode && <div role="group" aria-label="Library sections" className="mb-4 flex gap-2">
        <button type="button" aria-pressed={section === 'songs'} onClick={() => setSection('songs')} className={`min-h-11 rounded-lg border px-4 text-sm hover:text-primary ${section === 'songs' ? 'border-slate-500 bg-slate-800 text-white' : 'border-slate-700 text-slate-400'}`}>Saved songs</button>
        <button type="button" aria-pressed={section === 'notebook'} onClick={() => setSection('notebook')} className={`min-h-11 rounded-lg border px-4 text-sm hover:text-primary ${section === 'notebook' ? 'border-slate-500 bg-slate-800 text-white' : 'border-slate-700 text-slate-400'}`}>Vocabulary</button>
      </div>}
      {learnerMode && section === 'notebook' ? <Suspense fallback={<p role="status" className="text-sm text-slate-400">Loading notebook…</p>}><Notebook onNavigate={() => setOpen(false)} /></Suspense> : <>
      {!songs.length && <p className="py-4 text-sm text-slate-300">Use “Save song” on a song you want to revisit.</p>}
      <ul className="divide-y divide-slate-800">
        {songs.map(song => {
          const title = display(song.title_zh || song.title_en || 'Untitled');
          return <li key={song.id} className="flex items-center gap-3 py-2">
            <Link to={`/song/${song.slug}`} onClick={() => setOpen(false)} className="min-w-0 flex-1 rounded-lg py-2 hover:text-primary">
              <span className="block break-words font-medium">{title}</span>
              <span className="block break-words text-xs text-slate-400">{display(song.artist_en || song.artist_zh || '')}</span>
            </Link>
            <button type="button" aria-label={`Remove ${title} from saved songs`} onClick={() => { const result = toggleSavedSong(song); if (result.error) toast.error(result.error); }}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-white"><X size={16} aria-hidden="true" /></button>
          </li>;
        })}
      </ul>
      </>}
    </Dialog>
  </>;
}
