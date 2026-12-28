// View 6: Library (Clean Spotify + YouTube Music Mobile List & Grid, Desktop Parity)
import { Icons } from './icons.js';
import { Storage } from '../services/storage.js';
import { tasteEngine } from '../services/tasteEngine.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { renderPlaylistCoverHtml, showConfirmModal, showTrackActionMenu, emitToast, bindSwipePlayNext } from '../utils/uiHelpers.js';

export function renderLibraryView(container, { audioEngine, onSelectTrack, onOpenPlaylist, onOpenPlayer }) {
  if (typeof container._cleanupLibrary === 'function') {
    container._cleanupLibrary();
  }

  let activeTab = 'all'; // 'all' | 'playlists' | 'songs'
  let viewMode = 'list'; // 'list' | 'grid' (Spotify-style switchable view)
  let librarySearch = '';
  let isCreating = false;
  let isSwitchingView = false;
  let switchTimer = null;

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

  const openPopup = () => {
    const popup = container.querySelector('#create-playlist-popup');
    const titleInput = container.querySelector('#new-playlist-title');
    const descInput = container.querySelector('#new-playlist-desc');
    if (popup) {
      popup.classList.add('open');
      document.body.classList.add('sheet-modal-open');
      document.querySelector('.device-frame')?.classList.add('sheet-modal-open');
      document.querySelector('#mini-player-bar')?.classList.add('hidden');
      const bottomNav = document.querySelector('#floating-bottom-nav');
      if (bottomNav) bottomNav.style.display = 'none';
      if (titleInput) {
        titleInput.value = '';
        setTimeout(() => titleInput.focus(), 60);
      }
      if (descInput) descInput.value = '';
    }
  };

  const closePopup = () => {
    const popup = container.querySelector('#create-playlist-popup');
    popup?.classList.remove('open');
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

  function getLikedFolderObject(likedTracks) {
    return {
      id: 'playlist-liked-songs',
      title: 'Liked Music',
      description: 'Auto playlist • All tracks you have liked on MUSE',
      cover: likedTracks[0] ? getTrackArtworkUrl(likedTracks[0]) : DEFAULT_FALLBACK_COVER,
      tracks: likedTracks,
      isLikedFolder: true
    };
  }

  function renderGridIcon() {
    return viewMode === 'list'
      ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`;
  }

  function buildHtml() {
    const isCurrentlyActive = container.querySelector('.view')?.classList.contains('active');
    return `
      <div class="view view-library ${isCurrentlyActive ? 'active' : ''}" id="view-library">
        <!-- Ambient Library Header -->
        <div class="library-fixed-header">
          <div class="lib-header-top-row">
            <h1 class="lib-page-headline">Your Library</h1>
            <div style="display: flex; align-items: center; gap: 8px;">
              ${activeTab !== 'songs' ? `
                <button type="button" class="btn-circle-nav compact" id="btn-toggle-lib-view" title="${viewMode === 'list' ? 'Switch to Grid View' : 'Switch to List View'}">
                  ${renderGridIcon()}
                </button>
              ` : ''}
              <button type="button" class="btn-black-pill" id="btn-create-playlist-top" style="padding: 8px 14px; font-size: 12px;">
                ${Icons.plus(15)}
                <span>New</span>
              </button>
            </div>
          </div>

          <div class="library-filter-row">
            <button type="button" class="mood-filter-chip lib-tab-btn ${activeTab === 'all' ? 'active' : ''}" data-tab="all">All</button>
            <button type="button" class="mood-filter-chip lib-tab-btn ${activeTab === 'playlists' ? 'active' : ''}" data-tab="playlists">Playlists</button>
            <button type="button" class="mood-filter-chip lib-tab-btn ${activeTab === 'songs' ? 'active' : ''}" data-tab="songs">Songs</button>
          </div>

          <div class="search-input-wrap" style="padding: 8px 14px;">
            ${Icons.search(16)}
            <input type="text" id="lib-search-input" value="${escapeHtml(librarySearch)}" placeholder="Search playlists or liked songs..." autocomplete="off" />
            <button type="button" id="btn-clear-lib-search" class="btn-clear-search-mobile" style="display: ${librarySearch ? 'inline-flex' : 'none'};" title="Clear">
              ${Icons.close(14)}
            </button>
          </div>
        </div>

        <!-- Library Body -->
        <div id="lib-content-body" class="library-content-scrollable">
          ${renderTabContent()}
        </div>

        <!-- Create Playlist Modal -->
        <div class="playlist-popup-backdrop" id="create-playlist-popup">
          <div class="playlist-popup-card">
            <div class="playlist-popup-header">
              <div class="playlist-popup-icon-badge">
                ${Icons.folderMusic(24)}
              </div>
              <button class="btn-circle-nav" id="btn-close-playlist-modal" title="Close" type="button">
                ${Icons.close(18)}
              </button>
            </div>
            <h3 class="playlist-popup-title">New Playlist</h3>
            <p class="playlist-popup-sub">Give your playlist a title and optional mood description.</p>
            <form id="form-create-playlist" class="playlist-popup-form">
              <input type="text" class="playlist-popup-input" id="new-playlist-title" placeholder="Playlist Title (e.g. Late Night Drives)" autocomplete="off" required />
              <input type="text" class="playlist-popup-input" id="new-playlist-desc" placeholder="Description (optional)" autocomplete="off" />
              <div class="playlist-popup-actions">
                <button type="button" class="btn-secondary-pill" id="btn-cancel-create-playlist">Cancel</button>
                <button type="submit" class="btn-black-pill" id="btn-submit-create-playlist" style="flex: 1; justify-content: center;">
                  Create Playlist
                </button>
              </div>
            </form>
          </div>
        </div>
      </div>
    `;
  }

  function renderTabContent() {
    if (isSwitchingView) {
      return `
        <div class="page-loading-center compact" style="min-height: 40vh;">
          <div class="ceramic-spinner"></div>
        </div>
      `;
    }

    const q = librarySearch.trim().toLowerCase();
    const liked = Storage.getLikedSongs();
    const playlists = Storage.getPlaylists();
    const likedFolder = getLikedFolderObject(liked);

    if (activeTab === 'songs') {
      const filteredSongs = liked.filter(t =>
        (t.title || '').toLowerCase().includes(q) ||
        (t.artist || '').toLowerCase().includes(q)
      );
      const currentId = audioEngine?.currentTrack?.id;
      const isPlayingNow = audioEngine?.isPlaying;

      return `
        <div class="lib-songs-section">
          <div class="lib-liked-banner-row" id="btn-open-liked-banner">
            <div class="lib-liked-banner-art">
              ${renderPlaylistCoverHtml(likedFolder)}
            </div>
            <div class="flat-row-info">
              <span class="flat-row-title">Liked Music</span>
              <span class="flat-row-sub">Auto playlist • ${liked.length} ${liked.length === 1 ? 'track' : 'tracks'}</span>
            </div>
            <div class="flat-row-trailing">
              <button type="button" class="btn-black-pill" id="btn-lib-liked-play" style="padding: 7px 14px; font-size: 12px;" ${liked.length === 0 ? 'disabled' : ''}>
                ${Icons.play(13)}
                <span>Play</span>
              </button>
              <button type="button" class="btn-ceramic-pill" id="btn-lib-liked-shuffle" style="padding: 7px 11px; font-size: 12px;" ${liked.length === 0 ? 'disabled' : ''}>
                ${Icons.shuffle(13)}
              </button>
            </div>
          </div>

          ${filteredSongs.length === 0 ? `
            <div class="flat-empty-state">
              <div class="flat-empty-icon">${Icons.heart(26)}</div>
              <p class="flat-empty-title">${q ? 'No matching liked songs' : 'No liked songs yet'}</p>
              <span class="flat-empty-sub">Tap the heart icon on any track while exploring to save it to Liked Music.</span>
            </div>
          ` : `
            <div class="flat-track-list" style="margin-top: 4px;">
              ${filteredSongs.map((t, idx) => {
                const isCurrent = currentId === t.id || (t.youtubeId && audioEngine?.currentTrack?.youtubeId === t.youtubeId);
                return `
                  <div class="flat-track-row track-row-item ${isCurrent ? 'playing' : ''}" data-id="${escapeHtml(t.id)}">
                    <span class="flat-row-num">
                      ${isCurrent && isPlayingNow ? `<div class="mini-eq-bars"><span></span><span></span><span></span></div>` : (idx + 1)}
                    </span>
                    <img class="flat-row-thumb" src="${getTrackArtworkUrl(t)}" alt="${escapeHtml(t.title)}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
                    <div class="flat-row-info">
                      <span class="flat-row-title ${isCurrent ? 'active' : ''}">${escapeHtml(t.title)}</span>
                      <span class="flat-row-sub">${escapeHtml(t.artist)}</span>
                    </div>
                    <div class="flat-row-trailing">
                      <button type="button" class="btn-row-heart btn-lib-unlike liked" data-id="${escapeHtml(t.id)}" title="Unlike">
                        ${Icons.heart(15, true)}
                      </button>
                      <button type="button" class="btn-flat-more btn-lib-more" data-id="${escapeHtml(t.id)}" title="More options">
                        ${Icons.moreVertical(16)}
                      </button>
                      <span class="flat-row-dur hide-xs">${formatTime(t.duration)}</span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      `;
    }

    const showLikedCard = !q || 'liked music'.includes(q) || 'liked songs'.includes(q);
    const forYouFolder = tasteEngine.getForYouPlaylist();
    const forYouTracks = forYouFolder.tracks || [];
    const showForYouCard =
      Boolean(forYouFolder.isReady && forYouTracks.length >= 20) &&
      (!q || 'for you'.includes(q) || 'auto mix'.includes(q) || 'smart mix'.includes(q));
    const filteredPlaylists = playlists.filter(pl =>
      (pl.title || '').toLowerCase().includes(q) ||
      (pl.description && pl.description.toLowerCase().includes(q))
    );

    if (!showLikedCard && !showForYouCard && filteredPlaylists.length === 0) {
      return `
        <div class="flat-empty-state">
          <div class="flat-empty-icon">${Icons.music(26)}</div>
          <p class="flat-empty-title">No playlists match "${escapeHtml(librarySearch)}"</p>
          <span class="flat-empty-sub">Try a different filter or create a new playlist.</span>
        </div>
      `;
    }

    // Grid View (clean, zero corner buttons)
    if (viewMode === 'grid') {
      return `
        <div class="lib-cards-grid artist-reveal">
          ${showLikedCard ? `
            <div class="lib-media-card" id="lib-liked-folder-card">
              <div class="lib-card-art-frame">
                ${renderPlaylistCoverHtml(likedFolder)}
              </div>
              <h4 class="lib-card-name">Liked Music</h4>
              <span class="lib-card-meta">Playlist • ${liked.length} ${liked.length === 1 ? 'song' : 'songs'}</span>
            </div>
          ` : ''}

          ${showForYouCard ? `
            <div class="lib-media-card" id="lib-on-repeat-card">
              <div class="lib-card-art-frame">
                ${renderPlaylistCoverHtml(forYouFolder)}
              </div>
              <h4 class="lib-card-name">For You</h4>
              <span class="lib-card-meta">Auto mix • ${forYouTracks.length} ${forYouTracks.length === 1 ? 'song' : 'songs'}</span>
            </div>
          ` : ''}

          ${filteredPlaylists.map(pl => `
            <div class="lib-media-card" data-playlist-id="${escapeHtml(pl.id)}">
              <div class="lib-card-art-frame">
                ${renderPlaylistCoverHtml(pl)}
              </div>
              <h4 class="lib-card-name">${escapeHtml(pl.title)}</h4>
              <span class="lib-card-meta">Playlist • ${(pl.tracks || []).length} ${(pl.tracks || []).length === 1 ? 'song' : 'songs'}</span>
            </div>
          `).join('')}
        </div>
      `;
    }

    // Default: Clean Spotify + YT Music Hybrid Vertical Library List (No play/trash icons on right)
    return `
      <div class="lib-spotify-list artist-reveal">
        ${showLikedCard ? `
          <div class="lib-list-row is-pinned" id="lib-liked-folder-card">
            <div class="lib-row-art-box">
              ${renderPlaylistCoverHtml(likedFolder)}
            </div>
            <div class="lib-row-info">
              <span class="lib-row-title">Liked Music</span>
              <span class="lib-row-sub">
                <span class="lib-pin-dot"></span>
                Auto playlist • ${liked.length} ${liked.length === 1 ? 'song' : 'songs'}
              </span>
            </div>
          </div>
        ` : ''}

        ${showForYouCard ? `
          <div class="lib-list-row is-pinned" id="lib-on-repeat-card">
            <div class="lib-row-art-box">
              ${renderPlaylistCoverHtml(forYouFolder)}
            </div>
            <div class="lib-row-info">
              <span class="lib-row-title">For You</span>
              <span class="lib-row-sub">
                <span class="lib-pin-dot is-repeat"></span>
                Auto mix • ${forYouTracks.length} ${forYouTracks.length === 1 ? 'song' : 'songs'}
              </span>
            </div>
          </div>
        ` : ''}

        ${filteredPlaylists.map(pl => `
          <div class="lib-list-row" data-playlist-id="${escapeHtml(pl.id)}">
            <div class="lib-row-art-box">
              ${renderPlaylistCoverHtml(pl)}
            </div>
            <div class="lib-row-info">
              <span class="lib-row-title">${escapeHtml(pl.title)}</span>
              <span class="lib-row-sub">Playlist • ${(pl.tracks || []).length} ${(pl.tracks || []).length === 1 ? 'song' : 'songs'}</span>
            </div>
          </div>
        `).join('')}

        <div class="flat-action-row" id="btn-create-playlist-row" style="margin-top: 6px; border-bottom: none;">
          <div class="lib-row-create-box">
            ${Icons.plus(22)}
          </div>
          <div class="lib-row-info">
            <span class="lib-row-title">Create New Playlist</span>
            <span class="lib-row-sub">Collect and organize your favorite songs</span>
          </div>
        </div>
      </div>
    `;
  }

  function refreshBody() {
    const toggleBtn = container.querySelector('#btn-toggle-lib-view');
    if (toggleBtn) {
      toggleBtn.style.display = activeTab === 'songs' ? 'none' : 'inline-flex';
      toggleBtn.innerHTML = renderGridIcon();
      toggleBtn.title = viewMode === 'list' ? 'Switch to Grid View' : 'Switch to List View';
    }
    const body = container.querySelector('#lib-content-body');
    if (body) {
      body.innerHTML = renderTabContent();
      attachContentEvents();
    }
  }

  function attachEvents() {
    const searchInput = container.querySelector('#lib-search-input');
    const clearSearchBtn = container.querySelector('#btn-clear-lib-search');

    searchInput?.addEventListener('input', (e) => {
      librarySearch = e.target.value;
      if (clearSearchBtn) clearSearchBtn.style.display = librarySearch ? 'inline-flex' : 'none';
      refreshBody();
    });

    clearSearchBtn?.addEventListener('click', () => {
      librarySearch = '';
      if (searchInput) searchInput.value = '';
      clearSearchBtn.style.display = 'none';
      refreshBody();
    });

    container.querySelector('#btn-toggle-lib-view')?.addEventListener('click', () => {
      clearTimeout(switchTimer);
      viewMode = viewMode === 'list' ? 'grid' : 'list';
      isSwitchingView = true;
      refreshBody();
      switchTimer = setTimeout(() => {
        isSwitchingView = false;
        if (container.querySelector('#view-library')) refreshBody();
      }, 360);
    });

    container.querySelectorAll('.lib-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab;
        container.querySelectorAll('.lib-tab-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.tab === activeTab);
        });
        refreshBody();
      });
    });

    const popup = container.querySelector('#create-playlist-popup');
    const titleInput = container.querySelector('#new-playlist-title');
    const descInput = container.querySelector('#new-playlist-desc');

    container.querySelector('#btn-create-playlist-top')?.addEventListener('click', openPopup);
    container.querySelector('#btn-close-playlist-modal')?.addEventListener('click', closePopup);
    container.querySelector('#btn-cancel-create-playlist')?.addEventListener('click', closePopup);
    popup?.addEventListener('click', (e) => {
      if (e.target === popup) closePopup();
    });

    container.querySelector('#form-create-playlist')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isCreating) return;
      const title = titleInput?.value.trim();
      const desc = descInput?.value.trim();
      if (!title) return;

      isCreating = true;
      const submitBtn = container.querySelector('#btn-submit-create-playlist');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = `<div class="melo-mini-spinner" style="border-top-color:#FFF;"></div><span>Creating...</span>`;
      }

      await new Promise(r => setTimeout(r, 450));

      const newPl = Storage.createPlaylist(title, desc);
      isCreating = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create Playlist';
      }
      closePopup();
      refreshBody();
      emitToast(`Created playlist "${newPl.title}"`);
      if (newPl && onOpenPlaylist) {
        onOpenPlaylist(newPl);
      }
    });

    attachContentEvents();
  }

  function attachContentEvents() {
    container.querySelector('#btn-create-playlist-row')?.addEventListener('click', openPopup);

    container.querySelector('#lib-liked-folder-card')?.addEventListener('click', (e) => {
      if (e.target.closest('#btn-grid-play-liked')) return;
      const liked = Storage.getLikedSongs();
      if (onOpenPlaylist) onOpenPlaylist(getLikedFolderObject(liked));
    });

    container.querySelector('#lib-on-repeat-card')?.addEventListener('click', () => {
      if (onOpenPlaylist) onOpenPlaylist(tasteEngine.getForYouPlaylist());
    });

    container.querySelector('#btn-open-liked-banner')?.addEventListener('click', (e) => {
      if (e.target.closest('#btn-lib-liked-play') || e.target.closest('#btn-lib-liked-shuffle')) return;
      const liked = Storage.getLikedSongs();
      if (onOpenPlaylist) onOpenPlaylist(getLikedFolderObject(liked));
    });

    const playLiked = (shuffle = false) => {
      const liked = Storage.getLikedSongs();
      if (liked.length === 0) return;
      const startIdx = shuffle ? Math.floor(Math.random() * liked.length) : 0;
      audioEngine.sourceStates.youtube.isShuffle = shuffle;
      audioEngine.setQueue(liked, startIdx, true, 'youtube');
      if (onOpenPlayer) onOpenPlayer();
      else if (onSelectTrack) onSelectTrack(liked[startIdx]);
    };

    container.querySelector('#btn-grid-play-liked')?.addEventListener('click', (e) => {
      e.stopPropagation();
      playLiked(false);
    });
    container.querySelector('#btn-lib-liked-play')?.addEventListener('click', (e) => {
      e.stopPropagation();
      playLiked(false);
    });
    container.querySelector('#btn-lib-liked-shuffle')?.addEventListener('click', (e) => {
      e.stopPropagation();
      playLiked(true);
    });

    container.querySelectorAll('[data-playlist-id]').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('.btn-grid-play-pl') || e.target.closest('.btn-delete-pl')) return;
        const plId = card.dataset.playlistId;
        const pl = Storage.getPlaylists().find(p => p.id === plId);
        if (pl && onOpenPlaylist) {
          onOpenPlaylist(pl);
        }
      });
    });

    container.querySelectorAll('.btn-grid-play-pl').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const plId = btn.dataset.plId;
        const pl = Storage.getPlaylists().find(p => p.id === plId);
        const tracks = pl?.tracks || [];
        if (tracks.length === 0) {
          emitToast('Add songs to this playlist first', false);
          if (pl && onOpenPlaylist) onOpenPlaylist(pl);
          return;
        }
        audioEngine.sourceStates.youtube.isShuffle = false;
        audioEngine.setQueue(tracks, 0, true, 'youtube');
        if (onOpenPlayer) onOpenPlayer();
        else if (onSelectTrack) onSelectTrack(tracks[0]);
      });
    });

    container.querySelectorAll('.btn-delete-pl').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const plId = btn.dataset.plId;
        const pl = Storage.getPlaylists().find(p => p.id === plId);
        const ok = await showConfirmModal({
          title: 'Delete Playlist',
          message: `Are you sure you want to delete "${pl?.title || 'this playlist'}"?`,
          confirmText: 'Delete',
          isDanger: true
        });
        if (ok) {
          Storage.deletePlaylist(plId);
          refreshBody();
          emitToast(`Deleted playlist "${pl?.title || 'Playlist'}"`);
        }
      });
    });

    container.querySelectorAll('#lib-content-body .track-row-item').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-lib-unlike') || e.target.closest('.btn-lib-more')) return;
        const trackId = row.dataset.id;
        const liked = Storage.getLikedSongs();
        const idx = liked.findIndex(t => String(t.id) === String(trackId));
        if (idx !== -1) {
          audioEngine.setQueue(liked, idx, true, 'youtube');
          if (onOpenPlayer) onOpenPlayer();
          else if (onSelectTrack) onSelectTrack(liked[idx]);
        }
      });
    });

    container.querySelectorAll('.btn-lib-unlike').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (btn.disabled) return;
        const trackId = btn.dataset.id;
        const track = Storage.getLikedSongs().find(t => String(t.id) === String(trackId));
        if (track) {
          btn.disabled = true;
          btn.innerHTML = `<div class="melo-mini-spinner"></div>`;
          await new Promise(r => setTimeout(r, 260));
          await Storage.toggleLikeSong(track);
          refreshBody();
        }
      });
    });

    container.querySelectorAll('.btn-lib-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const trackId = btn.dataset.id;
        const track = Storage.getLikedSongs().find(t => String(t.id) === String(trackId));
        if (track) showTrackActionMenu(track, { audioEngine });
      });
    });

    const libBodyEl = container.querySelector('#lib-content-body');
    if (libBodyEl) {
      bindSwipePlayNext(
        libBodyEl,
        '.track-row-item',
        (row) => {
          const trackId = row.dataset.id;
          return Storage.getLikedSongs().find(t => String(t.id) === String(trackId));
        },
        { audioEngine }
      );
    }
  }

  const onDataChanged = () => {
    if (container.querySelector('#view-library')) refreshBody();
  };
  const unsubTrack = audioEngine?.subscribe('trackChange', () => {
    if (activeTab === 'songs' && container.querySelector('#view-library')) refreshBody();
  });
  const unsubPlay = audioEngine?.subscribe('playStateChange', () => {
    if (activeTab === 'songs' && container.querySelector('#view-library')) refreshBody();
  });

  window.addEventListener('melo-liked-changed', onDataChanged);
  window.addEventListener('melo-playlists-changed', onDataChanged);
  window.addEventListener('melo-taste-changed', onDataChanged);
  window.addEventListener('melo-recent-changed', onDataChanged);

  container._cleanupLibrary = () => {
    clearTimeout(switchTimer);
    window.removeEventListener('melo-liked-changed', onDataChanged);
    window.removeEventListener('melo-playlists-changed', onDataChanged);
    window.removeEventListener('melo-taste-changed', onDataChanged);
    window.removeEventListener('melo-recent-changed', onDataChanged);
    if (typeof unsubTrack === 'function') unsubTrack();
    if (typeof unsubPlay === 'function') unsubPlay();
  };

  container.innerHTML = buildHtml();
  attachEvents();

  return {
    refresh: () => {
      if (container.querySelector('#view-library')) refreshBody();
    }
  };
}
