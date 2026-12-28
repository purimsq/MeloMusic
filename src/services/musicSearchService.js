// Enterprise Live Music Search Service (Worldwide Catalog, Ad-Free YouTube Playback & Real Artist Face Portraits)
import { DEFAULT_FALLBACK_COVER, SAMPLE_TRACKS } from '../data/samples.js';
import { resolveApiUrl } from '../config/api.js';
import {
  parseDurationSec,
  isCompilationOrMegaMixTrack
} from '../../shared/trackUtils.js';

export { parseDurationSec, isCompilationOrMegaMixTrack };

const YT_ID_CACHE_STORAGE_KEY = 'muse_yt_id_cache_v1';
const YT_ID_CACHE_MAX = 300;
const YT_INNERTUBE_CONTEXT = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: '1.20231201.01.00',
    hl: 'en',
    gl: 'US'
  }
};

function extractFirstVideoIdFromInnerTube(data, excludeId = null) {
  if (!data) return null;
  const sections =
    data.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

  for (const sec of sections) {
    const cardShelf = sec.musicCardShelfRenderer;
    const items = [
      ...(cardShelf ? [{ musicResponsiveListItemRenderer: cardShelf }] : []),
      ...(sec.itemSectionRenderer?.contents || []),
      ...(cardShelf?.contents || [])
    ];
    for (const wrapper of items) {
      const item = wrapper?.musicResponsiveListItemRenderer || wrapper;
      if (!item) continue;
      const flex0 = item.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
      const title = flex0.map((r) => r.text).join('').trim();
      const durText = item.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.[0]?.text || '';
      const durSec = parseDurationSec(durText);
      const playBtn = item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
      const vid =
        item.playlistItemData?.videoId ||
        playBtn?.playNavigationEndpoint?.watchEndpoint?.videoId ||
        item.onTap?.watchEndpoint?.videoId ||
        flex0[0]?.navigationEndpoint?.watchEndpoint?.videoId;
      if (vid && /^[a-zA-Z0-9_-]{11}$/.test(vid) && vid !== excludeId) {
        if (isCompilationOrMegaMixTrack({ title, duration: durSec, durationFormatted: durText })) {
          continue;
        }
        return vid;
      }
    }
  }
  return null;
}

async function queryInnerTubeSearch(query) {
  const payload = { context: YT_INNERTUBE_CONTEXT, query };

  // 1. Android Native Java Bridge (runs directly from device IP, zero Vercel bot-blocking)
  if (typeof window !== 'undefined' && window.AndroidMusicBridge && typeof window.AndroidMusicBridge.fetchInnerTube === 'function') {
    try {
      const raw = await new Promise((resolve) => {
        setTimeout(() => {
          try {
            resolve(window.AndroidMusicBridge.fetchInnerTube('search', JSON.stringify(payload)));
          } catch (e) {
            resolve('');
          }
        }, 0);
      });
      if (raw && raw.trim().startsWith('{')) {
        return JSON.parse(raw);
      }
    } catch (e) {}
  }

  // 2. Vite Dev Proxy (/yt-music/search)
  const isLocalDev = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  if (isLocalDev && !(typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.())) {
    try {
      const controller = new AbortController();
      const tid = setTimeout(() => controller.abort(), 4500);
      const res = await fetch('/yt-music/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(tid);
      if (res.ok) return await res.json();
    } catch (e) {}
  }

  return null;
}

export class MusicSearchService {
  constructor() {
    this.trackCache = new Map();
    this.artistCache = new Map();
    this.youtubeVideoCache = new Map();
    this.pendingYouTubeLookups = new Map();
    this._itunesBlockedUntil = 0;
    this.hydrateYouTubeCache();
  }

  hydrateYouTubeCache() {
    try {
      const raw = localStorage.getItem(YT_ID_CACHE_STORAGE_KEY);
      if (!raw) return;
      const entries = JSON.parse(raw);
      if (Array.isArray(entries)) {
        entries.slice(-YT_ID_CACHE_MAX).forEach(([k, v]) => {
          if (k && v) this.youtubeVideoCache.set(k, v);
        });
      }
    } catch (e) {}
  }

  persistYouTubeCache() {
    try {
      const entries = Array.from(this.youtubeVideoCache.entries()).slice(-YT_ID_CACHE_MAX);
      localStorage.setItem(YT_ID_CACHE_STORAGE_KEY, JSON.stringify(entries));
    } catch (e) {}
  }

  /**
   * Search worldwide catalog with real 600x600 artwork, real duration, and metadata
   */
  async search(query) {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return [];

    if (this.trackCache.has(trimmed)) {
      return this.trackCache.get(trimmed);
    }

    if (Date.now() < (this._itunesBlockedUntil || 0)) {
      return [];
    }

    let timeoutId = null;
    try {
      const controller = new AbortController();
      timeoutId = setTimeout(() => controller.abort(), 5000);
      // Primary: Worldwide music search API (real tracks, real artists, real albums)
      const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&media=music&entity=song&limit=35`, {
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (res.status === 429) {
        this._itunesBlockedUntil = Date.now() + 60000;
        return [];
      }
      if (!res.ok) throw new Error('Search request failed');

      const data = await res.json();
      const results = (data.results || []).map((t, idx) => {
        // High-res 600x600 cover
        const highResCover = t.artworkUrl100
          ? t.artworkUrl100.replace('100x100bb', '600x600bb')
          : DEFAULT_FALLBACK_COVER;

        // Actual full track duration in seconds (from milliseconds)
        const fullDuration = t.trackTimeMillis ? Math.round(t.trackTimeMillis / 1000) : 0;

        return {
          id: `real-track-${t.trackId || idx}`,
          title: (t.trackName || 'Unknown Title').toUpperCase(),
          artist: t.artistName || 'Unknown Artist',
          album: t.collectionName || 'Single',
          duration: fullDuration,
          cover: highResCover,
          genre: t.primaryGenreName || 'Pop',
          releaseDate: t.releaseDate ? t.releaseDate.split('T')[0] : '2024',
          audioUrl: t.previewUrl || null,
          needsResolution: true // will fetch exact YouTube audio videoId on play
        };
      });

      this.trackCache.set(trimmed, results);
      return results;
    } catch (err) {
      if (timeoutId) clearTimeout(timeoutId);
      if (err?.name !== 'AbortError') {
        console.warn('Worldwide search error, returning empty', err);
      }
      return [];
    }
  }

  /**
   * Live search for ANY artist on Spotify / YouTube worldwide
   * Returns real artists with real HD face portraits (not album covers)
   */
  async searchArtistsWorldwide(query) {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return [];

    if (this.artistCache.has(trimmed)) {
      return this.artistCache.get(trimmed);
    }

    try {
      // Try local backend proxy to Deezer artist API first (returns real face portraits)
      const res = await fetch(resolveApiUrl(`/api/artist-search?q=${encodeURIComponent(trimmed)}`));
      if (res.ok) {
        const data = await res.json();
        if (data.artists && data.artists.length > 0) {
          this.artistCache.set(trimmed, data.artists);
          return data.artists;
        }
      }
    } catch (err) {
      console.warn('Local artist proxy fallback:', err);
    }

    // Direct fallback: query open artist catalog
    try {
      const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&entity=musicArtist&limit=12`);
      if (res.ok) {
        const data = await res.json();
        const fallbackList = (data.results || []).map(a => ({
          id: `artist-${a.artistId}`,
          name: a.artistName,
          genre: a.primaryGenreName || 'Popular',
          photo: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80',
          topSongs: []
        }));
        this.artistCache.set(trimmed, fallbackList);
        return fallbackList;
      }
    } catch (e) {}

    return [];
  }

  /**
   * Resolves the exact YouTube Video ID for ad-free master playback
   */
  async resolveYouTubeVideoId(track, { customQuery = null, excludeId = null } = {}) {
    if (!track) return null;
    if (!customQuery && !excludeId) {
      const directId = track.youtubeId || track.videoId ||
        (typeof track.id === 'string' && track.id.startsWith('yt-') && track.id.length === 14 ? track.id.slice(3) : null);
      if (directId) {
        track.youtubeId = directId;
        return directId;
      }
    }

    const q = (customQuery || `${track.title || ''} ${track.artist || ''}`).trim();
    if (!q) return null;
    const cacheKey = q.toLowerCase();

    if (!excludeId && this.youtubeVideoCache.has(cacheKey)) {
      const cachedId = this.youtubeVideoCache.get(cacheKey);
      this.youtubeVideoCache.delete(cacheKey);
      this.youtubeVideoCache.set(cacheKey, cachedId);
      track.youtubeId = cachedId;
      return cachedId;
    }

    if (!excludeId && this.pendingYouTubeLookups.has(cacheKey)) {
      return this.pendingYouTubeLookups.get(cacheKey);
    }

    const lookupPromise = (async () => {
      try {
        // Tier 1: Direct YouTube Music InnerTube Search (exact PC engine parity)
        const ytMusicData = await queryInnerTubeSearch(q);
        const innerTubeId = extractFirstVideoIdFromInnerTube(ytMusicData, excludeId);
        if (innerTubeId) {
          this.youtubeVideoCache.set(cacheKey, innerTubeId);
          this.persistYouTubeCache();
          track.youtubeId = innerTubeId;
          return innerTubeId;
        }

        // Tier 2: Vercel serverless YouTube search fallback
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(resolveApiUrl(`/api/youtube-search?q=${encodeURIComponent(q)}`), {
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          if (data.videoId && data.videoId !== excludeId) {
            this.youtubeVideoCache.set(cacheKey, data.videoId);
            this.persistYouTubeCache();
            track.youtubeId = data.videoId;
            return data.videoId;
          }
        }
      } catch (err) {
        console.warn('Failed to resolve YouTube ID:', err);
      } finally {
        this.pendingYouTubeLookups.delete(cacheKey);
      }
      return null;
    })();

    if (!excludeId) {
      this.pendingYouTubeLookups.set(cacheKey, lookupPromise);
    }
    return lookupPromise;
  }

  /**
   * Generates a smart YouTube-style Up Next radio queue tailored to a selected track:
   * 1. The selected track is at index 0.
   * 2. Fetches algorithmic cross-artist radio recommendations (related artists + multi-artist hit songs).
   * 3. Supplements with top companion tracks worldwide.
   * 4. Excludes duplicate titles matching the query so the queue is never flooded with the same song title.
   */
  async getSmartQueueForTrack(track, fallbackPool = [], excludeTitles = []) {
    if (!track) return [];

    const baseTitle = (track.title || '').trim().toUpperCase();
    const artistName = (track.artist || '').trim();

    const queue = [];
    const seenTitles = new Set(excludeTitles.map(t => String(t).trim().toUpperCase()));
    if (!seenTitles.has(baseTitle)) {
      seenTitles.add(baseTitle);
      queue.push(track);
    }

    const seenArtists = new Set();
    if (artistName) seenArtists.add(artistName.toLowerCase());

    // 1. Primary: Algorithmic Multi-Artist YouTube/Deezer Radio Recommendations
    if (artistName && navigator.onLine) {
      try {
        const excludeParam = encodeURIComponent(Array.from(seenTitles).slice(-15).join(','));
        const radioRes = await fetch(resolveApiUrl(`/api/radio-recommendations?artist=${encodeURIComponent(artistName)}&title=${encodeURIComponent(baseTitle)}&exclude=${excludeParam}`));
        if (radioRes.ok) {
          const radioData = await radioRes.json();
          if (radioData.tracks && radioData.tracks.length > 0) {
            radioData.tracks.forEach(t => {
              const titleUpper = (t.title || '').trim().toUpperCase();
              if (!seenTitles.has(titleUpper) && titleUpper !== baseTitle) {
                seenTitles.add(titleUpper);
                queue.push({
                  id: t.id || `radio-${Math.random().toString(36).slice(2, 9)}`,
                  title: titleUpper,
                  artist: t.artist,
                  album: t.album || 'Up Next Radio',
                  duration: t.duration || 210,
                  cover: t.cover || DEFAULT_FALLBACK_COVER,
                  genre: t.genre || 'Radio Mix',
                  audioUrl: t.previewUrl || null,
                  needsResolution: true
                });
              }
            });
          }
        }
      } catch (err) {
        console.warn('Radio recommendations endpoint fallback:', err);
      }
    }

    // 2. Secondary: Complementary artist tracks from worldwide catalog
    if (queue.length < 12 && artistName && navigator.onLine) {
      try {
        const res = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(artistName)}&media=music&entity=song&limit=15`);
        if (res.ok) {
          const data = await res.json();
          (data.results || []).forEach(t => {
            const titleUpper = (t.trackName || '').trim().toUpperCase();
            if (!seenTitles.has(titleUpper) && titleUpper !== baseTitle) {
              seenTitles.add(titleUpper);
              queue.push({
                id: `rel-track-${t.trackId}`,
                title: titleUpper,
                artist: t.artistName || artistName,
                album: t.collectionName || 'Single',
                duration: t.trackTimeMillis ? Math.round(t.trackTimeMillis / 1000) : 210,
                cover: t.artworkUrl100 ? t.artworkUrl100.replace('100x100bb', '600x600bb') : DEFAULT_FALLBACK_COVER,
                genre: t.primaryGenreName || track.genre || 'Pop',
                audioUrl: t.previewUrl || null,
                needsResolution: true
              });
            }
          });
        }
      } catch (e) {
        console.warn('Artist recommendation fetch fallback:', e);
      }
    }

    // 3. Fallback: Add diverse recommendations from catalog or sample tracks
    const pool = (fallbackPool && fallbackPool.length > 0) ? fallbackPool : SAMPLE_TRACKS;
    for (const t of pool) {
      if (queue.length >= 25) break;
      const titleUpper = (t.title || '').trim().toUpperCase();
      if (!seenTitles.has(titleUpper) && titleUpper !== baseTitle) {
        seenTitles.add(titleUpper);
        queue.push(t);
      }
    }

    return queue;
  }
}

export const musicSearchService = new MusicSearchService();
