import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';

const artworkMemoryCache = new Map();

/**
 * Resolves a track's artwork URL safely for WebView display.
 * Prevents raw content:// URIs from breaking <img> rendering in WebView.
 * Utilizes AndroidMusicBridge.getAlbumArt for scoped storage thumbnail extraction on Android 10+.
 */
export function getTrackArtworkUrl(track) {
  if (!track) return DEFAULT_FALLBACK_COVER;

  // 1. Check in-memory cache
  const cacheKey = track.id || track.youtubeId || track.videoId;
  if (cacheKey && artworkMemoryCache.has(cacheKey)) {
    return artworkMemoryCache.get(cacheKey);
  }

  const isSvgFallback = (url) => typeof url === 'string' && url.startsWith('data:image/svg+xml');
  const rawCover = [track.cover, track.thumbnail, track.artwork, track.image]
    .find((val) => typeof val === 'string' && val.trim() && !isSvgFallback(val));

  // 2. Standard web/http/https or base64 data URL (excluding SVG placeholder)
  if (rawCover && (rawCover.startsWith('http://') || rawCover.startsWith('https://') || rawCover.startsWith('data:'))) {
    if (cacheKey) artworkMemoryCache.set(cacheKey, rawCover);
    return rawCover;
  }

  // 3. Android Native Bridge for ContentResolver Scoped Storage Extraction
  if (typeof window !== 'undefined' && window.AndroidMusicBridge && typeof window.AndroidMusicBridge.getAlbumArt === 'function') {
    const trackId = track.mediaStoreId || 0;
    const albumId = track.albumId || 0;
    if (trackId > 0 || albumId > 0) {
      try {
        const b64 = window.AndroidMusicBridge.getAlbumArt(trackId, albumId);
        if (b64 && b64.startsWith('data:image/')) {
          if (cacheKey) artworkMemoryCache.set(cacheKey, b64);
          track.cover = b64;
          return b64;
        }
      } catch (e) {
        console.warn('Native getAlbumArt error:', e);
      }
    }
  }

  // 4. Derive YouTube thumbnail for remote streamed tracks missing stored cover/thumbnail URLs
  const isLocalTrack = Boolean(track.isLocal || track.isDeviceTrack || String(track.id || '').startsWith('local_'));
  if (!isLocalTrack) {
    const ytId = String(track.youtubeId || track.videoId || (track.isYoutube ? track.id : '') || '').trim();
    if (/^[a-zA-Z0-9_-]{11}$/.test(ytId)) {
      const ytThumb = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
      if (cacheKey) artworkMemoryCache.set(cacheKey, ytThumb);
      return ytThumb;
    }
  }

  // 5. Safe consistent fallback cover
  return DEFAULT_FALLBACK_COVER;
}

export function clearArtworkCache() {
  artworkMemoryCache.clear();
}
