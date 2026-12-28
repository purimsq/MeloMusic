// View 5: Live Music Search (YouTube Music Desktop/Mobile Parity + Ceramic Ambient Theme)
import { Icons } from './icons.js';
import { homeFeedService } from '../services/homeFeedService.js';
import { musicSearchService, isCompilationOrMegaMixTrack } from '../services/musicSearchService.js';
import { SAMPLE_TRACKS, DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { ARTISTS } from '../data/artists.js';
import { Storage } from '../services/storage.js';
import { networkService } from '../services/networkService.js';
import { tasteEngine } from '../services/tasteEngine.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { showTrackActionMenu, bindSwipePlayNext } from '../utils/uiHelpers.js';

const SEARCH_MOOD_BROWSE = ['All', 'Energize', 'Relax', 'Workout', 'Focus', 'Party'];

function editDistance(a = '', b = '') {
  const s1 = a.toLowerCase();
  const s2 = b.toLowerCase();
  if (!s1 || !s2) return Math.max(s1.length, s2.length);
  if (Math.abs(s1.length - s2.length) > 3) return 99;
  const dp = Array.from({ length: s1.length + 1 }, () => new Array(s2.length + 1).fill(0));
  for (let i = 0; i <= s1.length; i++) dp[i][0] = i;
  for (let j = 0; j <= s2.length; j++) dp[0][j] = j;
  for (let i = 1; i <= s1.length; i++) {
    for (let j = 1; j <= s2.length; j++) {
      const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[s1.length][s2.length];
}

export function renderSearchView(container, { audioEngine, onSelectTrack, onOpenArtist, onOpenPlaylist }) {
  if (typeof container._cleanupSearch === 'function') {
    container._cleanupSearch();
  }

  let searchTimeout = null;
  let searchWatchdog = null;
  let entryTimer = null;
  let searchSeq = 0;
  let activeFilter = 'all'; // 'all' | 'songs' | 'playlists' | 'videos' | 'artists'
  let searchQuery = '';
  let searchResults = [];
  let playlistResults = [];
  let searchSuggestions = { queries: [], items: [] };
  let artistResults = [...ARTISTS];
  let activeBrowseMood = 'All';
  let moodBrowseTracks = [];
  let isMoodLoading = false;
  let isSearching = false;
  let isEntryLoading = true;
  let isOnline = networkService.isOnline;
  let lastAnimatedResultSig = '';

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(sec) {
    if (!sec || isNaN(sec) || sec <= 0) return '3:20';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function renderHighlightedQuery(text, q) {
    const safeText = String(text || '');
    const cleanQ = (q || '').trim();
    if (!cleanQ) return `<span class="suggest-text">${escapeHtml(safeText)}</span>`;
    const idx = safeText.toLowerCase().indexOf(cleanQ.toLowerCase());
    if (idx === -1) return `<span class="suggest-text">${escapeHtml(safeText)}</span>`;
    const before = safeText.slice(0, idx);
    const match = safeText.slice(idx, idx + cleanQ.length);
    const after = safeText.slice(idx + cleanQ.length);
    return `<span class="suggest-text">${escapeHtml(before)}<strong>${escapeHtml(match)}</strong>${escapeHtml(after)}</span>`;
  }

  function getOfflineLibraryTracks() {
    const liked = Storage.getLikedSongs();
    const deviceTracks = Storage.getDeviceTracksSync();
    const combined = [...liked];
    deviceTracks.forEach(dt => {
      if (!combined.some(c => c.id === dt.id)) combined.push(dt);
    });
    return combined;
  }

  function findMatchedArtist(trimmedLower) {
    if (!trimmedLower || trimmedLower.length < 2) return null;
    const favIds = Storage.getFavoriteArtists();
    const userArtists = homeFeedService.resolveArtistObjects(favIds);

    const exactOrPrefix =
      ARTISTS.find(
        a =>
          a.name.toLowerCase() === trimmedLower ||
          a.name.toLowerCase().startsWith(trimmedLower) ||
          trimmedLower.startsWith(a.name.toLowerCase())
      ) ||
      userArtists.find(
        a => a.name.toLowerCase() === trimmedLower || a.name.toLowerCase().startsWith(trimmedLower)
      ) ||
      artistResults.find(
        a => a.name.toLowerCase() === trimmedLower || a.name.toLowerCase().startsWith(trimmedLower)
      ) ||
      searchResults.find(
        r => r.type === 'Artist' || (r.artist && r.artist.toLowerCase() === trimmedLower)
      );

    if (exactOrPrefix) return exactOrPrefix;

    // Typo-tolerant artist fallback (e.g. "ed sheren", "weknd", "bilie")
    if (trimmedLower.length >= 4) {
      const pool = [...userArtists, ...ARTISTS];
      let best = null;
      let bestDist = 3;
      pool.forEach((a) => {
        if (!a?.name) return;
        const nameLower = a.name.toLowerCase();
        const maxDist = nameLower.length >= 8 ? 2 : 1;
        const d = editDistance(trimmedLower, nameLower);
        if (d <= maxDist && d < bestDist) {
          bestDist = d;
          best = a;
        }
      });
      if (best) return best;
    }
    return null;
  }

  function buildShellHtml() {
    const isCurrentlyActive = container.querySelector('.view')?.classList.contains('active');
    return `
      <div class="view view-search ${isCurrentlyActive ? 'active' : ''}" id="view-search">
        <div class="search-fixed-header">
          <div class="search-top-title-row">
            <h2 class="search-page-headline">Search</h2>
            ${!isOnline ? `
              <span class="status-pill-inline offline" title="Offline Mode">
                ${Icons.wifiOff(11)} Offline
              </span>
            ` : ''}
          </div>

          <div class="search-input-wrap">
            ${Icons.search(18)}
            <input
              type="text"
              id="global-search-input"
              value="${escapeHtml(searchQuery)}"
              placeholder="${isOnline ? 'Songs, playlists, artists, music videos...' : 'Search downloaded & device music...'}"
              autocomplete="off"
            />
            <button type="button" id="btn-clear-search" class="btn-clear-search-mobile" style="display: ${searchQuery ? 'inline-flex' : 'none'};" title="Clear search">
              ${Icons.close(16)}
            </button>
          </div>

          <div class="search-category-pills">
            ${['all', 'songs', 'playlists', 'videos', 'artists'].map(flt => `
              <button type="button" class="mood-filter-chip search-cat-btn ${activeFilter === flt ? 'active' : ''}" data-filter="${flt}">
                ${flt === 'all' ? 'All' : flt.charAt(0).toUpperCase() + flt.slice(1)}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="search-results-scrollable" id="search-results-list">
          ${renderBodyHtml()}
        </div>
      </div>
    `;
  }

  function triggerEntryReveal() {
    clearTimeout(entryTimer);
    if (searchQuery.trim()) {
      isEntryLoading = false;
      return;
    }
    isEntryLoading = true;
    refreshResults();
    entryTimer = setTimeout(() => {
      isEntryLoading = false;
      if (!searchQuery.trim() && container.querySelector('#view-search')) {
        refreshResults();
      }
    }, 520);
  }

  function getPersonalizedDiscoverPool() {
    if (!isOnline) return getOfflineLibraryTracks();
    if (activeBrowseMood && activeBrowseMood !== 'All' && moodBrowseTracks.length > 0) {
      return moodBrowseTracks.filter((t) => !isCompilationOrMegaMixTrack(t));
    }
    const cached = homeFeedService.cachedFeed;
    const rawPool = [
      ...(cached?.quickPicks || []),
      ...(cached?.topHits || []),
      ...SAMPLE_TRACKS
    ].filter((t) => !isCompilationOrMegaMixTrack(t));
    const ranked = tasteEngine.rankAndDiversifyCandidates(rawPool, {});
    return ranked.length > 0 ? ranked : SAMPLE_TRACKS;
  }

  function renderEmptyStateHtml() {
    if (isEntryLoading) {
      return `
        <div class="page-loading-center compact" style="min-height: 44vh;">
          <div class="ceramic-spinner"></div>
        </div>
      `;
    }

    const history = Storage.getSearchHistory();
    const discoverPool = getPersonalizedDiscoverPool();
    const priorityArtists = tasteEngine.getDynamicPriorityArtists(2);
    const discoverEyebrow = !isOnline
      ? 'Offline Library'
      : activeBrowseMood !== 'All'
      ? `${activeBrowseMood} Vibe`
      : priorityArtists.length > 0
      ? `Picked for your ${priorityArtists[0]} taste`
      : 'Quick Start';

    return `
      <div class="yt-mobile-search-empty artist-reveal">
        <!-- 1. Recent Searches Rows (YT Music Style) -->
        ${history.length > 0 ? `
          <section class="search-section-block">
            <div class="search-section-head">
              <span class="section-label-caps" style="margin-bottom: 0;">Recent Searches</span>
              <button type="button" id="btn-clear-search-history" class="inline-text-action">Clear All</button>
            </div>
            <div class="search-suggest-list">
              ${history.map((item, idx) => `
                <div class="search-suggest-row is-history-row" data-hist-idx="${idx}" data-query="${escapeHtml(item)}">
                  <span class="suggest-icon-col">${Icons.history(16)}</span>
                  <span class="suggest-text">${escapeHtml(item)}</span>
                  <button type="button" class="btn-flat-more btn-remove-history-row" data-remove-query="${escapeHtml(item)}" title="Remove">
                    ${Icons.close(14)}
                  </button>
                </div>
              `).join('')}
            </div>
          </section>
        ` : `
          <div class="search-history-blank-hint">
            ${Icons.history(20)}
            <span>Your recent searches will appear here</span>
          </div>
        `}

        <!-- 2. Browse Moods / Explore Vibes (Spotify-style zero-query discovery) -->
        ${isOnline && activeFilter !== 'artists' ? `
          <div class="search-mood-browse-pills">
            ${SEARCH_MOOD_BROWSE.map(mood => `
              <button type="button" class="mood-filter-chip search-mood-btn ${activeBrowseMood === mood ? 'active' : ''}" data-mood="${mood}">
                ${mood}
              </button>
            `).join('')}
          </div>
        ` : ''}

        <!-- 3. Browse Artists or Personalized / Mood Discover Shelf -->
        ${activeFilter === 'artists' ? renderArtistsGridHtml(ARTISTS) : `
          <section class="search-section-block">
            <div class="search-section-head">
              <div>
                <span class="section-eyebrow-txt">${escapeHtml(discoverEyebrow)}</span>
                <h3 class="flat-section-title" style="font-size: 16px;">${isOnline ? (activeBrowseMood !== 'All' ? `${activeBrowseMood} Mix` : 'Recommended to Play') : 'Ready Offline'}</h3>
              </div>
              ${isMoodLoading ? `<div class="melo-mini-spinner"></div>` : ''}
            </div>
            <div class="flat-track-list">
              ${discoverPool.slice(0, 12).map((t, idx) => renderTrackRowHtml(t, idx, discoverPool)).join('')}
            </div>
          </section>
        `}
      </div>
    `;
  }

  function renderArtistsGridHtml(artists) {
    if (!artists || artists.length === 0) {
      return `
        <div class="flat-empty-state">
          <div class="flat-empty-icon">${Icons.search(26)}</div>
          <p class="flat-empty-title">No artists found</p>
          <span class="flat-empty-sub">Try searching a different artist name.</span>
        </div>
      `;
    }

    return `
      <div class="search-artists-grid">
        ${artists.map(artist => `
          <div class="search-artist-tile" data-artist-name="${escapeHtml(artist.name)}">
            <div class="search-artist-circle">
              <img src="${artist.photo || DEFAULT_FALLBACK_COVER}" alt="${escapeHtml(artist.name)}" loading="lazy" onerror="this.src='${DEFAULT_FALLBACK_COVER}'" />
            </div>
            <span class="search-artist-name">${escapeHtml(artist.name)}</span>
            <span class="search-artist-genre">${escapeHtml(artist.genre || 'Artist')}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderSearchRowSkeletons(count = 7) {
    return `
      <section class="search-section-block" aria-hidden="true">
        <div class="flat-track-list">
          ${Array.from({ length: count }).map(() => `
            <div class="yt-search-result-row" style="pointer-events: none;">
              <div class="search-art-wrap muse-skel"></div>
              <div class="flat-row-info" style="gap: 6px;">
                <div class="muse-skel home-skel-line" style="width: 64%; height: 12px;"></div>
                <div class="muse-skel home-skel-line" style="width: 44%; height: 10px;"></div>
              </div>
            </div>
          `).join('')}
        </div>
      </section>
    `;
  }

  function renderTrackRowHtml(track, idx, listRef, { animIdx = null } = {}) {
    const isCurrent = audioEngine?.currentTrack?.id === track.id || (track.youtubeId && audioEngine?.currentTrack?.youtubeId === track.youtubeId);
    const isPlayingNow = audioEngine?.isPlaying;
    const isLiked = Storage.isSongLiked(track);
    const isDevice = track.source === 'device' || track.isDeviceTrack;
    const isVideo = track.type === 'Video' || (track.title || '').toLowerCase().includes('official video');
    const typeLabel = isDevice ? 'Device' : (track.type || (isVideo ? 'Video' : 'Song'));
    const durText = track.duration > 0
      ? formatTime(track.duration)
      : (track.durationFormatted && track.durationFormatted !== '0:00' ? track.durationFormatted : '');
    const baseSub = track.subtitle || `${typeLabel} • ${track.artist}${track.views ? ` • ${track.views}` : ''}`;
    const subText = durText && !baseSub.includes(durText) ? `${baseSub} • ${durText}` : baseSub;
    const animCls = animIdx !== null ? 'spotify-search-row-in' : '';
    const animStyle = animIdx !== null ? `style="--sp-idx: ${animIdx};"` : '';

    return `
      <div class="yt-search-result-row ${animCls} ${isCurrent ? 'playing' : ''}" ${animStyle} data-track-idx="${idx}" data-track-id="${escapeHtml(track.id)}" data-pool="${listRef === searchResults ? 'search' : 'discover'}">
        <div class="search-art-wrap muse-skel ${isVideo ? 'is-video' : ''}">
          <img class="muse-lazy-img" src="${getTrackArtworkUrl(track)}" alt="${escapeHtml(track.title)}" loading="lazy" onload="this.classList.add('is-loaded')" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}';this.classList.add('is-loaded')" />
          ${isCurrent && isPlayingNow ? `
            <div class="search-art-eq-overlay">
              <div class="mini-eq-bars" style="--eq-color: #FFF;"><span></span><span></span><span></span></div>
            </div>
          ` : ''}
        </div>
        <div class="flat-row-info">
          <span class="flat-row-title ${isCurrent ? 'active' : ''}">${escapeHtml(track.title)}</span>
          <span class="flat-row-sub">${escapeHtml(subText)}</span>
        </div>
        <div class="flat-row-trailing">
          <button type="button" class="btn-row-heart btn-row-like ${isLiked ? 'liked' : ''}" data-like-id="${escapeHtml(track.id)}" title="${isLiked ? 'Unlike' : 'Save to Liked'}">
            ${Icons.heart(15, isLiked)}
          </button>
          <button type="button" class="btn-flat-more btn-search-more" data-track-id="${escapeHtml(track.id)}" title="More options">
            ${Icons.moreVertical(16)}
          </button>
        </div>
      </div>
    `;
  }

  function renderPlaylistSearchRowHtml(pl, { animIdx = null } = {}) {
    const isSaved = Storage.isRemotePlaylistSaved(pl.browseId);
    const metaLabel = `Playlist • ${pl.curator || 'YouTube Music'}${pl.trackCountText ? ` • ${pl.trackCountText}` : ''}`;
    const animCls = animIdx !== null ? 'spotify-search-row-in' : '';
    const animStyle = animIdx !== null ? `style="--sp-idx: ${animIdx};"` : '';
    return `
      <div class="yt-search-result-row search-playlist-row ${animCls}" ${animStyle} data-browse-id="${escapeHtml(pl.browseId)}">
        <div class="search-art-wrap muse-skel is-playlist">
          <img class="muse-lazy-img" src="${pl.cover || DEFAULT_FALLBACK_COVER}" alt="${escapeHtml(pl.title)}" loading="lazy" onload="this.classList.add('is-loaded')" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}';this.classList.add('is-loaded')" />
          <span class="search-playlist-badge" aria-hidden="true">${Icons.music(10)}</span>
        </div>
        <div class="flat-row-info">
          <span class="flat-row-title">${escapeHtml(pl.title)}</span>
          <span class="flat-row-sub">${escapeHtml(metaLabel)}</span>
        </div>
        <div class="flat-row-trailing">
          ${isSaved ? `<span class="search-playlist-saved-pill">${Icons.check(11)} Saved</span>` : ''}
          <span class="btn-flat-more" style="pointer-events: none;">${Icons.chevronRight(16)}</span>
        </div>
      </div>
    `;
  }

  function buildUnifiedSearchRows(rankedTracks, playlists, filter) {
    if (filter !== 'all' || !Array.isArray(playlists) || playlists.length === 0) {
      return rankedTracks.map((t, idx) => ({ kind: 'track', item: t, trackIdx: idx }));
    }

    const woven = [];
    const plSlice = playlists.slice(0, 4);
    let plIdx = 0;

    if (rankedTracks.length === 0) {
      return plSlice.map((pl) => ({ kind: 'playlist', item: pl }));
    }

    rankedTracks.forEach((t, idx) => {
      woven.push({ kind: 'track', item: t, trackIdx: idx });
      // Weave matching playlists gently after the top 2 results, then every 4 songs
      if (plIdx < plSlice.length && (idx === 1 || (idx > 2 && (idx - 1) % 4 === 0))) {
        woven.push({ kind: 'playlist', item: plSlice[plIdx++] });
      }
    });

    while (plIdx < plSlice.length) {
      woven.push({ kind: 'playlist', item: plSlice[plIdx++] });
    }
    return woven;
  }

  function renderBodyHtml() {
    const trimmed = searchQuery.trim();
    const trimmedLower = trimmed.toLowerCase();

    if (!trimmed) {
      return renderEmptyStateHtml();
    }

    const searchHistory = Storage.getSearchHistory();
    const matchingHistory = searchHistory.filter(item => item.toLowerCase().includes(trimmedLower)).slice(0, 3);
    const ytQuerySuggestions = (searchSuggestions?.queries || []).filter(sugg => {
      const text = typeof sugg === 'string' ? sugg : sugg.text;
      return text && !matchingHistory.some(h => h.toLowerCase() === text.toLowerCase());
    }).slice(0, 4);

    const matchedArtist = findMatchedArtist(trimmedLower);

    if (activeFilter === 'artists') {
      const combinedArtists = [...artistResults];
      if (matchedArtist && matchedArtist.name && !combinedArtists.some(a => a.name.toLowerCase() === matchedArtist.name.toLowerCase())) {
        combinedArtists.unshift(matchedArtist);
      }
      return `
        ${isSearching ? `
          <div class="page-loading-center compact">
            <div class="ceramic-spinner"></div>
            <span>Searching artists...</span>
          </div>
        ` : renderArtistsGridHtml(combinedArtists)}
      `;
    }

    if (activeFilter === 'playlists') {
      if (isSearching && playlistResults.length === 0) {
        return `<div class="yt-mobile-search-active">${renderSearchRowSkeletons(6)}</div>`;
      }
      const plSig = `${trimmedLower}__playlists__${playlistResults.length}`;
      const animatePl = playlistResults.length > 0 && plSig !== lastAnimatedResultSig;
      return `
        <div class="yt-mobile-search-active" data-result-sig="${escapeHtml(animatePl ? plSig : '')}">
          ${playlistResults.length > 0 ? `
            <section class="search-section-block">
              <div class="search-section-head">
                <span class="section-label-caps" style="margin-bottom: 0;">Playlists (${playlistResults.length})</span>
                ${isSearching ? `<div class="melo-mini-spinner"></div>` : ''}
              </div>
              <div class="flat-track-list">
                ${playlistResults.map((pl, rIdx) => renderPlaylistSearchRowHtml(pl, { animIdx: animatePl ? rIdx : null })).join('')}
              </div>
            </section>
          ` : `
            <div class="flat-empty-state">
              <div class="flat-empty-icon">${Icons.music(26)}</div>
              <p class="flat-empty-title">No playlists for "${escapeHtml(trimmed)}"</p>
              <span class="flat-empty-sub">Try another artist, mood, or playlist keyword.</span>
            </div>
          `}
        </div>
      `;
    }

    // Merge direct YT suggestion items & full search results, respecting activeFilter (All / Songs / Videos)
    const rawPool = [];
    const seenKeys = new Set();
    const pushUnique = (item) => {
      if (!item || !item.title || isCompilationOrMegaMixTrack(item)) return;
      const vidKey = item.videoId || item.youtubeId || item.id || `${item.title}-${item.artist}`;
      if (seenKeys.has(vidKey)) return;
      seenKeys.add(vidKey);
      rawPool.push(item);
    };

    searchResults.forEach(pushUnique);
    (searchSuggestions?.items || []).forEach(pushUnique);

    const rawFiltered = rawPool.filter(track => {
      if (activeFilter === 'videos') {
        return track.type === 'Video' || (track.title && track.title.toLowerCase().includes('video'));
      }
      if (activeFilter === 'songs') {
        return track.type !== 'Video';
      }
      return true;
    });
    const filteredItems = tasteEngine.rankSearchResults(rawFiltered, trimmed, activeFilter);
    const unifiedRows = buildUnifiedSearchRows(filteredItems, playlistResults, activeFilter);
    const resultSig = unifiedRows.length > 0 ? `${trimmedLower}__${activeFilter}` : '';
    const animateRows = Boolean(resultSig && resultSig !== lastAnimatedResultSig);

    if (isSearching && filteredItems.length === 0 && playlistResults.length === 0 && matchingHistory.length === 0 && ytQuerySuggestions.length === 0) {
      return `<div class="yt-mobile-search-active">${renderSearchRowSkeletons(7)}</div>`;
    }

    return `
      <div class="yt-mobile-search-active" data-result-sig="${escapeHtml(animateRows ? resultSig : '')}">
        <!-- 1. Query Autocomplete Suggestions (Matching History + Live YTMusic Suggestions + Fill Arrow) -->
        ${(matchingHistory.length > 0 || ytQuerySuggestions.length > 0) ? `
          <div class="search-suggest-list compact-gap">
            ${matchingHistory.map(histText => `
              <div class="search-suggest-row is-history-row" data-query="${escapeHtml(histText)}">
                <span class="suggest-icon-col">${Icons.history(15)}</span>
                <span class="suggest-text">${escapeHtml(histText)}</span>
                <button type="button" class="btn-flat-more btn-remove-history-row" data-remove-query="${escapeHtml(histText)}" title="Remove">
                  ${Icons.close(13)}
                </button>
              </div>
            `).join('')}

            ${ytQuerySuggestions.map(sugg => {
              const text = typeof sugg === 'string' ? sugg : sugg.text;
              return `
                <div class="search-suggest-row is-yt-suggest" data-query="${escapeHtml(text)}">
                  <span class="suggest-icon-col">${Icons.search(15)}</span>
                  ${renderHighlightedQuery(text, trimmed)}
                  <button type="button" class="btn-flat-more btn-fill-suggest-query" data-fill-query="${escapeHtml(text)}" title="Fill search">
                    ↗
                  </button>
                </div>
              `;
            }).join('')}
          </div>
        ` : ''}

        <!-- 2. Top Result Artist Highlight -->
        ${matchedArtist && activeFilter === 'all' ? `
          <div class="search-matched-artist-strip" id="btn-matched-artist" data-artist-name="${escapeHtml(matchedArtist.name || matchedArtist.artist)}">
            <div class="search-matched-avatar">
              <img src="${matchedArtist.photo || matchedArtist.image || matchedArtist.avatar || matchedArtist.cover || DEFAULT_FALLBACK_COVER}" alt="${escapeHtml(matchedArtist.name || matchedArtist.artist)}" onerror="this.src='${DEFAULT_FALLBACK_COVER}'" />
            </div>
            <div class="search-matched-info">
              <div class="search-matched-name-row">
                <span class="search-matched-name">${escapeHtml(matchedArtist.name || matchedArtist.artist)}</span>
                <span class="artist-verified-badge-sm">${Icons.check(9)}</span>
              </div>
              <span class="search-matched-sub">Artist • Official Profile</span>
            </div>
            <span class="btn-ceramic-pill" style="padding: 6px 12px; font-size: 11.5px;">Open</span>
          </div>
        ` : ''}

        <!-- 3. Unified Search Results (Top song #1 on list + woven playlists in All mode, filtered cleanly by top pills) -->
        ${isSearching && unifiedRows.length === 0 ? renderSearchRowSkeletons(7) : unifiedRows.length > 0 ? `
          <section class="search-section-block">
            <div class="search-section-head">
              <span class="section-label-caps" style="margin-bottom: 0;">${activeFilter === 'videos' ? `Videos (${filteredItems.length})` : activeFilter === 'songs' ? `Songs (${filteredItems.length})` : 'Top Results'}</span>
              ${isSearching ? `<div class="melo-mini-spinner"></div>` : ''}
            </div>
            <div class="flat-track-list" id="search-track-results-rows">
              ${unifiedRows.map((entry, rIdx) => entry.kind === 'playlist'
                ? renderPlaylistSearchRowHtml(entry.item, { animIdx: animateRows ? rIdx : null })
                : renderTrackRowHtml(entry.item, entry.trackIdx, searchResults, { animIdx: animateRows ? rIdx : null })
              ).join('')}
            </div>
          </section>
        ` : (!matchedArtist && matchingHistory.length === 0 && ytQuerySuggestions.length === 0) ? `
          <div class="flat-empty-state">
            <div class="flat-empty-icon">${Icons.search(26)}</div>
            <p class="flat-empty-title">No results for "${escapeHtml(trimmed)}"</p>
            <span class="flat-empty-sub">Try checking spelling or switching filter tabs.</span>
          </div>
        ` : ''}
      </div>
    `;
  }

  function refreshResults() {
    const listEl = container.querySelector('#search-results-list');
    if (!listEl) return;
    try {
      listEl.innerHTML = renderBodyHtml();
      const renderedSig = listEl.querySelector('[data-result-sig]')?.dataset?.resultSig;
      if (renderedSig) {
        lastAnimatedResultSig = renderedSig;
      }
      listEl.querySelectorAll('img.muse-lazy-img').forEach((img) => {
        if (img.complete && img.naturalWidth > 0) img.classList.add('is-loaded');
      });
      bindDynamicEvents();
    } catch (err) {
      console.warn('Search render recovery:', err);
      listEl.innerHTML = `
        <div class="flat-empty-state">
          <div class="flat-empty-icon">${Icons.search(26)}</div>
          <p class="flat-empty-title">Could not render search results</p>
          <span class="flat-empty-sub">Please try another search query.</span>
        </div>
      `;
    }
  }

  async function executeSearch(q) {
    const seq = ++searchSeq;
    clearTimeout(searchWatchdog);
    const trimmed = (q || '').trim();
    if (!trimmed) {
      searchResults = [];
      playlistResults = [];
      searchSuggestions = { queries: [], items: [] };
      artistResults = [...ARTISTS];
      lastAnimatedResultSig = '';
      isSearching = false;
      refreshResults();
      return;
    }

    const deviceTracks = Storage.getDeviceTracksSync();
    const qLower = trimmed.toLowerCase();
    const deviceMatches = deviceTracks.filter(t =>
      (t.title && t.title.toLowerCase().includes(qLower)) ||
      (t.artist && t.artist.toLowerCase().includes(qLower)) ||
      (t.album && t.album.toLowerCase().includes(qLower))
    ).map(t => ({ ...t, type: 'Device', durationFormatted: formatTime(t.duration) }));

    if (!isOnline) {
      const offlinePool = getOfflineLibraryTracks();
      searchResults = offlinePool.filter(t =>
        (t.title && t.title.toLowerCase().includes(qLower)) ||
        (t.artist && t.artist.toLowerCase().includes(qLower)) ||
        (t.album && t.album.toLowerCase().includes(qLower))
      ).map(t => ({ ...t, durationFormatted: formatTime(t.duration) }));
      playlistResults = Storage.getPlaylists().filter(pl =>
        (pl.title || '').toLowerCase().includes(qLower)
      );
      artistResults = ARTISTS.filter(a => a.name.toLowerCase().includes(qLower));
      isSearching = false;
      refreshResults();
      return;
    }

    isSearching = true;
    searchResults = [...deviceMatches];
    playlistResults = [];
    refreshResults();

    // Watchdog prevents any hung network bridge call from trapping the spinner forever
    searchWatchdog = setTimeout(() => {
      if (seq === searchSeq && isSearching) {
        isSearching = false;
        refreshResults();
      }
    }, 7500);

    try {
      const shouldSearchTracks = activeFilter !== 'playlists' && activeFilter !== 'artists';
      const shouldSearchPlaylists = activeFilter === 'all' || activeFilter === 'playlists';

      const tracksTask = shouldSearchTracks
        ? homeFeedService.searchYTMusic(trimmed, activeFilter).catch(() => [])
        : Promise.resolve([]);
      const suggTask = homeFeedService.getSearchSuggestions(trimmed).catch(() => ({ queries: [], items: [] }));
      const artistsTask = activeFilter === 'artists'
        ? musicSearchService.searchArtistsWorldwide(trimmed).catch(() => [])
        : Promise.resolve([]);
      const playlistsTask = shouldSearchPlaylists
        ? homeFeedService.searchPlaylists(trimmed, { quickMode: activeFilter === 'all' }).catch(() => [])
        : Promise.resolve([]);

      // Update UI incrementally as suggestions & playlists finish, never blocking primary song results
      suggTask.then((ytSugg) => {
        if (seq !== searchSeq) return;
        searchSuggestions = ytSugg || { queries: [], items: [] };
        refreshResults();
      });

      playlistsTask.then((ytPlaylists) => {
        if (seq !== searchSeq) return;
        playlistResults = ytPlaylists || [];
        if (activeFilter === 'playlists') isSearching = false;
        refreshResults();
      });

      const [ytResults, worldwideArt] = await Promise.all([tracksTask, artistsTask]);
      if (seq !== searchSeq) return;

      const combined = shouldSearchTracks ? [...deviceMatches] : [];
      (ytResults || []).forEach(r => {
        if (!isCompilationOrMegaMixTrack(r) && !combined.some(c => c.id === r.id || (r.videoId && c.videoId === r.videoId))) {
          combined.push(r);
        }
      });
      searchResults = combined;

      if (activeFilter === 'artists') {
        const localArt = ARTISTS.filter(a => a.name.toLowerCase().includes(qLower));
        const mergedArt = [...localArt];
        (worldwideArt || []).forEach(wa => {
          if (!mergedArt.some(a => a.name.toLowerCase() === wa.name.toLowerCase())) {
            mergedArt.push(wa);
          }
        });
        artistResults = mergedArt;
      }

      if (activeFilter !== 'playlists') {
        isSearching = false;
        refreshResults();
      }

      await Promise.allSettled([suggTask, playlistsTask]);
    } catch (e) {
      console.warn('Search error:', e);
    } finally {
      clearTimeout(searchWatchdog);
      if (seq === searchSeq) {
        isSearching = false;
        refreshResults();
      }
    }
  }

  function runImmediateQuery(queryText) {
    const trimmed = (queryText || '').trim();
    if (!trimmed) return;
    searchQuery = trimmed;
    Storage.addSearchHistory(trimmed);
    const input = container.querySelector('#global-search-input');
    const clearBtn = container.querySelector('#btn-clear-search');
    if (input) input.value = trimmed;
    if (clearBtn) clearBtn.style.display = 'inline-flex';
    executeSearch(trimmed);
  }

  function bindDynamicEvents() {
    const listEl = container.querySelector('#search-results-list');
    if (!listEl) return;

    listEl.querySelector('#btn-clear-search-history')?.addEventListener('click', () => {
      Storage.clearSearchHistory();
      refreshResults();
    });

    listEl.querySelectorAll('.btn-remove-history-row').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const q = btn.dataset.removeQuery;
        if (q) {
          Storage.removeSearchHistory(q);
          refreshResults();
        }
      });
    });

    listEl.querySelectorAll('.search-suggest-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-remove-history-row') || e.target.closest('.btn-fill-suggest-query')) return;
        const q = row.dataset.query;
        if (q) {
          tasteEngine.recordSearchIntent(q);
          runImmediateQuery(q);
        }
      });
    });

    listEl.querySelectorAll('.btn-fill-suggest-query').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const fillQ = btn.dataset.fillQuery;
        const input = container.querySelector('#global-search-input');
        const clearBtn = container.querySelector('#btn-clear-search');
        if (input && fillQ) {
          searchQuery = fillQ;
          input.value = fillQ;
          if (clearBtn) clearBtn.style.display = 'inline-flex';
          input.focus();
          executeSearch(fillQ);
        }
      });
    });

    listEl.querySelectorAll('.search-mood-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const mood = btn.dataset.mood || 'All';
        if (mood === activeBrowseMood) return;
        activeBrowseMood = mood;
        if (mood === 'All') {
          moodBrowseTracks = [];
          isMoodLoading = false;
          refreshResults();
          return;
        }
        isMoodLoading = true;
        refreshResults();
        const tracks = await homeFeedService.getMoodFeed(mood).catch(() => []);
        moodBrowseTracks = tracks || [];
        isMoodLoading = false;
        if (!searchQuery.trim() && container.querySelector('#view-search')) {
          refreshResults();
        }
      });
    });

    listEl.querySelectorAll('.search-playlist-row').forEach(row => {
      row.addEventListener('click', () => {
        const bId = row.dataset.browseId;
        const pl = playlistResults.find(p => String(p.browseId) === String(bId) || String(p.id) === String(bId));
        if (pl && onOpenPlaylist) {
          if (searchQuery.trim()) Storage.addSearchHistory(pl.title || searchQuery.trim());
          onOpenPlaylist(pl);
        }
      });
    });

    listEl.querySelector('#btn-matched-artist')?.addEventListener('click', (e) => {
      const name = e.currentTarget.dataset.artistName;
      if (!name) return;
      Storage.addSearchHistory(name);
      tasteEngine.recordSearchIntent(name, { artist: name });
      const found = findMatchedArtist(name.toLowerCase()) || { name, genre: 'Artist' };
      if (onOpenArtist) onOpenArtist(found.name ? found : { name, photo: found.cover, genre: 'Artist' });
    });

    listEl.querySelectorAll('.search-artist-tile').forEach(tile => {
      tile.addEventListener('click', () => {
        const artistName = tile.dataset.artistName;
        if (!artistName) return;
        Storage.addSearchHistory(artistName);
        tasteEngine.recordSearchIntent(artistName, { artist: artistName });
        const found = artistResults.find(a => a.name === artistName) || ARTISTS.find(a => a.name === artistName) || { name: artistName, genre: 'Artist' };
        if (onOpenArtist) onOpenArtist(found);
      });
    });

    const currentDiscoverPool = getPersonalizedDiscoverPool();
    const combinedPlayablePool = [...searchResults, ...(searchSuggestions?.items || []), ...currentDiscoverPool];

    listEl.querySelectorAll('.yt-search-result-row:not(.search-playlist-row)').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-row-like') || e.target.closest('.btn-search-more')) return;
        const trackId = row.dataset.trackId;
        const poolKind = row.dataset.pool;
        const track = combinedPlayablePool.find(t => String(t.id) === String(trackId));
        if (!track) return;

        if (!track.videoId && !track.youtubeId && !track.audioUrl && !track.isDeviceTrack && track.source !== 'device' && !track.needsResolution) {
          runImmediateQuery(track.title);
          return;
        }

        const qTrim = searchQuery.trim();
        if (qTrim) {
          Storage.addSearchHistory(track.title || qTrim);
          tasteEngine.recordSearchIntent(qTrim, track);
        }

        const isDevice = track.source === 'device' || track.isDeviceTrack;
        if (audioEngine) {
          if (isDevice) {
            const allDevice = Storage.getDeviceTracksSync();
            const devIdx = allDevice.findIndex(dt => dt.id === track.id);
            audioEngine.setQueue(devIdx >= 0 ? allDevice : [track], Math.max(0, devIdx), true, 'device');
          } else if (poolKind === 'search') {
            // Desktop parity: clicking a song from Search plays it and builds an official Radio queue around it
            audioEngine.setQueue([track], 0, true, 'youtube');
          } else {
            const queueBase = currentDiscoverPool.filter(t => !(t.source === 'device' || t.isDeviceTrack));
            const idxInQueue = queueBase.findIndex(t => t.id === track.id);
            audioEngine.setQueue(idxInQueue >= 0 ? queueBase : [track], Math.max(0, idxInQueue), true, 'youtube');
          }
        }
        if (onSelectTrack) onSelectTrack(track);
      });
    });

    listEl.querySelectorAll('.btn-row-like').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const trackId = btn.dataset.likeId;
        const track = combinedPlayablePool.find(t => String(t.id) === String(trackId));
        if (!track) return;
        const liked = await Storage.toggleLikeSong(track);
        btn.classList.toggle('liked', liked);
        btn.innerHTML = Icons.heart(15, liked);
      });
    });

    listEl.querySelectorAll('.btn-search-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const trackId = btn.dataset.trackId;
        const track = combinedPlayablePool.find(t => String(t.id) === String(trackId));
        if (track) showTrackActionMenu(track, { audioEngine });
      });
    });

    bindSwipePlayNext(
      listEl,
      '.yt-search-result-row',
      (row) => {
        const trackId = row.dataset.trackId;
        const track = combinedPlayablePool.find(t => String(t.id) === String(trackId));
        if (!track || (!track.videoId && !track.youtubeId && !track.audioUrl && !track.isDeviceTrack && track.source !== 'device' && !track.needsResolution)) {
          return null;
        }
        return track;
      },
      { audioEngine }
    );
  }

  function attachHeaderEvents() {
    const input = container.querySelector('#global-search-input');
    const clearBtn = container.querySelector('#btn-clear-search');
    const catButtons = container.querySelectorAll('.search-cat-btn');

    catButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        catButtons.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeFilter = btn.dataset.filter;
        if ((activeFilter === 'artists' || activeFilter === 'playlists') && searchQuery.trim() && isOnline) {
          executeSearch(searchQuery.trim());
        } else {
          refreshResults();
        }
      });
    });

    input?.addEventListener('input', (e) => {
      clearTimeout(entryTimer);
      isEntryLoading = false;
      searchQuery = e.target.value;
      const trimmed = searchQuery.trim();
      if (clearBtn) clearBtn.style.display = searchQuery ? 'inline-flex' : 'none';
      if (searchTimeout) clearTimeout(searchTimeout);
      if (!trimmed) {
        executeSearch('');
        return;
      }
      searchTimeout = setTimeout(() => executeSearch(trimmed), 240);
    });

    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const trimmed = input.value.trim();
        if (trimmed) {
          clearTimeout(searchTimeout);
          runImmediateQuery(trimmed);
        }
      }
    });

    clearBtn?.addEventListener('click', () => {
      searchQuery = '';
      if (input) {
        input.value = '';
        input.focus();
      }
      if (clearBtn) clearBtn.style.display = 'none';
      executeSearch('');
    });

    bindDynamicEvents();
  }

  const unsubNet = networkService.subscribe(({ isOnline: online }) => {
    isOnline = online;
    if (container.querySelector('#view-search')) {
      container.innerHTML = buildShellHtml();
      attachHeaderEvents();
    }
  });

  const onLikedChanged = () => {
    if (container.querySelector('#view-search')) refreshResults();
  };
  const onPlaylistsChanged = () => {
    if (container.querySelector('#view-search') && (activeFilter === 'playlists' || activeFilter === 'all')) {
      refreshResults();
    }
  };
  const unsubTrack = audioEngine?.subscribe('trackChange', () => {
    if (container.querySelector('#view-search')) refreshResults();
  });
  const unsubPlay = audioEngine?.subscribe('playStateChange', () => {
    if (container.querySelector('#view-search')) refreshResults();
  });

  window.addEventListener('melo-liked-changed', onLikedChanged);
  window.addEventListener('melo-playlists-changed', onPlaylistsChanged);
  container._cleanupSearch = () => {
    clearTimeout(searchTimeout);
    clearTimeout(searchWatchdog);
    clearTimeout(entryTimer);
    window.removeEventListener('melo-liked-changed', onLikedChanged);
    window.removeEventListener('melo-playlists-changed', onPlaylistsChanged);
    if (typeof unsubNet === 'function') unsubNet();
    if (typeof unsubTrack === 'function') unsubTrack();
    if (typeof unsubPlay === 'function') unsubPlay();
  };

  container.innerHTML = buildShellHtml();
  attachHeaderEvents();
  triggerEntryReveal();

  return {
    onEnter() {
      triggerEntryReveal();
    }
  };
}
