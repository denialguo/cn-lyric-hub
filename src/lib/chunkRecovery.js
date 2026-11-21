/**
 * After a deploy, a tab still running the old HTML asks for chunk files that no longer exist.
 * The fix is to reload once to pick up the new build; the guard stops that becoming a loop.
 */
const CHUNK_ERROR = /(failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|loading chunk [\w-]+ failed|chunkloaderror)/i;
export const RELOAD_KEY = 'chunk_reload_at';
export const RELOAD_WINDOW_MS = 60_000;

export const isChunkError = error => CHUNK_ERROR.test(String(error?.message ?? error ?? '')) || error?.name === 'ChunkLoadError';

/** True if we have not already auto-reloaded within the window. `lastReloadAt` is a ms timestamp or null. */
export const mayAutoReload = (lastReloadAt, now = Date.now()) =>
  !Number.isFinite(lastReloadAt) || now - lastReloadAt > RELOAD_WINDOW_MS;

/** Reload once for a chunk failure. Returns true if a reload was started. Storage failures count as "don't reload". */
export function reloadOnce(storage = globalThis.sessionStorage, reload = () => globalThis.location.reload(), now = Date.now()) {
  try {
    const last = Number(storage.getItem(RELOAD_KEY));
    if (!mayAutoReload(storage.getItem(RELOAD_KEY) === null ? null : last, now)) return false;
    storage.setItem(RELOAD_KEY, String(now));
  } catch { return false; }
  reload();
  return true;
}
