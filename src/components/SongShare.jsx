import React, { useEffect, useRef, useState } from 'react';
import { Share2 } from 'lucide-react';
import { useToast } from '../context/ToastContext';

/** Song-level share: native share sheet where available, otherwise copy the link; plus copy "Title — Artist". */
export default function SongShare({ title, artist, slug }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = event => { if (!ref.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const url = `${window.location.origin}/song/${slug}`;
  const copy = async (text, message) => {
    setOpen(false);
    try { await navigator.clipboard.writeText(text); toast.success(message); } catch { toast.error('Couldn’t copy.'); }
  };
  const item = 'flex w-full min-h-11 items-center px-3 text-left text-sm text-slate-200 hover:bg-slate-800 focus:bg-slate-800 outline-none';
  return (
    <div ref={ref} className="relative" onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
      <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(value => !value)} title="Share" className="inline-flex min-h-11 min-w-11 justify-center items-center gap-1 text-xs text-slate-400 hover:text-primary"><Share2 size={17} aria-hidden="true" /><span className="sr-only sm:not-sr-only">Share</span></button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-52 overflow-hidden rounded-xl border border-slate-700 bg-slate-900 py-1 shadow-2xl">
          {typeof navigator.share === 'function' && <button role="menuitem" type="button" className={item} onClick={() => { setOpen(false); navigator.share({ title: `${title} — ${artist}`, url }).catch(error => { if (error?.name !== 'AbortError') copy(url, 'Sharing isn’t available here, so the link was copied'); }); }}>Share…</button>}
          <button role="menuitem" type="button" className={item} onClick={() => copy(url, 'Link copied')}>Copy link</button>
          <button role="menuitem" type="button" className={item} onClick={() => copy(`${title} — ${artist}`, 'Title and artist copied')}>Copy title &amp; artist</button>
        </div>
      )}
    </div>
  );
}
