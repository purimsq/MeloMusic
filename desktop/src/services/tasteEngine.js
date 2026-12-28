// PC Adaptive Taste Engine Adapter (delegates to shared/tasteCore.js)
import { playerStore, getOrCreateDesktopDeviceId } from './playerStore.js';
import { CURATED_ARTISTS } from '../data/curatedArtists.js';
import {
  getCanonicalTrackKey,
  extractPrimaryArtist
} from '../../../shared/trackUtils.js';
import {
  TASTE_PROFILE_KEY,
  ON_REPEAT_LIMIT,
  TasteEngineCore,
  arrangeOnRepeatSequence as sharedArrangeOnRepeat
} from '../../../shared/tasteCore.js';

export {
  TASTE_PROFILE_KEY,
  getCanonicalTrackKey,
  extractPrimaryArtist
};

const PC_FALLBACK_COVER = 'https://images.unsplash.com/photo-1614613535708-5e7f61d40a8a?auto=format&fit=crop&w=400&q=80';

function getStoredFavoriteArtists() {
  try {
    const raw = localStorage.getItem('muse_pc_favorite_artists');
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function arrangeOnRepeatSequence(scoredItems, limit = ON_REPEAT_LIMIT) {
  return sharedArrangeOnRepeat(scoredItems, limit, PC_FALLBACK_COVER);
}

export const desktopTasteEngine = new TasteEngineCore({
  storageKey: TASTE_PROFILE_KEY,
  fallbackCover: PC_FALLBACK_COVER,
  getLikedSongs: () => playerStore.getLikedSongs?.() || [],
  getRecentHistory: () => playerStore.getRecentActivity?.() || [],
  getPlaylists: () => playerStore.getPlaylists?.() || [],
  getFavoriteArtists: () => getStoredFavoriteArtists(),
  isSongLiked: (t) => Boolean(playerStore.isLiked?.(t)),
  getCuratedArtists: () => CURATED_ARTISTS,
  getDeviceId: () => getOrCreateDesktopDeviceId(),
  scheduleCloudSync: () => playerStore.scheduleCloudSync?.(),
  onProfileChanged: () => {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('muse-pc-taste-changed'));
    }
  },
  onForYouUnlocked: () => {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('muse-pc-toast', {
        detail: { message: 'Your "For You" mix is now ready in Library' }
      }));
    }
  }
});

if (typeof window !== 'undefined') {
  window.addEventListener('melo-pc-liked-changed', (e) => {
    if (e?.detail?.track) {
      desktopTasteEngine.recordLikeChange(e.detail.track, Boolean(e.detail.isLiked));
    }
  });
}

