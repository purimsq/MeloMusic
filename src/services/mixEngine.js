// Mobile Party & Vibe Mix Engine Adapter (delegates to shared/mixCore.js)
import { ARTISTS } from '../data/artists.js';
import { SAMPLE_TRACKS } from '../data/samples.js';
import { musicSearchService } from './musicSearchService.js';
import { homeFeedService } from './homeFeedService.js';
import { Storage } from './storage.js';
import { getTrackArtworkUrl } from './artworkService.js';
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
} from '../../shared/mixCore.js';

export {
  DEFAULT_MIX_CROSSFADE_SEC,
  MIX_GENRES,
  FLOW_STYLES,
  MIX_QUICK_PRESETS,
  computeMixStats,
  estimateTrackEnergy
};

export function inferGenresFromArtists(selectedArtists = []) {
  return sharedInferGenres(selectedArtists, ARTISTS);
}

export function suggestArtistsForGenres(selectedGenreIds = [], catalog = ARTISTS) {
  return sharedSuggestArtists(selectedGenreIds, catalog);
}

export function suggestMashupPairings(selectedArtists = [], selectedGenres = []) {
  return sharedSuggestMashups(selectedArtists, selectedGenres, ARTISTS);
}

export function sequenceMixFlow(rawCandidates = [], config = {}) {
  return sharedSequenceMixFlow(rawCandidates, {
    catalog: ARTISTS,
    isSongLiked: (t) => Boolean(Storage.isSongLiked?.(t)),
    isCompilation: (t) => Boolean(musicSearchService.isCompilationOrMegaMixTrack?.(t)),
    getArtwork: (t) => getTrackArtworkUrl(t),
    ...config
  });
}

export const mixEngine = new MixEngineCore({
  catalog: ARTISTS,
  sampleTracks: SAMPLE_TRACKS,
  searchTracks: (q, filter) => homeFeedService.searchYTMusic(q, filter),
  isCompilation: (t) => Boolean(musicSearchService.isCompilationOrMegaMixTrack?.(t)),
  getLikedSongs: () => Storage.getLikedSongs?.() || [],
  getRecentHistory: () => Storage.getRecentHistory?.() || [],
  isSongLiked: (t) => Boolean(Storage.isSongLiked?.(t)),
  getArtwork: (t) => getTrackArtworkUrl(t)
});
