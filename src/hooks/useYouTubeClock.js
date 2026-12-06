import { useCallback, useEffect, useRef, useState } from 'react';

let apiPromise;
/** Load the official YouTube IFrame API once. */
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    const script = document.createElement('script');
    const fail = () => {
      clearTimeout(timeout);
      apiPromise = undefined;
      script.remove();
      if (window.onYouTubeIframeAPIReady === onReady) window.onYouTubeIframeAPIReady = previous;
      reject(new Error('YouTube API failed to load'));
    };
    const onReady = () => {
      clearTimeout(timeout);
      previous?.();
      resolve(window.YT);
    };
    const timeout = setTimeout(fail, 15_000);
    window.onYouTubeIframeAPIReady = onReady;
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return apiPromise;
}

/**
 * A normal, compliant YouTube embed (the official player in its own box, nothing drawn over
 * it) exposed as a clock: `{ time, playing, ready, error, seek, toggle }`. Attach `containerRef`
 * to an empty div; the API replaces it with the iframe.
 */
export function useYouTubeClock(videoId, { autoplay = false } = {}) {
  const containerRef = useRef(null);
  const playerRef = useRef(null);
  const [state, setState] = useState({ time: 0, duration: 0, playing: false, ended: false, ready: false, error: false });

  useEffect(() => {
    if (!videoId || !containerRef.current) return;
    let cancelled = false;
    let timer;
    const slot = document.createElement('div');
    containerRef.current.replaceChildren(slot);
    setState({ time: 0, duration: 0, playing: false, ended: false, ready: false, error: false });
    loadYouTubeApi().then(YT => {
      if (cancelled) return;
      playerRef.current = new YT.Player(slot, {
        videoId, host: 'https://www.youtube-nocookie.com',
        width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, autoplay: autoplay ? 1 : 0, origin: window.location.origin },
        events: {
          onReady: () => !cancelled && setState(prev => ({ ...prev, ready: true })),
          onError: () => !cancelled && setState(prev => ({ ...prev, error: true })),
          onStateChange: event => !cancelled && setState(prev => ({ ...prev, playing: event.data === YT.PlayerState.PLAYING, ended: event.data === 0 })),
        },
      });
      // The API has no timeupdate event, so poll; 100ms keeps line changes feeling immediate.
      timer = setInterval(() => {
        const player = playerRef.current;
        if (player?.getCurrentTime) {
          const time = player.getCurrentTime(), duration = player.getDuration?.() || 0;
          setState(prev => prev.time === time && prev.duration === duration ? prev : { ...prev, time, duration });
        }
      }, 100);
    }).catch(() => !cancelled && setState(prev => ({ ...prev, error: true })));
    return () => {
      cancelled = true;
      clearInterval(timer);
      try { playerRef.current?.destroy(); } catch { /* already gone */ }
      playerRef.current = null;
    };
  }, [videoId, autoplay]);

  const seek = useCallback(seconds => {
    if (!Number.isFinite(seconds)) return;
    playerRef.current?.seekTo?.(Math.max(0, seconds), true);
    setState(prev => ({ ...prev, time: Math.max(0, seconds) }));
  }, []);
  const toggle = useCallback(() => {
    const player = playerRef.current;
    if (!player?.getPlayerState) return;
    if (player.getPlayerState() === 1) player.pauseVideo(); else player.playVideo();
  }, []);
  const pause = useCallback(() => playerRef.current?.pauseVideo?.(), []);
  const play = useCallback(() => playerRef.current?.playVideo?.(), []);
  return { ...state, containerRef, pause, play, seek, toggle };
}
