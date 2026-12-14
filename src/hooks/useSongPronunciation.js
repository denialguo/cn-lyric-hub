import { useEffect, useState } from 'react';
import { readString, removeKeys, writeString } from '../lib/storage';
import { generateJyutping } from '../utils/jyutping';

export default function useSongPronunciation(song, recording) {
  const key = song?.slug ? `song-pronunciation:${song.slug}` : '';
  const source = song?.lyrics_chinese || '';
  const [selection, setSelection] = useState(null);
  const [result, setResult] = useState(null);
  const stored = selection?.key === key ? selection.mode : readString(key, '');
  const fallback = recording?.mode ?? 'pinyin';
  const mode = stored === 'jyutping' || stored === 'pinyin' ? stored : fallback;
  const checked = recording?.checked;
  const current = result?.key === key && result.source === source ? result : null;
  useEffect(() => {
    if (mode !== 'jyutping' || !key) return;
    let cancelled = false;
    generateJyutping(source, checked).then(lines => {
      if (!cancelled) setResult({ key, source, lines });
    }).catch(() => {
      if (!cancelled) setResult({ key, source, error: true });
    });
    return () => { cancelled = true; };
  }, [key, source, mode, checked]);

  return {
    mode,
    label: mode === 'jyutping' ? 'Jyutping' : 'pinyin',
    loading: mode === 'jyutping' && !current,
    error: mode === 'jyutping' && Boolean(current?.error),
    lines: mode === 'jyutping' ? current?.lines?.map(line => line.text) || [] : (song?.lyrics_pinyin || '').split('\n'),
    syllables: mode === 'jyutping' ? current?.lines?.map(line => line.syllables) || [] : undefined,
    overridden: mode !== fallback,
    choose: next => {
      const preference = next === fallback ? '' : next;
      setSelection({ key, mode: preference });
      if (preference) writeString(key, preference);
      else removeKeys(key);
    },
  };
}
