// UI: Unified Playlist & Liked Music Detail View (Exact Desktop Parity + Styled Add-Songs Sheet + Confirm Deletions)
import { Icons } from './icons.js';
import { Storage } from '../services/storage.js';
import { DEFAULT_FALLBACK_COVER, SAMPLE_TRACKS } from '../data/samples.js';
import { homeFeedService } from '../services/homeFeedService.js';
import { tasteEngine } from '../services/tasteEngine.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { renderPlaylistCoverHtml, showConfirmModal, showTrackActionMenu, showShareToFriendModal, emitToast, bindSwipePlayNext, buildSheetLoaderHtml, openSheetWithRelay } from '../utils/uiHelpers.js';

export function renderPlaylistView(container, { playlist, audioEngine, onBack, onOpenPlayer, onOpenArtist }) {
  if (typeof container._cleanupPlaylist === 'function') {
    container._cleanupPlaylist();
  }

  const isLikedFolder = !!(playlist.isLikedFolder || playlist.id === 'playlist-liked-songs');
  const isOnRepeatFolder = !!(
    playlist.isForYouFolder ||
    playlist.isOnRepeatFolder ||
    playlist.id === 'playlist-for-you' ||
    playlist.id === 'playlist-on-repeat'
  );
  const isRemotePlaylist = !!(
    playlist.isRemotePlaylist ||
    (playlist.browseId && !isLikedFolder && !isOnRepeatFolder && !String(playlist.id || '').startsWith('playlist-'))
  );
  let tracks = isLikedFolder
    ? [...Storage.getLikedSongs()]
    : isOnRepeatFolder
    ? [...(tasteEngine.getForYouPlaylist().tracks || [])]
    : [...(playlist.tracks || [])];
  const isCustomPlaylist = !isLikedFolder && !isOnRepeatFolder && !isRemotePlaylist && Boolean(playlist.id && playlist.id.startsWith('playlist-'));
  let isAddSheetOpen = false;
  let searchDebounce = null;
  let addRevealTimer = null;
  let filterQuery = '';
  let addSearchQuery = '';
  let currentAddResults = getDefaultSuggestions();
  let isSearchingAdd = false;
  let isInitialLoading = true;
  let initialLoadTimer = null;
  let keepRecommendationsVisible = tracks.length === 0 && !isOnRepeatFolder && !isRemotePlaylist;
  const sessionSuggestions = getDefaultSuggestions().slice(0, 6);

  function syncTracksFromStorage() {
    if (isLikedFolder) {
      tracks = [...Storage.getLikedSongs()];
    } else if (isOnRepeatFolder) {
      const latestForYou = tasteEngine.getForYouPlaylist();
      tracks = [...(latestForYou.tracks || [])];
      playlist.tracks = tracks;
      playlist.description = latestForYou.description;
    } else if (isRemotePlaylist) {
      return;
    } else {
      const latest = Storage.getPlaylists().find(p => p.id === playlist.id);
      if (latest) {
        tracks = [...(latest.tracks || [])];
        playlist.tracks = tracks;
      }
    }
  }

  const profile = Storage.getUserProfile() || { name: 'Listener' };
  const curatorName = profile.name || 'MUSE Listener';

  function getDefaultSuggestions() {
    const cached = homeFeedService.cachedFeed;
    const pool = cached?.quickPicks?.length > 0
      ? cached.quickPicks
      : cached?.topHits?.length > 0
      ? cached.topHits
      : SAMPLE_TRACKS;
    return pool.slice(0, 10);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatTime(seconds) {
    if (!seconds || isNaN(seconds)) return '3:20';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  }

  function calculateTotalDuration(trackList) {
    if (!trackList || trackList.length === 0) return '0 min';
    let totalSecs = 0;
    for (const t of trackList) {
      if (typeof t.duration === 'number' && !isNaN(t.duration)) {
        totalSecs += t.duration;
      } else {
        totalSecs += 200;
      }
    }
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    if (hours > 0) return `${hours} hr ${mins} min`;
    return `${mins} min`;
  }

  function getFilteredTracks() {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(t =>
      (t.title && t.title.toLowerCase().includes(q)) ||
      (t.artist && t.artist.toLowerCase().includes(q)) ||
      (t.album && t.album.toLowerCase().includes(q))
    );
  }

  function isTrackPresent(target) {
    if (!target) return false;
    if (isLikedFolder) {
      return Storage.isSongLiked(target);
    }
    return tracks.some(existing => Storage.isSameTrack(existing, target));
  }

  function renderInstantRecHtml() {
    if (isOnRepeatFolder || isRemotePlaylist || !keepRecommendationsVisible || sessionSuggestions.length === 0) return '';
    return `
      <div class="pl-quick-suggestions-block">
        <div class="search-section-head">
          <span class="section-label-caps" style="margin-bottom: 0;">${isLikedFolder ? 'Quick Save Recommendations' : 'Instant Add Recommendations'}</span>
          ${tracks.length > 0 ? `<button type="button" class="inline-text-action" id="btn-hide-pl-recs">Done</button>` : ''}
        </div>
        <div class="flat-track-list" style="margin-top: 6px;">
          ${sessionSuggestions.map((sTrack, sIdx) => {
            const alreadyIn = isTrackPresent(sTrack);
            return `
              <div class="playlist-picker-row pl-quick-sug-row" data-sug-idx="${sIdx}">
                <div class="playlist-card-thumb-wrap" data-preview-idx="${sIdx}" style="width: 44px; height: 44px;">
                  <img src="${getTrackArtworkUrl(sTrack)}" alt="${escapeHtml(sTrack.title)}" class="playlist-card-thumb" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
                </div>
                <div class="playlist-picker-meta">
                  <span class="playlist-picker-name">${escapeHtml(sTrack.title)}</span>
                  <span class="playlist-picker-count">${escapeHtml(sTrack.artist)}</span>
                </div>
                <button type="button" class="btn-picker-add-pill btn-quick-sug-add ${alreadyIn ? 'added' : ''}" data-sug-idx="${sIdx}" ${alreadyIn ? 'disabled' : ''}>
                  ${alreadyIn ? (isLikedFolder ? '✓ Saved' : '✓ Added') : (isLikedFolder ? 'Like' : '+ Add')}
                </button>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function renderTrackRowsHtml() {
    const isPlaying = audioEngine.isPlaying;
    const currentTrackId = audioEngine.currentTrack?.id;
    const visibleTracks = getFilteredTracks();

    if (tracks.length === 0) {
      return `
        <div class="flat-empty-state" style="padding-bottom: 18px;">
          <div class="flat-empty-icon" style="${isLikedFolder ? 'background: rgba(229, 57, 53, 0.12); color: #E53935;' : isOnRepeatFolder ? 'background: rgba(99, 102, 241, 0.12); color: #4F46E5;' : isRemotePlaylist ? 'background: rgba(17, 17, 25, 0.06); color: var(--text-primary);' : ''}">
            ${isLikedFolder ? Icons.heart(26, true) : isOnRepeatFolder ? Icons.sparkles(26) : isRemotePlaylist ? Icons.wifiOff(24) : Icons.music(26)}
          </div>
          <p class="flat-empty-title">
            ${isLikedFolder
              ? 'Your Liked Music is waiting for sound'
              : isOnRepeatFolder
              ? 'Your For You mix builds as you listen'
              : isRemotePlaylist
              ? 'Could not load playlist tracks'
              : 'This playlist is ready for sound'}
          </p>
          <span class="flat-empty-sub">
            ${isLikedFolder
              ? 'Save songs by tapping the heart icon on any track or searching below.'
              : isOnRepeatFolder
              ? 'Play, repeat, or like songs you love and MUSE will arrange up to 20 favorites here automatically.'
              : isRemotePlaylist
              ? 'Check your internet connection and tap Retry to load songs.'
              : `Add tracks from recommendations below or search the catalog for "${escapeHtml(playlist.title)}".`}
          </span>
          ${isRemotePlaylist ? `
            <button type="button" class="btn-black-pill home-retry-btn" id="btn-retry-remote-playlist" style="margin-top: 8px;">
              <span class="home-retry-icon">${Icons.sync(15)}</span>
              <span>Retry</span>
            </button>
          ` : (!isOnRepeatFolder ? `
            <button type="button" class="btn-black-pill home-retry-btn" id="btn-trigger-add-modal" style="margin-top: 8px;">
              ${Icons.plus(16)}
              <span>${isLikedFolder ? 'Discover Songs' : 'Add Songs'}</span>
            </button>
          ` : '')}
        </div>
      `;
    }

    if (visibleTracks.length === 0) {
      return `
        <div class="flat-empty-state">
          <p class="flat-empty-title">No tracks matching "${escapeHtml(filterQuery)}"</p>
          <span class="flat-empty-sub">Nothing matched in ${isLikedFolder ? 'your Liked Music' : 'this playlist'}.</span>
          <button type="button" class="btn-ceramic-pill" id="btn-empty-clear-filter" style="margin-top: 8px;">
            Clear Filter
          </button>
        </div>
      `;
    }

    return visibleTracks.map((track, i) => {
      const isCurrent = track.id === currentTrackId || (track.youtubeId && audioEngine?.currentTrack?.youtubeId === track.youtubeId);
      const isLiked = Storage.isSongLiked(track);
      const isDownloaded = track.isDownloaded === true;
      const isDevice = track.source === 'device' || track.isDeviceTrack;

      return `
        <div class="flat-track-row playlist-track-row ${isCurrent ? 'playing' : ''}" data-track-id="${escapeHtml(track.id)}" data-index="${i}">
          <span class="flat-row-num">
            ${isCurrent && isPlaying ? `
              <div class="mini-eq-bars"><span></span><span></span><span></span></div>
            ` : (i + 1)}
          </span>
          <img src="${getTrackArtworkUrl(track)}" alt="${escapeHtml(track.title)}" class="flat-row-thumb" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
          <div class="flat-row-info">
            <span class="flat-row-title ${isCurrent ? 'active' : ''}">${escapeHtml(track.title)}</span>
            <span class="flat-row-sub">
              <span class="pl-artist-link-inline" data-artist-name="${escapeHtml(track.artist)}">${escapeHtml(track.artist)}</span>
              ${isDevice ? `<span class="inline-device-tag">DEVICE</span>` : ''}
              ${isLikedFolder ? `
                <span class="download-status-badge ${isDownloaded ? 'downloaded' : 'downloading'}" id="pl-download-badge-${escapeHtml(track.id)}" title="${isDownloaded ? 'Downloaded for offline' : 'Downloading...'}">
                  ${isDownloaded ? Icons.check(10) : '<div class="melo-mini-spinner"></div>'}
                </span>
              ` : ''}
            </span>
          </div>

          <div class="flat-row-trailing">
            <button type="button" class="btn-row-heart ${isLiked ? 'liked' : ''}" data-like-id="${escapeHtml(track.id)}" title="${isLiked ? 'Unlike' : 'Like'}">
              ${Icons.heart(16, isLiked)}
            </button>
            <button type="button" class="btn-flat-more btn-pl-track-menu" data-track-id="${escapeHtml(track.id)}" title="More options">
              ${Icons.moreVertical(16)}
            </button>
            ${isCustomPlaylist ? `
              <button type="button" class="btn-flat-more btn-remove-playlist-track" data-track-id="${escapeHtml(track.id)}" title="Remove from playlist" style="color: #B91C1C;">
                ${Icons.trash(14)}
              </button>
            ` : ''}
            <span class="flat-row-dur hide-xs">${track.durationFormatted || formatTime(track.duration)}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderAddSearchResults(list) {
    if (isSearchingAdd) {
      return `
        <div class="page-loading-center compact" style="min-height: 160px;">
          <div class="ceramic-spinner" style="width: 26px; height: 26px;"></div>
          <span>Searching catalog...</span>
        </div>
      `;
    }

    if (!list || list.length === 0) {
      return `
        <div class="flat-empty-state" style="padding: 28px 12px;">
          <p class="flat-empty-title">No matching songs found</p>
          <span class="flat-empty-sub">Try searching a different song title or artist name.</span>
        </div>
      `;
    }

    return list.map((t, idx) => {
      const alreadyIn = isTrackPresent(t);
      const durText = t.durationFormatted || formatTime(t.duration);
      return `
        <div class="playlist-picker-row pl-add-result-row" data-add-idx="${idx}">
          <div class="playlist-card-thumb-wrap pl-add-preview-thumb" data-add-idx="${idx}" title="Preview song">
            <img src="${getTrackArtworkUrl(t)}" alt="${escapeHtml(t.title)}" class="playlist-card-thumb" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
            <span class="pl-add-play-dot">${Icons.play(11)}</span>
          </div>
          <div class="playlist-picker-meta">
            <span class="playlist-picker-name">${escapeHtml(t.title)}</span>
            <span class="playlist-picker-count">${escapeHtml(t.artist)} • ${durText}</span>
          </div>
          <button type="button" class="btn-picker-add-pill btn-add-song-to-pl ${alreadyIn ? 'added' : ''}" data-track-id="${escapeHtml(t.id)}" ${alreadyIn ? 'disabled' : ''}>
            ${alreadyIn ? (isLikedFolder ? '✓ Saved' : '✓ Added') : (isLikedFolder ? 'Like' : '+ Add')}
          </button>
        </div>
      `;
    }).join('');
  }

  function renderFullContent() {
    const gradientClass = isLikedFolder
      ? 'ambient-liked'
      : isOnRepeatFolder
      ? 'ambient-on-repeat'
      : 'ambient-playlist';
    const stickyCoverHtml = renderPlaylistCoverHtml({ ...playlist, tracks }, { isHero: false });
    const countLabel = `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}`;
    return `
      <div class="view view-playlist active" id="view-playlist">
        <div class="playlist-overlay-topbar" id="playlist-overlay-topbar">
          <button type="button" class="btn-circle-nav pl-glass-nav-btn" id="btn-playlist-back" title="Go Back">
            ${Icons.chevronLeft(20)}
          </button>

          <div class="pl-sticky-corner" id="pl-sticky-corner">
            <div class="pl-sticky-thumb" id="pl-sticky-thumb">
              ${stickyCoverHtml}
            </div>
            <div class="pl-sticky-meta">
              <span class="pl-sticky-title">${escapeHtml(playlist.title)}</span>
              <span class="pl-sticky-sub" id="pl-sticky-sub">${countLabel}</span>
            </div>
          </div>

          <div class="pl-topbar-right">
            <button type="button" class="btn-pl-mini-play" id="btn-sticky-play" title="Play" ${tracks.length === 0 ? 'disabled' : ''}>
              ${Icons.play(14)}
            </button>
            <button type="button" class="btn-circle-nav pl-glass-nav-btn" id="btn-top-share-playlist" title="Send Playlist to Friend">
              ${Icons.share(16)}
            </button>
            ${(!isOnRepeatFolder && !isRemotePlaylist) ? `
              <button type="button" class="btn-circle-nav pl-glass-nav-btn" id="btn-top-add-songs" title="${isLikedFolder ? 'Find songs to save' : 'Add Songs to Playlist'}">
                ${Icons.plus(18)}
              </button>
            ` : ''}
          </div>
        </div>

        <div class="playlist-scroll-content page-ambient-scroll" id="playlist-scroll-content">
          ${isInitialLoading ? `
            <div class="page-loading-center">
              <div class="ceramic-spinner"></div>
              <span>${isLikedFolder ? 'Loading Liked Music...' : isOnRepeatFolder ? 'Arranging For You...' : isRemotePlaylist ? 'Loading playlist tracks...' : 'Loading playlist...'}</span>
            </div>
          ` : `
          <div class="artist-profile-content artist-reveal" style="gap: 10px;">
          <!-- Centered YouTube Music + Ceramic Showcase Header with Scroll-Collapse -->
          <section class="ambient-hero-band playlist-editorial-hero ${gradientClass}" id="playlist-hero-section">
            <div class="playlist-hero-art-stage" id="playlist-hero-art-stage">
              <div class="playlist-hero-art-aura"></div>
              <div class="playlist-hero-art-box" id="playlist-hero-art-box">
                ${renderPlaylistCoverHtml({ ...playlist, tracks }, { isHero: true })}
              </div>
            </div>

            <div class="playlist-editorial-meta" id="playlist-editorial-meta">
              <div class="playlist-attribution-row">
                <span class="playlist-owner-badge ${isLikedFolder ? 'is-liked' : isOnRepeatFolder ? 'is-repeat' : ''}">
                  ${isLikedFolder ? Icons.heart(10, true) : isOnRepeatFolder ? Icons.sparkles(10) : (isRemotePlaylist ? Icons.music(10) : 'M')}
                </span>
                <span class="playlist-attribution-name">
                  ${isLikedFolder ? 'Liked Music' : isOnRepeatFolder ? 'MUSE For You' : isRemotePlaylist ? escapeHtml(playlist.curator || 'YouTube Music') : escapeHtml(curatorName)}
                </span>
                <span class="playlist-meta-sep">•</span>
                <span class="playlist-stats-dot" id="playlist-stats-label">${countLabel} • ${calculateTotalDuration(tracks)}</span>
              </div>
              <h1 class="playlist-editorial-title">${escapeHtml(playlist.title)}</h1>
              <p class="playlist-editorial-sub">
                ${escapeHtml(
                  (playlist.description || (isLikedFolder ? 'Personal collection • Saved for offline listening.' : isRemotePlaylist ? `Curated playlist • ${(playlist.curator || 'YouTube Music')}` : 'Curated playlist on MUSE'))
                    .replace(/\bon\s+melo\b/gi, 'on MUSE')
                )}
              </p>
            </div>

            <!-- Centered YT Music Circular Control Strip -->
            <div class="playlist-ytm-actions">
              ${isOnRepeatFolder ? `
                <button type="button" class="pl-ytm-action-item" id="btn-save-on-repeat-copy" title="Save Snapshot as Playlist" ${tracks.length === 0 ? 'disabled' : ''}>
                  <span class="pl-ytm-circle">${Icons.plus(18)}</span>
                  <span class="pl-ytm-label">Save Copy</span>
                </button>
              ` : isRemotePlaylist ? `
                <button type="button" class="pl-ytm-action-item ${Storage.isRemotePlaylistSaved(playlist.browseId) ? 'is-saved' : ''}" id="btn-save-remote-playlist" title="${Storage.isRemotePlaylistSaved(playlist.browseId) ? 'Saved in Your Library' : 'Save Playlist to Library'}" ${tracks.length === 0 ? 'disabled' : ''}>
                  <span class="pl-ytm-circle">${Storage.isRemotePlaylistSaved(playlist.browseId) ? Icons.check(17) : Icons.plus(18)}</span>
                  <span class="pl-ytm-label">${Storage.isRemotePlaylistSaved(playlist.browseId) ? 'In Library' : 'Save'}</span>
                </button>
              ` : `
                <button type="button" class="pl-ytm-action-item" id="btn-hero-add-songs" title="${isLikedFolder ? 'Discover Songs' : 'Add Songs'}">
                  <span class="pl-ytm-circle">${Icons.plus(18)}</span>
                  <span class="pl-ytm-label">${isLikedFolder ? 'Discover' : 'Add'}</span>
                </button>
              `}

              <button type="button" class="pl-ytm-action-item" id="btn-playlist-shuffle" title="Shuffle" ${tracks.length === 0 ? 'disabled' : ''}>
                <span class="pl-ytm-circle">${Icons.shuffle(17)}</span>
                <span class="pl-ytm-label">Shuffle</span>
              </button>

              <button type="button" class="pl-ytm-action-item is-primary" id="btn-playlist-play-all" title="Play All" ${tracks.length === 0 ? 'disabled' : ''}>
                <span class="pl-ytm-circle play-main">${Icons.play(22)}</span>
                <span class="pl-ytm-label">Play</span>
              </button>

              <button type="button" class="pl-ytm-action-item" id="btn-hero-share-playlist" title="Send Full Playlist">
                <span class="pl-ytm-circle">${Icons.share(17)}</span>
                <span class="pl-ytm-label">Send</span>
              </button>

              ${isCustomPlaylist ? `
                <button type="button" class="pl-ytm-action-item is-danger" id="btn-delete-playlist" title="Delete Playlist">
                  <span class="pl-ytm-circle">${Icons.trash(17)}</span>
                  <span class="pl-ytm-label">Delete</span>
                </button>
              ` : ''}
            </div>

            ${tracks.length > 0 ? `
              <div class="inline-filter-wrap">
                ${Icons.search(14)}
                <input type="text" id="playlist-filter-input" value="${escapeHtml(filterQuery)}" placeholder="${isLikedFolder ? 'Filter liked songs...' : isOnRepeatFolder ? 'Filter For You...' : 'Filter songs in playlist...'}" autocomplete="off" />
                <button type="button" id="btn-clear-pl-filter" style="display: ${filterQuery ? 'inline-flex' : 'none'};" title="Clear filter">
                  ${Icons.close(13)}
                </button>
              </div>
            ` : ''}
          </section>

          <!-- Track List Container -->
          <div class="playlist-track-list page-list-inset">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <div class="playlist-section-label" id="playlist-section-heading">TRACKS (${tracks.length})</div>
              ${(!isOnRepeatFolder && !isRemotePlaylist) ? `
                <button type="button" class="inline-text-action" id="btn-inline-add-songs" style="display: ${tracks.length > 0 ? 'inline-flex' : 'none'};">
                  ${isLikedFolder ? '+ Find Songs' : '+ Add Songs'}
                </button>
              ` : ''}
            </div>
            <div id="playlist-track-rows-wrapper" class="flat-track-list">
              ${renderTrackRowsHtml()}
            </div>
            <div id="pl-instant-rec-wrap">
              ${renderInstantRecHtml()}
            </div>
          </div>
          </div>
          `}
        </div>

        <!-- Styled Add Songs Bottom Sheet Modal -->
        <div class="auth-modal-sheet muse-bottom-sheet ${isAddSheetOpen ? 'open is-ready-phase' : ''}" id="playlist-add-sheet">
          ${buildSheetLoaderHtml('Loading catalog...')}
          <div class="auth-modal-card muse-sheet-card playlist-add-modal-card is-ready-phase" id="playlist-add-modal-card">
            <div class="sheet-drag-handle"></div>

            <div class="sheet-content-wrap" style="min-height: 0; flex: 1;">
              <div class="auth-modal-header" style="margin-bottom: 4px;">
                <div style="min-width: 0; padding-right: 10px;">
                  <h3 class="auth-modal-title" style="font-size: 18px; line-height: 1.2;">
                    ${isLikedFolder ? 'Discover Songs to Save' : 'Add Songs to Playlist'}
                  </h3>
                  <p style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                    ${isLikedFolder ? 'Search music to save directly to Liked Music' : 'Search songs worldwide to add to ' + escapeHtml(playlist.title)}
                  </p>
                </div>
                <button type="button" class="btn-circle-nav" id="btn-close-add-sheet" title="Close" style="flex-shrink: 0;">
                  ${Icons.close(18)}
                </button>
              </div>

              <div class="search-input-wrap modal-fixed-search-wrap" style="padding: 9px 14px;">
                ${Icons.search(16)}
                <input type="text" id="add-song-search-input" value="${escapeHtml(addSearchQuery)}" placeholder="Search songs or artists to add..." autocomplete="off" />
                <button type="button" id="btn-clear-add-search" class="btn-clear-search-mobile" style="display: ${addSearchQuery ? 'inline-flex' : 'none'};" title="Clear">
                  ${Icons.close(13)}
                </button>
              </div>

              <div id="add-song-results-container" class="modal-scrollable-list playlist-picker-scroll">
                ${renderAddSearchResults(currentAddResults)}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function updatePlaylistMetaDisplay({ preserveScroll = true } = {}) {
    const scrollEl = container.querySelector('.playlist-scroll-content');
    const savedScroll = preserveScroll && scrollEl ? scrollEl.scrollTop : null;

    const statsEl = container.querySelector('#playlist-stats-label');
    const headingEl = container.querySelector('#playlist-section-heading');
    const coverWrap = container.querySelector('.playlist-hero-art-box');
    const stickyThumb = container.querySelector('#pl-sticky-thumb');
    const stickySub = container.querySelector('#pl-sticky-sub');
    const countLabel = `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}`;

    if (statsEl) statsEl.textContent = `${countLabel} • ${calculateTotalDuration(tracks)}`;
    if (headingEl) headingEl.textContent = `TRACKS (${tracks.length})`;
    if (stickySub) stickySub.textContent = countLabel;
    const inlineAddBtn = container.querySelector('#btn-inline-add-songs');
    if (inlineAddBtn) inlineAddBtn.style.display = tracks.length > 0 ? 'inline-flex' : 'none';
    if (coverWrap) {
      coverWrap.innerHTML = renderPlaylistCoverHtml({ ...playlist, tracks }, { isHero: true });
    }
    if (stickyThumb) {
      stickyThumb.innerHTML = renderPlaylistCoverHtml({ ...playlist, tracks }, { isHero: false });
    }

    const playBtn = container.querySelector('#btn-playlist-play-all');
    const stickyPlayBtn = container.querySelector('#btn-sticky-play');
    const shufBtn = container.querySelector('#btn-playlist-shuffle');
    const saveCopyBtn = container.querySelector('#btn-save-on-repeat-copy');
    const subEl = container.querySelector('.playlist-editorial-sub');
    if (playBtn) playBtn.disabled = tracks.length === 0;
    if (stickyPlayBtn) stickyPlayBtn.disabled = tracks.length === 0;
    if (shufBtn) shufBtn.disabled = tracks.length === 0;
    if (saveCopyBtn) saveCopyBtn.disabled = tracks.length === 0;
    if (isOnRepeatFolder && subEl && playlist.description) {
      subEl.textContent = playlist.description;
    }

    const rowsWrapper = container.querySelector('#playlist-track-rows-wrapper');
    if (rowsWrapper) {
      rowsWrapper.innerHTML = renderTrackRowsHtml();
    }

    const recWrapper = container.querySelector('#pl-instant-rec-wrap');
    if (recWrapper) {
      recWrapper.innerHTML = renderInstantRecHtml();
    }

    attachTrackEvents();

    if (savedScroll !== null && scrollEl) {
      scrollEl.scrollTop = savedScroll;
    }
  }

  let openAddSheet = () => {};
  let detachScrollCollapse = () => {};

  function bindScrollCollapse() {
    detachScrollCollapse();
    const scroller = container.querySelector('#playlist-scroll-content');
    const topBar = container.querySelector('#playlist-overlay-topbar');
    const stickyCorner = container.querySelector('#pl-sticky-corner');
    const stickyPlay = container.querySelector('#btn-sticky-play');
    const artStage = container.querySelector('#playlist-hero-art-stage');
    const heroMeta = container.querySelector('#playlist-editorial-meta');
    if (!scroller || !topBar || !stickyCorner || !artStage) return;

    let rafId = null;
    const applyCollapse = () => {
      rafId = null;
      const y = scroller.scrollTop;
      const p = Math.min(1, Math.max(0, y / 180));
      const heroFade = Math.max(0, 1 - p * 1.35);
      const artScale = 1 - p * 0.54;
      const artShiftX = -p * 52;
      const artShiftY = -p * 26;

      artStage.style.transform = `translate3d(${artShiftX}px, ${artShiftY}px, 0) scale(${artScale})`;
      artStage.style.opacity = `${heroFade}`;

      if (heroMeta) {
        const metaFade = Math.max(0, 1 - p * 1.65);
        heroMeta.style.opacity = `${metaFade}`;
        heroMeta.style.transform = `translate3d(0, ${-p * 12}px, 0) scale(${1 - p * 0.06})`;
      }

      const barP = Math.min(1, Math.max(0, (p - 0.35) / 0.55));
      topBar.style.background = barP > 0.02
        ? `rgba(235, 235, 233, ${(0.92 * barP).toFixed(3)})`
        : 'transparent';
      topBar.classList.toggle('is-scrolled', barP > 0.45);
      stickyCorner.style.opacity = `${barP}`;
      stickyCorner.style.transform = `translate3d(${(1 - barP) * -10}px, ${(1 - barP) * 8}px, 0) scale(${0.86 + barP * 0.14})`;
      stickyCorner.style.pointerEvents = barP > 0.4 ? 'auto' : 'none';

      if (stickyPlay) {
        stickyPlay.style.opacity = `${barP}`;
        stickyPlay.style.transform = `scale(${0.75 + barP * 0.25})`;
        stickyPlay.style.pointerEvents = barP > 0.4 && tracks.length > 0 ? 'auto' : 'none';
      }
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(applyCollapse);
    };

    scroller.addEventListener('scroll', onScroll, { passive: true });
    applyCollapse();

    detachScrollCollapse = () => {
      scroller.removeEventListener('scroll', onScroll);
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  }

  function attachFullEvents() {
    bindScrollCollapse();
    container.querySelector('#btn-playlist-back')?.addEventListener('click', onBack);

    const mixQueueOptions = (playlist?.isMixPlaylist || Number(playlist?.crossfadeSec) > 0)
      ? { mixSession: true, crossfadeSec: Number(playlist.crossfadeSec) > 0 ? Number(playlist.crossfadeSec) : 8 }
      : {};

    const playPlaylistFromStart = () => {
      const queuePool = getFilteredTracks();
      if (queuePool.length > 0) {
        audioEngine.sourceStates.youtube.isShuffle = false;
        audioEngine.setQueue(queuePool, 0, true, 'youtube', mixQueueOptions);
        if (onOpenPlayer) onOpenPlayer();
      }
    };

    container.querySelector('#btn-playlist-play-all')?.addEventListener('click', playPlaylistFromStart);
    container.querySelector('#btn-sticky-play')?.addEventListener('click', playPlaylistFromStart);

    container.querySelector('#btn-playlist-shuffle')?.addEventListener('click', () => {
      const queuePool = getFilteredTracks();
      if (queuePool.length > 0) {
        const randIdx = Math.floor(Math.random() * queuePool.length);
        audioEngine.sourceStates.youtube.isShuffle = true;
        audioEngine.setQueue(queuePool, randIdx, true, 'youtube', mixQueueOptions);
        if (onOpenPlayer) onOpenPlayer();
      }
    });

    // Delete Playlist with Confirmation & Spinner Loading State
    container.querySelector('#btn-delete-playlist')?.addEventListener('click', async () => {
      const ok = await showConfirmModal({
        title: 'Delete Playlist',
        message: `Are you sure you want to delete "${playlist.title}" permanently?`,
        confirmText: 'Delete',
        isDanger: true,
        loadingText: 'Deleting playlist...',
        onConfirm: async () => {
          Storage.deletePlaylist(playlist.id);
          await new Promise(r => setTimeout(r, 480));
        }
      });
      if (ok) {
        emitToast(`Deleted playlist "${playlist.title}"`);
        if (onBack) onBack();
      }
    });

    container.querySelector('#btn-playlist-share')?.addEventListener('click', () => {
      if (navigator.share) {
        navigator.share({
          title: playlist.title,
          text: `Listen to ${playlist.title} on MUSE`,
          url: window.location.href
        }).catch(() => {});
      } else {
        navigator.clipboard?.writeText(window.location.href);
        emitToast(`Copied link to ${playlist.title}`);
      }
    });

    const filterInput = container.querySelector('#playlist-filter-input');
    const clearFilterBtn = container.querySelector('#btn-clear-pl-filter');
    filterInput?.addEventListener('input', (e) => {
      filterQuery = e.target.value;
      if (clearFilterBtn) clearFilterBtn.style.display = filterQuery ? 'inline-flex' : 'none';
      const rowsWrap = container.querySelector('#playlist-track-rows-wrapper');
      if (rowsWrap) {
        rowsWrap.innerHTML = renderTrackRowsHtml();
        attachTrackEvents();
      }
    });
    clearFilterBtn?.addEventListener('click', () => {
      filterQuery = '';
      if (filterInput) filterInput.value = '';
      clearFilterBtn.style.display = 'none';
      const rowsWrap = container.querySelector('#playlist-track-rows-wrapper');
      if (rowsWrap) {
        rowsWrap.innerHTML = renderTrackRowsHtml();
        attachTrackEvents();
      }
    });

    // Add Songs Sheet Controls
    const sheet = container.querySelector('#playlist-add-sheet');
    const sheetCard = container.querySelector('#playlist-add-modal-card');

    let cancelAddRelay = () => {};
    openAddSheet = () => {
      clearTimeout(addRevealTimer);
      cancelAddRelay();
      isAddSheetOpen = true;
      if (sheetCard) {
        sheetCard.classList.remove('is-loading-phase');
        sheetCard.classList.add('is-ready-phase');
      }
      const addResWrap = container.querySelector('#add-song-results-container');
      if (addResWrap) {
        addResWrap.innerHTML = renderAddSearchResults(currentAddResults);
        attachAddButtonEvents();
      }
      document.body.classList.add('sheet-modal-open');
      document.querySelector('.device-frame')?.classList.add('sheet-modal-open');
      document.querySelector('#mini-player-bar')?.classList.add('hidden');
      const bottomNav = document.querySelector('#floating-bottom-nav');
      if (bottomNav) bottomNav.style.display = 'none';

      cancelAddRelay = openSheetWithRelay(sheet, {
        loadingMs: 320,
        onReady: () => {
          addRevealTimer = setTimeout(() => {
            container.querySelector('#add-song-search-input')?.focus();
          }, 260);
        }
      });
    };

    const closeAddSheet = () => {
      clearTimeout(addRevealTimer);
      cancelAddRelay();
      isAddSheetOpen = false;
      sheet?.classList.remove('open');
      document.body.classList.remove('sheet-modal-open');
      document.querySelector('.device-frame')?.classList.remove('sheet-modal-open');
      const playerContainer = document.querySelector('#player-container');
      const isPlayerExpanded = playerContainer?.classList.contains('player-expanded');
      if (audioEngine?.currentTrack && !isPlayerExpanded) {
        document.querySelector('#mini-player-bar')?.classList.remove('hidden');
        const bottomNav = document.querySelector('#floating-bottom-nav');
        if (bottomNav) bottomNav.style.display = 'flex';
      }
    };

    const openSharePlaylist = () => {
      const resolvedCover = playlist.cover || playlist.coverUrl || tracks[0]?.cover || tracks[0]?.thumbnail || '';
      showShareToFriendModal({
        type: 'playlist',
        playlist: {
          ...playlist,
          title: playlist.title || (isLikedFolder ? 'Liked Songs' : 'Shared Playlist'),
          cover: resolvedCover,
          coverUrl: resolvedCover,
          tracks
        }
      });
    };

    container.querySelector('#btn-top-share-playlist')?.addEventListener('click', openSharePlaylist);
    container.querySelector('#btn-hero-share-playlist')?.addEventListener('click', openSharePlaylist);

    container.querySelector('#btn-save-on-repeat-copy')?.addEventListener('click', () => {
      if (tracks.length === 0) return;
      const d = new Date();
      const shortDate = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const newPl = Storage.createPlaylist(
        `For You • ${shortDate}`,
        'Saved snapshot from MUSE For You mix'
      );
      if (newPl) {
        Storage.addTracksToPlaylist(newPl.id, tracks);
        emitToast(`Saved "${newPl.title}" (${tracks.length} songs) to Library`);
      }
    });

    container.querySelector('#btn-save-remote-playlist')?.addEventListener('click', () => {
      if (!isRemotePlaylist || !playlist.browseId) return;
      const btn = container.querySelector('#btn-save-remote-playlist');
      const currentlySaved = Storage.isRemotePlaylistSaved(playlist.browseId);
      if (currentlySaved) {
        Storage.removeSavedRemotePlaylist(playlist.browseId);
        if (btn) {
          btn.classList.remove('is-saved');
          btn.title = 'Save Playlist to Library';
          btn.querySelector('.pl-ytm-circle').innerHTML = Icons.plus(18);
          btn.querySelector('.pl-ytm-label').textContent = 'Save';
        }
        emitToast(`Removed "${playlist.title}" from Library`, false);
      } else {
        Storage.saveRemotePlaylistToLibrary(playlist, tracks);
        if (btn) {
          btn.classList.add('is-saved');
          btn.title = 'Saved in Your Library';
          btn.querySelector('.pl-ytm-circle').innerHTML = Icons.check(17);
          btn.querySelector('.pl-ytm-label').textContent = 'In Library';
        }
        emitToast(`Saved "${playlist.title}" to Library`);
      }
    });

    container.querySelector('#btn-top-add-songs')?.addEventListener('click', openAddSheet);
    container.querySelector('#btn-hero-add-songs')?.addEventListener('click', openAddSheet);
    container.querySelector('#btn-inline-add-songs')?.addEventListener('click', openAddSheet);
    container.querySelector('#btn-close-add-sheet')?.addEventListener('click', closeAddSheet);
    sheet?.addEventListener('click', (e) => {
      if (e.target === sheet) closeAddSheet();
    });

    const addSearchInput = container.querySelector('#add-song-search-input');
    const clearAddBtn = container.querySelector('#btn-clear-add-search');
    const addResultsContainer = container.querySelector('#add-song-results-container');

    const runAddSearch = async (q) => {
      if (!q) {
        currentAddResults = getDefaultSuggestions();
        isSearchingAdd = false;
        if (addResultsContainer) {
          addResultsContainer.innerHTML = renderAddSearchResults(currentAddResults);
          attachAddButtonEvents();
        }
        return;
      }

      isSearchingAdd = true;
      if (addResultsContainer) addResultsContainer.innerHTML = renderAddSearchResults([]);

      const results = await homeFeedService.searchYTMusic(q, 'songs').catch(() => []);
      currentAddResults = (results && results.length > 0) ? results.slice(0, 15) : [];
      isSearchingAdd = false;
      if (addResultsContainer) {
        addResultsContainer.innerHTML = renderAddSearchResults(currentAddResults);
        attachAddButtonEvents();
      }
    };

    addSearchInput?.addEventListener('input', (e) => {
      clearTimeout(searchDebounce);
      addSearchQuery = e.target.value;
      const q = addSearchQuery.trim();
      if (clearAddBtn) clearAddBtn.style.display = addSearchQuery ? 'inline-flex' : 'none';
      if (!q) {
        runAddSearch('');
        return;
      }
      searchDebounce = setTimeout(() => runAddSearch(q), 260);
    });

    addSearchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        clearTimeout(searchDebounce);
        const q = addSearchInput.value.trim();
        runAddSearch(q);
      }
    });

    clearAddBtn?.addEventListener('click', () => {
      addSearchQuery = '';
      if (addSearchInput) {
        addSearchInput.value = '';
        addSearchInput.focus();
      }
      clearAddBtn.style.display = 'none';
      runAddSearch('');
    });

    attachTrackEvents();
    attachAddButtonEvents();
  }

  function attachTrackEvents() {
    container.querySelectorAll('.playlist-track-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (
          e.target.closest('.btn-row-heart') ||
          e.target.closest('.btn-remove-playlist-track') ||
          e.target.closest('.btn-pl-track-menu') ||
          e.target.closest('.pl-artist-link-inline')
        ) return;

        const trackId = row.dataset.trackId;
        const pool = getFilteredTracks();
        const clickedTrack = pool.find(t => String(t.id) === String(trackId)) || tracks.find(t => String(t.id) === String(trackId));
        if (clickedTrack) {
          const idx = Math.max(0, pool.findIndex(t => String(t.id) === String(clickedTrack.id)));
          audioEngine.setQueue(pool.length > 0 ? pool : [clickedTrack], idx, true, 'youtube', mixQueueOptions);
          if (onOpenPlayer) onOpenPlayer();
        }
      });
    });

    // Click Artist Name inline -> Open Artist Page (Desktop Parity)
    container.querySelectorAll('.pl-artist-link-inline').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const name = el.dataset.artistName;
        if (name && onOpenArtist) {
          onOpenArtist({ name, genre: 'Artist' });
        }
      });
    });

    // Clear Filter in No-Match State
    container.querySelector('#btn-empty-clear-filter')?.addEventListener('click', () => {
      filterQuery = '';
      const filterInput = container.querySelector('#playlist-filter-input');
      const clearBtn = container.querySelector('#btn-clear-pl-filter');
      if (filterInput) filterInput.value = '';
      if (clearBtn) clearBtn.style.display = 'none';
      const rowsWrap = container.querySelector('#playlist-track-rows-wrapper');
      if (rowsWrap) {
        rowsWrap.innerHTML = renderTrackRowsHtml();
        attachTrackEvents();
      }
    });

    // Like Toggle
    container.querySelectorAll('.btn-row-heart').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const trackId = btn.dataset.likeId;
        const track = tracks.find(t => String(t.id) === String(trackId));
        if (track) {
          const liked = await Storage.toggleLikeSong(track);
          btn.classList.toggle('liked', liked);
          btn.innerHTML = Icons.heart(16, liked);
        }
      });
    });

    // Remove Track from Custom Playlist with Confirmation & Spinner Loading State
    container.querySelectorAll('.btn-remove-playlist-track').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const trackId = btn.dataset.trackId;
        const track = tracks.find(t => String(t.id) === String(trackId));
        const ok = await showConfirmModal({
          title: 'Remove Track',
          message: `Remove "${track?.title || 'this track'}" from "${playlist.title}"?`,
          confirmText: 'Remove',
          isDanger: true,
          loadingText: 'Removing track...',
          onConfirm: async () => {
            Storage.removeTrackFromPlaylist(playlist.id, trackId);
            syncTracksFromStorage();
            await new Promise(r => setTimeout(r, 380));
          }
        });
        if (ok) {
          updatePlaylistMetaDisplay({ preserveScroll: true });
          emitToast(`Removed "${track?.title || 'track'}" from playlist`);
        }
      });
    });

    // 3-Dots Action Menu
    container.querySelectorAll('.btn-pl-track-menu').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const trackId = btn.dataset.trackId;
        const track = tracks.find(t => String(t.id) === String(trackId));
        if (track) showTrackActionMenu(track, { audioEngine });
      });
    });

    const plRowsWrap = container.querySelector('#playlist-track-rows-wrapper');
    if (plRowsWrap) {
      bindSwipePlayNext(
        plRowsWrap,
        '.playlist-track-row',
        (row) => {
          const trackId = row.dataset.trackId;
          return tracks.find(t => String(t.id) === String(trackId));
        },
        { audioEngine }
      );
    }

    // Empty / In-Place Curation Studio Suggestions (No Duplicate Push & Zero Scroll Jump)
    container.querySelector('#btn-hide-pl-recs')?.addEventListener('click', () => {
      keepRecommendationsVisible = false;
      const recWrapper = container.querySelector('#pl-instant-rec-wrap');
      if (recWrapper) recWrapper.innerHTML = '';
    });

    container.querySelectorAll('.pl-quick-sug-row .playlist-card-thumb-wrap').forEach(thumb => {
      thumb.addEventListener('click', () => {
        const sIdx = parseInt(thumb.dataset.previewIdx, 10);
        const sTrack = sessionSuggestions[sIdx];
        if (sTrack) {
          audioEngine.setQueue([sTrack], 0, true, 'youtube');
          if (onOpenPlayer) onOpenPlayer();
        }
      });
    });

    container.querySelectorAll('.btn-quick-sug-add').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const sIdx = parseInt(btn.dataset.sugIdx, 10);
        const sTrack = sessionSuggestions[sIdx];
        if (!sTrack) return;

        if (isTrackPresent(sTrack)) {
          btn.classList.add('added');
          btn.disabled = true;
          btn.textContent = isLikedFolder ? '✓ Saved' : '✓ Added';
          emitToast(isLikedFolder ? 'Already in Liked Music' : 'Already in playlist');
          return;
        }

        keepRecommendationsVisible = true;
        if (isLikedFolder) {
          await Storage.toggleLikeSong(sTrack);
          syncTracksFromStorage();
          btn.classList.add('added');
          btn.disabled = true;
          btn.textContent = '✓ Saved';
          emitToast(`Saved "${sTrack.title}" to Liked Music`);
        } else {
          const added = Storage.addTrackToPlaylist(playlist.id, sTrack, playlist);
          syncTracksFromStorage();
          btn.classList.add('added');
          btn.disabled = true;
          btn.textContent = '✓ Added';
          emitToast(added ? `Added "${sTrack.title}" to ${playlist.title}` : 'Already in playlist');
        }
        updatePlaylistMetaDisplay({ preserveScroll: true });
      });
    });

    container.querySelector('#btn-trigger-add-modal')?.addEventListener('click', openAddSheet);
  }

  function attachAddButtonEvents() {
    container.querySelectorAll('.pl-add-preview-thumb').forEach(thumb => {
      thumb.addEventListener('click', () => {
        const idx = parseInt(thumb.dataset.addIdx, 10);
        const t = currentAddResults[idx];
        if (t) {
          audioEngine.setQueue([t], 0, true, 'youtube');
          emitToast(`Playing "${t.title}"`);
        }
      });
    });

    container.querySelectorAll('.btn-add-song-to-pl').forEach(btn => {
      btn.addEventListener('click', async () => {
        const trackId = btn.dataset.trackId;
        const track = currentAddResults.find(t => String(t.id) === String(trackId));
        if (!track) return;

        if (isTrackPresent(track)) {
          btn.classList.add('added');
          btn.textContent = isLikedFolder ? '✓ Saved' : '✓ Added';
          btn.disabled = true;
          emitToast(isLikedFolder ? 'Already in Liked Music' : 'Already in playlist');
          return;
        }

        if (isLikedFolder) {
          const liked = await Storage.toggleLikeSong(track);
          syncTracksFromStorage();
          btn.classList.toggle('added', liked);
          btn.textContent = liked ? '✓ Saved' : 'Like';
          btn.disabled = liked;
          updatePlaylistMetaDisplay({ preserveScroll: true });
          emitToast(`Saved "${track.title}" to Liked Music`);
        } else {
          const added = Storage.addTrackToPlaylist(playlist.id, track, playlist);
          syncTracksFromStorage();
          btn.classList.add('added');
          btn.textContent = '✓ Added';
          btn.disabled = true;
          updatePlaylistMetaDisplay({ preserveScroll: true });
          emitToast(added ? `Added "${track.title}" to ${playlist.title}` : 'Already in playlist');
        }
      });
    });
  }

  const bindRetryPlaylistBtn = () => {
    const btn = container.querySelector('#btn-retry-remote-playlist');
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (btn.classList.contains('is-retrying')) return;
      btn.classList.add('is-retrying');
      btn.disabled = true;
      const lbl = btn.querySelector('span:last-child');
      if (lbl) lbl.textContent = 'Retrying...';
      setTimeout(() => {
        if (container.querySelector('#view-playlist')) loadRemoteTracks();
      }, 360);
    });
  };

  const loadRemoteTracks = () => {
    if (!isRemotePlaylist || !playlist.browseId) return;
    isInitialLoading = true;
    if (container.querySelector('#view-playlist')) {
      container.innerHTML = renderFullContent();
      attachFullEvents();
    }
    homeFeedService.getRemotePlaylistDetails(playlist).then((resolved) => {
      if (!container.querySelector('#view-playlist')) return;
      if (resolved) {
        playlist.title = resolved.title || playlist.title;
        playlist.curator = resolved.curator || playlist.curator;
        playlist.description = resolved.description || playlist.description;
        playlist.cover = resolved.cover || playlist.cover;
        tracks = [...(resolved.tracks || [])];
        playlist.tracks = tracks;
      }
      isInitialLoading = false;
      container.innerHTML = renderFullContent();
      attachFullEvents();
      bindRetryPlaylistBtn();
    }).catch(() => {
      isInitialLoading = false;
      if (container.querySelector('#view-playlist')) {
        container.innerHTML = renderFullContent();
        attachFullEvents();
        bindRetryPlaylistBtn();
      }
    });
  };

  if (isRemotePlaylist && tracks.length === 0 && playlist.browseId) {
    loadRemoteTracks();
  } else {
    container.innerHTML = renderFullContent();
    attachFullEvents();
    bindRetryPlaylistBtn();
    initialLoadTimer = setTimeout(() => {
      isInitialLoading = false;
      if (container.querySelector('#view-playlist')) {
        container.innerHTML = renderFullContent();
        attachFullEvents();
        bindRetryPlaylistBtn();
      }
    }, 420);
  }

  const onDownloadComplete = (e) => {
    const trackId = e.detail?.trackId;
    if (!trackId) return;
    const badge = container.querySelector(`#pl-download-badge-${trackId}`);
    if (badge) {
      badge.className = 'download-status-badge downloaded';
      badge.title = 'Downloaded for offline';
      badge.innerHTML = Icons.check(10);
    }
  };

  const onLikedChanged = () => {
    if (!container.querySelector('#view-playlist')) return;
    if (isLikedFolder) {
      tracks = [...Storage.getLikedSongs()];
      updatePlaylistMetaDisplay();
    } else {
      const rowsWrap = container.querySelector('#playlist-track-rows-wrapper');
      if (rowsWrap) {
        rowsWrap.innerHTML = renderTrackRowsHtml();
        attachTrackEvents();
      }
    }
  };

  const unsubTrack = audioEngine?.subscribe('trackChange', () => {
    if (!container.querySelector('#view-playlist')) return;
    const rowsWrap = container.querySelector('#playlist-track-rows-wrapper');
    if (rowsWrap) {
      rowsWrap.innerHTML = renderTrackRowsHtml();
      attachTrackEvents();
    }
  });
  const unsubPlay = audioEngine?.subscribe('playStateChange', () => {
    if (!container.querySelector('#view-playlist')) return;
    const rowsWrap = container.querySelector('#playlist-track-rows-wrapper');
    if (rowsWrap) {
      rowsWrap.innerHTML = renderTrackRowsHtml();
      attachTrackEvents();
    }
  });

  const onPlaylistsChanged = () => {
    if (!container.querySelector('#view-playlist') || isLikedFolder || isOnRepeatFolder) return;
    const latest = Storage.getPlaylists().find(p => p.id === playlist.id);
    if (latest) {
      tracks = [...(latest.tracks || [])];
      playlist.tracks = tracks;
      updatePlaylistMetaDisplay();
    }
  };

  const onTasteChanged = () => {
    if (!container.querySelector('#view-playlist') || !isOnRepeatFolder) return;
    syncTracksFromStorage();
    updatePlaylistMetaDisplay({ preserveScroll: true });
  };

  window.addEventListener('melo-download-complete', onDownloadComplete);
  window.addEventListener('melo-liked-changed', onLikedChanged);
  window.addEventListener('melo-playlists-changed', onPlaylistsChanged);
  window.addEventListener('melo-taste-changed', onTasteChanged);
  container._cleanupPlaylist = () => {
    detachScrollCollapse();
    clearTimeout(searchDebounce);
    clearTimeout(addRevealTimer);
    clearTimeout(initialLoadTimer);
    window.removeEventListener('melo-download-complete', onDownloadComplete);
    window.removeEventListener('melo-liked-changed', onLikedChanged);
    window.removeEventListener('melo-playlists-changed', onPlaylistsChanged);
    window.removeEventListener('melo-taste-changed', onTasteChanged);
    if (typeof unsubTrack === 'function') unsubTrack();
    if (typeof unsubPlay === 'function') unsubPlay();
  };
}
