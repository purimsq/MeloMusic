// Centralized Cloud API Endpoint Resolver for MUSE Desktop PC
export const VERCEL_PRODUCTION_URL = 'https://melo-music-azure.vercel.app';

export function resolveApiUrl(path) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;

  // When running inside Electron or outside dev server:
  // Route all /api requests to the live Vercel production backend!
  if (typeof window !== 'undefined') {
    const isElectron = !!window.electronAPI?.isElectron || !!window.navigator?.userAgent?.includes?.('Electron');
    const isExternal = window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';

    if (isElectron || isExternal || !window.location.port) {
      return `${VERCEL_PRODUCTION_URL}${cleanPath}`;
    }
  }

  return cleanPath;
}

/**
 * Resolves stored Backblaze/Firebase profile avatar URLs across Electron, Vercel, and PC Vite dev (port 5174).
 */
export function resolveAvatarUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return '';

  if (clean.startsWith('/api/avatar')) {
    return resolveApiUrl(clean);
  }

  const prodPrefix = `${VERCEL_PRODUCTION_URL}/api/avatar`;
  if (typeof window !== 'undefined' && clean.startsWith(prodPrefix)) {
    const isElectron = !!window.electronAPI?.isElectron || !!window.navigator?.userAgent?.includes?.('Electron');
    const isLocalViteDev =
      !isElectron &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      Boolean(window.location.port);
    if (isLocalViteDev) {
      return clean.slice(VERCEL_PRODUCTION_URL.length);
    }
  }

  return clean;
}
