// PC Party & Vibe Mix Engine Adapter (delegates to shared/mixCore.js)
import { CURATED_ARTISTS } from '../data/curatedArtists.js';
import { youtubeMusicService } from './youtubeMusicService.js';
import { playerStore } from './playerStore.js';
import { isCompilationOrMegaMixTrack } from '../../../shared/trackUtils.js';
import {
  DEFAULT_MIX_CROSSFADE_SEC,
  MIX_GENRES,
  FLOW_STYLES,
  MIX_QUICK_PRESETS,
  computeMixStats,
  inferGenresFromArtists as sharedInferGenres,
  suggestArtistsForGenres as sharedSuggestArtists,
  suggestMashupPairings as sharedSuggestMashups,
  estimateTrackEnergy,
  sequenceMixFlow as sharedSequenceMixFlow,
  MixEngineCore
} from '../../../shared/mixCore.js';

export {
  DEFAULT_MIX_CROSSFADE_SEC,
  MIX_GENRES,
  FLOW_STYLES,
  MIX_QUICK_PRESETS,
  computeMixStats,
  estimateTrackEnergy
};

export function inferGenresFromArtists(selectedArtists = []) {
  return sharedInferGenres(selectedArtists, CURATED_ARTISTS);
}

export function suggestArtistsForGenres(selectedGenreIds = [], catalog = CURATED_ARTISTS) {
  return sharedSuggestArtists(selectedGenreIds, catalog);
}

export function suggestMashupPairings(selectedArtists = [], selectedGenres = []) {
  return sharedSuggestMashups(selectedArtists, selectedGenres, CURATED_ARTISTS);
}

export function sequenceMixFlow(rawCandidates = [], config = {}) {
  return sharedSequenceMixFlow(rawCandidates, {
    catalog: CURATED_ARTISTS,
    isSongLiked: (t) => Boolean(playerStore.isLiked?.(t)),
    isCompilation: (t) => isCompilationOrMegaMixTrack(t),
    getArtwork: (t) => t?.cover || t?.thumbnail || '',
    ...config
  });
}

export const desktopMixEngine = new MixEngineCore({
  catalog: CURATED_ARTISTS,
  sampleTracks: [],
  searchTracks: (q, filter) => youtubeMusicService.search(q, filter),
  isCompilation: (t) => isCompilationOrMegaMixTrack(t),
  getLikedSongs: () => playerStore.getLikedSongs?.() || [],
  getRecentHistory: () => playerStore.getRecentActivity?.() || [],
  isSongLiked: (t) => Boolean(playerStore.isLiked?.(t)),
  getArtwork: (t) => t?.cover || t?.thumbnail || ''
});

