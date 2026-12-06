import { useEffect, useState } from 'react';
import { readString, writeString } from '../lib/storage';
import { generateJyutping } from '../utils/jyutping';

export default function useSongPronunciation(song) {
  const key = song?.slug ? `song-pronunciation:${song.slug}` : '';
  const source = song?.lyrics_chinese || '';
  const [selection, setSelection] = useState(null);
  const [result, setResult] = useState(null);
  const stored = key ? readString(key, 'pinyin') : 'pinyin';
  const mode = selection?.key === key ? selection.mode : stored === 'jyutping' ? 'jyutping' : 'pinyin';
  const current = result?.key === key && result.source === source ? result : null;
  useEffect(() => {
    if (mode !== 'jyutping' || !key) return;
    let cancelled = false;
    generateJyutping(source).then(lines => {
      if (!cancelled) setResult({ key, source, lines });
    }).catch(() => {
      if (!cancelled) setResult({ key, source, error: true });
    });
    return () => { cancelled = true; };
  }, [key, source, mode]);

  return {
    mode,
    label: mode === 'jyutping' ? 'Jyutping' : 'pinyin',
    loading: mode === 'jyutping' && !current,
    error: mode === 'jyutping' && Boolean(current?.error),
    lines: mode === 'jyutping' ? current?.lines?.map(line => line.text) || [] : (song?.lyrics_pinyin || '').split('\n'),
    syllables: mode === 'jyutping' ? current?.lines?.map(line => line.syllables) || [] : undefined,
    choose: mode => {
      setSelection({ key, mode });
      setResult(null);
      writeString(key, mode);
    },
  };
}
