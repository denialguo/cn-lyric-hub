import { useEffect, useRef, useState } from 'react';
import { readString } from '../lib/storage';
import { lyricSnapshot, readEditDraft, sameLyrics, storeEditDraft } from '../lib/songEditDraft';

export default function useSongEditDraft(key, base, formData, setFormData) {
  const [pending, setPending] = useState(() => key ? readString(key, null) : null);
  const expected = useRef(pending);
  const [status, setStatus] = useState('');
  const dirty = base && !sameLyrics(base, formData);
  const draft = readEditDraft(pending);
  const canRestore = Boolean(base && draft && sameLyrics(draft.base, base) && !dirty);

  useEffect(() => {
    if (!key || !base || pending !== null || (!dirty && expected.current === null)) return;
    const record = dirty ? { version: 1, base, lyrics: lyricSnapshot(formData) } : null;
    const result = storeEditDraft(key, expected.current, record);
    if (result.ok) {
      expected.current = result.raw;
      setStatus(dirty ? 'Lyrics draft saved on this device.' : '');
    } else {
      setStatus(result.conflict
        ? 'Draft changed in another tab. Copy your current edits before leaving.'
        : 'Couldn’t save this draft on this device. Copy your edits before leaving.');
    }
  }, [key, base, dirty, formData, pending]);

  const restore = () => {
    if (!canRestore || readString(key, null) !== pending) {
      setStatus('Draft changed in another tab. Reload to see the latest draft.');
      return;
    }
    setFormData(previous => ({ ...previous, ...draft.lyrics }));
    setPending(null);
  };

  const discard = () => {
    const result = storeEditDraft(key, expected.current, null);
    if (result.ok) {
      expected.current = null;
      setPending(null);
      setStatus('');
    } else {
      setStatus(result.conflict ? 'Draft changed in another tab. Reload to see the latest draft.' : 'Couldn’t remove the draft from this device.');
    }
  };

  return { pending, draft, status, canRestore, dirty, restore, discard,
    clearAfterSubmit: submitted => {
      const saved = readEditDraft(expected.current);
      if (key && pending === null && saved && sameLyrics(saved.lyrics, submitted)) discard();
    } };
}
