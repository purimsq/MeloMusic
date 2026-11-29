// Dedicated Full-Screen Profile Page (Extended Skeleton Reveal, Cardless Settings Rows, Cloud Sync Backup, 2-Step Sign Out & 5-Band EQ)
import { Icons } from './icons.js';
import { Storage } from '../services/storage.js';
import { authService } from '../services/authService.js';
import { networkService } from '../services/networkService.js';
import { updateService } from '../services/updateService.js';
import { emitToast, escapeHtml, showSignOutModal } from '../utils/uiHelpers.js';

export function renderProfileView(container, { audioEngine, onBack, onOpenPlaylist, onOpenRecent, onOpenAuth, onOpenManageArtists, onLogout, onArtistsUpdated }) {
  if (typeof container._cleanupProfile === 'function') {
    container._cleanupProfile();
  }

  const bandLabels = [
    { name: 'Sub', freq: '60Hz' },
    { name: 'Bass', freq: '230Hz' },
    { name: 'Mid', freq: '910Hz' },
    { name: 'Pres', freq: '4kHz' },
    { name: 'High', freq: '14kHz' }
  ];

  const presets = {
    bass: [7, 5, 1, 0, -1],
    vocal: [-2, 1, 6, 4, 2],
    flat: [0, 0, 0, 0, 0],
    electronic: [5, 4, 0, 3, 5],
    acoustic: [3, 2, 1, 3, 4],
    rock: [5, 3, -1, 3, 6]
  };

  let activePreset = audioEngine?.currentEqPreset || 'bass';
  let currentGains = [...(audioEngine?.currentEqGains || presets[activePreset] || [0, 0, 0, 0, 0])];
  let isEqExpanded = false;
  let isProfileLoading = true;
  let syncPhase = 'idle'; // 'idle' | 'checking' | 'syncing' | 'done'
  let syncDoneLabel = 'Synced';
  let syncResetTimer = null;
  let updateInfo = updateService.getState();
  let loadingTimer = null;

  function renderSkeletonHtml() {
    let skeletonRows = '';
    for (let i = 0; i < 5; i++) {
      skeletonRows += `
        <div class="page-list-row" style="pointer-events: none;">
          <div class="skeleton-box" style="width: 34px; height: 34px; border-radius: 50%; flex-shrink: 0;"></div>
          <div class="page-row-text" style="gap: 6px;">
            <div class="skeleton-box" style="width: ${52 - (i % 3) * 8}%; height: 14px; border-radius: 6px;"></div>
            <div class="skeleton-box" style="width: ${66 - (i % 2) * 14}%; height: 11px; border-radius: 5px;"></div>
          </div>
        </div>
      `;
    }
    return `
      <div class="view view-profile active" id="view-profile">
        <div class="page-top-bar ambient-top-bar">
          <button type="button" class="btn-circle-nav" id="btn-profile-back" title="Go Back">
            ${Icons.chevronLeft(20)}
          </button>
          <span class="page-top-title">Profile</span>
          <div class="skeleton-box" style="width: 64px; height: 24px; border-radius: 999px;"></div>
        </div>

        <div class="page-scroll-body page-ambient-scroll">
          <section class="ambient-hero-band ambient-profile">
            <div class="profile-hero-strip">
              <div class="skeleton-box" style="width: 72px; height: 72px; border-radius: 50%; flex-shrink: 0;"></div>
              <div style="flex: 1; display: flex; flex-direction: column; gap: 8px;">
                <div class="skeleton-box" style="width: 58%; height: 20px; border-radius: 8px;"></div>
                <div class="skeleton-box" style="width: 74%; height: 13px; border-radius: 6px;"></div>
                <div class="skeleton-box" style="width: 110px; height: 22px; border-radius: 999px; margin-top: 2px;"></div>
              </div>
            </div>
          </section>

          <section class="page-section-list page-list-inset">
            <div class="skeleton-box" style="width: 96px; height: 11px; border-radius: 4px; margin-bottom: 8px;"></div>
            ${skeletonRows}
          </section>
        </div>

        <div class="profile-center-spinner-overlay" aria-hidden="true">
          <div class="profile-svg-spinner">
            ${Icons.spinner(72)}
          </div>
        </div>
      </div>
    `;
  }

  function render() {
    if (isProfileLoading) {
      container.innerHTML = renderSkeletonHtml();
      container.querySelector('#btn-profile-back')?.addEventListener('click', () => {
        if (onBack) onBack();
      });
      return;
    }

    const prevScrollEl = container.querySelector('.page-ambient-scroll');
    const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;

    const profile = Storage.getUserProfile() || { name: 'Music Lover', email: 'guest@muse.music' };
    const isLoggedIn = !!(profile.isLoggedIn || authService.currentUser);
    const isRealCloudAccount = isLoggedIn && !profile.isGuest;
    const initials = (profile.name || 'M')[0].toUpperCase();
    const favArtists = Storage.getFavoriteArtists();
    const likedSongs = Storage.getLikedSongs();
    const recentCount = Storage.getRecentHistory().length;
    const isOnline = networkService.isOnline;
    const isUpdateBusy = updateInfo.status === 'checking' || updateInfo.status === 'downloading' || updateInfo.status === 'verifying';
    const updateTitle =
      updateInfo.status === 'checking' ? 'Checking for updates...' :
      updateInfo.status === 'up-to-date' ? `You're up to date (v${escapeHtml(updateInfo.currentVersion || '1.0.5')})` :
      updateInfo.status === 'downloading' ? `Downloading update ${escapeHtml(updateInfo.progress)}%` :
      updateInfo.status === 'verifying' ? 'Verifying APK package...' :
      updateInfo.status === 'ready' ? `Tap to Install (v${escapeHtml(updateInfo.version)})` :
      updateInfo.status === 'permission-required' ? `Allow Installs & Tap (v${escapeHtml(updateInfo.version)})` :
      updateInfo.status === 'error' ? 'Download interrupted · Tap to retry' :
      updateInfo.hasUpdate ? `Update Available (v${escapeHtml(updateInfo.version)})` :
      'Check for Updates';
    const updateSub =
      updateInfo.status === 'downloading' ? 'Streaming APK update from GitHub Releases...' :
      updateInfo.status === 'verifying' ? 'Validating package signature & integrity...' :
      updateInfo.status === 'ready' ? 'Downloaded & verified · ready to install' :
      updateInfo.status === 'permission-required' ? 'Enable "Install unknown apps" then tap here' :
      updateInfo.hasUpdate ? `Tap to download & install MUSE v${escapeHtml(updateInfo.version)}` :
      `Installed v${escapeHtml(updateInfo.currentVersion || '1.0.5')} · GitHub Releases`;

    container.innerHTML = `
      <div class="view view-profile active" id="view-profile">
        <!-- Sticky Top Bar -->
        <div class="page-top-bar ambient-top-bar">
          <button type="button" class="btn-circle-nav" id="btn-profile-back" title="Go Back">
            ${Icons.chevronLeft(20)}
          </button>
          <span class="page-top-title">Profile</span>
          <span class="profile-header-sync-pill ${isOnline ? 'online' : 'offline'}">
            <span class="sync-dot"></span>
            <span>${isOnline ? (isRealCloudAccount ? 'Synced' : 'Online') : 'Offline'}</span>
          </span>
        </div>

        <div class="page-scroll-body page-ambient-scroll profile-fade-in">
          <!-- Open Cardless Ceramic Identity Hero -->
          <section class="ambient-hero-band ambient-profile">
            <div class="profile-hero-strip">
              <div class="profile-avatar-ring-wrap">
                <div class="profile-hero-avatar lg">
                  ${profile.photoURL ? `<img src="${escapeHtml(profile.photoURL)}" alt="${escapeHtml(profile.name || '')}" />` : `<span>${initials}</span>`}
                </div>
                <span class="profile-avatar-status-dot ${isOnline ? 'online' : 'offline'}" title="${isOnline ? 'Connected' : 'Offline'}"></span>
                ${updateInfo.hasUpdate ? `<span class="profile-update-badge-dot hero-avatar-dot" title="Update available (v${escapeHtml(updateInfo.version)})"></span>` : ''}
              </div>

              <div class="profile-hero-meta">
                <h1 class="profile-hero-name">${escapeHtml(profile.name || 'MUSE Listener')}</h1>
                <p class="profile-hero-email">${escapeHtml(profile.email || (isRealCloudAccount ? 'MUSE Account' : 'Not signed in'))}</p>
                <div class="profile-hero-badges">
                  <span class="status-pill-inline ${isRealCloudAccount ? 'ok' : 'muted'}">
                    ${isRealCloudAccount ? Icons.check(11) : Icons.disc(11)}
                    ${isRealCloudAccount ? 'Cloud Backup Active' : profile.isGuest ? 'Guest Session' : 'Local Only'}
                  </span>
                  <span class="status-pill-inline version-pill">v${escapeHtml(updateInfo.currentVersion || '1.0.5')}</span>
                </div>
              </div>

              <button
                type="button"
                class="profile-hero-sync-btn ${syncPhase !== 'idle' ? `is-${syncPhase}` : ''} ${!isRealCloudAccount ? 'is-local' : ''}"
                id="btn-prof-hero-sync"
                title="Check & sync local data with cloud"
                ${(syncPhase === 'checking' || syncPhase === 'syncing') ? 'disabled' : ''}
              >
                <span class="profile-hero-sync-icon ${syncPhase === 'checking' || syncPhase === 'syncing' ? 'is-spinning' : ''}">
                  ${syncPhase === 'done' ? Icons.check(14) : Icons.sync(14)}
                </span>
                <span class="profile-hero-sync-text">
                  ${syncPhase === 'checking' ? 'Checking...' : syncPhase === 'syncing' ? 'Syncing...' : syncPhase === 'done' ? syncDoneLabel : 'Sync'}
                </span>
              </button>
            </div>
          </section>

          <!-- Clean Cardless Settings & Actions Directly on Page -->
          <section class="page-section-list page-list-inset">
            <div class="section-label-caps">Sound & Studio</div>

            <button type="button" class="page-list-row" id="btn-toggle-profile-eq">
              <div class="page-row-icon accent-dark">${Icons.sliders(18)}</div>
              <div class="page-row-text">
                <span class="page-row-title">Equalizer & Master Tuner</span>
                <span class="page-row-sub">5-Band acoustic shaping · Active: ${activePreset.toUpperCase()}</span>
              </div>
              <span class="page-row-chevron">${isEqExpanded ? Icons.chevronDown(18) : Icons.shareArrow(16)}</span>
            </button>

            <div class="profile-eq-panel ${isEqExpanded ? 'open' : ''}" id="profile-eq-panel">
              <div class="equalizer-presets-grid" id="profile-eq-presets">
                ${Object.keys(presets).map(p => `
                  <button type="button" class="eq-preset-btn ${activePreset === p ? 'active' : ''}" data-preset="${p}">
                    ${p === 'bass' ? 'Bass Boost' : p === 'vocal' ? 'Vocal Clarity' : p === 'flat' ? 'Pure Flat' : p === 'rock' ? 'Rock Club' : p.charAt(0).toUpperCase() + p.slice(1)}
                  </button>
                `).join('')}
              </div>

              <div class="profile-eq-sliders">
                ${bandLabels.map((b, i) => `
                  <div class="eq-slider-col">
                    <span class="eq-gain-val" id="prof-eq-val-${i}">${currentGains[i] > 0 ? `+${currentGains[i]}` : currentGains[i]}dB</span>
                    <input type="range" class="eq-band-slider prof-eq-slider" data-band="${i}" min="-12" max="12" step="1" value="${currentGains[i]}" />
                    <span class="eq-freq-lbl">${b.freq}</span>
                  </div>
                `).join('')}
              </div>
            </div>

            <div class="section-label-caps" style="margin-top: 20px;">Taste & Library</div>

            <button type="button" class="page-list-row" id="btn-prof-manage-artists">
              <div class="page-row-icon">${Icons.music(18)}</div>
              <div class="page-row-text">
                <span class="page-row-title">Manage Favorite Artists</span>
                <span class="page-row-sub">${favArtists.length} selected · Tune Home picks & mixes</span>
              </div>
              <span class="page-row-chevron">${Icons.shareArrow(16)}</span>
            </button>

            <button type="button" class="page-list-row" id="btn-prof-liked-songs">
              <div class="page-row-icon heart-tint">${Icons.heart(18, true)}</div>
              <div class="page-row-text">
                <span class="page-row-title">Liked Songs & Offline Vault</span>
                <span class="page-row-sub">${likedSongs.length} ${likedSongs.length === 1 ? 'track' : 'tracks'} synced</span>
              </div>
              <span class="page-row-chevron">${Icons.shareArrow(16)}</span>
            </button>

            <button type="button" class="page-list-row" id="btn-prof-recent-history">
              <div class="page-row-icon">${Icons.history(18)}</div>
              <div class="page-row-text">
                <span class="page-row-title">Recently Played</span>
                <span class="page-row-sub">${recentCount} of 34 tracks synced</span>
              </div>
              <span class="page-row-chevron">${Icons.shareArrow(16)}</span>
            </button>

            <div class="section-label-caps" style="margin-top: 20px;">Account & Cloud</div>

            <button
              type="button"
              class="page-list-row ${updateInfo.hasUpdate ? 'has-update-pending' : ''}"
              id="btn-prof-check-update"
              ${isUpdateBusy ? 'disabled' : ''}
            >
              <div class="page-row-icon ${updateInfo.hasUpdate ? 'update-tint' : 'sync-tint'}">
                <span class="update-row-icon ${isUpdateBusy ? 'is-spinning' : ''}">
                  ${updateInfo.status === 'ready' ? Icons.download(18) : Icons.sync(18)}
                </span>
              </div>
              <div class="page-row-text">
                <span class="page-row-title">${updateTitle}</span>
                <span class="page-row-sub">${updateSub}</span>
                ${(updateInfo.status === 'downloading' || updateInfo.status === 'verifying') ? `
                  <div class="update-row-progress-track">
                    <div class="update-row-progress-fill" style="width: ${updateInfo.progress}%;"></div>
                  </div>
                ` : ''}
              </div>
              ${updateInfo.hasUpdate ? `<span class="green-pulse-indicator" title="Update ready"></span>` : `<span class="page-row-chevron">${Icons.shareArrow(16)}</span>`}
            </button>

            ${isRealCloudAccount ? `
              <button type="button" class="page-list-row" id="btn-prof-sync-now" ${(syncPhase === 'checking' || syncPhase === 'syncing') ? 'disabled' : ''}>
                <div class="page-row-icon sync-tint">
                  ${(syncPhase === 'checking' || syncPhase === 'syncing') ? `<div class="melo-mini-spinner"></div>` : Icons.sync(18)}
                </div>
                <div class="page-row-text">
                  <span class="page-row-title">${syncPhase === 'checking' ? 'Checking Local vs Cloud...' : syncPhase === 'syncing' ? 'Syncing with Cloud...' : syncPhase === 'done' ? syncDoneLabel : 'Sync Library Now'}</span>
                  <span class="page-row-sub">Compares local cache &amp; syncs across your devices</span>
                </div>
              </button>
            ` : ''}

            ${isLoggedIn ? `
              <button type="button" class="page-list-row danger" id="btn-prof-logout">
                <div class="page-row-icon">${Icons.logOut(18)}</div>
                <div class="page-row-text">
                  <span class="page-row-title">Sign Out</span>
                  <span class="page-row-sub">Keeps cloud data safe · clears local cache</span>
                </div>
                <span class="page-row-chevron">${Icons.shareArrow(16)}</span>
              </button>
            ` : `
              <button type="button" class="page-list-row" id="btn-prof-signin">
                <div class="page-row-icon">${Icons.check(18)}</div>
                <div class="page-row-text">
                  <span class="page-row-title">Sign In or Create Account</span>
                  <span class="page-row-sub">Save & share playlists across devices</span>
                </div>
                <span class="page-row-chevron">${Icons.shareArrow(16)}</span>
              </button>
            `}
          </section>
        </div>
      </div>
    `;

    bindEvents();
    const nextScrollEl = container.querySelector('.page-ambient-scroll');
    if (nextScrollEl && prevScrollTop > 0) {
      nextScrollEl.scrollTop = prevScrollTop;
    }
  }

  function bindEvents() {
    container.querySelector('#btn-profile-back')?.addEventListener('click', () => {
      if (onBack) onBack();
    });

    container.querySelector('#btn-toggle-profile-eq')?.addEventListener('click', () => {
      isEqExpanded = !isEqExpanded;
      const panel = container.querySelector('#profile-eq-panel');
      panel?.classList.toggle('open', isEqExpanded);
    });

    container.querySelectorAll('#profile-eq-presets .eq-preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        activePreset = btn.dataset.preset;
        currentGains = [...(presets[activePreset] || [0, 0, 0, 0, 0])];
        audioEngine?.setEqualizerPreset(activePreset);
        container.querySelectorAll('#profile-eq-presets .eq-preset-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.preset === activePreset);
        });
        container.querySelectorAll('.prof-eq-slider').forEach((sl, idx) => {
          sl.value = currentGains[idx];
          const lbl = container.querySelector(`#prof-eq-val-${idx}`);
          if (lbl) lbl.textContent = `${currentGains[idx] > 0 ? `+${currentGains[idx]}` : currentGains[idx]}dB`;
        });
        emitToast(`EQ preset: ${activePreset.toUpperCase()}`);
      });
    });

    container.querySelectorAll('.prof-eq-slider').forEach(slider => {
      slider.addEventListener('input', () => {
        const idx = parseInt(slider.dataset.band, 10);
        const val = parseInt(slider.value, 10);
        currentGains[idx] = val;
        const lbl = container.querySelector(`#prof-eq-val-${idx}`);
        if (lbl) lbl.textContent = `${val > 0 ? `+${val}` : val}dB`;
        audioEngine?.setEqualizerBandGain(idx, val);
      });
    });

    const openManageArtists = () => {
      if (onOpenManageArtists) onOpenManageArtists();
    };

    const openLiked = () => {
      const likedTracks = Storage.getLikedSongs();
      if (onOpenPlaylist) {
        onOpenPlaylist({
          id: 'playlist-liked-songs',
          title: 'Liked Songs',
          isLikedFolder: true,
          description: `${likedTracks.length} tracks saved for offline listening`,
          cover: '',
          tracks: likedTracks
        });
      }
    };

    container.querySelector('#btn-prof-manage-artists')?.addEventListener('click', openManageArtists);
    container.querySelector('#btn-prof-liked-songs')?.addEventListener('click', openLiked);
    container.querySelector('#btn-prof-recent-history')?.addEventListener('click', () => {
      if (onOpenRecent) onOpenRecent();
    });

    const handleCheckAndSync = async () => {
      if (syncPhase === 'checking' || syncPhase === 'syncing') return;
      const curProfile = Storage.getUserProfile() || {};
      const loggedIn = !!(curProfile.isLoggedIn || authService.currentUser);
      const isCloud = loggedIn && !curProfile.isGuest;

      if (!isCloud) {
        emitToast('Sign in to a MUSE account to sync with cloud', false);
        if (!loggedIn && onOpenAuth) onOpenAuth();
        return;
      }
      if (!networkService.isOnline && !navigator.onLine) {
        emitToast('Connect to Wi-Fi to check & sync with cloud', false);
        return;
      }

      clearTimeout(syncResetTimer);
      syncPhase = 'checking';
      render();

      const result = await Storage.checkAndSyncWithCloud({
        onPhase: (nextPhase) => {
          syncPhase = nextPhase;
          if (container.querySelector('#view-profile')) render();
        }
      });

      if (result.status === 'in-sync') {
        syncPhase = 'done';
        syncDoneLabel = 'In Sync';
        emitToast('Local and cloud library are already in sync');
      } else if (result.status === 'synced') {
        syncPhase = 'done';
        syncDoneLabel = 'Synced';
        emitToast(result.direction === 'download'
          ? 'Updated local library from cloud'
          : 'Synced local changes to cloud');
      } else if (result.status === 'offline') {
        syncPhase = 'idle';
        emitToast('Connect to Wi-Fi to sync with cloud', false);
      } else if (result.status === 'unauthenticated') {
        syncPhase = 'idle';
        emitToast('Sign in to sync with cloud', false);
      } else {
        syncPhase = 'idle';
        emitToast('Could not complete cloud sync. Try again.', false);
      }

      render();
      if (syncPhase === 'done') {
        syncResetTimer = setTimeout(() => {
          syncPhase = 'idle';
          if (!isProfileLoading && container.querySelector('#view-profile')) render();
        }, 2500);
      }
    };

    container.querySelector('#btn-prof-hero-sync')?.addEventListener('click', handleCheckAndSync);
    container.querySelector('#btn-prof-sync-now')?.addEventListener('click', handleCheckAndSync);

    container.querySelector('#btn-prof-check-update')?.addEventListener('click', () => {
      if (updateInfo.status === 'checking' || updateInfo.status === 'downloading' || updateInfo.status === 'verifying') {
        return;
      }
      if (!networkService.isOnline && !navigator.onLine && updateInfo.status !== 'ready' && updateInfo.status !== 'permission-required') {
        emitToast('Connect to Wi-Fi to check for updates', false);
        return;
      }

      const savePlaybackBeforeUpdate = () => {
        try { audioEngine?.savePlaybackSessionState?.(); } catch (e) {}
      };

      if (updateInfo.status === 'ready' || updateInfo.status === 'permission-required') {
        emitToast('Opening Android installer...');
        updateService.startDownloadAndInstall({ onBeforeInstall: savePlaybackBeforeUpdate });
        return;
      }
      if (updateInfo.status === 'error') {
        emitToast('Retrying update download...');
        updateService.startDownloadAndInstall({ onBeforeInstall: savePlaybackBeforeUpdate });
        return;
      }
      if (updateInfo.hasUpdate) {
        updateService.startDownloadAndInstall({ onBeforeInstall: savePlaybackBeforeUpdate });
        return;
      }

      updateService.checkForUpdates(true).then((hasNew) => {
        const st = updateService.getState();
        if (hasNew) {
          emitToast(`New update available (v${st.version})`);
        } else {
          emitToast(`MUSE is up to date (v${st.currentVersion})`);
        }
      }).catch(() => {
        emitToast(`MUSE is up to date (v${updateInfo.currentVersion || '1.0.5'})`);
      });
    });

    // 2-Step Sign Out Confirmation (Matches Desktop: preview -> backup & spinner -> success tick -> return to sign in)
    container.querySelector('#btn-prof-logout')?.addEventListener('click', () => {
      const profile = Storage.getUserProfile();
      showSignOutModal({
        profile,
        onConfirmSignOut: async () => {
          await authService.logOut();
        },
        onComplete: () => {
          if (onLogout) onLogout();
        }
      });
    });

    container.querySelector('#btn-prof-signin')?.addEventListener('click', () => {
      if (onOpenAuth) onOpenAuth();
    });
  }

  const onDataChanged = () => {
    if (!isProfileLoading && container.querySelector('#view-profile')) {
      render();
    }
  };
  const unsubscribeUpdate = updateService.subscribe((next) => {
    const prevStatus = updateInfo.status;
    updateInfo = next;
    if (isProfileLoading || !container.querySelector('#view-profile')) return;

    // Fast in-place progress update during active download so avatar/scroll/layout never jitter
    if (next.status === 'downloading' && prevStatus === 'downloading') {
      const row = container.querySelector('#btn-prof-check-update');
      const titleEl = row?.querySelector('.page-row-title');
      const fillEl = row?.querySelector('.update-row-progress-fill');
      if (titleEl && fillEl) {
        titleEl.textContent = `Downloading update ${next.progress}%`;
        fillEl.style.width = `${next.progress}%`;
        return;
      }
    }
    render();
  });
  window.addEventListener('melo-liked-changed', onDataChanged);
  window.addEventListener('melo-artists-changed', onDataChanged);
  window.addEventListener('melo-playlists-changed', onDataChanged);
  window.addEventListener('melo-recent-changed', onDataChanged);
  container._cleanupProfile = () => {
    clearTimeout(loadingTimer);
    clearTimeout(syncResetTimer);
    unsubscribeUpdate?.();
    window.removeEventListener('melo-liked-changed', onDataChanged);
    window.removeEventListener('melo-artists-changed', onDataChanged);
    window.removeEventListener('melo-playlists-changed', onDataChanged);
    window.removeEventListener('melo-recent-changed', onDataChanged);
  };

  render();
  loadingTimer = setTimeout(() => {
    isProfileLoading = false;
    if (container.querySelector('#view-profile')) {
      render();
    }
  }, 1800);

  return {
    openEqualizerSection() {
      isEqExpanded = true;
      isProfileLoading = false;
      clearTimeout(loadingTimer);
      render();
      container.querySelector('#profile-eq-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };
}
