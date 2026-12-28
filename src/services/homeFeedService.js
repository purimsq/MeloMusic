// Scalable Home Feed, Official Artist Profile & Album Service for MUSE Mobile (Mirrors Desktop YouTubeMusicService)
import { ARTISTS } from '../data/artists.js';
import { SAMPLE_TRACKS, DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { generateCuratedMixes } from '../data/mixGenerator.js';
import { musicSearchService, isCompilationOrMegaMixTrack } from './musicSearchService.js';
import { Storage } from './storage.js';
import { tasteEngine } from './tasteEngine.js';

const YT_CLIENT_CONTEXT = {
  client: {
    clientName: 'WEB_REMIX',
    clientVersion: '1.20231201.01.00',
    hl: 'en',
    gl: 'US'
  }
};

class HomeFeedService {
  constructor() {
    this.cachedFeed = null;
    this.cachedArtistKey = '';
    this.moodCache = new Map();
    this.searchCache = new Map();
    this.suggestionsCache = new Map();
    this.artistTracksCache = new Map();
    this.artistProfileCache = new Map();
    this.albumCache = new Map();
    this.radioCache = new Map();
    this.playlistSearchCache = new Map();
    this.remotePlaylistCache = new Map();
  }

  resolveArtistObjects(favoriteArtistIds = []) {
    const metaCache = Storage.getArtistMetadataCache();
    const curatedById = new Map(ARTISTS.map(a => [String(a.id).toLowerCase(), a]));
    const curatedByName = new Map(ARTISTS.map(a => [String(a.name).toLowerCase(), a]));
    const selected = [];
    const seenKeys = new Set();

    (favoriteArtistIds || []).forEach(entry => {
      if (!entry) return;
      if (typeof entry === 'object' && (entry.id || entry.name)) {
        const key = String(entry.id || entry.name).toLowerCase();
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        const curated = curatedById.get(key) || curatedByName.get(String(entry.name || '').toLowerCase());
        selected.push({
          id: entry.id || curated?.id || key,
          name: entry.name || curated?.name || 'Artist',
          genre: entry.genre || curated?.genre || 'Artist',
          photo: entry.photo || curated?.photo || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=400&q=80',
          topSongs: (Array.isArray(entry.topSongs) && entry.topSongs.length > 0) ? entry.topSongs : (curated?.topSongs || [])
        });
        return;
      }

      const rawId = String(entry);
      const lower = rawId.toLowerCase();
      if (seenKeys.has(lower)) return;
      seenKeys.add(lower);

      const curated = curatedById.get(lower) || curatedByName.get(lower);
      if (curated) {
        selected.push(curated);
        return;
      }

      const cached = metaCache[rawId] || Object.values(metaCache).find(m => String(m?.id || '').toLowerCase() === lower);
      if (cached && cached.name) {
        selected.push({
          id: cached.id || rawId,
          name: cached.name,
          genre: cached.genre || 'Artist',
          photo: cached.photo || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=400&q=80',
          topSongs: Array.isArray(cached.topSongs) ? cached.topSongs : []
        });
        return;
      }

      const cleanName = rawId.replace(/^artist-|^dz-/, '').replace(/-/g, ' ');
      selected.push({
        id: rawId,
        name: cleanName.replace(/\b\w/g, c => c.toUpperCase()),
        genre: 'Artist',
        photo: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=400&q=80',
        topSongs: []
      });
    });

    return selected.length > 0 ? selected : ARTISTS.slice(0, 6);
  }

  async postYTMusic(endpoint, body, { timeoutMs = 6000 } = {}) {
    const payload = {
      context: YT_CLIENT_CONTEXT,
      ...body
    };

    // 1. Native Android Java Bridge (zero CORS in APK, exact equivalent to Desktop Electron IPC)
    if (typeof window !== 'undefined' && window.AndroidMusicBridge && typeof window.AndroidMusicBridge.fetchInnerTube === 'function') {
      try {
        const bridgePromise = new Promise((resolve) => {
          setTimeout(() => {
            try {
              resolve(window.AndroidMusicBridge.fetchInnerTube(endpoint, JSON.stringify(payload)));
            } catch (e) {
              resolve('');
            }
          }, 0);
        });
        const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(''), Math.max(timeoutMs + 2500, 9000)));
        const raw = await Promise.race([bridgePromise, timeoutPromise]);
        if (raw && raw.trim().startsWith('{')) {
          return JSON.parse(raw);
        }
      } catch (err) {
        console.warn(`[InnerTube Android] error on ${endpoint}:`, err);
      }
    }

    if (this._ytWebProxyMissing) {
      return null;
    }

    // 2. Local Vite dev server proxy (/yt-music -> music.youtube.com/youtubei/v1)
    let timerId = null;
    try {
      const controller = new AbortController();
      timerId = setTimeout(() => controller.abort(), timeoutMs);
      const res = await fetch(`/yt-music/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      clearTimeout(timerId);
      if (res.status === 404) {
        this._ytWebProxyMissing = true;
        return null;
      }
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('json')) {
        this._ytWebProxyMissing = true;
        return null;
      }
      return await res.json();
    } catch (err) {
      if (timerId) clearTimeout(timerId);
      return null;
    }
  }

  /**
   * Helper to retrieve and advance the non-repeating spotlight cycle across selected artists
   * (Exact Desktop YouTubeMusicService parity)
   */
  getNextSpotlightArtist(artistNames) {
    if (!artistNames || artistNames.length === 0) return null;
    const STORAGE_KEY = 'melo_spotlight_cycle';
    let history = [];
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) history = JSON.parse(stored);
      if (!Array.isArray(history)) history = [];
    } catch {
      history = [];
    }

    history = history.filter((name) => artistNames.includes(name));
    let unvisited = artistNames.filter((name) => !history.includes(name));

    if (unvisited.length === 0) {
      history = [];
      unvisited = [...artistNames];
    }

    const randomIndex = Math.floor(Math.random() * unvisited.length);
    const chosen = unvisited[randomIndex] || artistNames[0];

    history.push(chosen);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch (e) {
      console.warn('Failed to save spotlight cycle:', e);
    }

    return chosen;
  }

  /**
   * Helper to retrieve and advance the non-repeating "Today's Focus" cycle across selected artists
   * Operates independently from the Quick Picks spotlight cycle (Exact Desktop parity)
   */
  getNextFocusArtist(artistNames, excludeArtist = null) {
    if (!artistNames || artistNames.length === 0) return null;
    const STORAGE_KEY = 'melo_focus_cycle';
    let history = [];
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) history = JSON.parse(stored);
      if (!Array.isArray(history)) history = [];
    } catch {
      history = [];
    }

    history = history.filter((name) => artistNames.includes(name));

    let candidatePool = artistNames.filter((name) => name !== excludeArtist);
    if (candidatePool.length === 0) candidatePool = [...artistNames];

    let unvisited = candidatePool.filter((name) => !history.includes(name));

    if (unvisited.length === 0) {
      history = [];
      unvisited = [...candidatePool];
    }

    const randomIndex = Math.floor(Math.random() * unvisited.length);
    const chosen = unvisited[randomIndex] || candidatePool[0];

    history.push(chosen);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch (e) {
      console.warn('Failed to save focus cycle:', e);
    }

    return chosen;
  }

  buildOfflineFallbackFeed(artists, { skipSpotlightRoll = false } = {}) {
    const artistNames = artists.map(a => a?.name).filter(Boolean);
    const generated = [];
    artists.forEach(artist => {
      (artist.topSongs || []).forEach((song, idx) => {
        generated.push({
          id: `fav-track-${artist.id}-${idx}`,
          title: song.toUpperCase(),
          artist: artist.name,
          album: `${artist.name} Essentials`,
          duration: 195 + (idx * 14),
          cover: artist.photo || DEFAULT_FALLBACK_COVER,
          needsResolution: true
        });
      });
    });

    const isSpotlightMode = !skipSpotlightRoll && Math.random() < 0.30 && artistNames.length > 0;
    const spotlightArtist = isSpotlightMode ? this.getNextSpotlightArtist(artistNames) : null;
    const isFocusMode = !skipSpotlightRoll && Math.random() < 0.30 && artistNames.length > 0;
    const focusArtist = isFocusMode ? this.getNextFocusArtist(artistNames, spotlightArtist) : null;

    const dedupeById = (arr) => {
      const seen = new Set();
      return (arr || []).filter(item => {
        if (!item || !item.id || seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      });
    };

    const pool = [...SAMPLE_TRACKS, ...generated];
    const quickPicks = dedupeById(spotlightArtist
      ? pool.filter(t => (t.artist || '').toLowerCase().includes(spotlightArtist.toLowerCase()))
      : pool).slice(0, 12);

    // Ensure Top Hits matches focusArtist strictly when Focus mode is active, or blends cleanly across user's artists
    let topHitsSource = [];
    if (focusArtist) {
      topHitsSource = pool.filter(t => (t.artist || '').toLowerCase().includes(focusArtist.toLowerCase()));
    } else {
      // Interleave selected artists' tracks cleanly rather than reversing onto one artist
      const artistQueues = artists.map(a =>
        generated.filter(t => (t.artist || '').toLowerCase().includes((a.name || '').toLowerCase()))
      );
      for (let round = 0; round < 4; round++) {
        artistQueues.forEach(list => {
          if (list[round]) topHitsSource.push(list[round]);
        });
      }
      topHitsSource.push(...SAMPLE_TRACKS);
    }

    const topHits = dedupeById(topHitsSource).slice(0, 10);
    const recommendedVideos = pool.slice(0, 8).map(t => ({
      ...t,
      id: `vid-${t.id}`,
      views: t.views || 'Official Music Video'
    }));

    return {
      quickPicks: quickPicks.length > 0 ? quickPicks : pool.slice(0, 12),
      topHits: topHits.length > 0 ? topHits : pool.slice(0, 10),
      recommendedVideos,
      curatedMixes: generateCuratedMixes(artists.map(a => a.id)),
      isSpotlight: Boolean(isSpotlightMode && spotlightArtist && quickPicks.length >= 2),
      spotlightArtist: (isSpotlightMode && spotlightArtist && quickPicks.length >= 2) ? spotlightArtist : null,
      isFocus: Boolean(isFocusMode && focusArtist && topHits.length >= 2),
      focusArtist: (isFocusMode && focusArtist && topHits.length >= 2) ? focusArtist : null
    };
  }

  _filterTracksForArtist(list = [], targetArtist = '') {
    const clean = String(targetArtist || '').trim().toLowerCase();
    if (!clean || !Array.isArray(list)) return [];
    return list.filter((t) =>
      t && !isCompilationOrMegaMixTrack(t) &&
      ((t.artist || '').toLowerCase().includes(clean) || (t.title || '').toLowerCase().includes(clean))
    );
  }

  _buildCuratedArtistTracks(artists = [], targetArtist = '') {
    const clean = String(targetArtist || '').trim().toLowerCase();
    if (!clean) return [];
    const matchArtist = (artists || []).find((a) => (a?.name || '').toLowerCase() === clean || (a?.name || '').toLowerCase().includes(clean));
    if (!matchArtist || !Array.isArray(matchArtist.topSongs)) return [];
    return matchArtist.topSongs.map((song, idx) => ({
      id: `fav-track-${matchArtist.id}-${idx}`,
      title: String(song).toUpperCase(),
      artist: matchArtist.name,
      album: `${matchArtist.name} Essentials`,
      duration: 195 + (idx * 14),
      durationFormatted: this.formatSec(195 + (idx * 14)),
      cover: matchArtist.photo || DEFAULT_FALLBACK_COVER,
      needsResolution: true
    }));
  }

  async getHomeFeed(favoriteArtistIds = [], forceRefresh = false, priorityArtists = [], { onSectionReady } = {}) {
    const artists = this.resolveArtistObjects(favoriteArtistIds);
    const rawNames = artists.map(a => a?.name).filter(Boolean);
    const baseArtistNames = rawNames.length > 0 ? rawNames : ['Drake', 'The Weeknd', 'Billie Eilish', 'Taylor Swift', 'Travis Scott'];
    const explicitPriority = (priorityArtists || [])
      .map(a => (typeof a === 'string' ? a : a?.name))
      .filter(Boolean);
    const learnedPriority = tasteEngine.getDynamicPriorityArtists(3, { minConfidence: true });

    // Respect onboarding selection order for Spotlight/Focus; let confident learned taste harmonize gently in Quick Picks
    const priorityNames = [];
    const seenPriority = new Set();
    [...explicitPriority, ...learnedPriority].forEach((n) => {
      const lower = n.trim().toLowerCase();
      if (lower && !seenPriority.has(lower)) {
        seenPriority.add(lower);
        priorityNames.push(n.trim());
      }
    });

    const artistNames = [...baseArtistNames];
    const seenArtists = new Set(artistNames.map(n => n.toLowerCase()));
    priorityNames.forEach((n) => {
      const lower = n.toLowerCase();
      if (!seenArtists.has(lower) && artistNames.length < 10) {
        seenArtists.add(lower);
        artistNames.push(n);
      }
    });

    const baseKey = artists.map(a => a.id).join('|');
    const key = `${baseKey}_${priorityNames.join('|')}`;

    if (!forceRefresh && this.cachedFeed && (this.cachedArtistKey === key || (!priorityNames.length && this.cachedBaseKey === baseKey))) {
      return this.cachedFeed;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return this.buildOfflineFallbackFeed(artists);
    }

    const fallback = this.buildOfflineFallbackFeed(artists, { skipSpotlightRoll: true });

    try {
      // Harmonized 30% Spotlight (Section A) + 30% Focus (Section B) seeded from user's selected artists
      const spotlightPool = baseArtistNames.length > 0 ? baseArtistNames : artistNames;
      const isSpotlightMode = Math.random() < 0.30 && spotlightPool.length > 0;
      const spotlightArtist = isSpotlightMode
        ? this.getNextSpotlightArtist(spotlightPool)
        : null;

      const isFocusMode = Math.random() < 0.30 && spotlightPool.length > 0;
      let focusArtist = isFocusMode ? this.getNextFocusArtist(spotlightPool, spotlightArtist) : null;

      const remainingForHits = artistNames.filter(name => name !== spotlightArtist);
      const shuffledHits = [...remainingForHits].sort(() => Math.random() - 0.5);
      const topHitArtist = (isFocusMode && focusArtist)
        ? focusArtist
        : (shuffledHits[0] || artistNames[0] || 'The Weeknd');

      const remainingForVideos = artistNames.filter(name => name !== spotlightArtist && name !== topHitArtist);
      const shuffledVideos = [...remainingForVideos].sort(() => Math.random() - 0.5);
      const videoArtist = shuffledVideos[0] || remainingForHits[1] || artistNames[1] || artistNames[0] || 'Travis Scott';

      let quickPicks = [];
      let topHits = [];
      let videos = [];
      let spotlightActive = Boolean(isSpotlightMode && spotlightArtist);
      let focusActive = Boolean(isFocusMode && focusArtist);

      let liveNetworkHits = 0;

      const notifySection = (section, payload) => {
        if (typeof onSectionReady === 'function') {
          try { onSectionReady(section, payload); } catch {}
        }
      };

      const isPlayableTrack = (t) => t && !isCompilationOrMegaMixTrack(t) && (!t.type || t.type === 'Song' || t.type === 'Video');

      if (spotlightActive) {
        const qpTask = this._searchFeedTracks(`${spotlightArtist} official songs`, 'songs')
          .catch(() => [])
          .then((qpRes) => {
            if (Array.isArray(qpRes) && qpRes.length > 0) liveNetworkHits += qpRes.length;
            const strictQp = this._filterTracksForArtist((qpRes || []).filter(isPlayableTrack), spotlightArtist);
            const built = strictQp.length >= 4
              ? strictQp
              : (strictQp.length > 0 ? [...strictQp, ...this._buildCuratedArtistTracks(artists, spotlightArtist)] : []);
            if (built.length >= 2) {
              notifySection('quickPicks', {
                tracks: built.slice(0, 16),
                isSpotlight: true,
                spotlightArtist
              });
            }
            return built;
          });

        const hitsTask = this._searchFeedTracks(focusActive ? `${topHitArtist} official songs` : `${topHitArtist} top tracks official`, 'songs')
          .catch(() => [])
          .then((hitsRes) => {
            if (Array.isArray(hitsRes) && hitsRes.length > 0) liveNetworkHits += hitsRes.length;
            let built;
            if (focusActive) {
              const strictHits = this._filterTracksForArtist((hitsRes || []).filter(isPlayableTrack), focusArtist);
              built = strictHits.length >= 4
                ? strictHits
                : (strictHits.length > 0 ? [...strictHits, ...this._buildCuratedArtistTracks(artists, focusArtist)] : []);
            } else {
              built = (hitsRes || []).filter(isPlayableTrack);
            }
            if (built.length >= 2) {
              notifySection('topHits', {
                tracks: built.slice(0, 16),
                isFocus: focusActive,
                focusArtist: focusActive ? focusArtist : null
              });
            }
            return built;
          });

        const vidsTask = this._searchFeedTracks(`${videoArtist} official music video`, 'videos')
          .catch(() => [])
          .then((vidsRes) => {
            if (Array.isArray(vidsRes) && vidsRes.length > 0) liveNetworkHits += vidsRes.length;
            const built = (vidsRes || []).slice(0, 10).map(t => ({
              ...t,
              id: t.videoId ? `yt-${t.videoId}` : (t.id?.startsWith('vid-') ? t.id : `vid-${t.id}`),
              views: t.views || 'Official Video'
            }));
            if (built.length > 0) {
              notifySection('recommendedVideos', { tracks: built });
            }
            return vidsRes || [];
          });

        [quickPicks, topHits, videos] = await Promise.all([qpTask, hitsTask, vidsTask]);
      } else {
        // Mode A: Harmonious multi-artist Quick Picks while reserving Section B cleanly for Focus if active
        const focusLower = focusActive && focusArtist ? focusArtist.toLowerCase() : '';
        const prioritySet = new Set(priorityNames.map(n => n.toLowerCase()));
        const qpPoolNames = artistNames.filter(n => !focusLower || n.toLowerCase() !== focusLower);
        const candidatesPool = qpPoolNames.length > 0 ? qpPoolNames : artistNames;
        const priorityInList = candidatesPool.filter(n => prioritySet.has(n.toLowerCase()));
        const otherArtists = candidatesPool.filter(n => !prioritySet.has(n.toLowerCase())).sort(() => Math.random() - 0.5);
        const blendArtists = [...otherArtists.slice(0, 3), ...priorityInList].slice(0, Math.min(5, candidatesPool.length));

        const qpTask = Promise.all(
          blendArtists.map(name => this._searchFeedTracks(`${name} popular hits`, 'songs').catch(() => []))
        ).then((qpResults) => {
          const combinedPicks = [];
          const maxPerArtist = 3;
          for (let i = 0; i < maxPerArtist; i++) {
            qpResults.forEach(rawList => {
              if (Array.isArray(rawList) && rawList.length > 0) liveNetworkHits += rawList.length;
              const list = (rawList || []).filter(isPlayableTrack);
              if (list && list[i] && !combinedPicks.some(x => (x.videoId && x.videoId === list[i].videoId) || x.id === list[i].id)) {
                combinedPicks.push(list[i]);
              }
            });
          }
          qpResults.forEach(rawList => {
            const list = (rawList || []).filter(isPlayableTrack);
            if (list) {
              list.slice(maxPerArtist).forEach(t => {
                if (combinedPicks.length < 24 && !combinedPicks.some(x => (x.videoId && x.videoId === t.videoId) || x.id === t.id)) {
                  combinedPicks.push(t);
                }
              });
            }
          });
          let ranked = tasteEngine.rankAndDiversifyCandidates(combinedPicks, {});
          if (ranked.length < 6) {
            ranked = combinedPicks.sort(() => Math.random() - 0.5);
          }
          if (ranked.length >= 2) {
            notifySection('quickPicks', {
              tracks: ranked.slice(0, 16),
              isSpotlight: false,
              spotlightArtist: null
            });
          }
          return ranked;
        });

        const hitsTask = this._searchFeedTracks(focusActive ? `${topHitArtist} official songs` : `${topHitArtist} top tracks official`, 'songs')
          .catch(() => [])
          .then((hitsRes) => {
            if (Array.isArray(hitsRes) && hitsRes.length > 0) liveNetworkHits += hitsRes.length;
            let built;
            if (focusActive) {
              const strictHits = this._filterTracksForArtist((hitsRes || []).filter(isPlayableTrack), focusArtist);
              built = strictHits.length >= 4
                ? strictHits
                : (strictHits.length > 0 ? [...strictHits, ...this._buildCuratedArtistTracks(artists, focusArtist)] : []);
            } else {
              built = (hitsRes || []).filter(isPlayableTrack);
            }
            if (built.length >= 2) {
              notifySection('topHits', {
                tracks: built.slice(0, 16),
                isFocus: focusActive,
                focusArtist: focusActive ? focusArtist : null
              });
            }
            return built;
          });

        const vidsTask = this._searchFeedTracks(`${videoArtist} official music video`, 'videos')
          .catch(() => [])
          .then((vidsRes) => {
            if (Array.isArray(vidsRes) && vidsRes.length > 0) liveNetworkHits += vidsRes.length;
            const built = (vidsRes || []).slice(0, 10).map(t => ({
              ...t,
              id: t.videoId ? `yt-${t.videoId}` : (t.id?.startsWith('vid-') ? t.id : `vid-${t.id}`),
              views: t.views || 'Official Video'
            }));
            if (built.length > 0) {
              notifySection('recommendedVideos', { tracks: built });
            }
            return vidsRes || [];
          });

        [quickPicks, topHits, videos] = await Promise.all([qpTask, hitsTask, vidsTask]);
      }

      // Guarantee Spotlight and Focus headings NEVER disagree with the cards shown beneath them
      if (spotlightActive && quickPicks.length < 3) {
        spotlightActive = false;
      }
      if (focusActive) {
        const verifiedFocus = this._filterTracksForArtist(topHits, focusArtist);
        if (verifiedFocus.length > 0 && verifiedFocus.length < 3) {
          const focusFallback = this._buildCuratedArtistTracks(artists, focusArtist);
          topHits = [...verifiedFocus, ...focusFallback];
        } else {
          topHits = verifiedFocus;
        }
        if (topHits.length < 2) {
          focusActive = false;
          focusArtist = null;
        }
      }

      if (!quickPicks || quickPicks.length === 0) {
        quickPicks = await this._searchFeedTracks('top global billboard hits', 'songs').catch(() => []);
        if (quickPicks.length > 0) liveNetworkHits += quickPicks.length;
      }
      if (!topHits || topHits.length === 0) {
        topHits = await this._searchFeedTracks('trending music hits official', 'songs').catch(() => []);
        if (topHits.length > 0) liveNetworkHits += topHits.length;
      }
      if (!videos || videos.length === 0) {
        videos = await this._searchFeedTracks('trending official music videos', 'videos').catch(() => []);
        if (videos.length > 0) liveNetworkHits += videos.length;
      }

      const finalLiveQp = (quickPicks || []).filter(isPlayableTrack);
      const finalLiveHits = (topHits || []).filter(isPlayableTrack);
      const finalLiveVids = (videos || []).filter(Boolean);
      const hasAnyLiveTracks =
        liveNetworkHits > 0 &&
        (finalLiveQp.length > 0 || finalLiveHits.length > 0 || finalLiveVids.length > 0);

      if (!hasAnyLiveTracks) {
        return {
          quickPicks: [],
          topHits: [],
          recommendedVideos: [],
          curatedMixes: fallback.curatedMixes,
          isSpotlight: false,
          spotlightArtist: null,
          isFocus: false,
          focusArtist: null,
          isLive: false,
          networkError: true
        };
      }

      const finalVideos = (finalLiveVids.length > 0 ? finalLiveVids : fallback.recommendedVideos).slice(0, 10).map(t => ({
        ...t,
        id: t.videoId ? `yt-${t.videoId}` : (t.id?.startsWith('vid-') ? t.id : `vid-${t.id}`),
        views: t.views || 'Official Video'
      }));

      const feed = {
        quickPicks: (finalLiveQp.length >= 2 ? finalLiveQp : fallback.quickPicks).slice(0, 16),
        topHits: (finalLiveHits.length >= 2 ? finalLiveHits : (focusActive ? finalLiveHits : fallback.topHits)).slice(0, 16),
        recommendedVideos: finalVideos,
        curatedMixes: fallback.curatedMixes,
        isSpotlight: Boolean(spotlightActive && spotlightArtist),
        spotlightArtist: spotlightActive ? spotlightArtist : null,
        isFocus: Boolean(focusActive && focusArtist),
        focusArtist: focusActive ? focusArtist : null,
        isLive: true,
        networkError: false
      };

      this.cachedFeed = feed;
      this.cachedArtistKey = key;
      this.cachedBaseKey = baseKey;
      return feed;
    } catch (e) {
      return {
        quickPicks: [],
        topHits: [],
        recommendedVideos: [],
        curatedMixes: fallback.curatedMixes,
        isSpotlight: false,
        spotlightArtist: null,
        isFocus: false,
        focusArtist: null,
        isLive: false,
        networkError: true
      };
    }
  }

  /**
   * Queries primary live music catalog (matching Desktop youtubeMusicService.search)
   * with silent catalog fallback if InnerTube returns empty.
   */
  async _searchFeedTracks(query, filter = 'all') {
    const live = await this.searchYTMusic(query, filter).catch(() => []);
    if (Array.isArray(live) && live.length > 0) return live;
    return await musicSearchService.search(query).catch(() => []);
  }

  async getMoodFeed(moodName) {
    if (!moodName || moodName === 'All') return [];
    if (this.moodCache.has(moodName)) {
      return this.moodCache.get(moodName);
    }

    // Exact Desktop youtubeMusicService mood query selection
    const moodQueries = {
      Energize: 'High Energy Upbeat Pop Hip-Hop Hits',
      Workout: 'Gym Workout Beast Mode Motivation Songs',
      Relax: 'Chill Relaxing Acoustic Lofi Ambient Music',
      Focus: 'Deep Focus Study Instrumental Beats',
      Commute: 'Road Trip Drive Highway Hits',
      Party: 'Club Dance Party Hits 2026'
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return SAMPLE_TRACKS;
    }

    try {
      const results = await this._searchFeedTracks(moodQueries[moodName] || `${moodName} music hits`);
      const tracks = results.length > 0 ? results.slice(0, 20) : SAMPLE_TRACKS;
      this.moodCache.set(moodName, tracks);
      return tracks;
    } catch (e) {
      return SAMPLE_TRACKS;
    }
  }

  async getArtistTracks(artistName) {
    const profile = await this.getArtistProfile(artistName);
    return profile?.topSongs || [];
  }

  formatSec(sec) {
    if (!sec || isNaN(sec)) return '3:20';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  /**
   * Fetches Full Official Artist Channel Profile (exact Desktop parity):
   * Header banner, profile avatar, subscribers, bio, Top Songs, Albums, Singles & EPs, Music Videos, Fans Also Like
   */
  async getArtistProfile(artistName, browseId = null, artistHint = null) {
    const trimmed = (artistName || '').trim();
    if (!trimmed && !browseId) return null;

    const cacheKey = (browseId || trimmed).toLowerCase();
    if (this.artistProfileCache.has(cacheKey)) {
      return this.artistProfileCache.get(cacheKey);
    }

    const localArtist = ARTISTS.find(a => a.name.toLowerCase() === trimmed.toLowerCase());
    const fallbackPhoto = artistHint?.photo || artistHint?.image || localArtist?.photo || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=600&q=80';
    const fallbackBanner = artistHint?.banner || artistHint?.photo || localArtist?.photo || 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=1400&q=85';

    const profile = {
      id: browseId || localArtist?.id || `artist-${trimmed.toLowerCase().replace(/\s+/g, '-')}`,
      name: localArtist?.name || trimmed,
      genre: artistHint?.genre || localArtist?.genre || 'Official Artist Channel',
      subscribers: '15.4M subscribers',
      bio: `${trimmed} is a globally recognized artist. Explore top tracks, studio albums, singles, and music videos.`,
      banner: fallbackBanner,
      photo: fallbackPhoto,
      topSongs: [],
      albums: [],
      singles: [],
      videos: [],
      related: []
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      profile.topSongs = (localArtist?.topSongs || []).map((song, idx) => ({
        id: `art-local-${localArtist.id}-${idx}`,
        title: song.toUpperCase(),
        artist: profile.name,
        album: `${profile.name} Essentials`,
        duration: 205,
        durationFormatted: '3:25',
        cover: fallbackPhoto,
        needsResolution: true
      }));
      return profile;
    }

    // 1. Primary: Official YouTube Music InnerTube Artist Browse (identical to PC)
    let targetBrowseId = browseId;
    if (!targetBrowseId) {
      const searchData = await this.postYTMusic('search', { query: trimmed });
      if (searchData) {
        const card =
          searchData?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicCardShelfRenderer;
        targetBrowseId = card?.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;

        if (!targetBrowseId) {
          const sections = searchData?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
          for (const sec of sections) {
            const list = sec.itemSectionRenderer?.contents || [];
            for (const wrapper of list) {
              const item = wrapper.musicResponsiveListItemRenderer;
              const flex1 = item?.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
              for (const r of flex1) {
                if (r.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_ARTIST') {
                  targetBrowseId = r.navigationEndpoint.browseEndpoint.browseId;
                  break;
                }
              }
              if (targetBrowseId) break;
            }
            if (targetBrowseId) break;
          }
        }
      }
    }

    if (targetBrowseId) {
      const artistData = await this.postYTMusic('browse', { browseId: targetBrowseId });
      if (artistData) {
        profile.id = targetBrowseId;
        const header = artistData.header?.musicImmersiveHeaderRenderer || artistData.header?.musicVisualHeaderRenderer;
        if (header) {
          profile.name = header.title?.runs?.[0]?.text || profile.name;
          profile.subscribers = header.subscriptionButton?.subscribeButtonRenderer?.subscriberCountText?.runs?.[0]?.text || profile.subscribers;
          profile.bio = header.description?.runs?.[0]?.text || profile.bio;

          const banners = header.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
          if (banners.length > 0) {
            profile.banner = banners.slice(-1)[0]?.url || profile.banner;
            profile.photo = localArtist?.photo || banners[0]?.url || profile.photo;
          }
        }

        const sections =
          artistData.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

        sections.forEach((sec) => {
          const shelf = sec.musicShelfRenderer;
          const carousel = sec.musicCarouselShelfRenderer;
          const carouselTitle = carousel?.header?.musicCarouselShelfBasicHeaderRenderer?.title?.runs?.[0]?.text || '';

          if (shelf && shelf.contents) {
            shelf.contents.forEach((wrapper) => {
              const it = wrapper.musicResponsiveListItemRenderer;
              if (!it) return;

              const flex0 = it.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
              const flex1 = it.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
              const playBtn = it.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
              const videoId =
                it.playlistItemData?.videoId || playBtn?.playNavigationEndpoint?.watchEndpoint?.videoId;

              const title = flex0[0]?.text || '';
              let album = '';
              let durationFormatted = '3:20';

              if (flex1.length > 0) {
                album = flex1[0]?.text || '';
                const last = flex1[flex1.length - 1]?.text;
                if (last && last.includes(':')) durationFormatted = last;
              }

              const thumbs = it.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
              const thumbUrl = thumbs.slice(-1)[0]?.url || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : fallbackPhoto);

              if (videoId && title) {
                const parts = durationFormatted.split(':').map(Number);
                const durationSec = parts.length === 2 ? parts[0] * 60 + parts[1] : 200;

                profile.topSongs.push({
                  id: `yt-${videoId}`,
                  videoId,
                  youtubeId: videoId,
                  title,
                  artist: profile.name,
                  album: album || `${title} - Single`,
                  duration: durationSec,
                  durationFormatted,
                  cover: thumbUrl,
                  videoThumbnail: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
                  type: 'Song',
                  views: 'Official Audio'
                });
              }
            });
          }

          if (carousel && carousel.contents) {
            const titleLower = carouselTitle.toLowerCase();
            carousel.contents.forEach((itemWrapper) => {
              const card = itemWrapper.musicTwoRowItemRenderer;
              if (!card) return;

              const title = card.title?.runs?.[0]?.text || '';
              const subtitleRuns = card.subtitle?.runs || [];
              const subtitle = subtitleRuns.map(r => r.text).join('') || '';
              const thumbs = card.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
              const cover = thumbs.slice(-1)[0]?.url || profile.banner;
              const videoId = card.navigationEndpoint?.watchEndpoint?.videoId;
              const relBrowseId =
                card.navigationEndpoint?.browseEndpoint?.browseId ||
                card.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;

              if (titleLower.includes('album')) {
                profile.albums.push({ id: relBrowseId || `alb-${title}`, browseId: relBrowseId, title, year: subtitle || 'Album', cover, artist: profile.name });
              } else if (titleLower.includes('single')) {
                profile.singles.push({ id: relBrowseId || `sgl-${title}`, browseId: relBrowseId, title, year: subtitle || 'Single', cover, artist: profile.name });
              } else if (titleLower.includes('video')) {
                profile.videos.push({
                  id: `yt-vid-${videoId || title}`,
                  videoId: videoId || '',
                  youtubeId: videoId || '',
                  title,
                  artist: profile.name,
                  cover: cover || (videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : profile.banner),
                  duration: 220,
                  durationFormatted: '3:40',
                  views: subtitle || 'Music Video',
                  needsResolution: !videoId
                });
              } else if (titleLower.includes('fans') || titleLower.includes('like')) {
                profile.related.push({
                  id: relBrowseId || `rel-${title}`,
                  browseId: relBrowseId,
                  name: title,
                  subscribers: subtitle || 'Artist',
                  genre: 'Related Artist',
                  photo: cover
                });
              }
            });
          }
        });
      }
    }

    // 2. Fallback / Enrichment via Worldwide Search + iTunes Albums + Deezer Portrait when InnerTube proxy/bridge didn't return full sections
    const needsSongs = profile.topSongs.length === 0;
    const needsDiscography = profile.albums.length === 0 && profile.singles.length === 0;
    const needsVideos = profile.videos.length === 0;

    if (needsSongs || needsDiscography || needsVideos || !localArtist?.photo) {
      const [songsRes, albumsRes, deezerRes] = await Promise.all([
        needsSongs ? musicSearchService.search(`${trimmed}`).catch(() => []) : Promise.resolve([]),
        needsDiscography
          ? fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(trimmed)}&entity=album&limit=35`)
              .then(r => (r.ok ? r.json() : { results: [] }))
              .catch(() => ({ results: [] }))
          : Promise.resolve({ results: [] }),
        !localArtist?.photo
          ? musicSearchService.searchArtistsWorldwide(trimmed).catch(() => [])
          : Promise.resolve([])
      ]);

      if (!localArtist?.photo && deezerRes?.[0]?.photo) {
        profile.photo = profile.photo === fallbackPhoto ? deezerRes[0].photo : profile.photo;
        if (profile.banner === fallbackBanner) {
          profile.banner = deezerRes[0].photo;
        }
      }

      if (needsSongs && songsRes.length > 0) {
        const artistMatches = songsRes.filter(t => (t.artist || '').toLowerCase().includes(trimmed.toLowerCase()));
        const picked = (artistMatches.length >= 4 ? artistMatches : songsRes).slice(0, 12);
        profile.topSongs = picked.map(t => ({
          ...t,
          durationFormatted: this.formatSec(t.duration)
        }));
      }

      if (needsDiscography && albumsRes?.results?.length > 0) {
        const keyLower = trimmed.toLowerCase();
        const matchingCols = albumsRes.results.filter(c =>
          (c.artistName || '').toLowerCase().includes(keyLower)
        );
        const colsToUse = matchingCols.length > 0 ? matchingCols : albumsRes.results;
        const seenCol = new Set();

        colsToUse.forEach(c => {
          const colName = (c.collectionName || '').trim();
          if (!colName || seenCol.has(colName.toLowerCase())) return;
          seenCol.add(colName.toLowerCase());

          const cover = c.artworkUrl100 ? c.artworkUrl100.replace('100x100bb', '600x600bb') : fallbackBanner;
          const year = c.releaseDate ? c.releaseDate.slice(0, 4) : 'Album';
          const isSingleOrEp =
            /\b(single|ep)\b/i.test(colName) ||
            (typeof c.trackCount === 'number' && c.trackCount > 0 && c.trackCount <= 5);

          const entry = {
            id: `itunes-col-${c.collectionId}`,
            collectionId: c.collectionId,
            title: colName.replace(/\s*-\s*(Single|EP)\s*$/i, ''),
            year,
            cover,
            artist: c.artistName || profile.name
          };

          if (isSingleOrEp) {
            profile.singles.push(entry);
          } else {
            profile.albums.push(entry);
          }
        });
      }

      if (needsVideos && profile.topSongs.length > 0) {
        profile.videos = profile.topSongs.slice(0, 8).map((s, idx) => ({
          id: `art-vid-${s.id}-${idx}`,
          videoId: s.videoId || null,
          youtubeId: s.youtubeId || null,
          title: `${s.title} (Official Video)`,
          artist: profile.name,
          cover: s.videoThumbnail || s.cover || profile.banner,
          duration: s.duration || 215,
          durationFormatted: this.formatSec(s.duration),
          views: 'Official Music Video',
          needsResolution: !s.youtubeId
        }));
      }
    }

    if (profile.topSongs.length > 0 || profile.albums.length > 0 || profile.singles.length > 0) {
      this.artistProfileCache.set(cacheKey, profile);
    }
    return profile;
  }

  /**
   * Fetches full Album / Single tracklist from YouTube Music InnerTube or iTunes lookup
   */
  async getAlbumDetails(album, artistName = '') {
    const trimmedTitle = (album?.title || '').trim();
    const trimmedArtist = (artistName || album?.artist || '').trim();
    const browseId = album?.browseId || null;
    const collectionId = album?.collectionId || null;
    const cacheKey = (browseId || collectionId || `${trimmedArtist}_${trimmedTitle}`).toString().toLowerCase();

    if (this.albumCache.has(cacheKey)) {
      return this.albumCache.get(cacheKey);
    }

    const fallbackCover = album?.cover || DEFAULT_FALLBACK_COVER;
    let parsedTitle = trimmedTitle || 'Album';
    let parsedSubtitle = album?.year || 'Album';
    let parsedCover = fallbackCover;
    let tracks = [];

    // 1. Primary: InnerTube Album Browse
    let targetBrowseId = browseId;
    if (!targetBrowseId && trimmedTitle && !collectionId) {
      try {
        const searchData = await this.postYTMusic('search', { query: `${trimmedArtist} ${trimmedTitle} album`.trim() });
        const card = searchData?.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicCardShelfRenderer;
        const candidate = card?.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId;
        if (candidate && candidate.startsWith('MPREb_')) {
          targetBrowseId = candidate;
        }
      } catch (e) {}
    }

    if (targetBrowseId) {
      const albumData = await this.postYTMusic('browse', { browseId: targetBrowseId });
      if (albumData) {
        const twoCol = albumData?.contents?.twoColumnBrowseResultsRenderer;
        const header =
          twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer ||
          albumData?.header?.musicDetailHeaderRenderer;
        const shelf =
          twoCol?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer ||
          albumData?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer;

        parsedTitle = header?.title?.runs?.[0]?.text || parsedTitle;
        const subtitleRuns = header?.subtitle?.runs || [];
        parsedSubtitle = subtitleRuns.map(r => r.text).join('') || parsedSubtitle;
        const thumbs =
          header?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
          header?.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
          [];
        parsedCover = thumbs.slice(-1)[0]?.url || parsedCover;

        tracks = (shelf?.contents || []).map((w, idx) => {
          const r = w.musicResponsiveListItemRenderer;
          if (!r) return null;
          const tTitle = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]?.text || `Track ${idx + 1}`;
          const dur = r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.[0]?.text || '3:30';
          const vid =
            r.playlistItemData?.videoId ||
            r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId;
          const parts = dur.split(':').map(Number);
          const durationSec = parts.length === 2 ? parts[0] * 60 + parts[1] : 210;

          return {
            id: `yt-${vid || `${cacheKey}-${idx}`}`,
            videoId: vid || undefined,
            youtubeId: vid || undefined,
            title: tTitle,
            artist: trimmedArtist || parsedTitle,
            album: parsedTitle,
            duration: durationSec,
            durationFormatted: dur,
            cover: parsedCover,
            needsResolution: !vid
          };
        }).filter(Boolean);
      }
    }

    // 2. Fallback / iTunes Collection Lookup
    if (tracks.length === 0 && collectionId) {
      try {
        const res = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(collectionId)}&entity=song`);
        if (res.ok) {
          const data = await res.json();
          const items = (data.results || []).filter(item => item.wrapperType === 'track');
          tracks = items.map((t, idx) => {
            const durSec = t.trackTimeMillis ? Math.round(t.trackTimeMillis / 1000) : 205;
            return {
              id: `itunes-trk-${t.trackId || idx}`,
              title: (t.trackName || `Track ${idx + 1}`).toUpperCase(),
              artist: t.artistName || trimmedArtist || 'Artist',
              album: t.collectionName || parsedTitle,
              duration: durSec,
              durationFormatted: this.formatSec(durSec),
              cover: t.artworkUrl100 ? t.artworkUrl100.replace('100x100bb', '600x600bb') : parsedCover,
              audioUrl: t.previewUrl || null,
              needsResolution: true
            };
          });
        }
      } catch (e) {}
    }

    // 3. Final Search Fallback
    if (tracks.length === 0 && trimmedTitle) {
      try {
        const hits = await musicSearchService.search(`${trimmedArtist} ${trimmedTitle}`);
        tracks = (hits || []).slice(0, 15).map(t => ({
          ...t,
          album: parsedTitle,
          cover: t.cover || parsedCover,
          durationFormatted: this.formatSec(t.duration)
        }));
      } catch (e) {}
    }

    const result = {
      id: targetBrowseId || collectionId || `alb-${parsedTitle}`,
      browseId: targetBrowseId,
      title: parsedTitle,
      artist: trimmedArtist || 'Artist',
      subtitle: parsedSubtitle,
      cover: parsedCover,
      tracks
    };

    if (tracks.length > 0) {
      this.albumCache.set(cacheKey, result);
    }
    return result;
  }

  _parseDurationSeconds(text) {
    if (!text || typeof text !== 'string') return 0;
    const clean = text.trim();
    if (!/^\d{1,2}:\d{2}(?::\d{2})?$/.test(clean)) return 0;
    const parts = clean.split(':').map(Number);
    if (parts.some(n => Number.isNaN(n))) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  _extractSearchItems(data, { defaultType = 'Song' } = {}) {
    const items = [];
    if (!data) return items;

    const topSections =
      data.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

    const shelves = [];
    topSections.forEach((sec) => {
      if (sec.musicShelfRenderer) shelves.push(sec.musicShelfRenderer);
      if (sec.musicCardShelfRenderer) shelves.push(sec.musicCardShelfRenderer);
      if (sec.itemSectionRenderer?.contents) {
        shelves.push({ contents: sec.itemSectionRenderer.contents });
      }
    });

    const KNOWN_TYPES = new Set(['Song', 'Songs', 'Video', 'Videos', 'Album', 'Albums', 'Single', 'Singles', 'EP', 'Playlist', 'Playlists', 'Artist', 'Artists', 'Episode', 'Episodes', 'Podcast', 'Podcasts', 'Profile', 'Profiles']);
    const SECTION_HEADERS = new Set([
      'songs', 'song', 'top result', 'top results', 'videos', 'video', 'albums', 'album',
      'singles', 'singles & eps', 'playlists', 'community playlists', 'featured playlists',
      'artists', 'artist', 'episodes', 'podcasts', 'profiles', 'music videos'
    ]);

    shelves.forEach((shelf) => {
      const rawShelfTitle = (
        shelf?.title?.runs?.[0]?.text ||
        shelf?.header?.musicCardShelfHeaderBasicRenderer?.title?.runs?.[0]?.text ||
        ''
      ).trim();
      const shelfArtist = SECTION_HEADERS.has(rawShelfTitle.toLowerCase()) ? '' : rawShelfTitle;
      const list = shelf?.contents || [];

      list.forEach((wrapper) => {
        const item = wrapper.musicResponsiveListItemRenderer;
        if (!item) return;

        const flexCols = item.flexColumns || [];
        const flex0 = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const title = flex0.map(r => r.text).join('').trim();
        const playBtn = item.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
        const videoId =
          item.playlistItemData?.videoId ||
          playBtn?.playNavigationEndpoint?.watchEndpoint?.videoId ||
          flex0[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
          item.navigationEndpoint?.watchEndpoint?.videoId;

        if (!videoId || !title) return;

        let type = defaultType;
        let artist = '';
        let album = '';
        let durationFormatted = '';
        let views = '';

        // 1. Check fixedColumns first (many YT Music shelves place duration here)
        (item.fixedColumns || []).forEach((fc) => {
          const runs = fc?.musicResponsiveListItemFixedColumnRenderer?.text?.runs || [];
          runs.forEach((r) => {
            const t = (r?.text || '').trim();
            if (!durationFormatted && this._parseDurationSeconds(t) > 0) {
              durationFormatted = t;
            }
          });
        });

        // 2. Parse flexColumns[1..n] tokens without breaking early on plays/views
        const textParts = [];
        for (let colIdx = 1; colIdx < flexCols.length; colIdx++) {
          const runs = flexCols[colIdx]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
          const colText = runs.map(r => r?.text || '').join('').trim();
          if (!colText) continue;
          colText.split('•').forEach((seg) => {
            const cleanSeg = seg.trim();
            if (cleanSeg) textParts.push(cleanSeg);
          });
        }

        const remainingText = [];
        textParts.forEach((part, idx) => {
          if (idx === 0 && KNOWN_TYPES.has(part)) {
            type = part.replace(/s$/i, '');
            return;
          }
          if (SECTION_HEADERS.has(part.toLowerCase())) {
            return;
          }
          if (!durationFormatted && this._parseDurationSeconds(part) > 0) {
            durationFormatted = part;
            return;
          }
          if (/^\d+(?:\.\d+)?[KMB]?(?:\s+(?:views|plays))?$/i.test(part) || /\b(?:views|plays)\b/i.test(part)) {
            if (!views) views = part;
            return;
          }
          if (/^\d{4}$/.test(part)) {
            return;
          }
          remainingText.push(part);
        });

        if (remainingText.length > 0) {
          artist = remainingText[0];
        } else if (shelfArtist) {
          artist = shelfArtist;
        }
        if (!album && remainingText.length > 1) {
          album = remainingText[1];
        }
        if (!artist) artist = 'Featured Artist';

        const durationSec = this._parseDurationSeconds(durationFormatted);
        const thumbs = item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const highestThumb = thumbs.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        const parsedItem = {
          id: `yt-${videoId}`,
          videoId,
          youtubeId: videoId,
          title,
          artist,
          album: album || `${title} - Single`,
          duration: durationSec,
          durationFormatted,
          cover: highestThumb,
          videoThumbnail: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
          type,
          views: views || (type === 'Video' ? 'Music Video' : '')
        };
        if (isCompilationOrMegaMixTrack(parsedItem)) return;
        items.push(parsedItem);
      });
    });

    return items;
  }

  _extractPlaylistSearchItems(data, sourceKind = 'Community') {
    const items = [];
    if (!data) return items;
    const sections =
      data.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];

    sections.forEach((sec) => {
      const list = sec.musicShelfRenderer?.contents || sec.itemSectionRenderer?.contents || [];
      list.forEach((wrapper) => {
        const r = wrapper?.musicResponsiveListItemRenderer;
        if (!r) return;
        const flexCols = r.flexColumns || [];
        const f0 = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const f1 = flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const title = f0.map((x) => x.text).join('').trim();
        const subRaw = f1.map((x) => x.text).join('').trim();
        const browseId =
          r.navigationEndpoint?.browseEndpoint?.browseId ||
          f0[0]?.navigationEndpoint?.browseEndpoint?.browseId ||
          '';

        if (!title || !browseId || (!browseId.startsWith('VL') && !browseId.startsWith('PL') && !browseId.startsWith('RD'))) {
          return;
        }

        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const cover = thumbs.slice(-1)[0]?.url || DEFAULT_FALLBACK_COVER;
        const subParts = subRaw.split('•').map((s) => s.trim()).filter(Boolean);
        let curator = sourceKind === 'Featured' ? 'YouTube Music' : 'Community Playlist';
        let statsText = '';

        subParts.forEach((part) => {
          if (/^playlist$/i.test(part)) return;
          if (/\b(?:songs?|tracks?|views?|plays?)\b/i.test(part)) {
            statsText = statsText ? `${statsText} • ${part}` : part;
          } else if (!statsText && curator === 'Community Playlist') {
            curator = part;
          } else if (!curator || curator === 'YouTube Music') {
            curator = part;
          }
        });

        items.push({
          id: browseId,
          browseId,
          title,
          curator,
          subtitle: subRaw || `${curator}${statsText ? ` • ${statsText}` : ''}`,
          trackCountText: statsText,
          cover,
          type: 'Playlist',
          isRemotePlaylist: true,
          tracks: []
        });
      });
    });

    return items;
  }

  /**
   * Search official Featured + Community playlists on YouTube Music
   */
  async searchPlaylists(query, { quickMode = false } = {}) {
    const trimmed = (query || '').trim();
    if (!trimmed) return [];

    const cacheKey = `${trimmed.toLowerCase()}__${quickMode ? 'q' : 'full'}`;
    if (this.playlistSearchCache.has(cacheKey)) {
      return this.playlistSearchCache.get(cacheKey);
    }

    const YT_FEATURED_PL_PARAM = 'EgeKAQQoADgBagwQDhAKEAMQBBAJEAo=';
    const YT_COMMUNITY_PL_PARAM = 'EgeKAQQoAEAB';

    if (quickMode) {
      const commData = await this.postYTMusic('search', { query: trimmed, params: YT_COMMUNITY_PL_PARAM }, { timeoutMs: 4500 }).catch(() => null);
      const community = this._extractPlaylistSearchItems(commData, 'Community');
      if (community.length > 0) {
        this.playlistSearchCache.set(cacheKey, community);
      }
      return community;
    }

    const [featData, commData] = await Promise.all([
      this.postYTMusic('search', { query: trimmed, params: YT_FEATURED_PL_PARAM }).catch(() => null),
      this.postYTMusic('search', { query: trimmed, params: YT_COMMUNITY_PL_PARAM }).catch(() => null)
    ]);

    const featured = this._extractPlaylistSearchItems(featData, 'Featured');
    const community = this._extractPlaylistSearchItems(commData, 'Community');

    const merged = [];
    const seen = new Set();
    [...featured, ...community].forEach((pl) => {
      if (!pl.browseId || seen.has(pl.browseId)) return;
      seen.add(pl.browseId);
      merged.push(pl);
    });

    if (merged.length > 0) {
      this.playlistSearchCache.set(cacheKey, merged);
    }
    return merged;
  }

  /**
   * Fetches full tracks + metadata for a searched YouTube Music playlist (Featured or Community)
   */
  async getRemotePlaylistDetails(playlistOrBrowseId) {
    const rawId = typeof playlistOrBrowseId === 'string'
      ? playlistOrBrowseId
      : (playlistOrBrowseId?.browseId || playlistOrBrowseId?.id || '');
    if (!rawId) return null;

    const browseId = rawId.startsWith('PL') && !rawId.startsWith('VL') ? `VL${rawId}` : rawId;
    const cacheKey = browseId.toLowerCase();
    if (this.remotePlaylistCache.has(cacheKey)) {
      return this.remotePlaylistCache.get(cacheKey);
    }

    const hint = typeof playlistOrBrowseId === 'object' ? playlistOrBrowseId : {};
    const data = await this.postYTMusic('browse', { browseId }).catch(() => null);

    let title = hint.title || 'Playlist';
    let curator = hint.curator || 'YouTube Music';
    let description = hint.description || hint.subtitle || '';
    let cover = hint.cover || DEFAULT_FALLBACK_COVER;
    let tracks = [];

    if (data) {
      const twoCol = data?.contents?.twoColumnBrowseResultsRenderer;
      const header =
        twoCol?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicResponsiveHeaderRenderer ||
        data?.header?.musicDetailHeaderRenderer ||
        data?.header?.musicEditablePlaylistDetailHeaderRenderer?.header?.musicResponsiveHeaderRenderer;

      if (header) {
        title = header.title?.runs?.map((r) => r.text).join('').trim() || title;
        const strapline = header.straplineTextOne?.runs?.map((r) => r.text).join('').trim();
        const subText = header.subtitle?.runs?.map((r) => r.text).join('').trim();
        const descText =
          header.description?.musicDescriptionShelfRenderer?.description?.runs?.map((r) => r.text).join('').trim() ||
          header.description?.runs?.map((r) => r.text).join('').trim();
        if (strapline) curator = strapline;
        if (descText) description = descText;
        else if (subText && !description) description = subText;
        const thumbs =
          header.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
          header.thumbnail?.croppedSquareThumbnailRenderer?.thumbnail?.thumbnails ||
          [];
        if (thumbs.length > 0) {
          cover = thumbs.slice(-1)[0].url || cover;
        }
      }

      const shelf =
        twoCol?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicPlaylistShelfRenderer ||
        twoCol?.secondaryContents?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer ||
        data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicPlaylistShelfRenderer ||
        data?.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0]?.musicShelfRenderer;

      const list = shelf?.contents || [];
      const seenVids = new Set();

      list.forEach((wrapper, idx) => {
        const r = wrapper?.musicResponsiveListItemRenderer;
        if (!r) return;
        const flexCols = r.flexColumns || [];
        const f0 = flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const tTitle = f0.map((x) => x.text).join('').trim();
        const playBtn = r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer;
        const vid =
          r.playlistItemData?.videoId ||
          playBtn?.playNavigationEndpoint?.watchEndpoint?.videoId ||
          f0[0]?.navigationEndpoint?.watchEndpoint?.videoId ||
          r.navigationEndpoint?.watchEndpoint?.videoId;

        if (!tTitle || !vid || seenVids.has(vid)) return;

        const rawArtistText = flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map((x) => x.text).join('').trim() || '';
        const cleanArtistParts = rawArtistText
          .split('•')
          .map((s) => s.trim())
          .filter((part) => part && !this._parseDurationSeconds(part) && !/\b(?:views|plays)\b/i.test(part) && !/^\d+(?:\.\d+)?[KMB]?$/i.test(part));
        const artistRun = cleanArtistParts[0] || rawArtistText;
        const albumRun = flexCols[2]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map((x) => x.text).join('').trim();
        let durFormatted = r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text?.runs?.map((x) => x.text).join('').trim() || '';
        if (!this._parseDurationSeconds(durFormatted)) durFormatted = '';
        const durSec = this._parseDurationSeconds(durFormatted) || 210;

        const tThumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const tCover = tThumbs.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        const trackObj = {
          id: `yt-${vid}`,
          videoId: vid,
          youtubeId: vid,
          title: tTitle,
          artist: artistRun || curator || 'Featured Artist',
          album: albumRun || title,
          duration: durSec,
          durationFormatted: durFormatted || this.formatSec(durSec),
          cover: tCover,
          videoThumbnail: `https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`,
          type: 'Song'
        };
        if (isCompilationOrMegaMixTrack(trackObj)) return;
        seenVids.add(vid);
        tracks.push(trackObj);
      });
    }

    const result = {
      id: browseId,
      browseId,
      title,
      curator,
      description: description || `${curator} • Playlist on MUSE`,
      cover,
      tracks,
      isRemotePlaylist: true
    };

    if (tracks.length > 0) {
      this.remotePlaylistCache.set(cacheKey, result);
    }
    return result;
  }

  /**
   * Live YouTube Music Catalog Search (exact Desktop YouTubeMusicService parity)
   * Returns Songs, Videos, Albums with real duration, views, videoId/youtubeId, plus iTunes enrichment
   */
  async searchYTMusic(query, filter = 'all') {
    const trimmed = (query || '').trim();
    if (!trimmed) return [];

    const cacheKey = `${trimmed}_${filter}`.toLowerCase();
    if (this.searchCache.has(cacheKey)) {
      return tasteEngine.rankSearchResults(this.searchCache.get(cacheKey), trimmed, filter);
    }

    const YT_SONGS_PARAM = 'EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D';
    const YT_VIDEOS_PARAM = 'EgWKAQIQAWoKEAMQBBAJEAoQBQ%3D%3D';

    let primaryData = null;
    let songsData = null;

    if (filter === 'songs') {
      songsData = await this.postYTMusic('search', { query: trimmed, params: YT_SONGS_PARAM });
    } else if (filter === 'videos') {
      primaryData = await this.postYTMusic('search', { query: trimmed, params: YT_VIDEOS_PARAM });
    } else {
      primaryData = await this.postYTMusic('search', { query: trimmed });
    }

    let songItems = songsData ? this._extractSearchItems(songsData, { defaultType: 'Song' }) : [];
    const primaryItems = primaryData
      ? this._extractSearchItems(primaryData, { defaultType: filter === 'videos' ? 'Video' : 'Song' })
      : [];

    if (filter === 'all' && primaryItems.length < 6) {
      songsData = await this.postYTMusic('search', { query: trimmed, params: YT_SONGS_PARAM });
      songItems = songsData ? this._extractSearchItems(songsData, { defaultType: 'Song' }) : [];
    }

    const songMetaById = new Map();
    songItems.forEach((s) => {
      if (s.videoId) songMetaById.set(s.videoId, s);
    });

    const results = [];
    const seenVideoIds = new Set();
    const pushItem = (item) => {
      if (!item?.videoId || seenVideoIds.has(item.videoId)) return;
      seenVideoIds.add(item.videoId);
      const songMeta = songMetaById.get(item.videoId);
      if (songMeta) {
        results.push({
          ...item,
          duration: item.duration || songMeta.duration,
          durationFormatted: item.durationFormatted || songMeta.durationFormatted,
          album: item.album && !item.album.endsWith(' - Single') ? item.album : songMeta.album
        });
      } else {
        results.push(item);
      }
    };

    if (filter === 'songs') {
      songItems.forEach(pushItem);
    } else {
      primaryItems.forEach(pushItem);
      if (filter === 'all') {
        songItems.forEach(pushItem);
      }
    }

    // Fallback to iTunes worldwide search ONLY when InnerTube returned 0 hits (avoids iTunes 429 throttling)
    if (results.length === 0) {
      const itunesHits = await musicSearchService.search(trimmed).catch(() => []);
      itunesHits.forEach((t) => {
        results.push({
          ...t,
          durationFormatted: t.duration > 0 ? this.formatSec(t.duration) : '',
          type: 'Song',
          views: ''
        });
      });
    }

    // Clean deduplication: prefer official studio Songs over unofficial lyric/slowed/nightcore uploads
    const deduped = [];
    const seenNormalized = new Set();
    const isUnofficialEdit = (title = '') => /\b(?:slowed|reverb|nightcore|sped\s*up|lyrics?\s*video|8d\s*audio)\b/i.test(title);
    const ordered = [...results].sort((a, b) => {
      if (filter === 'songs') {
        const aUn = isUnofficialEdit(a.title) ? 1 : 0;
        const bUn = isUnofficialEdit(b.title) ? 1 : 0;
        if (aUn !== bUn) return aUn - bUn;
      }
      return 0;
    });

    ordered.forEach((item) => {
      if (isCompilationOrMegaMixTrack(item)) return;
      const normTitle = String(item.title || '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
      const normArt = String(item.artist || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const sig = `${normTitle}__${normArt}__${item.type || 'Song'}`;
      if (normTitle && seenNormalized.has(sig) && isUnofficialEdit(item.title)) return;
      if (normTitle) seenNormalized.add(sig);
      deduped.push(item);
    });

    if (deduped.length > 0) {
      this.searchCache.set(cacheKey, deduped);
    }
    return tasteEngine.rankSearchResults(deduped, trimmed, filter);
  }

  /**
   * Fetch YouTube Music query autocomplete suggestions & direct entity matches (Desktop parity)
   */
  async getSearchSuggestions(query) {
    const trimmed = (query || '').trim();
    if (!trimmed) return { queries: [], items: [] };

    const cacheKey = trimmed.toLowerCase();
    if (this.suggestionsCache.has(cacheKey)) {
      return this.suggestionsCache.get(cacheKey);
    }

    try {
      const data = await this.postYTMusic('music/get_search_suggestions', { input: trimmed });
      if (!data) return { queries: [], items: [] };

      const sections = data.contents || [];
      const queries = [];
      const items = [];

      const sec0 = sections[0]?.searchSuggestionsSectionRenderer?.contents || [];
      sec0.forEach((it) => {
        const r = it.searchSuggestionRenderer || it.historySuggestionRenderer;
        if (!r) return;
        const text =
          r.navigationEndpoint?.searchEndpoint?.query ||
          r.suggestion?.runs?.map((x) => x.text).join('') ||
          '';
        if (text && !queries.some((q) => q.text.toLowerCase() === text.toLowerCase())) {
          queries.push({ text });
        }
      });

      const sec1 = sections[1]?.searchSuggestionsSectionRenderer?.contents || [];
      sec1.forEach((it) => {
        const r = it.musicResponsiveListItemRenderer;
        if (!r) return;

        const f0 = r.flexColumns?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const f1 = r.flexColumns?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const title = f0.map((x) => x.text).join('').trim();
        const subtitle = f1.map((x) => x.text).join('').trim();

        const videoId =
          r.navigationEndpoint?.watchEndpoint?.videoId ||
          r.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId ||
          r.playlistItemData?.videoId ||
          '';

        const thumbs = r.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const cover = thumbs.length
          ? thumbs[thumbs.length - 1].url
          : videoId
          ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
          : '';

        const parts = subtitle.split(' • ').map((s) => s.trim()).filter(Boolean);
        const type = parts[0] || (videoId ? 'Song' : 'Album');
        const artist = parts[1] || 'Featured Artist';
        let durationFormatted = '';
        let views = '';
        parts.slice(2).forEach((p) => {
          if (!durationFormatted && this._parseDurationSeconds(p) > 0) {
            durationFormatted = p;
          } else if (!views) {
            views = p;
          }
        });
        const durationSec = this._parseDurationSeconds(durationFormatted);

        if (title) {
          const itemCandidate = {
            id: videoId ? `yt-${videoId}` : `item-${title}`,
            videoId: videoId || undefined,
            youtubeId: videoId || undefined,
            title,
            subtitle,
            type,
            artist,
            views,
            duration: durationSec,
            durationFormatted,
            cover
          };
          if (!isCompilationOrMegaMixTrack(itemCandidate)) {
            items.push(itemCandidate);
          }
        }
      });

      const result = { queries, items };
      this.suggestionsCache.set(cacheKey, result);
      return result;
    } catch (err) {
      return { queries: [], items: [] };
    }
  }

  _parseRadioPanelItems(data, seenVideoIds) {
    const items = [];
    if (!data) return items;
    const tabs =
      data.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs || [];
    const queueTab = tabs[0]?.tabRenderer?.content?.musicQueueRenderer;
    const panelContents = queueTab?.content?.playlistPanelRenderer?.contents || [];

    panelContents.forEach((it) => {
      const r = it.playlistPanelVideoRenderer;
      if (!r || !r.videoId || seenVideoIds.has(r.videoId)) return;

      seenVideoIds.add(r.videoId);
      const title = r.title?.runs?.[0]?.text || 'Track';
      const artist = r.longBylineText?.runs?.[0]?.text || 'Artist';
      const durationFormatted = r.lengthText?.runs?.[0]?.text || '3:30';

      const parts = durationFormatted.split(':').map(Number);
      const durationSec = parts.length === 2
        ? parts[0] * 60 + parts[1]
        : parts.length === 3
        ? parts[0] * 3600 + parts[1] * 60 + parts[2]
        : 210;

      const thumbs = r.thumbnail?.thumbnails || [];
      const thumbUrl = thumbs.slice(-1)[0]?.url || `https://i.ytimg.com/vi/${r.videoId}/hqdefault.jpg`;

      const trackObj = {
        id: `yt-${r.videoId}`,
        videoId: r.videoId,
        youtubeId: r.videoId,
        title,
        artist,
        album: 'Up Next Radio',
        duration: durationSec,
        durationFormatted,
        cover: thumbUrl,
        videoThumbnail: `https://i.ytimg.com/vi/${r.videoId}/maxresdefault.jpg`,
        type: 'Song',
        views: 'Official Audio'
      };
      if (!isCompilationOrMegaMixTrack(trackObj)) {
        items.push(trackObj);
      }
    });

    return items;
  }

  /**
   * Adaptive Taste + YouTube Radio Generator:
   * - Uses time-bounded candidate caching (15 min TTL, capped at 25 seeds) instead of static permanent caching
   * - Blends candidates from a complementary taste seed so repeating the same song yields fresh, personalized sequencing
   * - Ranks & diversifies every call via tasteEngine (cross-session cooldown, skip suppression, anti-clustering)
   */
  async getRadioQueue(videoId, currentTrack = null, { queue: existingQueue = [], forceFresh = false } = {}) {
    if (!videoId) return [];

    const CACHE_TTL_MS = 15 * 60 * 1000;
    const now = Date.now();
    const cachedEntry = this.radioCache.get(videoId);
    let rawPool = null;

    if (!forceFresh && cachedEntry && Array.isArray(cachedEntry.rawTracks) && (now - cachedEntry.fetchedAt) < CACHE_TTL_MS) {
      rawPool = [...cachedEntry.rawTracks];
    }

    if (!rawPool) {
      const seenVideoIds = new Set();
      if (currentTrack) {
        const curVid = currentTrack.videoId || currentTrack.youtubeId;
        if (curVid) seenVideoIds.add(curVid);
      }
      seenVideoIds.add(videoId);

      const primaryReq = this.postYTMusic('next', { videoId, playlistId: `RDAMVM${videoId}` }).catch(() => null);
      const complementarySeed = tasteEngine.getComplementaryRadioSeed(currentTrack);

      let compReq = Promise.resolve(null);
      if (complementarySeed?.videoId && complementarySeed.videoId !== videoId) {
        compReq = this.postYTMusic('next', {
          videoId: complementarySeed.videoId,
          playlistId: `RDAMVM${complementarySeed.videoId}`
        }).catch(() => null);
      } else if (complementarySeed?.artist) {
        compReq = this.searchYTMusic(`${complementarySeed.artist} official audio`, 'songs').catch(() => []);
      }

      const [primaryData, compData] = await Promise.all([primaryReq, compReq]);
      rawPool = this._parseRadioPanelItems(primaryData, seenVideoIds);

      if (complementarySeed?.videoId && compData) {
        const compTracks = this._parseRadioPanelItems(compData, seenVideoIds).slice(0, 7);
        rawPool.push(...compTracks);
      } else if (Array.isArray(compData) && compData.length > 0) {
        compData.slice(0, 6).forEach((t) => {
          const tVid = t.videoId || t.youtubeId;
          if (tVid && !seenVideoIds.has(tVid)) {
            seenVideoIds.add(tVid);
            rawPool.push(t);
          }
        });
      }

      // Fallback: if radio pool is still small, fetch related tracks for the seed artist
      if (rawPool.length < 8 && currentTrack?.artist) {
        const extraTracks = await this.searchYTMusic(`${currentTrack.artist} top hits`, 'songs').catch(() => []);
        extraTracks.forEach((t) => {
          const tVid = t.videoId || t.youtubeId;
          if (tVid && !seenVideoIds.has(tVid)) {
            seenVideoIds.add(tVid);
            rawPool.push(t);
          }
        });
      }

      if (rawPool.length > 1) {
        if (this.radioCache.size >= 25) {
          const oldestKey = this.radioCache.keys().next().value;
          if (oldestKey) this.radioCache.delete(oldestKey);
        }
        this.radioCache.set(videoId, { rawTracks: rawPool, fetchedAt: now });
      }
    }

    const ranked = tasteEngine.rankAndDiversifyCandidates(rawPool, {
      seedTrack: currentTrack,
      queue: existingQueue
    });

    return currentTrack ? [currentTrack, ...ranked] : ranked;
  }
}

export const homeFeedService = new HomeFeedService();
