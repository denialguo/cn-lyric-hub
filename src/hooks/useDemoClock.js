import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A stand-in for the YouTube clock with the same shape, for the built-in demo (which has no
 * video): `{ time, playing, ready, error, seek, toggle, duration }`.
 */
export function useDemoClock(duration) {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const last = useRef(0);

  useEffect(() => {
    if (!playing) return;
    last.current = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const step = (now - last.current) / 1000;
      last.current = now;
      setTime(previous => {
        const next = previous + step;
        if (next >= duration) { setPlaying(false); return duration; }
        return next;
      });
    }, 50);
    return () => clearInterval(timer);
  }, [playing, duration]);

  const seek = useCallback(seconds => setTime(Math.min(duration, Math.max(0, seconds))), [duration]);
  const toggle = useCallback(() => setPlaying(value => {
    if (!value && time >= duration) setTime(0);
    return !value;
  }), [time, duration]);
  return { time, playing, ready: true, error: false, seek, toggle, duration };
}
