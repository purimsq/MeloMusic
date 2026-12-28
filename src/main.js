// MUSE Master Application Controller
import './style.css';
import { Icons } from './ui/icons.js';
import { audioEngine } from './services/audioEngine.js';
import { DEFAULT_FALLBACK_COVER } from './data/samples.js';
import { ARTISTS } from './data/artists.js';
import { generateCuratedMixes } from './data/mixGenerator.js';
import { getTrackArtworkUrl } from './services/artworkService.js';

// Views
import { renderOnboardingView } from './ui/onboardingView.js';
import { renderArtistSelectView } from './ui/artistSelectView.js';
import { renderSetupLoadingView } from './ui/setupLoadingView.js';
import { renderHomeView } from './ui/homeView.js';
import { renderSearchView } from './ui/searchView.js';
import { renderLibraryView } from './ui/libraryView.js';
import { renderPlayerView } from './ui/playerView.js';
import { renderPlaylistView } from './ui/playlistView.js';
import { renderProfileView } from './ui/profileView.js';
import { renderArtistView } from './ui/artistView.js';
import { renderAlbumView } from './ui/albumView.js';
import { renderRecentView } from './ui/recentView.js';
import { renderNotificationsView } from './ui/notificationsView.js';
import { pushService } from './services/pushService.js';
import { shareService } from './services/shareService.js';
import { renderMixStudioView } from './ui/mixStudioView.js';
import { renderManageArtistsView } from './ui/manageArtistsView.js';

// Modals & Sheets
import { renderLyricsModal } from './ui/lyricsModal.js';
import { renderAuthModal } from './ui/authModal.js';
import { renderEqualizerModal } from './ui/equalizerModal.js';
import { renderQueueModal } from './ui/queueModal.js';
import { authService } from './services/authService.js';
import { Storage } from './services/storage.js';
import { networkService } from './services/networkService.js';
import { updateService } from './services/updateService.js';

class App {
  constructor() {
    this.root = document.querySelector('#app');
    this.currentView = 'onboarding';
    this.currentMainTab = 'home';
    this.isPlayerOpen = false;
    this.isPlaylistViewOpen = false;
    this.isProfileViewOpen = false;
    this.isArtistViewOpen = false;
    this.isAlbumViewOpen = false;
    this.isRecentViewOpen = false;
    this.isNotificationsViewOpen = false;
    this.notificationsApi = null;
    this.isMixStudioViewOpen = false;
    this.mixStudioApi = null;
    this.isManageArtistsViewOpen = false;
    this.manageArtistsApi = null;
    this.overlayStack = [];

    this.initLayout();
    this.initComponents();
    this.initGlobalEvents();

    // Spotify-style state persistence: restore last playing track only when saved by user playback
    audioEngine.restorePlaybackSession();
    this.syncMiniPlayerVisibility(false);

    this.initHistory();
  }

  initLayout() {
    this.root.innerHTML = `
      <div class="device-frame">
        <!-- Viewport for full views -->
        <div class="views-viewport" id="views-viewport">
          <div id="onboarding-container"></div>
          <div id="artist-select-container"></div>
          <div id="setup-loading-container"></div>
          <div id="home-container"></div>
          <div id="search-container"></div>
          <div id="library-container"></div>
          <div id="playlist-container" style="display: none;"></div>
          <div id="artist-container" style="display: none;"></div>
          <div id="album-container" style="display: none;"></div>
          <div id="profile-container" style="display: none;"></div>
          <div id="recent-container" style="display: none;"></div>
          <div id="notifications-container" style="display: none;"></div>
          <div id="mix-studio-container" style="display: none;"></div>
          <div id="manage-artists-container" style="display: none;"></div>
          <div id="player-container"></div>
        </div>

        <!-- Global Toast Notification Banner -->
        <div id="global-toast-banner" class="global-toast-banner" style="display: none;"></div>

        <!-- Mini-Player Bar (Spotify-style full-width dock directly above bottom nav) -->
        <div class="mini-player-bar hidden" id="mini-player-bar">
          <div class="mini-left">
            <img class="mini-thumb" id="mini-thumb" src="${DEFAULT_FALLBACK_COVER}" alt="Track artwork" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
            <div class="mini-info">
              <span class="mini-title" id="mini-title"></span>
              <span class="mini-artist" id="mini-artist"></span>
            </div>
          </div>
          <div class="mini-actions">
            <button class="btn-mini-action btn-mini-like" id="btn-mini-like" title="Save to Liked Songs">
              ${Icons.heart(18, false)}
            </button>
            <button class="btn-mini-action" id="btn-mini-play-pause" title="Play/Pause">
              ${Icons.play(20)}
            </button>
            <button class="btn-mini-action" id="btn-mini-next" title="Next Track">
              ${Icons.skipForward(18)}
            </button>
          </div>
          <div class="mini-progress-track">
            <div class="mini-progress-fill" id="mini-progress-fill" style="width: 0%;"></div>
          </div>
        </div>

        <!-- Floating Bottom Navigation Bar -->
        <nav class="floating-bottom-nav" id="floating-bottom-nav" style="display: none;">
          <button class="nav-tab-item active" data-tab="home" title="Home">
            <span class="nav-tab-icon-wrap">${Icons.navHome(21)}</span>
            <span>Home</span>
          </button>
          <button class="nav-tab-item" data-tab="search" title="Search">
            <span class="nav-tab-icon-wrap">${Icons.navSearch(21)}</span>
            <span>Search</span>
          </button>
          <button class="nav-tab-item" data-tab="library" title="Library">
            <span class="nav-tab-icon-wrap">${Icons.navLibrary(21)}</span>
            <span>Library</span>
          </button>
        </nav>

        <!-- Modals & Sheets Layer -->
        <div id="lyrics-modal-container"></div>
        <div id="auth-modal-container"></div>
        <div id="equalizer-modal-container"></div>
        <div id="queue-modal-container"></div>
      </div>

      <!-- Desktop PC Visitor Download Companion Card (Visible on Desktop / PC screens) -->
      <aside id="desktop-download-companion" class="desktop-download-companion">
        <div class="desktop-card-inner">
          <div class="desktop-card-badge">
            <img src="/icons/logo-badge.png" alt="MUSE" class="desktop-badge-img" onerror="this.style.display='none'" />
            <div class="desktop-brand-title">
              muse<span class="desktop-brand-dot">.</span><span class="desktop-brand-tag">PC</span>
            </div>
          </div>
          <h3 class="desktop-card-heading">Elevate your listening on Windows</h3>
          <p class="desktop-card-sub">
            Experience 10-band master acoustics, real-time synchronized lyrics, ad-free visuals, and native PC performance.
          </p>
          <div class="desktop-card-actions">
            <a 
              href="https://github.com/purimsq/MeloMusic/releases/latest" 
              class="btn-desktop-download-exe"
              id="link-download-desktop-exe"
              target="_blank"
              rel="noopener noreferrer"
              title="Download MUSE for Windows (.exe installer)"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7 10 12 15 17 10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              <span>Download for Windows (.exe)</span>
            </a>
            <button type="button" class="btn-desktop-dismiss" id="btn-dismiss-desktop-companion">
              Continue in Web Player
            </button>
          </div>
        </div>
      </aside>
    `;

    // Dismiss companion card handler
    const dismissBtn = document.querySelector('#btn-dismiss-desktop-companion');
    const companionCard = document.querySelector('#desktop-download-companion');
    if (dismissBtn && companionCard) {
      dismissBtn.addEventListener('click', () => {
        companionCard.style.opacity = '0';
        companionCard.style.transform = 'translateY(10px)';
        companionCard.style.transition = 'all 0.25s ease';
        setTimeout(() => {
          companionCard.style.display = 'none';
        }, 250);
      });
    }

    // References
    this.onboardingContainer = document.querySelector('#onboarding-container');
    this.artistSelectContainer = document.querySelector('#artist-select-container');
    this.setupLoadingContainer = document.querySelector('#setup-loading-container');
    this.homeContainer = document.querySelector('#home-container');
    this.searchContainer = document.querySelector('#search-container');
    this.libraryContainer = document.querySelector('#library-container');
    this.playlistContainer = document.querySelector('#playlist-container');
    this.artistContainer = document.querySelector('#artist-container');
    this.albumContainer = document.querySelector('#album-container');
    this.profileContainer = document.querySelector('#profile-container');
    this.recentContainer = document.querySelector('#recent-container');
    this.notificationsContainer = document.querySelector('#notifications-container');
    this.mixStudioContainer = document.querySelector('#mix-studio-container');
    this.manageArtistsContainer = document.querySelector('#manage-artists-container');
    this.playerContainer = document.querySelector('#player-container');
    this.lyricsContainer = document.querySelector('#lyrics-modal-container');
    this.authContainer = document.querySelector('#auth-modal-container');
    this.equalizerContainer = document.querySelector('#equalizer-modal-container');
    this.queueContainer = document.querySelector('#queue-modal-container');
    this.bottomNav = document.querySelector('#floating-bottom-nav');
    this.miniPlayer = document.querySelector('#mini-player-bar');
  }

  initComponents() {
    // 1. Auth Modal
    this.authModal = renderAuthModal(this.authContainer, {
      onAuthSuccess: (profile) => {
        const favs = Storage.getFavoriteArtists();
        const playlists = Storage.getPlaylists();
        const hasPlaylistTracks = Array.isArray(playlists) && playlists.some(pl => Array.isArray(pl?.tracks) && pl.tracks.length > 0);
        const hasSavedMusic = Storage.getLikedSongs().length > 0 || hasPlaylistTracks || Storage.getRecentHistory().length > 0;
        const alreadyOnboarded = Storage.hasCompletedOnboarding() ||
          (Array.isArray(favs) && favs.length >= 3) ||
          (Array.isArray(profile?.favoriteArtists) && profile.favoriteArtists.length >= 3) ||
          hasSavedMusic;

        if (alreadyOnboarded) {
          Storage.setCompletedOnboarding(true);
        }

        const targetView = alreadyOnboarded ? 'home' : 'artist-select';

        if (history.state && history.state.modal === 'auth') {
          history.replaceState({ view: targetView }, '');
        }

        if (alreadyOnboarded) {
          this.initHomeView();
          this.libraryViewApi?.refresh?.();
          this.navigateTo('home', false);
        } else {
          this.navigateTo('artist-select', false);
        }
      },
      onClose: () => {
        if (history.state && history.state.modal === 'auth') {
          history.back();
        }
      }
    });

    // 2. YouTube Music-style Lyrics Modal
    this.lyricsModal = renderLyricsModal(this.lyricsContainer, {
      audioEngine,
      onClose: () => {
        // If player is open, keep bottom nav hidden; if closed, show nav
        if (!this.isPlayerOpen && ['home', 'search', 'library'].includes(this.currentMainTab)) {
          this.bottomNav.style.display = 'flex';
        }
      }
    });

    // 3. Equalizer Modal with Live Web Audio Engine
    this.equalizerModal = renderEqualizerModal(this.equalizerContainer, { audioEngine });

    // 4. Queue / Up Next Sheet Modal
    this.queueModal = renderQueueModal(this.queueContainer, {
      audioEngine,
      onSelectTrack: () => {
        if (!this.isPlayerOpen) this.syncMiniPlayerVisibility(true);
      }
    });

    // 5. Onboarding View
    renderOnboardingView(this.onboardingContainer, {
      onSignUp: () => {
        history.pushState({ modal: 'auth' }, '');
        this.authModal.open('signup');
      },
      onLogIn: () => {
        history.pushState({ modal: 'auth' }, '');
        this.authModal.open('login');
      }
    });

    // 6. Artist Selection View
    renderArtistSelectView(this.artistSelectContainer, {
      onBack: () => history.back(),
      onComplete: () => this.startSetupLoading()
    });

    // 7. Search View (Home View initializes only when entering Home)
    this.searchViewApi = renderSearchView(this.searchContainer, {
      audioEngine,
      onSelectTrack: () => {
        this.syncMiniPlayerVisibility(true);
      },
      onOpenArtist: (artist) => {
        this.openArtist(artist);
      },
      onOpenPlaylist: (playlist) => {
        this.openPlaylist(playlist);
      }
    });

    // 9. Library View (Liked Music & Custom Playlists)
    this.libraryViewApi = renderLibraryView(this.libraryContainer, {
      audioEngine,
      onSelectTrack: (track) => {
        audioEngine.loadTrack(track, true);
        this.syncMiniPlayerVisibility(true);
      },
      onOpenPlaylist: (playlist) => {
        this.openPlaylist(playlist);
      },
      onOpenPlayer: () => this.syncMiniPlayerVisibility(true)
    });

    // 10. Full Player View
    renderPlayerView(this.playerContainer, {
      audioEngine,
      onBack: () => history.back(),
      onOpenLyrics: () => {
        history.pushState({ modal: 'lyrics' }, '');
        this.bottomNav.style.display = 'none';
        this.lyricsModal.open();
      },
      onOpenQueue: () => {
        this.openQueueModal();
      },
      onOpenEqualizer: () => {
        this.closePlayer(false);
        this.openProfile({ openEq: true });
      }
    });

    // Track rendered home state so Firebase auth hydration doesn't pointlessly tear down Home mid-splash
    let lastRenderedUid = Storage.getUserProfile()?.uid || '';
    let lastRenderedFavKey = (Storage.getFavoriteArtists() || []).join(',');

    // Listen to Firebase Auth & live cloud artist updates
    authService.subscribe((user, profile) => {
      const nextUid = user?.uid || profile?.uid || '';
      const nextFavKey = (Storage.getFavoriteArtists() || []).join(',');

      if (this.currentView === 'onboarding' && !this.authModal?.isOpen?.() && (user || profile?.isLoggedIn)) {
        lastRenderedUid = nextUid;
        lastRenderedFavKey = nextFavKey;
        if (Storage.hasCompletedOnboarding()) {
          this.initHomeView();
          this.transitionToHome();
        } else {
          this.navigateTo('artist-select', false);
        }
        return;
      }
      if (
        this.homeContainer &&
        (this.currentView === 'home' || this.currentMainTab === 'home') &&
        (nextUid !== lastRenderedUid || nextFavKey !== lastRenderedFavKey)
      ) {
        lastRenderedUid = nextUid;
        lastRenderedFavKey = nextFavKey;
        this.initHomeView();
      }
    });
    window.addEventListener('melo-artists-changed', () => {
      if (!this.isManageArtistsViewOpen && this.homeContainer && Storage.hasCompletedOnboarding() && (this.currentView === 'home' || this.currentMainTab === 'home')) {
        this.initHomeView();
      }
    });

    // Monitor Network Connectivity changes globally
    let hasNotifiedInitial = false;
    networkService.subscribe(({ isOnline }) => {
      if (!hasNotifiedInitial) {
        hasNotifiedInitial = true;
        if (!isOnline) {
          this.showToast('Offline Mode');
        }
        return;
      }
      if (!isOnline) {
        this.showToast('You are offline');
      } else {
        this.showToast('Back online');
        if (authService.currentUser && !Storage.isCloudHydratedFor(authService.currentUser.uid)) {
          authService.syncUserProfile(authService.currentUser).then(() => {
            this.libraryViewApi?.refresh?.();
          }).catch(() => {});
        }
      }
    });

    // Strict Account Authentication Guard:
    // Preserve partial onboarding (e.g. logged in, picking artists) without wiping session
    const profile = Storage.getUserProfile();
    const hasAccount = profile && profile.isLoggedIn;

    if (hasAccount && Storage.hasCompletedOnboarding()) {
      this.initHomeView();
      this.transitionToHome();
      const pendingTap = pushService.consumePendingLaunchTap();
      if (pendingTap) {
        setTimeout(() => {
          if (pendingTap.notifId) shareService.markAsRead(pendingTap.notifId).catch(() => {});
          this.openNotifications();
        }, 120);
      }
    } else if (hasAccount) {
      this.navigateTo('artist-select', false);
    } else {
      this.navigateTo('onboarding', false);
    }
  }

  initHomeView() {
    renderHomeView(this.homeContainer, {
      audioEngine,
      onSelectTrack: (track) => {
        audioEngine.loadTrack(track, true);
        this.syncMiniPlayerVisibility(true);
      },
      onOpenPlaylist: (playlist) => {
        this.openPlaylist(playlist);
      },
      onOpenRecent: () => {
        this.openRecent();
      },
      onOpenNotifications: () => {
        this.openNotifications();
      },
      onOpenMixStudio: () => {
        this.openMixStudio();
      },
      onOpenProfile: () => {
        this.openProfile();
      },
      onOpenSearch: () => {
        this.switchMainTab('search');
      },
      onOpenArtist: (artist) => {
        this.openArtist(artist);
      },
      onOpenManageArtists: () => {
        this.openManageArtists();
      },
      onOpenPlayer: () => this.syncMiniPlayerVisibility(true)
    });
  }

  syncMiniPlayerVisibility(animate = false) {
    if (!this.miniPlayer) return;
    const hiddenByRoute = ['onboarding', 'artist-select', 'setup-loading'].includes(this.currentView);
    const canShow = Boolean(audioEngine.currentTrack) &&
      !this.isPlayerOpen &&
      !this.isManageArtistsViewOpen &&
      !hiddenByRoute;

    if (canShow) {
      const wasHidden = this.miniPlayer.classList.contains('hidden');
      this.miniPlayer.classList.remove('hidden');
      if (animate && wasHidden) {
        this.miniPlayer.classList.remove('mini-enter-smooth');
        void this.miniPlayer.offsetWidth;
        this.miniPlayer.classList.add('mini-enter-smooth');
      }
    } else {
      this.miniPlayer.classList.remove('mini-enter-smooth');
      this.miniPlayer.classList.add('hidden');
    }
  }

  _pushOverlay(name) {
    if (!Array.isArray(this.overlayStack)) this.overlayStack = [];
    this.overlayStack = this.overlayStack.filter(n => n !== name);
    this.overlayStack.push(name);
  }

  _ensureViewportContainer(id) {
    let el = document.getElementById(id);
    if (!el) {
      const viewport = document.querySelector('#views-viewport');
      if (viewport) {
        el = document.createElement('div');
        el.id = id;
        el.style.display = 'none';
        viewport.appendChild(el);
      }
    }
    return el;
  }

  _hideAllOverlayContainers() {
    if (this.manageArtistsContainer) this.manageArtistsContainer.style.display = 'none';
    if (this.artistContainer) this.artistContainer.style.display = 'none';
    if (this.albumContainer) this.albumContainer.style.display = 'none';
    if (this.profileContainer) this.profileContainer.style.display = 'none';
    if (this.playlistContainer) this.playlistContainer.style.display = 'none';
    if (this.recentContainer) this.recentContainer.style.display = 'none';
    if (this.notificationsContainer) this.notificationsContainer.style.display = 'none';
    if (this.mixStudioContainer) this.mixStudioContainer.style.display = 'none';
    if (this.homeContainer) this.homeContainer.style.display = 'none';
    if (this.searchContainer) this.searchContainer.style.display = 'none';
    if (this.libraryContainer) this.libraryContainer.style.display = 'none';
  }

  _restoreUnderneathOverlayOrTab() {
    const stack = Array.isArray(this.overlayStack) ? this.overlayStack : [];
    const prev = stack[stack.length - 1];
    this._hideAllOverlayContainers();
    if (prev === 'manage-artists' && this.manageArtistsContainer?.innerHTML) {
      this.isManageArtistsViewOpen = true;
      this.manageArtistsContainer.style.display = 'block';
      this.bottomNav.style.display = 'none';
      this.miniPlayer.classList.add('hidden');
      return;
    }
    if (!this.isPlayerOpen && ['home', 'search', 'library'].includes(this.currentMainTab)) {
      this.bottomNav.style.display = 'flex';
      this.syncMiniPlayerVisibility(false);
    }
    if (prev === 'artist' && this.artistContainer?.innerHTML) {
      this.isArtistViewOpen = true;
      this.artistContainer.style.display = 'block';
    } else if (prev === 'album' && this.albumContainer?.innerHTML) {
      this.isAlbumViewOpen = true;
      this.albumContainer.style.display = 'block';
    } else if (prev === 'profile' && this.profileContainer?.innerHTML) {
      this.isProfileViewOpen = true;
      this.profileContainer.style.display = 'block';
    } else if (prev === 'playlist' && this.playlistContainer?.innerHTML) {
      this.isPlaylistViewOpen = true;
      this.playlistContainer.style.display = 'block';
    } else if (prev === 'recent' && this.recentContainer?.innerHTML) {
      this.isRecentViewOpen = true;
      this.recentContainer.style.display = 'block';
    } else if (prev === 'notifications' && this.notificationsContainer?.innerHTML) {
      this.isNotificationsViewOpen = true;
      this.notificationsContainer.style.display = 'block';
    } else if (prev === 'mix-studio' && this.mixStudioContainer?.innerHTML) {
      this.isMixStudioViewOpen = true;
      this.mixStudioContainer.style.display = 'block';
    } else {
      this.overlayStack = [];
      this.switchMainTab(this.currentMainTab, false);
    }
  }

  openProfile({ openEq = false, pushHistory = true } = {}) {
    if (pushHistory) {
      history.pushState({ view: 'profile' }, '');
    }

    this.isProfileViewOpen = true;
    this._pushOverlay('profile');
    this.resetAllScroll();
    this._hideAllOverlayContainers();

    if (this.profileContainer) {
      this.profileContainer.style.display = 'block';
      this.profileContainer.scrollTop = 0;
    }

    const profileApi = renderProfileView(this.profileContainer, {
      audioEngine,
      onBack: () => {
        if (history.state?.view === 'profile') {
          history.back();
        } else {
          this.closeProfileView();
        }
      },
      onOpenPlaylist: (playlist) => {
        this.openPlaylist(playlist);
      },
      onOpenRecent: () => {
        this.openRecent();
      },
      onOpenLibrary: () => {
        this.closeProfileView(false);
        this.switchMainTab('library');
      },
      onOpenAuth: () => {
        history.pushState({ modal: 'auth' }, '');
        this.authModal.open('login');
      },
      onOpenManageArtists: () => {
        this.openManageArtists();
      },
      onArtistsUpdated: () => {
        this.initHomeView();
      },
      onLogout: () => {
        this.overlayStack = [];
        this.closeProfileView(false);
        audioEngine.clearPlaybackState();
        this.closePlayer();
        this.navigateTo('onboarding', false);
        this.syncMiniPlayerVisibility(false);
        this.showToast('Signed out');
      }
    });

    if (openEq && profileApi?.openEqualizerSection) {
      profileApi.openEqualizerSection();
    }

    if (!this.isPlayerOpen) {
      this.syncMiniPlayerVisibility(false);
      this.bottomNav.style.display = 'flex';
    }
  }

  closeProfileView(restoreTab = true) {
    this.isProfileViewOpen = false;
    this.overlayStack = (this.overlayStack || []).filter(n => n !== 'profile');
    if (this.profileContainer) {
      this.profileContainer.style.display = 'none';
      this.profileContainer.innerHTML = '';
    }
    if (restoreTab) {
      this._restoreUnderneathOverlayOrTab();
    }
  }

  openManageArtists(pushHistory = true) {
    if (pushHistory) {
      history.pushState({ view: 'manage-artists' }, '');
    }

    this.isManageArtistsViewOpen = true;
    this._pushOverlay('manage-artists');
    this.resetAllScroll();
    this._hideAllOverlayContainers();

    this.bottomNav.style.display = 'none';
    this.miniPlayer.classList.add('hidden');

    if (this.manageArtistsContainer) {
      this.manageArtistsContainer.style.display = 'block';
      this.manageArtistsContainer.scrollTop = 0;
    }

    this.manageArtistsApi = renderManageArtistsView(this.manageArtistsContainer, {
      audioEngine,
      onCancel: () => {
        if (history.state?.view === 'manage-artists') {
          history.back();
        } else {
          this.closeManageArtistsView();
        }
      },
      onComplete: () => {
        // Close Manage Artists & Profile overlays, retrain Home & return straight to top of Home (PC parity)
        this.isManageArtistsViewOpen = false;
        this.manageArtistsApi = null;
        if (this.manageArtistsContainer) {
          this.manageArtistsContainer.style.display = 'none';
          this.manageArtistsContainer.innerHTML = '';
        }
        this.isProfileViewOpen = false;
        if (this.profileContainer) {
          this.profileContainer.style.display = 'none';
          this.profileContainer.innerHTML = '';
        }
        this.overlayStack = [];

        this.initHomeView();
        this.bottomNav.style.display = 'flex';
        this.syncMiniPlayerVisibility(false);
        this.switchMainTab('home', false);
        history.replaceState({ root: true, view: 'home', tab: 'home' }, '');

        setTimeout(() => {
          const homeBody = document.querySelector('#view-home .home-feed-body');
          if (homeBody) homeBody.scrollTo({ top: 0, behavior: 'smooth' });
          const qpShelf = document.querySelector('#home-container .yt-quick-picks-shelf');
          if (qpShelf) qpShelf.scrollTo({ left: 0, behavior: 'smooth' });
          const artistsShelf = document.querySelector('#home-container .artists-circular-shelf');
          if (artistsShelf) artistsShelf.scrollTo({ left: 0, behavior: 'smooth' });
        }, 60);
      }
    });
  }

  closeManageArtistsView(restoreTab = true) {
    if (this.manageArtistsApi?.isLocked?.()) return;
    this.isManageArtistsViewOpen = false;
    this.manageArtistsApi = null;
    this.overlayStack = (this.overlayStack || []).filter(n => n !== 'manage-artists');
    if (typeof this.manageArtistsContainer?._cleanupManageArtists === 'function') {
      this.manageArtistsContainer._cleanupManageArtists();
    }
    if (this.manageArtistsContainer) {
      this.manageArtistsContainer.style.display = 'none';
      this.manageArtistsContainer.innerHTML = '';
    }
    if (restoreTab) {
      this._restoreUnderneathOverlayOrTab();
    }
  }

  openArtist(artist, pushHistory = true) {
    if (!artist) return;
    if (pushHistory) {
      history.pushState({ view: 'artist', artistName: artist.name }, '');
    }

    this.isArtistViewOpen = true;
    this._pushOverlay('artist');
    this.resetAllScroll();
    this._hideAllOverlayContainers();

    if (this.artistContainer) {
      this.artistContainer.style.display = 'block';
      this.artistContainer.scrollTop = 0;
    }

    renderArtistView(this.artistContainer, {
      artist,
      audioEngine,
      onBack: () => {
        if (history.state?.view === 'artist') {
          history.back();
        } else {
          this.closeArtistView();
        }
      },
      onOpenPlayer: () => this.syncMiniPlayerVisibility(true),
      onOpenAlbum: (album, resolvedArtist) => this.openAlbum(album, resolvedArtist),
      onOpenArtist: (relArtist) => this.openArtist(relArtist)
    });

    if (!this.isPlayerOpen) {
      this.syncMiniPlayerVisibility(false);
      this.bottomNav.style.display = 'flex';
    }
  }

  closeArtistView(restoreTab = true) {
    this.isArtistViewOpen = false;
    this.overlayStack = (this.overlayStack || []).filter(n => n !== 'artist');
    if (this.artistContainer) {
      this.artistContainer.style.display = 'none';
      this.artistContainer.innerHTML = '';
    }
    if (restoreTab) {
      this._restoreUnderneathOverlayOrTab();
    }
  }

  openAlbum(album, artistName = '', pushHistory = true) {
    if (!album) return;
    if (pushHistory) {
      history.pushState({ view: 'album', albumTitle: album.title }, '');
    }

    const openedFromArtist = Boolean(this.isArtistViewOpen);
    this.isAlbumViewOpen = true;
    this._pushOverlay('album');
    this.resetAllScroll();
    this._hideAllOverlayContainers();

    if (this.albumContainer) {
      this.albumContainer.style.display = 'block';
      this.albumContainer.scrollTop = 0;
    }

    renderAlbumView(this.albumContainer, {
      album,
      artistName,
      audioEngine,
      onBack: () => {
        if (history.state?.view === 'album') {
          history.back();
        } else {
          this.closeAlbumView(openedFromArtist);
        }
      },
      onOpenPlayer: () => this.syncMiniPlayerVisibility(true),
      onOpenArtist: (targetArtist) => {
        this.openArtist(targetArtist);
      }
    });

    if (!this.isPlayerOpen) {
      this.syncMiniPlayerVisibility(false);
      this.bottomNav.style.display = 'flex';
    }
  }

  closeAlbumView(restoreArtist = null) {
    this.isAlbumViewOpen = false;
    this.overlayStack = (this.overlayStack || []).filter(n => n !== 'album');
    if (this.albumContainer) {
      this.albumContainer.style.display = 'none';
      this.albumContainer.innerHTML = '';
    }
    if (restoreArtist === false) {
      return;
    }
    this._restoreUnderneathOverlayOrTab();
  }

  openRecent(pushHistory = true) {
    if (pushHistory) {
      history.pushState({ view: 'recent' }, '');
    }

    this.isRecentViewOpen = true;
    this._pushOverlay('recent');
    this.resetAllScroll();
    this._hideAllOverlayContainers();

    if (this.recentContainer) {
      this.recentContainer.style.display = 'block';
      this.recentContainer.scrollTop = 0;
    }

    renderRecentView(this.recentContainer, {
      audioEngine,
      onBack: () => {
        if (history.state?.view === 'recent') {
          history.back();
        } else {
          this.closeRecentView();
        }
      },
      onOpenPlayer: () => this.syncMiniPlayerVisibility(true)
    });

    if (!this.isPlayerOpen) {
      this.syncMiniPlayerVisibility(false);
      this.bottomNav.style.display = 'flex';
    }
  }

  closeRecentView(restoreTab = true) {
    this.isRecentViewOpen = false;
    this.overlayStack = (this.overlayStack || []).filter(n => n !== 'recent');
    if (this.recentContainer) {
      this.recentContainer.style.display = 'none';
      this.recentContainer.innerHTML = '';
    }
    if (restoreTab) {
      this._restoreUnderneathOverlayOrTab();
    }
  }

  openNotifications(pushHistory = true) {
    if (pushHistory) {
      history.pushState({ view: 'notifications' }, '');
    }

    this.isNotificationsViewOpen = true;
    this._pushOverlay('notifications');
    this.resetAllScroll();
    this._hideAllOverlayContainers();

    this.notificationsContainer = this._ensureViewportContainer('notifications-container');
    if (this.notificationsContainer) {
      this.notificationsContainer.style.display = 'block';
      this.notificationsContainer.scrollTop = 0;
    }

    this.notificationsApi = renderNotificationsView(this.notificationsContainer, {
      audioEngine,
      onBack: () => {
        if (history.state?.view === 'notifications') {
          history.back();
        } else {
          this.closeNotificationsView();
        }
      },
      onOpenAuth: () => {
        history.pushState({ modal: 'auth' }, '');
        this.authModal.open('login');
      },
      onPlaylistImported: (playlist) => {
        this.openPlaylist(playlist);
      },
      onOpenPlaylist: (playlist) => {
        this.openPlaylist(playlist);
      },
      onOpenPlayer: () => this.syncMiniPlayerVisibility(true)
    });

    if (!this.isPlayerOpen) {
      this.syncMiniPlayerVisibility(false);
      this.bottomNav.style.display = 'flex';
    }
  }

  closeNotificationsView(restoreTab = true) {
    this.isNotificationsViewOpen = false;
    this.overlayStack = (this.overlayStack || []).filter(n => n !== 'notifications');
    if (this.notificationsApi?.cleanup) {
      try { this.notificationsApi.cleanup(); } catch {}
    }
    this.notificationsApi = null;
    if (this.notificationsContainer) {
      this.notificationsContainer.style.display = 'none';
      this.notificationsContainer.innerHTML = '';
    }
    if (restoreTab) {
      this._restoreUnderneathOverlayOrTab();
    }
  }

  openMixStudio(pushHistory = true) {
    this.mixStudioContainer = this._ensureViewportContainer('mix-studio-container');
    if (!this.mixStudioContainer) return;

    try {
      this.mixStudioApi = renderMixStudioView(this.mixStudioContainer, {
        audioEngine,
        onBack: () => {
          if (history.state?.view === 'mix-studio') {
            history.back();
          } else {
            this.closeMixStudioView();
          }
        },
        onOpenPlaylist: (playlist) => {
          this.closeMixStudioView(false);
          this.openPlaylist(playlist);
        },
        onOpenPlayer: () => this.syncMiniPlayerVisibility(true)
      });
    } catch (err) {
      console.error('Mix Studio open error:', err);
      this.showToast?.('Could not open Mix Studio right now.');
      return;
    }

    if (pushHistory) {
      history.pushState({ view: 'mix-studio' }, '');
    }

    this.isMixStudioViewOpen = true;
    this._pushOverlay('mix-studio');
    this.resetAllScroll();
    this._hideAllOverlayContainers();

    this.mixStudioContainer.style.display = 'block';
    this.mixStudioContainer.scrollTop = 0;

    if (!this.isPlayerOpen) {
      this.syncMiniPlayerVisibility(false);
      this.bottomNav.style.display = 'flex';
    }
  }

  closeMixStudioView(restoreTab = true) {
    this.isMixStudioViewOpen = false;
    this.overlayStack = (this.overlayStack || []).filter(n => n !== 'mix-studio');
    if (this.mixStudioApi?.cleanup) {
      try { this.mixStudioApi.cleanup(); } catch {}
    }
    this.mixStudioApi = null;
    if (this.mixStudioContainer) {
      this.mixStudioContainer.style.display = 'none';
      this.mixStudioContainer.innerHTML = '';
    }
    if (restoreTab) {
      this._restoreUnderneathOverlayOrTab();
    }
  }

  openPlaylist(playlist, pushHistory = true) {
    if (pushHistory) {
      history.pushState({ view: 'playlist', playlistId: playlist.id }, '');
    }

    this.isPlaylistViewOpen = true;
    this._pushOverlay('playlist');
    this.resetAllScroll();
    this._hideAllOverlayContainers();

    if (this.playlistContainer) {
      this.playlistContainer.style.display = 'block';
      this.playlistContainer.scrollTop = 0;
    }

    renderPlaylistView(this.playlistContainer, {
      playlist,
      audioEngine,
      onBack: () => {
        if (history.state?.view === 'playlist') {
          history.back();
        } else {
          this.closePlaylistView();
        }
      },
      onOpenPlayer: () => this.syncMiniPlayerVisibility(true),
      onOpenArtist: (artist) => this.openArtist(artist)
    });

    // Keep mini-player and bottomNav visible so user can seamlessly control music
    if (!this.isPlayerOpen) {
      this.syncMiniPlayerVisibility(false);
      this.bottomNav.style.display = 'flex';
    }
  }

  closePlaylistView(restoreTab = true) {
    this.isPlaylistViewOpen = false;
    this.overlayStack = (this.overlayStack || []).filter(n => n !== 'playlist');
    document.body.classList.remove('sheet-modal-open');
    document.querySelector('.device-frame')?.classList.remove('sheet-modal-open');
    if (this.playlistContainer) {
      this.playlistContainer.style.display = 'none';
      this.playlistContainer.innerHTML = '';
    }
    if (restoreTab) {
      this._restoreUnderneathOverlayOrTab();
    }
  }

  openQueueModal(pushHistory = true) {
    if (pushHistory) {
      history.pushState({ modal: 'queue' }, '');
    }
    this.queueModal.open();
  }

  startSetupLoading() {
    renderSetupLoadingView(this.setupLoadingContainer, {
      onComplete: () => {
        this.initHomeView();
        this.transitionToHome();
      }
    });
    this.navigateTo('setup-loading', false);
  }

  transitionToHome() {
    this.resetAllScroll();

    // 1. Prepare home container & home view with smooth animated entrance
    if (this.homeContainer) {
      this.homeContainer.style.display = 'block';
      this.homeContainer.scrollTop = 0;
    }

    const homeView = document.querySelector('#view-home');
    if (homeView) {
      homeView.classList.add('active');
      homeView.classList.remove('smooth-enter');
      // Force reflow to cleanly trigger CSS keyframe animation
      void homeView.offsetWidth;
      homeView.classList.add('smooth-enter');
      homeView.scrollTop = 0;
    }

    // 2. Prepare floating navigation and mini player with glide up
    this.bottomNav.style.display = 'flex';
    this.bottomNav.classList.remove('nav-enter-smooth');
    void this.bottomNav.offsetWidth;
    this.bottomNav.classList.add('nav-enter-smooth');

    this.currentView = 'home';
    this.currentMainTab = 'home';
    this.syncMiniPlayerVisibility(true);
    // Replace history root to home
    history.replaceState({ root: true, view: 'home', tab: 'home' }, '');

    const runLaunchUpdateCheck = () => {
      updateService.checkOnLaunch((foundState) => {
        this.showToast(`New update available (v${foundState.version}) • Tap profile to update`);
      });
    };
    if (window.__museSplashDonePromise) {
      window.__museSplashDonePromise.then(runLaunchUpdateCheck);
    } else {
      runLaunchUpdateCheck();
    }

    document.querySelectorAll('.nav-tab-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === 'home');
    });

    // 3. Smoothly cross-fade out the setup loading container over 450ms
    if (this.setupLoadingContainer) {
      this.setupLoadingContainer.style.transition = 'opacity 0.45s ease, transform 0.45s ease';
      this.setupLoadingContainer.style.opacity = '0';
      this.setupLoadingContainer.style.transform = 'scale(0.98)';
      setTimeout(() => {
        if (this.setupLoadingContainer) {
          this.setupLoadingContainer.style.display = 'none';
          this.setupLoadingContainer.style.opacity = '1';
          this.setupLoadingContainer.style.transform = 'none';
        }
      }, 450);
    }

    // Hide any other non-home containers
    [this.onboardingContainer, this.artistSelectContainer, this.searchContainer, this.libraryContainer, this.playerContainer, this.playlistContainer].forEach(c => {
      if (c && c !== this.homeContainer && c !== this.setupLoadingContainer) {
        c.style.display = 'none';
      }
    });
  }

  initGlobalEvents() {
    // Global Toast Notification Listener
    window.addEventListener('melo-toast', (e) => {
      if (e.detail) {
        this.showToast(e.detail.message, e.detail.isSuccess !== false);
      }
    });

    // Spotify-style in-app share feedback (suppresses OS push banner when user is inside MUSE)
    window.addEventListener('muse-inapp-share', (e) => {
      const item = e?.detail;
      if (!item || this.isNotificationsViewOpen) return;
      const sender = String(item.senderName || 'A friend').trim();
      const label = item.type === 'playlist'
        ? (item.playlist?.title || 'a playlist')
        : (item.track?.title || 'a song');
      this.showToast(`${sender} sent "${label}"`, true);
    });

    // Push / System Notification Tap Deep-Link -> Opens Notifications Inbox cleanly
    window.addEventListener('muse-open-notifications', (e) => {
      const notifId = String(e?.detail?.notifId || '').trim();
      if (notifId) {
        shareService.markAsRead(notifId).catch(() => {});
      }
      if (!Storage.hasCompletedOnboarding()) return;
      if (!this.homeContainer || !this.homeContainer.innerHTML) {
        this.initHomeView();
      }
      if (this.isPlayerOpen) {
        this.closePlayer(false);
      }
      if (!this.isNotificationsViewOpen) {
        this.openNotifications();
      }
    });

    // Bottom Nav Tabs
    this.bottomNav.querySelectorAll('.nav-tab-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        this.switchMainTab(tab);
      });
    });

    // Mini Player Click -> Expand Full Player
    this.miniPlayer.addEventListener('click', (e) => {
      if (e.target.closest('#btn-mini-play-pause') || e.target.closest('#btn-mini-next') || e.target.closest('#btn-mini-like')) return;
      if (!audioEngine.currentTrack) return;
      this.openPlayer();
    });

    // Mini Player Like Toggle
    const miniLike = document.querySelector('#btn-mini-like');
    const syncMiniLikeState = () => {
      if (!miniLike) return;
      const cur = audioEngine.currentTrack;
      const liked = cur ? Storage.isSongLiked(cur.id) : false;
      miniLike.classList.toggle('liked', liked);
      miniLike.innerHTML = Icons.heart(18, liked);
    };
    miniLike?.addEventListener('click', async (e) => {
      e.stopPropagation();
      const cur = audioEngine.currentTrack;
      if (cur) {
        await Storage.toggleLikeSong(cur);
        syncMiniLikeState();
      }
    });
    window.addEventListener('melo-liked-changed', syncMiniLikeState);

    // Mini Player Play/Pause
    const miniPlayPause = document.querySelector('#btn-mini-play-pause');
    miniPlayPause.addEventListener('click', (e) => {
      e.stopPropagation();
      audioEngine.togglePlay();
    });

    // Mini Player Next
    const miniNext = document.querySelector('#btn-mini-next');
    miniNext.addEventListener('click', (e) => {
      e.stopPropagation();
      audioEngine.next();
    });

    // Audio Engine subscriptions for Mini Player
    const miniThumb = document.querySelector('#mini-thumb');
    const miniTitle = document.querySelector('#mini-title');
    const miniArtist = document.querySelector('#mini-artist');
    const miniProgressFill = document.querySelector('#mini-progress-fill');

    const parseColorRgb = (colorStr) => {
      if (!colorStr || typeof colorStr !== 'string') return null;
      const c = colorStr.trim();
      if (c.startsWith('#')) {
        let hex = c.slice(1);
        if (hex.length === 3) hex = hex.split('').map(ch => ch + ch).join('');
        if (hex.length === 6) {
          const r = parseInt(hex.slice(0, 2), 16);
          const g = parseInt(hex.slice(2, 4), 16);
          const b = parseInt(hex.slice(4, 6), 16);
          if (!isNaN(r) && !isNaN(g) && !isNaN(b)) return [r, g, b];
        }
      }
      const m = c.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
      if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
      return null;
    };

    const toRgbaStr = (colorStr, alpha, fallbackRgb = [79, 142, 247]) => {
      const [r, g, b] = parseColorRgb(colorStr) || fallbackRgb;
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    };

    const applyPaletteFromMaximized = (palette) => {
      if (!this.miniPlayer || !palette) return;
      const c1 = palette.c1 || '#4F8EF7';
      const c2 = palette.c2 || c1;
      const [r1, g1, b1] = parseColorRgb(c1) || [79, 142, 247];

      this.miniPlayer.style.setProperty('--mini-c1', c1);
      this.miniPlayer.style.setProperty('--mini-c2', c2);
      this.miniPlayer.style.setProperty('--mini-g1', toRgbaStr(c1, palette.dark ? 0.22 : 0.26, [79, 142, 247]));
      this.miniPlayer.style.setProperty('--mini-g2', toRgbaStr(c2, palette.dark ? 0.12 : 0.14, [155, 109, 243]));
      this.miniPlayer.style.setProperty('--mini-thumb-glow', `rgba(${r1}, ${g1}, ${b1}, 0.34)`);
      this.miniPlayer.style.setProperty('--mini-btn-bg', `rgba(${r1}, ${g1}, ${b1}, 0.15)`);
      this.miniPlayer.style.setProperty(
        '--mini-btn-fg',
        `rgb(${Math.round(r1 * 0.65 + 17 * 0.35)}, ${Math.round(g1 * 0.65 + 17 * 0.35)}, ${Math.round(b1 * 0.65 + 17 * 0.35)})`
      );
      this.miniPlayer.style.setProperty('--mini-track-bg', `rgba(${r1}, ${g1}, ${b1}, 0.16)`);
      this.miniPlayer.classList.toggle('is-dark-cover', !!palette.dark);
    };

    const syncMiniAccentFromMaximized = () => {
      if (window.__museActivePlayerPalette) {
        applyPaletteFromMaximized(window.__museActivePlayerPalette);
        return;
      }
      const maxPlayer = document.querySelector('#view-player');
      if (maxPlayer) {
        const cs = getComputedStyle(maxPlayer);
        const c1 = cs.getPropertyValue('--wave-c1').trim();
        const c2 = cs.getPropertyValue('--wave-c2').trim();
        const dark = maxPlayer.classList.contains('is-dark-cover');
        if (c1 || c2) applyPaletteFromMaximized({ c1, c2, dark });
      }
    };

    window.addEventListener('melo-player-palette', (e) => {
      applyPaletteFromMaximized(e.detail);
    });
    syncMiniAccentFromMaximized();

    audioEngine.subscribe('trackChange', (track) => {
      if (!track) {
        miniThumb.src = DEFAULT_FALLBACK_COVER;
        miniTitle.textContent = '';
        miniArtist.textContent = '';
        if (miniProgressFill) miniProgressFill.style.width = '0%';
        syncMiniLikeState();
        this.syncMiniPlayerVisibility(false);
        return;
      }
      miniThumb.src = DEFAULT_FALLBACK_COVER;
      miniThumb.src = getTrackArtworkUrl(track);
      miniTitle.textContent = track.title;
      miniArtist.textContent = track.artist;
      if (miniProgressFill) miniProgressFill.style.width = '0%';
      syncMiniLikeState();
      syncMiniAccentFromMaximized();
      this.syncMiniPlayerVisibility(true);
    });

    audioEngine.subscribe('timeUpdate', ({ currentTime, duration, progress }) => {
      if (!miniProgressFill) return;
      const cur = isNaN(currentTime) ? 0 : currentTime;
      const dur = isNaN(duration) ? (audioEngine.currentTrack?.duration || 0) : duration;
      const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : Math.min(100, Math.max(0, (progress || 0) * 100));
      miniProgressFill.style.width = `${pct.toFixed(2)}%`;
    });

    audioEngine.subscribe('playStateChange', ({ isPlaying }) => {
      miniPlayPause.innerHTML = isPlaying ? Icons.pause(20) : Icons.play(20);
    });

    audioEngine.subscribe('loadingChange', ({ isLoading, reason }) => {
      if (isLoading) {
        miniPlayPause.innerHTML = `<div class="melo-mini-spinner"></div>`;
        if (reason) miniArtist.textContent = reason;
      } else {
        miniPlayPause.innerHTML = audioEngine.isPlaying ? Icons.pause(20) : Icons.play(20);
        miniArtist.textContent = audioEngine.currentTrack?.artist || '';
      }
    });

  }

  /**
   * Hardware 3-button & Gesture Navigation Handler
   * Responds to native Android back button and edge-swipe gestures
   */
  handleBackStep() {
    // 0. Close any dynamic overlay modals/sheets in topmost priority order first
    const dynamicOverlays = [
      '#muse-signout-modal',
      '#muse-save-queue-sheet',
      '#muse-queue-item-sheet',
      '#muse-confirm-modal-backdrop',
      '#muse-global-pl-picker',
      '#muse-track-action-sheet'
    ];
    for (const sel of dynamicOverlays) {
      const el = document.querySelector(sel);
      if (el) {
        el.classList.remove('open');
        setTimeout(() => el.remove(), 220);
        return true;
      }
    }

    const playlistAddSheet = document.querySelector('#playlist-add-sheet.open');
    if (playlistAddSheet) {
      playlistAddSheet.classList.remove('open');
      document.body.classList.remove('sheet-modal-open');
      document.querySelector('.device-frame')?.classList.remove('sheet-modal-open');
      return true;
    }

    const anyOpenSheet = document.querySelector('.muse-bottom-sheet.open, .track-action-backdrop.open');
    if (anyOpenSheet && anyOpenSheet.id !== 'auth-modal-sheet') {
      anyOpenSheet.classList.remove('open');
      if (anyOpenSheet.parentElement === document.body) {
        setTimeout(() => anyOpenSheet.remove(), 220);
      }
      return true;
    }

    const profileSheet = document.querySelector('#home-profile-sheet.open');
    if (profileSheet) {
      profileSheet.classList.remove('open');
      return true;
    }

    const createPlPopup = document.querySelector('#create-playlist-popup.open');
    if (createPlPopup) {
      createPlPopup.classList.remove('open');
      return true;
    }

    // 1. If Queue Modal is open, close Played Earlier history view first, then Queue Modal
    if (this.queueModal && this.queueModal.isOpen()) {
      if (typeof this.queueModal.isHistoryOpen === 'function' && this.queueModal.isHistoryOpen()) {
        this.queueModal.closeHistory();
        return true;
      }
      this.queueModal.close();
      return true;
    }

    // 2. If Lyrics Modal is open, close it
    if (this.lyricsModal && this.lyricsModal.isOpen()) {
      this.lyricsModal.close();
      return true;
    }

    // 3. If Equalizer Modal is open, close it
    if (this.equalizerModal && this.equalizerModal.isOpen()) {
      this.equalizerModal.close();
      return true;
    }

    // 4. If Auth Modal is open, close it
    if (this.authModal && this.authModal.isOpen()) {
      this.authModal.close(false);
      return true;
    }

    // 5. If Full Player is maximized, smoothly slide it down
    if (this.isPlayerOpen || this.playerContainer?.classList.contains('player-expanded')) {
      this.closePlayer(false);
      return true;
    }

    // 6. Close the topmost stacked page view (Manage Artists / Album / Artist / Profile / Recent / Playlist)
    if (Array.isArray(this.overlayStack) && this.overlayStack.length > 0) {
      const top = this.overlayStack[this.overlayStack.length - 1];
      if (top === 'manage-artists') {
        if (this.manageArtistsApi?.isLocked?.()) {
          history.pushState({ view: 'manage-artists' }, '');
          return true;
        }
        this.closeManageArtistsView();
        return true;
      }
      if (top === 'profile') { this.closeProfileView(); return true; }
      if (top === 'album') { this.closeAlbumView(); return true; }
      if (top === 'artist') { this.closeArtistView(); return true; }
      if (top === 'recent') { this.closeRecentView(); return true; }
      if (top === 'notifications') { this.closeNotificationsView(); return true; }
      if (top === 'mix-studio') { this.closeMixStudioView(); return true; }
      if (top === 'playlist') { this.closePlaylistView(); return true; }
    }

    // Fallback check against booleans & DOM visibility
    if (this.isManageArtistsViewOpen || this.manageArtistsContainer?.style.display === 'block') {
      if (this.manageArtistsApi?.isLocked?.()) {
        history.pushState({ view: 'manage-artists' }, '');
        return true;
      }
      this.closeManageArtistsView();
      return true;
    }
    if (this.isProfileViewOpen || this.profileContainer?.style.display === 'block') {
      this.closeProfileView();
      return true;
    }
    if (this.isAlbumViewOpen || this.albumContainer?.style.display === 'block') {
      this.closeAlbumView();
      return true;
    }
    if (this.isArtistViewOpen || this.artistContainer?.style.display === 'block') {
      this.closeArtistView();
      return true;
    }
    if (this.isRecentViewOpen || this.recentContainer?.style.display === 'block') {
      this.closeRecentView();
      return true;
    }
    if (this.isNotificationsViewOpen || this.notificationsContainer?.style.display === 'block') {
      this.closeNotificationsView();
      return true;
    }
    if (this.isMixStudioViewOpen || this.mixStudioContainer?.style.display === 'block') {
      this.closeMixStudioView();
      return true;
    }
    if (this.isPlaylistViewOpen || this.playlistContainer?.style.display === 'block') {
      this.closePlaylistView();
      return true;
    }

    // 7. If currently on a sub-tab (Search or Library), return to Home tab
    if (this.currentMainTab && this.currentMainTab !== 'home') {
      this.switchMainTab('home', false);
      return true;
    }

    // 8. If in Artist Selection during onboarding, return to Onboarding screen
    if (this.currentView === 'artist-select') {
      this.navigateTo('onboarding', false);
      return true;
    }

    return false;
  }

  initHistory() {
    // Set initial baseline state
    history.replaceState({ root: true, view: this.currentView }, '');

    // Native Android MainActivity calls this on hardware Back / edge-swipe
    window.__museHandleNativeBack = () => {
      return this.handleBackStep() ? 'handled' : 'exit';
    };

    window.addEventListener('popstate', () => {
      this.handleBackStep();
    });
  }

  resetAllScroll() {
    window.scrollTo(0, 0);
    if (document.body) document.body.scrollTop = 0;
    if (document.documentElement) document.documentElement.scrollTop = 0;
    if (this.root) this.root.scrollTop = 0;
    const viewport = document.querySelector('#views-viewport');
    if (viewport) viewport.scrollTop = 0;
    const frame = document.querySelector('.device-frame');
    if (frame) frame.scrollTop = 0;
  }

  navigateTo(viewName, pushHistory = true) {
    this.resetAllScroll();
    this.currentView = viewName;

    if (pushHistory) {
      history.pushState({ view: viewName }, '');
    }

    const containers = [
      this.onboardingContainer,
      this.artistSelectContainer,
      this.setupLoadingContainer,
      this.homeContainer,
      this.searchContainer,
      this.libraryContainer,
      this.playlistContainer,
      this.artistContainer,
      this.albumContainer,
      this.profileContainer,
      this.recentContainer,
      this.notificationsContainer,
      this.mixStudioContainer,
      this.manageArtistsContainer,
      this.playerContainer
    ];
    containers.forEach(c => {
      if (c) {
        c.style.display = 'none';
        c.scrollTop = 0;
      }
    });

    document.querySelectorAll('.view').forEach(v => {
      v.classList.remove('active');
      v.scrollTop = 0;
    });

    if (viewName === 'onboarding') {
      if (this.onboardingContainer) {
        this.onboardingContainer.style.display = 'block';
        this.onboardingContainer.scrollTop = 0;
      }
      const v = document.querySelector('#view-onboarding');
      if (v) {
        v.classList.add('active');
        v.scrollTop = 0;
      }
      this.bottomNav.style.display = 'none';
      this.miniPlayer.classList.add('hidden');
    } else if (viewName === 'artist-select') {
      if (this.artistSelectContainer) {
        this.artistSelectContainer.style.display = 'block';
        this.artistSelectContainer.scrollTop = 0;
      }
      const v = document.querySelector('#view-artist-select');
      if (v) {
        v.classList.add('active');
        v.scrollTop = 0;
      }
      this.bottomNav.style.display = 'none';
      this.miniPlayer.classList.add('hidden');
    } else if (viewName === 'setup-loading') {
      if (this.setupLoadingContainer) {
        this.setupLoadingContainer.style.display = 'block';
        this.setupLoadingContainer.scrollTop = 0;
      }
      const v = document.querySelector('#view-setup-loading');
      if (v) {
        v.classList.add('active');
        v.scrollTop = 0;
      }
      this.bottomNav.style.display = 'none';
      this.miniPlayer.classList.add('hidden');
    } else if (viewName === 'home' || viewName === 'search' || viewName === 'library') {
      this.bottomNav.style.display = 'flex';
      this.syncMiniPlayerVisibility(false);
      this.switchMainTab(viewName, pushHistory);
    }
  }

  switchMainTab(tabName, pushHistory = true) {
    this.resetAllScroll();

    if (pushHistory && tabName !== 'home') {
      history.pushState({ tab: tabName }, '');
    }

    this.currentMainTab = tabName;
    this.currentView = tabName;

    // If playlist/profile/artist/album/recent view was open and user tapped a nav tab, close them
    this.overlayStack = [];
    if (this.isPlaylistViewOpen) {
      this.isPlaylistViewOpen = false;
      if (this.playlistContainer) this.playlistContainer.style.display = 'none';
    }
    if (this.isProfileViewOpen) {
      this.isProfileViewOpen = false;
      if (this.profileContainer) this.profileContainer.style.display = 'none';
    }
    if (this.isArtistViewOpen) {
      this.isArtistViewOpen = false;
      if (this.artistContainer) this.artistContainer.style.display = 'none';
    }
    if (this.isAlbumViewOpen) {
      this.isAlbumViewOpen = false;
      if (this.albumContainer) this.albumContainer.style.display = 'none';
    }
    if (this.isManageArtistsViewOpen) {
      this.isManageArtistsViewOpen = false;
      this.manageArtistsApi = null;
      if (this.manageArtistsContainer) {
        this.manageArtistsContainer.style.display = 'none';
        this.manageArtistsContainer.innerHTML = '';
      }
    }
    if (this.isRecentViewOpen) {
      this.isRecentViewOpen = false;
      if (this.recentContainer) this.recentContainer.style.display = 'none';
    }
    if (this.isNotificationsViewOpen) {
      this.closeNotificationsView(false);
    }
    if (this.isMixStudioViewOpen) {
      this.closeMixStudioView(false);
    }

    document.querySelectorAll('.nav-tab-item').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });

    if (this.homeContainer) {
      this.homeContainer.style.display = tabName === 'home' ? 'block' : 'none';
      if (tabName === 'home') this.homeContainer.scrollTop = 0;
    }
    if (this.searchContainer) {
      this.searchContainer.style.display = tabName === 'search' ? 'block' : 'none';
      if (tabName === 'search') {
        this.searchContainer.scrollTop = 0;
        this.searchViewApi?.onEnter?.();
      }
    }
    if (this.libraryContainer) {
      this.libraryContainer.style.display = tabName === 'library' ? 'block' : 'none';
      if (tabName === 'library') {
        this.libraryContainer.scrollTop = 0;
        this.libraryViewApi?.refresh?.();
      }
    }

    const homeView = document.querySelector('#view-home');
    if (homeView) {
      homeView.classList.toggle('active', tabName === 'home');
      if (tabName === 'home') {
        homeView.classList.remove('smooth-enter');
        void homeView.offsetWidth;
        homeView.classList.add('smooth-enter');
      }
    }
    document.querySelector('#view-search')?.classList.toggle('active', tabName === 'search');
    document.querySelector('#view-library')?.classList.toggle('active', tabName === 'library');

    if (!this.isPlayerOpen) {
      this.syncMiniPlayerVisibility(false);
      this.bottomNav.style.display = 'flex';
    }
  }

  /**
   * Smooth Slide-Up Full Player Expansion
   * Mini-player is completely hidden while maximized
   */
  openPlayer(pushHistory = true) {
    if (this.isPlayerOpen) return;
    this.isPlayerOpen = true;

    if (pushHistory) {
      history.pushState({ view: 'player' }, '');
    }

    // Mini-player and bottom navigation MUST NOT be visible when player is maximized
    this.miniPlayer.classList.add('hidden');
    this.bottomNav.style.display = 'none';

    if (this.playerContainer) {
      this.playerContainer.style.display = 'block';
      this.playerContainer.scrollTop = 0;
      // Force reflow to smoothly trigger slide-up transition
      void this.playerContainer.offsetWidth;
      this.playerContainer.classList.add('player-expanded');
    }

    const v = document.querySelector('#view-player');
    if (v) {
      v.classList.add('active');
      v.scrollTop = 0;
    }
  }

  /**
   * Smooth Slide-Down Full Player Minimization
   * Restores mini-player smoothly after transition completes
   */
  closePlayer(popHistory = false) {
    if (!this.isPlayerOpen) return;
    this.isPlayerOpen = false;

    if (popHistory) {
      history.back();
      return;
    }

    if (this.playerContainer) {
      this.playerContainer.classList.remove('player-expanded');
      // Wait for 440ms CSS transition before hiding container
      setTimeout(() => {
        if (!this.isPlayerOpen && this.playerContainer) {
          this.playerContainer.style.display = 'none';
          document.querySelector('#view-player')?.classList.remove('active');
          
          // Re-display mini player and bottom nav only when not on auth/onboarding routes
          const isAuthOrSetup = ['onboarding', 'artist-select', 'setup-loading'].includes(this.currentView);
          const hasVisibleOverlay = this.isPlaylistViewOpen || this.isProfileViewOpen || this.isArtistViewOpen || this.isAlbumViewOpen || this.isRecentViewOpen || this.isNotificationsViewOpen || this.isMixStudioViewOpen;
          if (!isAuthOrSetup && (['home', 'search', 'library'].includes(this.currentMainTab) || hasVisibleOverlay)) {
            this.syncMiniPlayerVisibility(false);
            this.bottomNav.style.display = 'flex';
          }
        }
      }, 440);
    } else {
      const isAuthOrSetup = ['onboarding', 'artist-select', 'setup-loading'].includes(this.currentView);
      const hasVisibleOverlay = this.isPlaylistViewOpen || this.isProfileViewOpen || this.isArtistViewOpen || this.isAlbumViewOpen || this.isRecentViewOpen || this.isNotificationsViewOpen || this.isMixStudioViewOpen;
      if (!isAuthOrSetup && (['home', 'search', 'library'].includes(this.currentMainTab) || hasVisibleOverlay)) {
        this.syncMiniPlayerVisibility(false);
        this.bottomNav.style.display = 'flex';
      }
    }
  }

  showToast(message) {
    const banner = document.querySelector('#global-toast-banner');
    if (!banner) return;
    if (this.toastTimer) clearTimeout(this.toastTimer);
    banner.textContent = message;
    banner.style.display = 'block';
    this.toastTimer = setTimeout(() => {
      banner.style.display = 'none';
    }, 2500);
  }
}

// Register Service Worker for PWA only in production web builds (unregister on localhost dev & native Capacitor)
const isNativeApp = typeof window !== 'undefined' && (window.Capacitor?.isNativePlatform?.() || window.Capacitor !== undefined);
const isLocalDev = typeof window !== 'undefined' && (import.meta?.env?.DEV || window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
if ('serviceWorker' in navigator) {
  if (isNativeApp || isLocalDev) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((reg) => reg.unregister());
    }).catch(() => {});
  } else {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').then(() => {
        console.log('MUSE PWA Service Worker active');
      }).catch(err => {
        console.warn('PWA Service Worker note:', err);
      });
    });
  }
}

// Global Error Boundary & Resilience Guards (Never let minor errors white-screen the app)
window.addEventListener('error', (event) => {
  console.warn('Melo error boundary caught:', event.error || event.message);
  const activeView = document.querySelector('.view.active');
  if (!activeView) {
    const onboarding = document.querySelector('#view-onboarding');
    if (onboarding) onboarding.classList.add('active');
  }
});

window.addEventListener('unhandledrejection', (event) => {
  console.warn('Melo unhandled rejection caught:', event.reason);
  event.preventDefault();
});

// Keep bottom modal inputs & views comfortably above the keyboard without double-subtracting viewport shrinkage
let imeFocusScrollTimer = null;
let imeSettleTimer = null;
let androidImeRawPx = Math.max(0, Number(window.__musePendingImeRaw) || 0);
const getLayoutViewportHeight = () => Math.max(
  document.querySelector('.device-frame')?.clientHeight || 0,
  document.documentElement.clientHeight || 0,
  window.innerHeight || 0
);
let baselineViewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
let baselineViewportHeight = getLayoutViewportHeight();

function isEditableFocusedInModal() {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  if (!active.closest?.('.auth-modal-card, .playlist-popup-card')) return false;
  return active.matches('input, textarea, select, [contenteditable="true"]');
}

function syncImeMetrics() {
  const rootStyle = document.documentElement.style;
  const curW = window.innerWidth || document.documentElement.clientWidth || baselineViewportWidth;
  const curLayoutH = getLayoutViewportHeight();

  if (Math.abs(curW - baselineViewportWidth) > 40) {
    baselineViewportWidth = curW;
    baselineViewportHeight = curLayoutH;
  }

  const vv = window.visualViewport;
  const vvHeightWithOffset = vv ? (vv.height + vv.offsetTop) : curLayoutH;
  const vvShrankPx = Math.max(0, Math.round(baselineViewportHeight - vvHeightWithOffset));
  const layoutShrankPx = Math.max(0, Math.round(baselineViewportHeight - curLayoutH));

  // Refresh baseline upward when keyboard is not active
  if (androidImeRawPx <= 0 && !isEditableFocusedInModal() && vvShrankPx <= 40) {
    baselineViewportHeight = Math.max(baselineViewportHeight, curLayoutH);
  }

  // Only count the portion of keyboard height not already subtracted from 100dvh / layout height
  let effectiveImePx = 0;
  if (androidImeRawPx > 0) {
    effectiveImePx = Math.max(0, Math.round(androidImeRawPx - layoutShrankPx));
  } else if (layoutShrankPx <= 60 && vvShrankPx > 40) {
    effectiveImePx = vvShrankPx;
  }

  rootStyle.setProperty('--android-ime-bottom', `${effectiveImePx}px`);

  // Legacy ROM fallback only when touch device has focused modal input AND neither insets nor viewport resized
  const isTouchEnv = Boolean(window.AndroidMusicBridge) || Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const needsFallback = isTouchEnv && isEditableFocusedInModal() && androidImeRawPx <= 0 && layoutShrankPx <= 40 && vvShrankPx <= 40;
  rootStyle.setProperty('--ime-fallback', needsFallback ? '28dvh' : '0px');
}

window.__museSyncImeInset = (rawPx) => {
  androidImeRawPx = Math.max(0, Number(rawPx) || 0);
  syncImeMetrics();
  requestAnimationFrame(syncImeMetrics);
  clearTimeout(imeSettleTimer);
  imeSettleTimer = setTimeout(syncImeMetrics, 90);
};

function syncSafeAreaInsets() {
  try {
    if (window.AndroidMusicBridge && typeof window.AndroidMusicBridge.getSafeAreaInsetsJson === 'function') {
      const parsed = JSON.parse(window.AndroidMusicBridge.getSafeAreaInsetsJson() || '{}');
      const top = Math.max(0, Number(parsed.top) || 0);
      const bottom = Math.max(0, Number(parsed.bottom) || 0);
      const rootStyle = document.documentElement.style;
      if (top > 0) rootStyle.setProperty('--android-safe-top', `${top}px`);
      if (bottom > 0) rootStyle.setProperty('--android-safe-bottom', `${bottom}px`);
      if (typeof parsed.imeBottom === 'number') {
        androidImeRawPx = Math.max(0, parsed.imeBottom);
      }
      if (typeof window.AndroidMusicBridge.refreshInsets === 'function') {
        window.AndroidMusicBridge.refreshInsets();
      }
    }
  } catch {}
  syncImeMetrics();
}

window.addEventListener('resize', syncImeMetrics, { passive: true });
window.visualViewport?.addEventListener('resize', syncImeMetrics, { passive: true });
window.addEventListener('load', syncSafeAreaInsets, { passive: true });
window.addEventListener('pageshow', syncSafeAreaInsets, { passive: true });
window.addEventListener('focus', syncSafeAreaInsets, { passive: true });
window.addEventListener('orientationchange', () => setTimeout(syncSafeAreaInsets, 80), { passive: true });
syncSafeAreaInsets();
setTimeout(syncSafeAreaInsets, 140);
setTimeout(syncSafeAreaInsets, 600);
window.__museSplashDonePromise?.then?.(() => syncSafeAreaInsets());

document.addEventListener('focusin', (e) => {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return;
  const modalCard = target.closest('.auth-modal-card, .playlist-popup-card');
  if (!modalCard) {
    syncImeMetrics();
    return;
  }
  clearTimeout(imeFocusScrollTimer);
  imeFocusScrollTimer = setTimeout(() => {
    syncImeMetrics();
    try { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch {}
  }, 180);
});

document.addEventListener('focusout', () => {
  clearTimeout(imeFocusScrollTimer);
  imeFocusScrollTimer = setTimeout(() => {
    syncImeMetrics();
  }, 120);
});

// Resilient Application Bootstrap (invoked once the splash emblem has revealed via boot.js)
export function bootstrapApp() {
  try {
    if (!window.__muse_app_initialized) {
      window.__muse_app_initialized = true;
      window.__muse_app = new App();
    }
    // Safety fallback if main.js is ever mounted directly without boot.js
    if (!document.getElementById('muse-launch-splash') && typeof window.__museFinishSplashGate === 'function') {
      window.__museFinishSplashGate();
    }
  } catch (err) {
    document.getElementById('muse-launch-splash')?.remove();
    if (typeof window.__museFinishSplashGate === 'function') {
      window.__museFinishSplashGate();
    }
    console.error('Fatal initialization error:', err);
    const root = document.querySelector('#app');
    if (root && !root.innerHTML.trim()) {
      root.innerHTML = `
        <div style="background-color: #EBEBE9; width: 100%; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; text-align: center; font-family: -apple-system, sans-serif;">
          <h2 style="font-size: 26px; font-weight: 800; color: #111; margin-bottom: 8px;">MUSE</h2>
          <p style="color: #666; font-size: 14px; max-width: 320px; line-height: 1.5; margin-bottom: 24px;">Elevate Every Moment With Sound. Tap below to launch your audio experience.</p>
          <button onclick="location.reload()" style="background: #111; color: #fff; border: none; padding: 14px 32px; border-radius: 30px; font-weight: 700; font-size: 14px; cursor: pointer;">Open MUSE</button>
        </div>
      `;
    }
  }
}

if (!document.getElementById('muse-launch-splash')) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapApp);
  } else {
    bootstrapApp();
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    try { window.location.reload(); } catch {}
  });
}
