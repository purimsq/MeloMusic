// Full-Page Manage Selected Artists View (Desktop ManageArtistsModal Parity + Responsive Mobile Page)
import { Icons } from './icons.js';
import { ARTISTS } from '../data/artists.js';
import { Storage } from '../services/storage.js';
import { homeFeedService } from '../services/homeFeedService.js';
import { musicSearchService } from '../services/musicSearchService.js';
import { emitToast, escapeHtml } from '../utils/uiHelpers.js';

const FALLBACK_ARTIST_PHOTO =
  'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&w=400&q=80';

function getArtistKey(artist) {
  if (!artist) return '';
  if (typeof artist === 'string') return artist.trim().toLowerCase();
  return String(artist.id || artist.name || '').trim().toLowerCase();
}

export function renderManageArtistsView(container, { audioEngine, onCancel, onComplete }) {
  if (!container) return null;
  if (typeof container._cleanupManageArtists === 'function') {
    container._cleanupManageArtists();
  }

  const MIN_ARTISTS = 3;

  // Build initial snapshot from current favorite artists (supporting both string IDs and PC objects)
  const rawSaved = Storage.getFavoriteArtists();
  const resolvedSaved = (Array.isArray(rawSaved) && rawSaved.length > 0)
    ? homeFeedService.resolveArtistObjects(rawSaved)
    : [];

  const initialMap = new Map();
  const initialIds = new Set();
  const selectedMap = new Map();

  resolvedSaved.forEach((art) => {
    const key = getArtistKey(art);
    if (!key) return;
    initialMap.set(key, art);
    initialIds.add(key);
    selectedMap.set(key, art);
  });

  // Master catalog: curated catalog + any custom/worldwide saved artists not already present
  const allArtists = [...ARTISTS];
  const existingKeys = new Set(allArtists.map(getArtistKey));
  resolvedSaved.forEach((art) => {
    const key = getArtistKey(art);
    if (key && !existingKeys.has(key)) {
      allArtists.push(art);
      existingKeys.add(key);
    }
  });

  let searchQuery = '';
  let isSearching = false;
  let activeFilter = 'all'; // 'all' | 'selected' | 'added' | 'removed'
  let alertNotice = '';
  let isPageLoading = true;
  let isSettingUp = false;
  let initialLoadTimer = null;
  let debounceTimer = null;
  let setupProgressInterval = null;
  let setupCanceled = false;

  function renderSkeletonHtml() {
    let skeletonCards = '';
    for (let i = 0; i < 9; i++) {
      skeletonCards += `
        <div class="manage-artist-card" style="pointer-events: none;">
          <div class="manage-artist-avatar-wrap" style="display: flex; align-items: center; justify-content: center;">
            <div class="skeleton-box" style="width: 100%; height: 100%; border-radius: 50%;"></div>
          </div>
          <div class="manage-artist-meta" style="gap: 5px;">
            <div class="skeleton-box" style="width: ${68 - (i % 3) * 10}%; height: 12px; border-radius: 5px;"></div>
            <div class="skeleton-box" style="width: ${46 - (i % 2) * 8}%; height: 10px; border-radius: 5px;"></div>
          </div>
        </div>
      `;
    }

    return `
      <div class="view view-manage-artists active" id="view-manage-artists">
        <header class="manage-artists-page-header">
          <button type="button" class="btn-circle-nav" id="btn-manage-artists-back" title="Go Back">
            ${Icons.chevronLeft(20)}
          </button>
          <div class="manage-artists-header-info">
            <span class="modal-eyebrow">Personalization Engine</span>
            <h1 class="manage-artists-page-title">Update Selected Artists</h1>
            <p class="manage-artists-page-subtitle">
              Loading your saved Sonic Taste DNA...
            </p>
          </div>
        </header>

        <div class="manage-artists-controls-bar mobile-page-controls">
          <div class="skeleton-box" style="width: 100%; height: 42px; border-radius: 14px;"></div>
          <div class="manage-artists-filter-pills mobile-filter-pills">
            <div class="skeleton-box" style="width: 68px; height: 28px; border-radius: 999px; flex-shrink: 0;"></div>
            <div class="skeleton-box" style="width: 96px; height: 28px; border-radius: 999px; flex-shrink: 0;"></div>
            <div class="skeleton-box" style="width: 88px; height: 28px; border-radius: 999px; flex-shrink: 0;"></div>
            <div class="skeleton-box" style="width: 98px; height: 28px; border-radius: 999px; flex-shrink: 0;"></div>
          </div>
        </div>

        <div class="manage-artists-grid-scroll" style="overflow: hidden;">
          <div class="manage-artists-page-grid">
            ${skeletonCards}
          </div>
        </div>

        <div class="profile-center-spinner-overlay" aria-hidden="true">
          <div class="profile-svg-spinner">
            ${Icons.spinner(72)}
          </div>
        </div>
      </div>
    `;
  }

  function computeDiff() {
    const currentKeys = new Set(selectedMap.keys());
    const addedArtists = Array.from(selectedMap.values()).filter((art) => !initialIds.has(getArtistKey(art)));
    const removedArtists = Array.from(initialMap.values()).filter((art) => !currentKeys.has(getArtistKey(art)));

    return {
      addedArtists,
      removedArtists,
      totalSelected: selectedMap.size,
      addedCount: addedArtists.length,
      removedCount: removedArtists.length,
      hasChanges: addedArtists.length > 0 || removedArtists.length > 0,
      isMinimumMet: selectedMap.size >= MIN_ARTISTS,
      isAdded: (art) => {
        const key = getArtistKey(art);
        return selectedMap.has(key) && !initialIds.has(key);
      },
      isRemoved: (art) => {
        const key = getArtistKey(art);
        return !selectedMap.has(key) && initialIds.has(key);
      }
    };
  }

  function getDisplayedArtists(diff) {
    let sourceList;
    if (activeFilter === 'added') {
      sourceList = diff.addedArtists;
    } else if (activeFilter === 'removed') {
      sourceList = diff.removedArtists;
    } else if (activeFilter === 'selected') {
      sourceList = Array.from(selectedMap.values());
    } else {
      sourceList = allArtists;
    }

    const q = searchQuery.trim().toLowerCase();
    if (!q) return sourceList;

    return sourceList.filter((art) => {
      const nameMatch = art.name && art.name.toLowerCase().includes(q);
      const genreMatch = art.genre && art.genre.toLowerCase().includes(q);
      return nameMatch || genreMatch;
    });
  }

  function renderGridCardsHtml(displayedArtists, diff) {
    if (displayedArtists.length === 0) {
      if (activeFilter === 'added') {
        return `
          <div class="manage-artists-empty-state">
            <p>No artists have been added yet in this session.</p>
            <span>Select any artist from the "All" tab to add them.</span>
          </div>
        `;
      }
      if (activeFilter === 'removed') {
        return `
          <div class="manage-artists-empty-state">
            <p>No artists have been removed in this session.</p>
            <span>Deselecting an artist will track them here for easy restoration.</span>
          </div>
        `;
      }
      return `
        <div class="manage-artists-empty-state">
          <p>${searchQuery.trim() ? `No artists found matching "${escapeHtml(searchQuery.trim())}"` : 'No artists selected yet'}</p>
          <span>${searchQuery.trim() ? 'Try a different name or search worldwide' : 'Switch to "All" to pick your favorite artists'}</span>
        </div>
      `;
    }

    return `
      <div class="manage-artists-page-grid">
        ${displayedArtists.map((artist) => {
          const key = getArtistKey(artist);
          const isSelected = selectedMap.has(key);
          const isNewlyAdded = diff.isAdded(artist);
          const isNewlyRemoved = diff.isRemoved(artist);

          return `
            <button
              type="button"
              class="manage-artist-card ${isSelected ? 'selected' : ''} ${isNewlyRemoved ? 'was-removed' : ''}"
              data-artist-key="${escapeHtml(key)}"
              aria-pressed="${isSelected ? 'true' : 'false'}"
            >
              <div class="manage-artist-avatar-wrap">
                <div class="bubble-mask-frame" style="clip-path: url(#flower-mask-artist);">
                  <img
                    src="${escapeHtml(artist.photo || FALLBACK_ARTIST_PHOTO)}"
                    alt="${escapeHtml(artist.name || 'Artist')}"
                    class="artist-portrait-img"
                    loading="lazy"
                    onerror="this.onerror=null;this.src='${FALLBACK_ARTIST_PHOTO}'"
                  />
                </div>

                <div class="manage-artist-check-badge">
                  ${Icons.check(13)}
                </div>

                ${isNewlyRemoved ? `
                  <div class="manage-artist-removed-badge" title="Removed from selection">
                    ${Icons.minus(12)}
                  </div>
                ` : ''}
              </div>

              <div class="manage-artist-meta">
                <span class="manage-artist-name">${escapeHtml(artist.name || 'Artist')}</span>
                <span class="manage-artist-genre">${escapeHtml(artist.genre || 'Popular')}</span>
              </div>

              ${isNewlyAdded ? `<span class="artist-change-badge badge-added">+ Added</span>` : ''}
              ${isNewlyRemoved ? `<span class="artist-change-badge badge-removed">- Removed</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>
    `;
  }

  function updateInteractiveUi() {
    if (isSettingUp) return;
    const diff = computeDiff();
    const canSave = diff.hasChanges && diff.isMinimumMet && !isSettingUp;

    // 1. Filter pills counts & active state
    const pillMap = {
      all: `All (${allArtists.length})`,
      selected: `Selected (${diff.totalSelected})`,
      added: `+ Added (${diff.addedCount})`,
      removed: `- Removed (${diff.removedCount})`
    };

    container.querySelectorAll('.artist-filter-pill').forEach((pill) => {
      const f = pill.dataset.filter;
      pill.classList.toggle('active', f === activeFilter);
      if (f === 'added') pill.classList.toggle('has-count', diff.addedCount > 0);
      if (f === 'removed') pill.classList.toggle('has-count', diff.removedCount > 0);
      const labelEl = pill.querySelector('.pill-label-text');
      if (labelEl && pillMap[f]) labelEl.textContent = pillMap[f];
    });

    // 2. Context banners
    const bannerSlot = container.querySelector('#manage-artists-banners');
    if (bannerSlot) {
      let bannersHtml = '';
      if (alertNotice) {
        bannersHtml += `
          <div class="manage-artists-alert-banner">
            ${Icons.alertCircle(15)}
            <span>${escapeHtml(alertNotice)}</span>
          </div>
        `;
      }
      if (activeFilter === 'added') {
        bannersHtml += `
          <div class="filter-context-banner banner-added">
            ${Icons.plus(14)}
            <span>Showing <strong>${diff.addedCount}</strong> newly added ${diff.addedCount === 1 ? 'artist' : 'artists'}. Tap any to un-add.</span>
          </div>
        `;
      } else if (activeFilter === 'removed') {
        bannersHtml += `
          <div class="filter-context-banner banner-removed">
            ${Icons.minus(14)}
            <span>Showing <strong>${diff.removedCount}</strong> removed ${diff.removedCount === 1 ? 'artist' : 'artists'}. Tap any to restore them.</span>
          </div>
        `;
      }
      bannerSlot.innerHTML = bannersHtml;
    }

    // 3. Scrollable grid (preserve scroll position when filtering/toggling)
    const gridScroll = container.querySelector('#manage-artists-grid-scroll');
    if (gridScroll) {
      const prevScrollTop = gridScroll.scrollTop;
      const displayed = getDisplayedArtists(diff);
      gridScroll.innerHTML = renderGridCardsHtml(displayed, diff);
      gridScroll.scrollTop = prevScrollTop;
    }

    // 4. Status bar & Update button
    const statusEl = container.querySelector('#manage-artists-status-info');
    if (statusEl) {
      if (!diff.isMinimumMet) {
        statusEl.innerHTML = `
          <span class="status-warning">
            Choose at least ${MIN_ARTISTS} artists (${MIN_ARTISTS - diff.totalSelected} more required)
          </span>
        `;
      } else if (diff.hasChanges) {
        statusEl.innerHTML = `
          <span class="status-changes">
            <strong>${diff.addedCount}</strong> added, <strong>${diff.removedCount}</strong> removed • ${diff.totalSelected} total selected
          </span>
        `;
      } else {
        statusEl.innerHTML = `
          <span class="status-unchanged">
            No changes made • ${diff.totalSelected} ${diff.totalSelected === 1 ? 'artist' : 'artists'} currently active
          </span>
        `;
      }
    }

    const updateBtn = container.querySelector('#btn-manage-artists-update');
    if (updateBtn) {
      updateBtn.disabled = !canSave;
      updateBtn.classList.toggle('active', canSave);
    }

    // 5. Search spinner & clear button
    const spinnerEl = container.querySelector('#manage-artists-search-spinner');
    if (spinnerEl) spinnerEl.style.display = isSearching ? 'inline-block' : 'none';
    const clearBtn = container.querySelector('#btn-manage-artists-clear-search');
    if (clearBtn) clearBtn.style.display = searchQuery ? 'flex' : 'none';
  }

  function buildMainHtml() {
    const diff = computeDiff();
    const displayed = getDisplayedArtists(diff);
    const canSave = diff.hasChanges && diff.isMinimumMet;

    return `
      <div class="view view-manage-artists active" id="view-manage-artists">
        <!-- Header Bar -->
        <header class="manage-artists-page-header">
          <button type="button" class="btn-circle-nav" id="btn-manage-artists-back" title="Go Back">
            ${Icons.chevronLeft(20)}
          </button>
          <div class="manage-artists-header-info">
            <span class="modal-eyebrow">Personalization Engine</span>
            <h1 class="manage-artists-page-title">Update Selected Artists</h1>
            <p class="manage-artists-page-subtitle">
              Add or remove artists to dynamically retrain your Quick Picks, Top Songs &amp; mixes.
            </p>
          </div>
        </header>

        <!-- Search Bar + Filter Pills -->
        <div class="manage-artists-controls-bar mobile-page-controls">
          <div class="manage-artists-search-wrap">
            <span class="search-input-icon">${Icons.search(16)}</span>
            <input
              type="text"
              id="manage-artists-search-input"
              class="manage-artists-search-input"
              placeholder="Search catalog or discover worldwide artists..."
              value="${escapeHtml(searchQuery)}"
              autocomplete="off"
            />
            <span id="manage-artists-search-spinner" class="melo-mini-spinner manage-search-spinner" style="display: ${isSearching ? 'inline-block' : 'none'};"></span>
            <button
              type="button"
              id="btn-manage-artists-clear-search"
              class="btn-clear-search"
              title="Clear search"
              style="display: ${searchQuery ? 'flex' : 'none'};"
            >
              ${Icons.close(14)}
            </button>
          </div>

          <div class="manage-artists-filter-pills mobile-filter-pills">
            <button type="button" class="artist-filter-pill ${activeFilter === 'all' ? 'active' : ''}" data-filter="all">
              ${Icons.users(13)}
              <span class="pill-label-text">All (${allArtists.length})</span>
            </button>

            <button type="button" class="artist-filter-pill ${activeFilter === 'selected' ? 'active' : ''}" data-filter="selected">
              ${Icons.check(13)}
              <span class="pill-label-text">Selected (${diff.totalSelected})</span>
            </button>

            <button type="button" class="artist-filter-pill pill-added ${activeFilter === 'added' ? 'active' : ''} ${diff.addedCount > 0 ? 'has-count' : ''}" data-filter="added">
              ${Icons.plus(13)}
              <span class="pill-label-text">+ Added (${diff.addedCount})</span>
            </button>

            <button type="button" class="artist-filter-pill pill-removed ${activeFilter === 'removed' ? 'active' : ''} ${diff.removedCount > 0 ? 'has-count' : ''}" data-filter="removed">
              ${Icons.minus(13)}
              <span class="pill-label-text">- Removed (${diff.removedCount})</span>
            </button>
          </div>
        </div>

        <div id="manage-artists-banners"></div>

        <!-- Scrollable Responsive Grid -->
        <div class="manage-artists-grid-scroll" id="manage-artists-grid-scroll">
          ${renderGridCardsHtml(displayed, diff)}
        </div>

        <!-- Sticky Bottom Footer -->
        <footer class="manage-artists-page-footer">
          <div class="manage-artists-status-info" id="manage-artists-status-info">
            ${!diff.isMinimumMet ? `
              <span class="status-warning">Choose at least ${MIN_ARTISTS} artists (${MIN_ARTISTS - diff.totalSelected} more required)</span>
            ` : diff.hasChanges ? `
              <span class="status-changes"><strong>${diff.addedCount}</strong> added, <strong>${diff.removedCount}</strong> removed • ${diff.totalSelected} total selected</span>
            ` : `
              <span class="status-unchanged">No changes made • ${diff.totalSelected} ${diff.totalSelected === 1 ? 'artist' : 'artists'} currently active</span>
            `}
          </div>

          <div class="manage-artists-actions mobile-page-actions">
            <button type="button" class="btn-modal-cancel" id="btn-manage-artists-cancel">
              Cancel
            </button>
            <button
              type="button"
              class="btn-modal-update-artists ${canSave ? 'active' : ''}"
              id="btn-manage-artists-update"
              ${canSave ? '' : 'disabled'}
            >
              ${Icons.sparkles(15)}
              <span>Update Artists</span>
            </button>
          </div>
        </footer>
      </div>
    `;
  }

  function renderSettingUpScreen() {
    container.innerHTML = `
      <div class="view view-manage-artists is-setting-up active" id="view-manage-artists">
        <div class="manage-artists-setting-up-page">
          <div class="setting-up-spinner-container">
            <div class="setting-up-flower-badge" style="clip-path: url(#flower-mask-artist);">
              <div class="setting-up-flower-inner">
                <span class="setting-up-sparkle-icon">${Icons.sparkles(42)}</span>
              </div>
            </div>
          </div>
          <h2 class="setting-up-title">Setting Up Your Personalized Vault...</h2>
          <p class="setting-up-subtitle" id="manage-setup-step-text">Harmonizing your Sonic Taste DNA...</p>
          <div class="setting-up-progress-wrap">
            <div class="setting-up-progress-bar">
              <div class="setting-up-progress-fill" id="manage-setup-progress-fill" style="width: 15%;"></div>
            </div>
            <span class="setting-up-progress-label" id="manage-setup-progress-label">15%</span>
          </div>
        </div>
      </div>
    `;
  }

  async function handleConfirmSave() {
    const diff = computeDiff();
    if (!diff.isMinimumMet) {
      alertNotice = `Please choose at least ${MIN_ARTISTS} artists to curate your Sonic DNA.`;
      updateInteractiveUi();
      return;
    }
    if (!diff.hasChanges || isSettingUp) {
      return;
    }

    // 1. Desktop parity: if audio is actively playing, pause it (preserving exact position & queue for resume)
    if (audioEngine?.isPlaying) {
      try {
        audioEngine.pause();
      } catch (err) {
        console.warn('Playback pause notice:', err);
      }
    }

    // 2. Render 5-7s deliberate vault setup screen
    isSettingUp = true;
    clearTimeout(debounceTimer);
    renderSettingUpScreen();

    const stepTextEl = container.querySelector('#manage-setup-step-text');
    const fillEl = container.querySelector('#manage-setup-progress-fill');
    const labelEl = container.querySelector('#manage-setup-progress-label');

    const duration = Math.floor(Math.random() * 2000) + 5000; // 5000ms - 7000ms matching Desktop
    const startTime = Date.now();

    setupProgressInterval = setInterval(() => {
      if (setupCanceled) return;
      const elapsed = Date.now() - startTime;
      const pct = Math.min(94, Math.round((elapsed / duration) * 100));
      if (fillEl) fillEl.style.width = `${pct}%`;
      if (labelEl) labelEl.textContent = `${pct}%`;

      if (stepTextEl) {
        if (pct > 72) {
          stepTextEl.textContent = 'Curating personalized mixes & dynamic spotlight...';
        } else if (pct > 38) {
          stepTextEl.textContent = 'Syncing fresh Top Songs & Video Hits...';
        }
      }
    }, 120);

    // 3. Reorder so newly added artists appear first (Desktop MainAppView parity)
    const updatedList = Array.from(selectedMap.values());
    const addedKeys = new Set(diff.addedArtists.map(getArtistKey));
    const newlyAdded = updatedList.filter((art) => addedKeys.has(getArtistKey(art)));
    const existing = updatedList.filter((art) => !addedKeys.has(getArtistKey(art)));
    const orderedObjects = [...newlyAdded, ...existing];
    const orderedIds = orderedObjects.map((art) => art.id || getArtistKey(art)).filter(Boolean);
    const priorityNames = newlyAdded.map((art) => art.name).filter(Boolean);

    try {
      const saveWork = (async () => {
        Storage.cacheArtistsMetadata(orderedObjects);
        Storage.setFavoriteArtists(orderedIds, diff.addedArtists);
        if (navigator.onLine) {
          await homeFeedService.getHomeFeed(orderedIds, true, priorityNames).catch(() => null);
        }
      })();

      await Promise.all([
        saveWork,
        new Promise((resolve) => setTimeout(resolve, duration))
      ]);

      if (setupCanceled) return;
      clearInterval(setupProgressInterval);
      if (fillEl) fillEl.style.width = '100%';
      if (labelEl) labelEl.textContent = '100%';
      if (stepTextEl) stepTextEl.textContent = 'Your Vault is Ready!';
      await new Promise((resolve) => setTimeout(resolve, 450));
    } catch (err) {
      console.error('Artist save error:', err);
    } finally {
      clearInterval(setupProgressInterval);
      isSettingUp = false;
      if (!setupCanceled) {
        emitToast('Artists updated & mixes refreshed');
        if (onComplete) onComplete({ orderedIds, priorityNames });
      }
    }
  }

  function bindEvents() {
    const cancelHandler = () => {
      if (isSettingUp) return;
      if (onCancel) onCancel();
    };

    container.querySelector('#btn-manage-artists-back')?.addEventListener('click', cancelHandler);
    container.querySelector('#btn-manage-artists-cancel')?.addEventListener('click', cancelHandler);
    container.querySelector('#btn-manage-artists-update')?.addEventListener('click', handleConfirmSave);

    // Filter pills
    container.querySelector('.manage-artists-filter-pills')?.addEventListener('click', (e) => {
      const pill = e.target.closest('.artist-filter-pill');
      if (!pill || isSettingUp) return;
      const nextFilter = pill.dataset.filter;
      if (nextFilter && nextFilter !== activeFilter) {
        activeFilter = nextFilter;
        const gridScroll = container.querySelector('#manage-artists-grid-scroll');
        if (gridScroll) gridScroll.scrollTop = 0;
        updateInteractiveUi();
      }
    });

    // Artist card toggle / restore via delegation
    container.querySelector('#manage-artists-grid-scroll')?.addEventListener('click', (e) => {
      const card = e.target.closest('.manage-artist-card');
      if (!card || isSettingUp) return;
      const key = card.dataset.artistKey;
      if (!key) return;

      const artistObj =
        selectedMap.get(key) ||
        initialMap.get(key) ||
        allArtists.find((a) => getArtistKey(a) === key);
      if (!artistObj) return;

      if (activeFilter === 'removed' && !selectedMap.has(key) && initialIds.has(key)) {
        selectedMap.set(key, artistObj);
      } else if (selectedMap.has(key)) {
        selectedMap.delete(key);
      } else {
        selectedMap.set(key, artistObj);
      }

      alertNotice = '';
      updateInteractiveUi();
    });

    // Search input + debounced worldwide discovery
    const searchInput = container.querySelector('#manage-artists-search-input');
    searchInput?.addEventListener('input', (e) => {
      searchQuery = e.target.value || '';
      clearTimeout(debounceTimer);

      const q = searchQuery.trim().toLowerCase();
      if (q.length < 2) {
        isSearching = false;
        updateInteractiveUi();
        return;
      }

      isSearching = true;
      updateInteractiveUi();

      debounceTimer = setTimeout(async () => {
        try {
          const worldwide = await musicSearchService.searchArtistsWorldwide(q);
          if (Array.isArray(worldwide) && worldwide.length > 0) {
            const seenNames = new Set(allArtists.map((a) => String(a.name || '').toLowerCase()));
            const seenIds = new Set(allArtists.map(getArtistKey));
            worldwide.forEach((wa) => {
              const waKey = getArtistKey(wa);
              const waName = String(wa.name || '').toLowerCase();
              if (waKey && !seenIds.has(waKey) && !seenNames.has(waName)) {
                allArtists.push(wa);
                seenIds.add(waKey);
                seenNames.add(waName);
              }
            });
          }
        } catch (err) {
          console.warn('ManageArtists worldwide search error:', err);
        } finally {
          isSearching = false;
          updateInteractiveUi();
        }
      }, 280);
    });

    container.querySelector('#btn-manage-artists-clear-search')?.addEventListener('click', () => {
      clearTimeout(debounceTimer);
      searchQuery = '';
      isSearching = false;
      if (searchInput) {
        searchInput.value = '';
        searchInput.focus();
      }
      updateInteractiveUi();
    });
  }

  function renderCurrentState() {
    if (isPageLoading) {
      container.innerHTML = renderSkeletonHtml();
      container.querySelector('#btn-manage-artists-back')?.addEventListener('click', () => {
        if (onCancel) onCancel();
      });
      return;
    }

    container.innerHTML = buildMainHtml();
    const viewEl = container.querySelector('#view-manage-artists');
    if (viewEl) viewEl.classList.add('profile-fade-in');
    bindEvents();
    updateInteractiveUi();
  }

  renderCurrentState();
  initialLoadTimer = setTimeout(() => {
    isPageLoading = false;
    if (!setupCanceled && container.querySelector('#view-manage-artists') && !isSettingUp) {
      renderCurrentState();
    }
  }, 1800);

  container._cleanupManageArtists = () => {
    setupCanceled = true;
    clearTimeout(initialLoadTimer);
    clearTimeout(debounceTimer);
    clearInterval(setupProgressInterval);
  };

  return {
    isLocked: () => isSettingUp
  };
}

