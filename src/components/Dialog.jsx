import { useLayoutEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

/** Native modality provides focus containment, background inertness and focus restoration. */
export default function Dialog({ open, onClose, title, children }) {
  const ref = useRef(null);
  const titleId = useId();
  useLayoutEffect(() => {
    if (!open) return;
    const dialog = ref.current;
    dialog.showModal();
    return () => { dialog.close(); };
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}
      className="m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-200 backdrop:bg-black/70">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-xl font-semibold text-white">{title}</h2>
        <button type="button" onClick={onClose} aria-label={`Close ${title.toLowerCase()}`} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-400 hover:text-white"><X size={20} aria-hidden="true" /></button>
      </div>
      {open && children}
    </dialog>
  );
}
