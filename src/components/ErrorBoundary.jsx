import React from 'react';
import { isChunkError, reloadOnce } from '../lib/chunkRecovery';

/**
 * Last line of defence. There was no boundary anywhere, so any render-time throw
 * blanked the page with nothing in the UI to explain it — and the most likely
 * source was a corrupt localStorage value read during ThemeProvider's
 * initialisation, which no amount of reloading would clear.
 *
 * Must be a class: there is still no hook equivalent of componentDidCatch.
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Unhandled render error:', error, info?.componentStack);
    // A stale tab after a deploy: reload once for the new build (guarded against loops).
    if (isChunkError(error)) reloadOnce();
  }

  handleReset = () => {
    // Preferences are the most likely culprit and the cheapest thing to lose.
    try {
      localStorage.clear();
    } catch {
      /* storage may be denied outright */
    }
    window.location.assign('/');
  };

  render() {
    if (!this.state.error) return this.props.children;
    const stale = isChunkError(this.state.error);

    // Plain anchors, not router links: the router itself may be what failed.
    const link = 'inline-flex min-h-11 items-center rounded-full bg-slate-800 px-5 text-slate-200 font-medium hover:bg-slate-700 transition-colors';
    return (
      <div role="alert" className="min-h-screen bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-bold text-white mb-3">{stale ? 'CN Lyrics just updated' : 'Something went wrong'}</h1>
          <p className="text-slate-400 mb-8">
            {stale
              ? 'A newer version is available. Reload to continue.'
              : 'This page hit an unexpected problem. Reloading usually fixes it, or you can head back and keep browsing.'}
          </p>
          <div className="flex flex-wrap gap-3 justify-center">
            <button
              onClick={() => window.location.reload()}
              className="inline-flex min-h-11 items-center bg-primary text-white font-bold px-5 rounded-full hover:opacity-90 transition-opacity"
            >
              Reload
            </button>
            <a href="/" className={link}>Home</a>
            <a href="/?tab=all#song-search" className={link}>Search</a>
          </div>
          {!stale && (
            <button onClick={this.handleReset} className="mt-6 min-h-11 px-3 text-xs text-slate-500 hover:text-slate-300 underline">
              Still broken? Reset saved settings on this device
            </button>
          )}
          {import.meta.env.DEV && (
            <pre className="mt-8 text-left text-xs text-red-400 bg-slate-900 p-4 rounded-lg overflow-auto max-h-48">
              {String(this.state.error?.stack || this.state.error)}
            </pre>
          )}
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
