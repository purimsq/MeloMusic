// View 5: Live Music Search (YouTube Music Desktop/Mobile Parity + Ceramic Ambient Theme)
import { Icons } from './icons.js';
import { homeFeedService } from '../services/homeFeedService.js';
import { musicSearchService } from '../services/musicSearchService.js';
import { SAMPLE_TRACKS, DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { ARTISTS } from '../data/artists.js';
import { Storage } from '../services/storage.js';
import { networkService } from '../services/networkService.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { showTrackActionMenu, bindSwipePlayNext } from '../utils/uiHelpers.js';

export function renderSearchView(container, { audioEngine, onSelectTrack, onOpenArtist }) {
  if (typeof container._cleanupSearch === 'function') {
    container._cleanupSearch();
  }

  let searchTimeout = null;
  let entryTimer = null;
  let searchSeq = 0;
  let activeFilter = 'all'; // 'all' | 'songs' | 'videos' | 'artists'
  let searchQuery = '';
  let searchResults = [];
  let searchSuggestions = { queries: [], items: [] };
  let artistResults = [...ARTISTS];
  let isSearching = false;
  let isEntryLoading = true;
  let isOnline = networkService.isOnline;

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

    return (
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
      ) ||
      null
    );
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
              placeholder="${isOnline ? 'Songs, albums, artists, music videos...' : 'Search downloaded & device music...'}"
              autocomplete="off"
            />
            <button type="button" id="btn-clear-search" class="btn-clear-search-mobile" style="display: ${searchQuery ? 'inline-flex' : 'none'};" title="Clear search">
              ${Icons.close(16)}
            </button>
          </div>

          <div class="search-category-pills">
            ${['all', 'songs', 'videos', 'artists'].map(flt => `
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
    }, 720);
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
    const discoverPool = isOnline ? SAMPLE_TRACKS : getOfflineLibraryTracks();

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

        <!-- 2. Browse Artists Quick Shelf -->
        ${activeFilter === 'artists' ? renderArtistsGridHtml(ARTISTS) : `
          <section class="search-section-block">
            <div class="search-section-head">
              <div>
                <span class="section-eyebrow-txt">${isOnline ? 'Quick Start' : 'Offline Library'}</span>
                <h3 class="flat-section-title" style="font-size: 16px;">${isOnline ? 'Trending to Search & Play' : 'Ready Offline'}</h3>
              </div>
            </div>
            <div class="flat-track-list">
              ${discoverPool.slice(0, 10).map((t, idx) => renderTrackRowHtml(t, idx, discoverPool)).join('')}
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

  function renderTrackRowHtml(track, idx, listRef) {
    const isCurrent = audioEngine?.currentTrack?.id === track.id || (track.youtubeId && audioEngine?.currentTrack?.youtubeId === track.youtubeId);
    const isPlayingNow = audioEngine?.isPlaying;
    const isLiked = Storage.isSongLiked(track.id);
    const isDevice = track.source === 'device' || track.isDeviceTrack;
    const isVideo = track.type === 'Video' || (track.title || '').toLowerCase().includes('official video');
    const typeLabel = isDevice ? 'Device' : (track.type || (isVideo ? 'Video' : 'Song'));
    const durText = track.duration > 0
      ? formatTime(track.duration)
      : (track.durationFormatted && track.durationFormatted !== '0:00' ? track.durationFormatted : '');
    const subText = track.subtitle || `${typeLabel} • ${track.artist}${track.views ? ` • ${track.views}` : ''}`;

    return `
      <div class="yt-search-result-row ${isCurrent ? 'playing' : ''}" data-track-idx="${idx}" data-track-id="${escapeHtml(track.id)}" data-pool="${listRef === searchResults ? 'search' : 'discover'}">
        <div class="search-art-wrap ${isVideo ? 'is-video' : ''}">
          <img src="${getTrackArtworkUrl(track)}" alt="${escapeHtml(track.title)}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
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
          <span class="search-type-pill">${escapeHtml(typeLabel)}</span>
          ${durText ? `<span class="flat-row-dur hide-xs">${durText}</span>` : ''}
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

    // Merge direct YT suggestion items & full search results, respecting activeFilter (All / Songs / Videos)
    const rawPool = [];
    const seenKeys = new Set();
    const pushUnique = (item) => {
      if (!item || !item.title) return;
      const vidKey = item.videoId || item.youtubeId || item.id || `${item.title}-${item.artist}`;
      if (seenKeys.has(vidKey)) return;
      seenKeys.add(vidKey);
      rawPool.push(item);
    };

    searchResults.forEach(pushUnique);
    (searchSuggestions?.items || []).forEach(pushUnique);

    const filteredItems = rawPool.filter(track => {
      if (activeFilter === 'videos') {
        return track.type === 'Video' || (track.title && track.title.toLowerCase().includes('video'));
      }
      if (activeFilter === 'songs') {
        return track.type !== 'Video';
      }
      return true;
    });

    if (isSearching && filteredItems.length === 0 && matchingHistory.length === 0 && ytQuerySuggestions.length === 0) {
      return `
        <div class="page-loading-center compact">
          <div class="ceramic-spinner"></div>
          <span>Searching MUSE catalog...</span>
        </div>
      `;
    }

    return `
      <div class="yt-mobile-search-active">
        <!-- 1. Query Autocomplete Suggestions (Matching History + Live YTMusic Suggestions) -->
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

        <!-- 3. Playable Music Results -->
        ${isSearching && filteredItems.length === 0 ? `
          <div class="page-loading-center compact" style="min-height: 150px;">
            <div class="ceramic-spinner" style="width: 26px; height: 26px;"></div>
            <span>Loading catalog matches...</span>
          </div>
        ` : filteredItems.length > 0 ? `
          <section class="search-section-block">
            <div class="search-section-head">
              <span class="section-label-caps" style="margin-bottom: 0;">${activeFilter === 'videos' ? 'Videos' : activeFilter === 'songs' ? 'Songs' : 'Top Results'} (${filteredItems.length})</span>
              ${isSearching ? `<div class="melo-mini-spinner"></div>` : ''}
            </div>
            <div class="flat-track-list" id="search-track-results-rows">
              ${filteredItems.map((t, idx) => renderTrackRowHtml(t, idx, searchResults)).join('')}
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
    listEl.innerHTML = renderBodyHtml();
    bindDynamicEvents();
  }

  async function executeSearch(q) {
    const seq = ++searchSeq;
    const trimmed = (q || '').trim();
    if (!trimmed) {
      searchResults = [];
      searchSuggestions = { queries: [], items: [] };
      artistResults = [...ARTISTS];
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
      artistResults = ARTISTS.filter(a => a.name.toLowerCase().includes(qLower));
      isSearching = false;
      refreshResults();
      return;
    }

    isSearching = true;
    refreshResults();

    try {
      const [ytResults, ytSugg, worldwideArt] = await Promise.all([
        homeFeedService.searchYTMusic(trimmed, activeFilter),
        homeFeedService.getSearchSuggestions(trimmed),
        activeFilter === 'artists'
          ? musicSearchService.searchArtistsWorldwide(trimmed).catch(() => [])
          : Promise.resolve([])
      ]);

      if (seq !== searchSeq) return;

      const combined = [...deviceMatches];
      (ytResults || []).forEach(r => {
        if (!combined.some(c => c.id === r.id || (r.videoId && c.videoId === r.videoId))) {
          combined.push(r);
        }
      });

      searchResults = combined;
      searchSuggestions = ytSugg || { queries: [], items: [] };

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
    } catch (e) {
      console.warn('Search error:', e);
    } finally {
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
        if (e.target.closest('.btn-remove-history-row')) return;
        const q = row.dataset.query;
        if (q) runImmediateQuery(q);
      });
    });

    listEl.querySelector('#btn-matched-artist')?.addEventListener('click', (e) => {
      const name = e.currentTarget.dataset.artistName;
      if (!name) return;
      Storage.addSearchHistory(name);
      const found = findMatchedArtist(name.toLowerCase()) || { name, genre: 'Artist' };
      if (onOpenArtist) onOpenArtist(found.name ? found : { name, photo: found.cover, genre: 'Artist' });
    });

    listEl.querySelectorAll('.search-artist-tile').forEach(tile => {
      tile.addEventListener('click', () => {
        const artistName = tile.dataset.artistName;
        if (!artistName) return;
        Storage.addSearchHistory(artistName);
        const found = artistResults.find(a => a.name === artistName) || ARTISTS.find(a => a.name === artistName) || { name: artistName, genre: 'Artist' };
        if (onOpenArtist) onOpenArtist(found);
      });
    });

    const currentDiscoverPool = isOnline ? SAMPLE_TRACKS : getOfflineLibraryTracks();
    const combinedPlayablePool = [...searchResults, ...(searchSuggestions?.items || []), ...currentDiscoverPool];

    listEl.querySelectorAll('.yt-search-result-row').forEach(row => {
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
        if (qTrim) Storage.addSearchHistory(track.title || qTrim);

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
        if (activeFilter === 'artists' && searchQuery.trim() && isOnline) {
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
  const unsubTrack = audioEngine?.subscribe('trackChange', () => {
    if (container.querySelector('#view-search')) refreshResults();
  });
  const unsubPlay = audioEngine?.subscribe('playStateChange', () => {
    if (container.querySelector('#view-search')) refreshResults();
  });

  window.addEventListener('melo-liked-changed', onLikedChanged);
  container._cleanupSearch = () => {
    clearTimeout(searchTimeout);
    clearTimeout(entryTimer);
    window.removeEventListener('melo-liked-changed', onLikedChanged);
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
