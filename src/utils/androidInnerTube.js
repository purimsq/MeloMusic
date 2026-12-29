// Non-blocking Android InnerTube bridge helper (avoids stalling WebView JS main thread during network fetches)

const pendingInnerTubeRequests = new Map();
let reqSeq = 0;

function ensureResolverInstalled() {
  if (typeof window === 'undefined' || window.__museResolveInnerTube) return;
  window.__museResolveInnerTube = (reqId, rawText) => {
    const entry = pendingInnerTubeRequests.get(reqId);
    if (!entry) return;
    pendingInnerTubeRequests.delete(reqId);
    clearTimeout(entry.timer);
    entry.resolve(typeof rawText === 'string' ? rawText : '');
  };
}

/**
 * Calls AndroidMusicBridge.fetchInnerTubeAsync off the WebView JS thread when available,
 * returning parsed JSON or null on timeout/error.
 */
export async function callAndroidInnerTube(endpoint, payload, timeoutMs = 8500) {
  if (typeof window === 'undefined' || !window.AndroidMusicBridge) return null;
  const serialized = JSON.stringify(payload || {});

  if (typeof window.AndroidMusicBridge.fetchInnerTubeAsync === 'function') {
    ensureResolverInstalled();
    const reqId = `it_${++reqSeq}_${Date.now()}`;
    const raw = await new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingInnerTubeRequests.delete(reqId);
        resolve('');
      }, Math.max(4000, timeoutMs));
      pendingInnerTubeRequests.set(reqId, { resolve, timer });
      try {
        window.AndroidMusicBridge.fetchInnerTubeAsync(reqId, endpoint, serialized);
      } catch {
        clearTimeout(timer);
        pendingInnerTubeRequests.delete(reqId);
        resolve('');
      }
    });
    if (raw && raw.trim().startsWith('{')) {
      return JSON.parse(raw);
    }
    return null;
  }

  if (typeof window.AndroidMusicBridge.fetchInnerTube === 'function') {
    const raw = await new Promise((resolve) => {
      setTimeout(() => {
        try {
          resolve(window.AndroidMusicBridge.fetchInnerTube(endpoint, serialized));
        } catch {
          resolve('');
        }
      }, 0);
    });
    if (raw && raw.trim().startsWith('{')) {
      return JSON.parse(raw);
    }
  }
  return null;
}

