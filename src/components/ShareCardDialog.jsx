import React, { useEffect, useRef, useState } from 'react';
import { X, Copy, Link2, Share2, Download } from 'lucide-react';
import { useToast } from '../context/ToastContext';
import { drawCard, cardText } from '../lib/shareCard';

const button = 'inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-700 px-4 text-sm text-slate-200 hover:border-primary hover:text-primary transition-colors';

/** One lyric line as a shareable card: live canvas preview, copy text/link, native share, save PNG. */
export default function ShareCardDialog({ data, onClose }) {
  const { toast } = useToast();
  const canvasRef = useRef(null);
  const closeRef = useRef(null);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => { setCanShare(typeof navigator.share === 'function'); }, []);
  useEffect(() => { if (canvasRef.current) drawCard(canvasRef.current, data); }, [data]);

  const copy = async (text, message) => {
    try { await navigator.clipboard.writeText(text); toast.success(message); }
    catch { toast.error('Couldn’t copy. Select the text and copy it manually.'); }
  };
  const blob = () => new Promise(resolve => canvasRef.current.toBlob(resolve, 'image/png'));
  const save = async () => {
    const png = await blob();
    if (!png) return toast.error('Couldn’t create the image.');
    const href = URL.createObjectURL(png);
    const anchor = Object.assign(document.createElement('a'), { href, download: 'cn-lyrics-line.png' });
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  const share = async () => {
    const text = cardText(data);
    try {
      const png = await blob();
      const file = png && new File([png], 'cn-lyrics-line.png', { type: 'image/png' });
      if (file && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text });
      else await navigator.share({ text, url: data.url });
    } catch (error) { if (error?.name !== 'AbortError') toast.error('Couldn’t share. Try copying instead.'); }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-end justify-center bg-black/70 p-4 sm:items-center" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="Share this line" className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Share this line</h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:text-white"><X size={18} /></button>
        </div>
        <canvas ref={canvasRef} role="img" aria-label={`Card: ${data.original}`} className="aspect-square w-full rounded-xl border border-slate-800" />
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => copy(cardText(data), 'Text copied')}><Copy size={14} aria-hidden="true" /> Copy text</button>
          <button type="button" className={button} onClick={() => copy(data.url, 'Link copied')}><Link2 size={14} aria-hidden="true" /> Copy link</button>
          <button type="button" className={button} onClick={save}><Download size={14} aria-hidden="true" /> Save image</button>
          {canShare && <button type="button" className={button} onClick={share}><Share2 size={14} aria-hidden="true" /> Share…</button>}
        </div>
      </div>
    </div>
  );
}
