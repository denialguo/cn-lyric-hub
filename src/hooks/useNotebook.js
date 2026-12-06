import { useEffect, useState } from 'react';
import { readNotebook, NOTEBOOK_KEY, NOTEBOOK_EVENT } from '../lib/notebook';

export function useNotebook() {
  const [state, setState] = useState(readNotebook);
  useEffect(() => {
    const refresh = event => {
      if (event.type !== 'storage' || event.key === NOTEBOOK_KEY || event.key === null) setState(readNotebook());
    };
    window.addEventListener('storage', refresh);
    window.addEventListener(NOTEBOOK_EVENT, refresh);
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener(NOTEBOOK_EVENT, refresh); };
  }, []);
  return state;
}
