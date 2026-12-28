// Mobile Adaptive Taste Engine Adapter (delegates to shared/tasteCore.js)
import { Storage } from './storage.js';
import { ARTISTS } from '../data/artists.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import {
  getCanonicalTrackKey,
  extractPrimaryArtist
} from '../../shared/trackUtils.js';
import {
  TASTE_PROFILE_KEY,
  ON_REPEAT_LIMIT,
  TasteEngineCore,
  arrangeOnRepeatSequence as sharedArrangeOnRepeat
} from '../../shared/tasteCore.js';

export {
  TASTE_PROFILE_KEY,
  getCanonicalTrackKey,
  extractPrimaryArtist
};

export function arrangeOnRepeatSequence(scoredItems, limit = ON_REPEAT_LIMIT) {
  return sharedArrangeOnRepeat(scoredItems, limit, DEFAULT_FALLBACK_COVER);
}

export const tasteEngine = new TasteEngineCore({
  storageKey: TASTE_PROFILE_KEY,
  fallbackCover: DEFAULT_FALLBACK_COVER,
  getLikedSongs: () => Storage.getLikedSongs?.() || [],
  getRecentHistory: () => Storage.getRecentHistory?.() || [],
  getPlaylists: () => Storage.getPlaylists?.() || [],
  getFavoriteArtists: () => Storage.getFavoriteArtists?.() || [],
  getArtistMetadataCache: () => Storage.getArtistMetadataCache?.() || {},
  isSongLiked: (t) => Boolean(Storage.isSongLiked?.(t)),
  getCuratedArtists: () => ARTISTS,
  getDeviceId: () => {
    try {
      return Storage.getDeviceId?.() || localStorage.getItem('muse_device_id') || 'mobile-default';
    } catch {
      return 'mobile-default';
    }
  },
  scheduleCloudSync: () => Storage.scheduleCloudSync?.(),
  onProfileChanged: () => {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('melo-taste-changed'));
    }
  },
  onForYouUnlocked: () => {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('melo-toast', {
        detail: { message: 'Your "For You" mix is now ready in Library', isSuccess: true }
      }));
    }
  }
});

if (typeof window !== 'undefined') {
  window.addEventListener('melo-liked-changed', (e) => {
    if (e?.detail?.track) {
      tasteEngine.recordLikeChange(e.detail.track, Boolean(e.detail.isLiked));
    }
  });
  window.addEventListener('melo-session-cleared', () => {
    tasteEngine.resetSessionCache();
  });
  window.addEventListener('melo-cloud-taste', (e) => {
    if (e?.detail && typeof e.detail === 'object') {
      tasteEngine.mergeFromCloud(e.detail);
    }
  });
  window.addEventListener('melo-artists-changed', (e) => {
    const nextIds = Array.isArray(e?.detail?.artistIds) ? e.detail.artistIds : (Storage.getFavoriteArtists?.() || []);
    const added = Array.isArray(e?.detail?.addedArtists) ? e.detail.addedArtists : [];
    tasteEngine.syncSelectedArtists(nextIds, added);
  });
}
