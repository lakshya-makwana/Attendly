/**
 * Recovery from page files (lazy-loaded chunks) that fail to download.
 *
 * After a deployment, an app still running the previous index.html may ask for chunk names that no longer
 * exist; a reload fetches the new index.html (the service worker loads navigations network-first).
 * The cooldown guarantees there is never a reload loop when the network is simply unavailable.
 */
const AUTO_RELOAD_KEY = 'attendly_chunk_reload_at';
export const AUTO_RELOAD_COOLDOWN_MS = 30000;

const CHUNK_ERROR_PATTERN =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError|Loading chunk \S+ failed/i;

export const isChunkLoadError = (error) => CHUNK_ERROR_PATTERN.test(String(error?.message || error || ''));

/**
 * Decides whether an automatic reload is allowed now (at most one per cooldown) and records it.
 * `storage` and `now` are injectable for tests.
 */
export const claimAutomaticReload = (storage = globalThis.sessionStorage, now = Date.now()) => {
  try {
    const last = Number(storage.getItem(AUTO_RELOAD_KEY) || 0);
    if (now - last < AUTO_RELOAD_COOLDOWN_MS) return false;
    storage.setItem(AUTO_RELOAD_KEY, String(now));
    return true;
  } catch {
    return false; // storage unavailable: never risk a loop
  }
};

export const tryAutomaticReload = () => {
  if (!claimAutomaticReload()) return false;
  window.location.reload();
  return true;
};

/** User-initiated reload: asks the service worker to check for an update first, then reloads. */
export const reloadApp = async () => {
  try {
    const registration = await navigator.serviceWorker?.getRegistration?.();
    await registration?.update();
  } catch {
    // ignore: reloading is still the right thing to do
  }
  window.location.reload();
};
