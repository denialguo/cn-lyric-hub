import { useEffect, useState } from 'react';
import { readSavedSongs, SAVED_SONGS_KEY, SAVED_SONGS_EVENT } from '../lib/savedSongs';

export function useSavedSongs() {
  const [songs, setSongs] = useState(readSavedSongs);
  useEffect(() => {
    const refresh = event => {
      if (event.type !== 'storage' || event.key === SAVED_SONGS_KEY || event.key === null) setSongs(readSavedSongs());
    };
    window.addEventListener('storage', refresh);
    window.addEventListener(SAVED_SONGS_EVENT, refresh);
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener(SAVED_SONGS_EVENT, refresh); };
  }, []);
  return songs;
}
