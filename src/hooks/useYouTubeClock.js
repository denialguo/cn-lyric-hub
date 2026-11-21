import { useCallback, useEffect, useRef, useState } from 'react';

let apiPromise;
/** Load the official YouTube IFrame API once. */
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT); };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => { apiPromise = undefined; reject(new Error('YouTube API failed to load')); };
    document.head.appendChild(script);
  });
  return apiPromise;
}

/**
 * A normal, compliant YouTube embed (the official player in its own box, nothing drawn over
 * it) exposed as a clock: `{ time, playing, ready, error, seek, toggle }`. Attach `containerRef`
 * to an empty div; the API replaces it with the iframe.
 */
export function useYouTubeClock(videoId) {
  const containerRef = useRef(null);
  const playerRef = useRef(null);
  const [state, setState] = useState({ time: 0, playing: false, ready: false, error: false });

  useEffect(() => {
    if (!videoId || !containerRef.current) return;
    let cancelled = false;
    let timer;
    const slot = document.createElement('div');
    containerRef.current.replaceChildren(slot);
    setState({ time: 0, playing: false, ready: false, error: false });
    loadYouTubeApi().then(YT => {
      if (cancelled) return;
      playerRef.current = new YT.Player(slot, {
        videoId, host: 'https://www.youtube-nocookie.com',
        width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, origin: window.location.origin },
        events: {
          onReady: () => !cancelled && setState(prev => ({ ...prev, ready: true })),
          onError: () => !cancelled && setState(prev => ({ ...prev, error: true })),
          onStateChange: event => !cancelled && setState(prev => ({ ...prev, playing: event.data === YT.PlayerState.PLAYING })),
        },
      });
      // The API has no timeupdate event, so poll; 100ms keeps line changes feeling immediate.
      timer = setInterval(() => {
        const player = playerRef.current;
        if (player?.getCurrentTime) setState(prev => ({ ...prev, time: player.getCurrentTime() }));
      }, 100);
    }).catch(() => !cancelled && setState(prev => ({ ...prev, error: true })));
    return () => {
      cancelled = true;
      clearInterval(timer);
      try { playerRef.current?.destroy(); } catch { /* already gone */ }
      playerRef.current = null;
    };
  }, [videoId]);

  const seek = useCallback(seconds => {
    playerRef.current?.seekTo?.(Math.max(0, seconds), true);
    setState(prev => ({ ...prev, time: Math.max(0, seconds) }));
  }, []);
  const toggle = useCallback(() => {
    const player = playerRef.current;
    if (!player?.getPlayerState) return;
    if (player.getPlayerState() === 1) player.pauseVideo(); else player.playVideo();
  }, []);
  return { ...state, containerRef, seek, toggle };
}
