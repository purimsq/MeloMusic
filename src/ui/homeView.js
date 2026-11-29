// View 4: Cardless Spotify + YouTube Music Mobile Home Page (Exact Desktop Section Parity)
import { Icons } from './icons.js';
import { Storage } from '../services/storage.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { networkService } from '../services/networkService.js';
import { authService } from '../services/authService.js';
import { homeFeedService } from '../services/homeFeedService.js';
import { updateService } from '../services/updateService.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { showTrackActionMenu, bindSwipePlayNext } from '../utils/uiHelpers.js';

const MOOD_CHIPS = ['All', 'Energize', 'Workout', 'Relax', 'Focus', 'Commute', 'Party'];

export function renderHomeView(container, {
  audioEngine,
  onSelectTrack,
  onOpenRecent,
  onOpenProfile,
  onOpenSearch,
  onOpenArtist,
  onOpenManageArtists,
  onOpenPlayer
}) {
  if (typeof container._cleanupHome === 'function') {
    container._cleanupHome();
  }

  let userProfile = Storage.getUserProfile() || { name: 'Music Lover', email: 'guest@muse.music' };
  let favoriteArtistIds = Storage.getFavoriteArtists();
  let userArtists = homeFeedService.resolveArtistObjects(favoriteArtistIds);
  let isOnline = networkService.isOnline;
  let updateInfo = updateService.getState();
  let activeMood = 'All';
  let moodTracks = [];
  let isMoodLoading = false;
  let homeFeed = homeFeedService.buildOfflineFallbackFeed(userArtists, { skipSpotlightRoll: navigator.onLine });
  let isFeedLoading = navigator.onLine;

  function getGreeting() {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 18) return 'Good afternoon';
    return 'Good evening';
  }

  function formatTime(sec) {
    if (!sec || isNaN(sec)) return '';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function getDurationLabel(t) {
    if (!t) return '';
    if (t.durationFormatted && String(t.durationFormatted).trim()) {
      return String(t.durationFormatted).trim();
    }
    return t.duration > 0 ? formatTime(t.duration) : '';
  }

  function renderQuickPicksShelf(tracks) {
    if (!tracks || tracks.length === 0) return '';
    return `
      <div class="yt-quick-picks-shelf">
        ${tracks.map((t, idx) => {
          const isCurrent = audioEngine?.currentTrack?.id === t.id;
          const durText = getDurationLabel(t);
          const cleanAlbum = (t.album && !t.album.endsWith(' - Single') && t.album.toUpperCase() !== (t.title || '').toUpperCase() && t.album.toLowerCase() !== 'single')
            ? t.album
            : '';
          const metaDetail = cleanAlbum || t.views || '';
          const subLine = [t.artist || 'Featured Artist', metaDetail].filter(Boolean).join(' • ');
          return `
            <div class="yt-qp-row ${isCurrent ? 'is-active' : ''}" data-qp-idx="${idx}">
              <img class="yt-qp-thumb" src="${getTrackArtworkUrl(t)}" alt="${t.title}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
              <div class="yt-qp-meta">
                <span class="yt-qp-title">${t.title}</span>
                <span class="yt-qp-artist">${subLine}</span>
              </div>
              ${durText ? `<span class="yt-qp-dur">${durText}</span>` : ''}
              <button type="button" class="btn-flat-more btn-qp-more" data-qp-idx="${idx}" title="More options">
                ${Icons.moreVertical(15)}
              </button>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderTopHitsShelf(tracks) {
    if (!tracks || tracks.length === 0) return '';
    return `
      <div class="flat-horizontal-shelf">
        ${tracks.map((t, idx) => {
          const durText = getDurationLabel(t);
          return `
          <div class="flat-media-item" data-hit-idx="${idx}">
            <div class="flat-media-art square">
              <img src="${getTrackArtworkUrl(t)}" alt="${t.title}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
              ${durText ? `<span class="flat-art-duration">${durText}</span>` : ''}
            </div>
            <div class="flat-media-caption-row">
              <div class="flat-media-text">
                <span class="flat-media-title">${t.title}</span>
                <span class="flat-media-sub">${t.artist}</span>
              </div>
              <button type="button" class="btn-flat-more btn-hit-more" data-hit-idx="${idx}" title="More options">
                ${Icons.moreVertical(14)}
              </button>
            </div>
          </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderRecentlyPlayedShelf() {
    const recent = Storage.getRecentHistory();
    if (!recent || recent.length === 0) return '';
    return `
      <section class="home-section-flat" id="home-recent-section">
        <div class="flat-section-header">
          <div>
            <span class="section-eyebrow-txt">Your History</span>
            <h2 class="flat-section-title">Recently Played</h2>
          </div>
          <button type="button" class="inline-text-action" id="btn-recent-view-all">View all</button>
        </div>
        <div class="flat-horizontal-shelf">
          ${recent.slice(0, 12).map((t, idx) => {
            const durText = getDurationLabel(t);
            return `
            <div class="flat-media-item" data-recent-idx="${idx}">
              <div class="flat-media-art square">
                <img src="${getTrackArtworkUrl(t)}" alt="${t.title}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
                ${durText ? `<span class="flat-art-duration">${durText}</span>` : ''}
              </div>
              <div class="flat-media-caption-row">
                <div class="flat-media-text">
                  <span class="flat-media-title">${t.title}</span>
                  <span class="flat-media-sub">${t.artist}</span>
                </div>
                <button type="button" class="btn-flat-more btn-recent-shelf-more" data-recent-idx="${idx}" title="More options">
                  ${Icons.moreVertical(14)}
                </button>
              </div>
            </div>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function renderVideosShelf(videos) {
    if (!videos || videos.length === 0) return '';
    return `
      <div class="flat-horizontal-shelf">
        ${videos.map((v, idx) => {
          const durText = getDurationLabel(v);
          return `
          <div class="flat-media-item wide" data-vid-idx="${idx}">
            <div class="flat-media-art wide">
              <img src="${getTrackArtworkUrl(v)}" alt="${v.title}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
              <span class="flat-video-tag">VIDEO</span>
              ${durText ? `<span class="flat-art-duration">${durText}</span>` : ''}
            </div>
            <div class="flat-media-caption-row">
              <div class="flat-media-text">
                <span class="flat-media-title">${v.title}</span>
                <span class="flat-media-sub">${v.artist} • ${v.views || 'Official Video'}</span>
              </div>
              <button type="button" class="btn-flat-more btn-vid-more" data-vid-idx="${idx}" title="More options">
                ${Icons.moreVertical(14)}
              </button>
            </div>
          </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderMoodBody() {
    if (isMoodLoading) {
      return `
        <div class="flat-track-list" style="padding: 6px 0;">
          <div class="melo-skeleton" style="height: 52px; border-radius: 10px;"></div>
          <div class="melo-skeleton" style="height: 52px; border-radius: 10px;"></div>
          <div class="melo-skeleton" style="height: 52px; border-radius: 10px;"></div>
          <div class="melo-skeleton" style="height: 52px; border-radius: 10px;"></div>
        </div>
      `;
    }

    return `
      <section class="home-section-flat">
        <div class="flat-section-header">
          <div>
            <span class="section-eyebrow-txt">Mood Radio</span>
            <h2 class="flat-section-title">${activeMood} Mixes & Soundtracks</h2>
          </div>
        </div>
        <div class="flat-track-list">
          ${moodTracks.slice(0, 12).map((t, idx) => {
            const durText = getDurationLabel(t);
            return `
            <div class="flat-track-row" data-mood-idx="${idx}">
              <img class="flat-row-thumb" src="${getTrackArtworkUrl(t)}" alt="${t.title}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
              <div class="flat-row-info">
                <span class="flat-row-title">${t.title}</span>
                <span class="flat-row-sub">${[t.artist, durText].filter(Boolean).join(' • ')}</span>
              </div>
              <button type="button" class="btn-flat-more btn-mood-more" data-mood-idx="${idx}" title="More options">
                ${Icons.moreVertical(15)}
              </button>
            </div>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function buildHtml() {
    const greeting = getGreeting();
    const firstName = (userProfile.name || 'Listener').split(' ')[0];
    const initials = (userProfile.name || 'M')[0].toUpperCase();
    const isCurrentlyActive = container.querySelector('.view')?.classList.contains('active') ?? true;

    return `
      <div class="view view-home ${isCurrentlyActive ? 'active' : ''}" id="view-home">
        <!-- Top Header: App Icon beside Greeting (left) | Wi-Fi + User Profile Capsule (right) -->
        <header class="home-flat-header compact">
          <div class="home-brand-greeting">
            <div class="home-app-logo-badge">
              <img src="/icons/logo-badge-192.png" alt="MUSE" class="home-app-logo-img" onerror="this.onerror=null;this.src='/icons/logo-badge-64.png'" />
            </div>
            <div class="home-greeting-wrap">
              <span class="user-greeting compact">${greeting}</span>
              <h1 class="home-greeting-name compact">${firstName}</h1>
            </div>
          </div>

          <div class="home-top-actions compact home-right-capsule">
            <button type="button" class="btn-circle-nav compact home-wifi-pill ${isOnline ? 'online-wifi' : 'offline-wifi'}" id="btn-toggle-network"
                    title="${isOnline ? 'Online' : 'Offline'}">
              ${isOnline ? Icons.wifi(15) : Icons.wifiOff(15)}
            </button>
            <button type="button" class="home-profile-avatar-btn" id="btn-open-user-profile" title="${updateInfo.hasUpdate ? `Update available (v${updateInfo.version})` : 'Open Profile'}">
              <div class="user-avatar-circle compact">
                ${userProfile.photoURL ? `<img src="${userProfile.photoURL}" alt="${userProfile.name}" class="user-avatar-img" />` : initials}
              </div>
              ${updateInfo.hasUpdate ? `<span class="profile-update-badge-dot" title="New update available (v${updateInfo.version})"></span>` : ''}
            </button>
          </div>
        </header>

        <!-- Offline Inline Strip -->
        <div class="offline-inline-strip" id="offline-banner" style="display: ${!isOnline ? 'flex' : 'none'};">
          <span>Offline Mode • Cached & device tracks</span>
          ${Icons.wifiOff(14)}
        </div>

        <!-- Compact Mood Filter Chips -->
        <div class="mood-chips-bar compact" id="home-mood-chips">
          ${MOOD_CHIPS.map(chip => `
            <button type="button" class="mood-filter-chip compact ${activeMood === chip ? 'active' : ''}" data-mood="${chip}">
              ${chip}
            </button>
          `).join('')}
        </div>

        <!-- Scrollable Feed Content -->
        <div class="home-feed-body compact" id="home-feed-body">
          ${activeMood !== 'All' ? renderMoodBody() : `
            <!-- 1. SECTION A: Quick Picks First (With Desktop Blue Spotlight Link) -->
            <section class="home-section-flat">
              <div class="flat-section-header">
                <div>
                  <span class="section-eyebrow-txt">Personalized for You</span>
                  <div class="section-heading-with-spotlight">
                    <h2 class="flat-section-title">Quick Picks</h2>
                    ${homeFeed.isSpotlight && homeFeed.spotlightArtist ? `
                      <span class="spotlight-text-inline">
                        Spotlight on
                        <button type="button" class="spotlight-artist-link" id="btn-spotlight-artist" data-artist="${homeFeed.spotlightArtist.replace(/"/g, '&quot;')}">
                          ${homeFeed.spotlightArtist}
                        </button>
                      </span>
                    ` : ''}
                  </div>
                </div>
                ${isFeedLoading ? `<div class="melo-mini-spinner"></div>` : ''}
              </div>
              ${renderQuickPicksShelf(homeFeed.quickPicks)}
            </section>

            <!-- 2. SECTION B: Top Songs & Video Hits (With Desktop Green Focus Link) -->
            <section class="home-section-flat">
              <div class="flat-section-header">
                <div>
                  <span class="section-eyebrow-txt">From Your Selection</span>
                  <h2 class="flat-section-title">Top Songs & Video Hits</h2>
                  ${homeFeed.isFocus && homeFeed.focusArtist ? `
                    <p class="focus-text-sub">
                      Today's focus is
                      <button type="button" class="focus-artist-link" id="btn-focus-artist" data-artist="${homeFeed.focusArtist.replace(/"/g, '&quot;')}">
                        ${homeFeed.focusArtist}
                      </button>
                    </p>
                  ` : ''}
                </div>
              </div>
              ${renderTopHitsShelf(homeFeed.topHits)}
            </section>

            <!-- 3. SECTION C: Selected Artists (Your Musical DNA) -->
            <section class="home-section-flat">
              <div class="flat-section-header">
                <div>
                  <span class="section-eyebrow-txt">Your Musical DNA</span>
                  <h2 class="flat-section-title">Selected Artists</h2>
                </div>
                <button type="button" class="inline-text-action" id="btn-home-edit-artists">Edit</button>
              </div>
              <div class="artists-circular-shelf">
                ${userArtists.map((artist, idx) => `
                  <div class="artist-shelf-item" data-artist-idx="${idx}">
                    <div class="artist-shelf-ring">
                      <img src="${artist.photo || DEFAULT_FALLBACK_COVER}" alt="${artist.name}" loading="lazy" onerror="this.src='${DEFAULT_FALLBACK_COVER}'" />
                    </div>
                    <span class="artist-shelf-name">${artist.name}</span>
                    <span class="artist-shelf-genre">${artist.genre || 'Artist'}</span>
                  </div>
                `).join('')}
              </div>
            </section>

            <!-- 4. SECTION D: Recently Played (Moved Underneath Selected Artists, Borderless Style + View All) -->
            ${renderRecentlyPlayedShelf()}

            <!-- 5. SECTION E: Recommended Music Videos -->
            <section class="home-section-flat">
              <div class="flat-section-header">
                <div>
                  <span class="section-eyebrow-txt">Listen & Watch</span>
                  <h2 class="flat-section-title">Recommended Music Videos</h2>
                </div>
              </div>
              ${renderVideosShelf(homeFeed.recommendedVideos)}
            </section>
          `}
        </div>
      </div>
    `;
  }

  function renderAndBind() {
    container.innerHTML = buildHtml();
    attachEvents();
  }

  function playFromPool(track, pool, explicitIndex = null) {
    if (!track) return;
    if (Array.isArray(pool) && pool.length > 0) {
      let idx = (typeof explicitIndex === 'number' && explicitIndex >= 0 && explicitIndex < pool.length)
        ? explicitIndex
        : pool.indexOf(track);
      if (idx < 0 && track.id) {
        idx = pool.findIndex(t => t && t.id === track.id);
      }
      const isDev = track.source === 'device' || track.isDeviceTrack;
      audioEngine.setQueue(pool, Math.max(0, idx), true, isDev ? 'device' : 'youtube');
      if (onOpenPlayer) onOpenPlayer();
    } else if (onSelectTrack) {
      onSelectTrack(track);
    }
  }

  function attachEvents() {
    container.querySelector('#btn-open-user-profile')?.addEventListener('click', () => {
      if (onOpenProfile) onOpenProfile();
    });

    container.querySelector('#btn-toggle-network')?.addEventListener('click', (e) => {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('melo-toast', {
        detail: { message: networkService.isOnline ? 'Online' : 'Offline' }
      }));
    });

    // Mood filter chips
    container.querySelectorAll('.mood-filter-chip').forEach(btn => {
      btn.addEventListener('click', async () => {
        const nextMood = btn.dataset.mood;
        if (nextMood === activeMood) return;
        activeMood = nextMood;
        if (activeMood !== 'All') {
          isMoodLoading = true;
          renderAndBind();
          moodTracks = await homeFeedService.getMoodFeed(activeMood);
          isMoodLoading = false;
        }
        renderAndBind();
      });
    });

    // Mood track rows
    container.querySelectorAll('.flat-track-row[data-mood-idx]').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more')) return;
        const idx = parseInt(row.dataset.moodIdx, 10);
        if (moodTracks[idx]) playFromPool(moodTracks[idx], moodTracks, idx);
      });
    });
    container.querySelectorAll('.btn-mood-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.moodIdx, 10);
        if (moodTracks[idx]) showTrackActionMenu(moodTracks[idx], { audioEngine });
      });
    });

    // Quick Picks
    container.querySelectorAll('.yt-qp-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more')) return;
        const idx = parseInt(row.dataset.qpIdx, 10);
        if (!Number.isNaN(idx) && homeFeed.quickPicks[idx]) {
          playFromPool(homeFeed.quickPicks[idx], homeFeed.quickPicks, idx);
        }
      });
    });
    container.querySelectorAll('.btn-qp-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.qpIdx, 10);
        if (homeFeed.quickPicks[idx]) showTrackActionMenu(homeFeed.quickPicks[idx], { audioEngine });
      });
    });

    bindSwipePlayNext(
      container,
      '.flat-track-row[data-mood-idx]',
      (row) => {
        if (row.dataset.moodIdx !== undefined) {
          return moodTracks[parseInt(row.dataset.moodIdx, 10)];
        }
        return null;
      },
      { audioEngine }
    );

    // Top Hits
    container.querySelectorAll('.flat-media-item[data-hit-idx]').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more')) return;
        const idx = parseInt(item.dataset.hitIdx, 10);
        if (homeFeed.topHits[idx]) playFromPool(homeFeed.topHits[idx], homeFeed.topHits, idx);
      });
    });
    container.querySelectorAll('.btn-hit-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.hitIdx, 10);
        if (homeFeed.topHits[idx]) showTrackActionMenu(homeFeed.topHits[idx], { audioEngine });
      });
    });

    // Recently Played Shelf + View All
    attachRecentSectionEvents(container.querySelector('#home-recent-section'));

    // Recommended Videos
    container.querySelectorAll('.flat-media-item[data-vid-idx]').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more')) return;
        const idx = parseInt(item.dataset.vidIdx, 10);
        if (homeFeed.recommendedVideos[idx]) playFromPool(homeFeed.recommendedVideos[idx], homeFeed.recommendedVideos, idx);
      });
    });
    container.querySelectorAll('.btn-vid-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.vidIdx, 10);
        if (homeFeed.recommendedVideos[idx]) showTrackActionMenu(homeFeed.recommendedVideos[idx], { audioEngine });
      });
    });

    // Artists shelf & spotlight/focus links
    container.querySelectorAll('.artist-shelf-item').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.artistIdx, 10);
        if (userArtists[idx] && onOpenArtist) onOpenArtist(userArtists[idx]);
      });
    });

    container.querySelector('#btn-spotlight-artist')?.addEventListener('click', (e) => {
      const name = e.currentTarget.dataset.artist;
      const found = userArtists.find(a => a.name.toLowerCase() === name.toLowerCase()) || { name, genre: 'Artist' };
      if (onOpenArtist) onOpenArtist(found);
    });

    container.querySelector('#btn-focus-artist')?.addEventListener('click', (e) => {
      const name = e.currentTarget.dataset.artist;
      const found = userArtists.find(a => a.name.toLowerCase() === name.toLowerCase()) || { name, genre: 'Artist' };
      if (onOpenArtist) onOpenArtist(found);
    });

    // Edit artists (opens full-page desktop-parity Manage Artists screen)
    container.querySelector('#btn-home-edit-artists')?.addEventListener('click', () => {
      if (onOpenManageArtists) onOpenManageArtists();
    });
  }

  async function loadLiveFeed(force = false, priorityArtists = []) {
    if (!navigator.onLine) {
      isFeedLoading = false;
      return;
    }
    try {
      const live = await homeFeedService.getHomeFeed(favoriteArtistIds, force, priorityArtists);
      // Do not rebuild Home DOM behind the animated launch splash mid-choreography
      if (typeof window !== 'undefined' && window.__museSplashDonePromise) {
        await window.__museSplashDonePromise;
      }
      homeFeed = live;
      isFeedLoading = false;
      if (activeMood === 'All' && container.querySelector('#view-home')) {
        renderAndBind();
      }
    } catch (e) {
      isFeedLoading = false;
    }
  }

  renderAndBind();
  loadLiveFeed(false);

  const unsubscribeNetwork = networkService.subscribe(({ isOnline: netOnline }) => {
    if (isOnline !== netOnline) {
      isOnline = netOnline;
      const netBtn = container.querySelector('#btn-toggle-network');
      if (netBtn) {
        netBtn.className = `btn-circle-nav compact ${isOnline ? 'online-wifi' : 'offline-wifi'}`;
        netBtn.innerHTML = isOnline ? Icons.wifi(16) : Icons.wifiOff(16);
      }
      const banner = container.querySelector('#offline-banner');
      if (banner) banner.style.display = isOnline ? 'none' : 'flex';
      if (isOnline) loadLiveFeed(false);
    }
  });

  const unsubscribeAuth = authService.subscribe((user, profile) => {
    if (profile) {
      userProfile = profile;
      const nameEl = container.querySelector('.home-greeting-name');
      if (nameEl) nameEl.textContent = (profile.name || 'Listener').split(' ')[0];
      const avatarCircle = container.querySelector('.user-avatar-circle');
      if (avatarCircle) {
        avatarCircle.innerHTML = profile.photoURL
          ? `<img src="${profile.photoURL}" alt="${profile.name}" class="user-avatar-img" />`
          : (profile.name || 'M')[0].toUpperCase();
      }
    }
  });

  function attachRecentSectionEvents(sectionRoot) {
    if (!sectionRoot) return;
    sectionRoot.querySelector('#btn-recent-view-all')?.addEventListener('click', () => {
      if (onOpenRecent) onOpenRecent();
    });
    sectionRoot.querySelectorAll('.flat-media-item[data-recent-idx]').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more')) return;
        const idx = parseInt(item.dataset.recentIdx, 10);
        const recent = Storage.getRecentHistory();
        if (recent[idx]) playFromPool(recent[idx], [recent[idx]], 0);
      });
    });
    sectionRoot.querySelectorAll('.btn-recent-shelf-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.recentIdx, 10);
        const recent = Storage.getRecentHistory();
        if (recent[idx]) showTrackActionMenu(recent[idx], { audioEngine });
      });
    });
  }

  const onRecentChanged = () => {
    if (activeMood === 'All' && container.querySelector('#view-home')) {
      const existing = container.querySelector('#home-recent-section');
      const temp = document.createElement('div');
      temp.innerHTML = renderRecentlyPlayedShelf();
      const next = temp.firstElementChild;
      if (existing && next) {
        existing.replaceWith(next);
        attachRecentSectionEvents(next);
      } else if (!existing && next) {
        // Insert directly above Recommended Music Videos (last section)
        const body = container.querySelector('#home-feed-body');
        const sections = body?.querySelectorAll('.home-section-flat');
        if (sections && sections.length > 0) {
          sections[sections.length - 1].insertAdjacentElement('beforebegin', next);
          attachRecentSectionEvents(next);
        }
      } else if (existing && !next) {
        existing.remove();
      }
    }
  };

  const unsubscribeUpdate = updateService.subscribe((next) => {
    updateInfo = next;
    const btn = container.querySelector('#btn-open-user-profile');
    if (btn) {
      btn.title = next.hasUpdate ? `Update available (v${next.version})` : 'Open Profile';
      const existingDot = btn.querySelector('.profile-update-badge-dot');
      if (next.hasUpdate && !existingDot) {
        const dot = document.createElement('span');
        dot.className = 'profile-update-badge-dot';
        dot.title = `New update available (v${next.version})`;
        btn.appendChild(dot);
      } else if (!next.hasUpdate && existingDot) {
        existingDot.remove();
      }
    }
  });

  window.addEventListener('melo-recent-changed', onRecentChanged);

  container._cleanupHome = () => {
    unsubscribeNetwork?.();
    unsubscribeAuth?.();
    unsubscribeUpdate?.();
    window.removeEventListener('melo-recent-changed', onRecentChanged);
  };
}
