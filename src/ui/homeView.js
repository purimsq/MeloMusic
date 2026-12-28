// View 4: Cardless Spotify + YouTube Music Mobile Home Page (Exact Desktop Section Parity)
import { Icons } from './icons.js';
import { Storage } from '../services/storage.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { networkService } from '../services/networkService.js';
import { authService } from '../services/authService.js';
import { homeFeedService } from '../services/homeFeedService.js';
import { updateService } from '../services/updateService.js';
import { shareService } from '../services/shareService.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { showTrackActionMenu, bindSwipePlayNext, renderAvatarContentHtml } from '../utils/uiHelpers.js';

const MOOD_CHIPS = ['All', 'Energize', 'Workout', 'Relax', 'Focus', 'Commute', 'Party'];

export function renderHomeView(container, {
  audioEngine,
  onSelectTrack,
  onOpenRecent,
  onOpenNotifications,
  onOpenMixStudio,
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
  let unreadNotifCount = Number(shareService.getState().unreadCount) || 0;
  let activeMood = 'All';
  let moodTracks = [];
  let isMoodLoading = false;
  const userBaseKey = userArtists.map(a => a.id).join('|');
  const existingCached =
    homeFeedService.cachedFeed &&
    homeFeedService.cachedFeed.isLive &&
    homeFeedService.cachedBaseKey === userBaseKey
      ? homeFeedService.cachedFeed
      : null;

  let homeFeed = existingCached;
  let isFeedLoading = !existingCached && isOnline && navigator.onLine;
  let isSlowConnection = false;
  let isRetryingFeed = false;
  let shakeBadgeOnce = false;
  let feedLoadError = (!existingCached && (!isOnline || !navigator.onLine)) ? 'offline' : null;
  let localShelvesReady = Boolean(existingCached || !isFeedLoading);
  let slowStatusTimer = null;
  let loadSeq = 0;
  const revealTimers = new Set();

  function trackTimer(fn, ms) {
    const id = setTimeout(() => {
      revealTimers.delete(id);
      fn();
    }, ms);
    revealTimers.add(id);
    return id;
  }

  function clearRevealTimers() {
    revealTimers.forEach((id) => clearTimeout(id));
    revealTimers.clear();
  }

  function renderLazyCoverImg(src, alt, className = '') {
    const safeSrc = escapeAttr(src || DEFAULT_FALLBACK_COVER);
    const safeAlt = escapeAttr(alt || '');
    return `<img class="${className ? `${className} ` : ''}muse-lazy-img" src="${safeSrc}" alt="${safeAlt}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />`;
  }

  function renderLazyTextBlock(titleHtml, subHtml, { centered = false } = {}) {
    return `
      <div class="muse-text-slot ${centered ? 'is-centered' : ''}">
        <div class="muse-text-real">${titleHtml}${subHtml}</div>
        <div class="muse-text-skel" aria-hidden="true">
          <span class="muse-skel home-skel-line" style="width: ${centered ? '72%' : '76%'}; height: 11px;"></span>
          <span class="muse-skel home-skel-line" style="width: ${centered ? '48%' : '52%'}; height: 9px;"></span>
        </div>
      </div>
    `;
  }

  function hydrateLoadedImages(root, { immediate = false } = {}) {
    if (!root) return;
    const cards = Array.from(root.querySelectorAll('.muse-card-reveal'));
    if (cards.length === 0) {
      root.querySelectorAll('img.muse-lazy-img').forEach((img) => {
        const markReady = () => img.classList.add('is-loaded');
        if (img.complete && img.naturalWidth > 0) markReady();
        else img.addEventListener('load', markReady, { once: true });
      });
      return;
    }

    cards.forEach((card, idx) => {
      const img = card.querySelector('img.muse-lazy-img');
      let minDelayElapsed = immediate;
      let imgDecoded = !img || (img.complete && img.naturalWidth > 0);

      const tryRevealCover = () => {
        if (minDelayElapsed && imgDecoded && img) {
          img.classList.add('is-loaded');
        }
      };

      if (img && !imgDecoded) {
        const markImgDone = () => {
          imgDecoded = true;
          tryRevealCover();
        };
        img.addEventListener('load', markImgDone, { once: true });
        img.addEventListener('error', markImgDone, { once: true });
      }

      if (immediate) {
        card.classList.add('is-card-ready');
        tryRevealCover();
        return;
      }

      // Slower organic variable pacing, with an extra natural tail for selected tracks
      const jitterOffset = (idx * 263) % 520;
      const slowTailBonus = (idx % 4 === 2 || idx % 5 === 3) ? (420 + ((idx * 137) % 480)) : 0;
      const baseDelay = 340 + (idx * 175) + jitterOffset + slowTailBonus;
      trackTimer(() => {
        card.classList.add('is-card-ready');
        minDelayElapsed = true;
        tryRevealCover();
      }, baseDelay);
    });
  }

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
            <div class="yt-qp-row muse-card-reveal ${isCurrent ? 'is-active' : ''}" data-qp-idx="${idx}">
              <div class="yt-qp-thumb muse-skel muse-lazy-box">
                ${renderLazyCoverImg(getTrackArtworkUrl(t), t.title)}
              </div>
              <div class="yt-qp-meta">
                ${renderLazyTextBlock(
                  `<span class="yt-qp-title">${t.title}</span>`,
                  `<span class="yt-qp-artist">${subLine}</span>`
                )}
              </div>
              ${durText ? `<span class="yt-qp-dur muse-card-fade">${durText}</span>` : ''}
              <button type="button" class="btn-flat-more btn-qp-more muse-card-fade" data-qp-idx="${idx}" title="More options">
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
          <div class="flat-media-item muse-card-reveal" data-hit-idx="${idx}">
            <div class="flat-media-art square muse-skel">
              ${renderLazyCoverImg(getTrackArtworkUrl(t), t.title)}
              ${durText ? `<span class="flat-art-duration muse-card-fade">${durText}</span>` : ''}
            </div>
            <div class="flat-media-caption-row">
              <div class="flat-media-text">
                ${renderLazyTextBlock(
                  `<span class="flat-media-title">${t.title}</span>`,
                  `<span class="flat-media-sub">${t.artist}</span>`
                )}
              </div>
              <button type="button" class="btn-flat-more btn-hit-more muse-card-fade" data-hit-idx="${idx}" title="More options">
                ${Icons.moreVertical(14)}
              </button>
            </div>
          </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function renderSelectedArtistsInnerHtml() {
    if (!localShelvesReady) {
      return `
        <div class="artists-circular-shelf" style="overflow: hidden;" aria-hidden="true">
          ${[1, 2, 3, 4].map(() => `
            <div class="artist-shelf-item" style="pointer-events: none;">
              <div class="artist-shelf-ring muse-skel" style="border-color: transparent;"></div>
              <div class="muse-skel home-skel-line" style="width: 68%; height: 10px;"></div>
              <div class="muse-skel home-skel-line" style="width: 46%; height: 8px;"></div>
            </div>
          `).join('')}
        </div>
      `;
    }
    return `
      <div class="artists-circular-shelf">
        ${userArtists.map((artist, idx) => `
          <div class="artist-shelf-item muse-card-reveal" data-artist-idx="${idx}">
            <div class="artist-shelf-ring muse-skel">
              ${renderLazyCoverImg(artist.photo || DEFAULT_FALLBACK_COVER, artist.name)}
            </div>
            ${renderLazyTextBlock(
              `<span class="artist-shelf-name">${artist.name}</span>`,
              `<span class="artist-shelf-genre">${artist.genre || 'Artist'}</span>`,
              { centered: true }
            )}
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderRecentlyPlayedInnerHtml(recentList) {
    if (!localShelvesReady) {
      return renderTopHitsSkeletonShelf();
    }
    return `
      <div class="flat-horizontal-shelf">
        ${recentList.slice(0, 12).map((t, idx) => {
          const durText = getDurationLabel(t);
          return `
          <div class="flat-media-item muse-card-reveal" data-recent-idx="${idx}">
            <div class="flat-media-art square muse-skel">
              ${renderLazyCoverImg(getTrackArtworkUrl(t), t.title)}
              ${durText ? `<span class="flat-art-duration muse-card-fade">${durText}</span>` : ''}
            </div>
            <div class="flat-media-caption-row">
              <div class="flat-media-text">
                ${renderLazyTextBlock(
                  `<span class="flat-media-title">${t.title}</span>`,
                  `<span class="flat-media-sub">${t.artist}</span>`
                )}
              </div>
              <button type="button" class="btn-flat-more btn-recent-shelf-more muse-card-fade" data-recent-idx="${idx}" title="More options">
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
        <div id="home-recent-slot">
          ${renderRecentlyPlayedInnerHtml(recent)}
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
          <div class="flat-media-item wide muse-card-reveal" data-vid-idx="${idx}">
            <div class="flat-media-art wide muse-skel">
              ${renderLazyCoverImg(getTrackArtworkUrl(v), v.title)}
              <span class="flat-video-tag muse-card-fade">VIDEO</span>
              ${durText ? `<span class="flat-art-duration muse-card-fade">${durText}</span>` : ''}
            </div>
            <div class="flat-media-caption-row">
              <div class="flat-media-text">
                ${renderLazyTextBlock(
                  `<span class="flat-media-title">${v.title}</span>`,
                  `<span class="flat-media-sub">${v.artist} • ${v.views || 'Official Video'}</span>`
                )}
              </div>
              <button type="button" class="btn-flat-more btn-vid-more muse-card-fade" data-vid-idx="${idx}" title="More options">
                ${Icons.moreVertical(14)}
              </button>
            </div>
          </div>
          `;
        }).join('')}
      </div>
    `;
  }

  async function loadActiveMood(moodName) {
    feedLoadError = null;
    if (!navigator.onLine || !isOnline) {
      moodTracks = [];
      isMoodLoading = false;
      feedLoadError = 'offline';
      renderAndBind();
      return;
    }
    isMoodLoading = true;
    renderAndBind({ immediate: false });
    try {
      moodTracks = await homeFeedService.getMoodFeed(moodName);
    } catch {
      moodTracks = [];
      feedLoadError = 'weak';
    }
    isMoodLoading = false;
    if (activeMood === moodName && container.querySelector('#view-home')) {
      renderAndBind({ immediate: false });
    }
  }

  function renderMoodBody() {
    if (isMoodLoading) {
      return `
        <section class="home-section-flat" aria-hidden="true">
          <div class="flat-section-header">
            <div style="display: flex; flex-direction: column; gap: 6px; width: 100%;">
              <div class="muse-skel home-skel-line" style="width: 24%; height: 9px;"></div>
              <div class="muse-skel home-skel-line" style="width: 48%; height: 15px;"></div>
            </div>
          </div>
          <div class="flat-track-list" style="margin-top: 4px;">
            ${[1, 2, 3, 4, 5, 6].map(() => `
              <div class="flat-track-row" style="pointer-events: none;">
                <div class="muse-skel" style="width: 46px; height: 46px; border-radius: 7px; flex-shrink: 0;"></div>
                <div class="flat-row-info" style="gap: 6px;">
                  <div class="muse-skel home-skel-line" style="width: 62%; height: 12px;"></div>
                  <div class="muse-skel home-skel-line" style="width: 38%; height: 10px;"></div>
                </div>
              </div>
            `).join('')}
          </div>
        </section>
      `;
    }

    if (!moodTracks || moodTracks.length === 0) {
      return renderHomeNetworkErrorHtml();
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
            <div class="flat-track-row muse-card-reveal" data-mood-idx="${idx}">
              <div class="flat-row-thumb muse-skel muse-lazy-box">
                ${renderLazyCoverImg(getTrackArtworkUrl(t), t.title)}
              </div>
              <div class="flat-row-info">
                ${renderLazyTextBlock(
                  `<span class="flat-row-title">${t.title}</span>`,
                  `<span class="flat-row-sub">${[t.artist, durText].filter(Boolean).join(' • ')}</span>`
                )}
              </div>
              <button type="button" class="btn-flat-more btn-mood-more muse-card-fade" data-mood-idx="${idx}" title="More options">
                ${Icons.moreVertical(15)}
              </button>
            </div>
            `;
          }).join('')}
        </div>
      </section>
    `;
  }

  function formatHeaderName(rawName) {
    return String(rawName || 'Listener').trim() || 'Listener';
  }

  function getHeaderInitials(rawName) {
    const chars = Array.from(String(rawName || 'M').trim());
    return chars[0] ? chars[0].toUpperCase() : 'M';
  }

  function escapeAttr(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderQuickPicksSkeletonRows() {
    return `
      <div class="yt-quick-picks-shelf" style="overflow: hidden;" aria-hidden="true">
        ${[1, 2, 3, 4, 5, 6].map(() => `
          <div class="yt-qp-row" style="pointer-events: none;">
            <div class="yt-qp-thumb muse-skel"></div>
            <div class="yt-qp-meta" style="gap: 6px;">
              <div class="muse-skel home-skel-line" style="width: 72%; height: 12px;"></div>
              <div class="muse-skel home-skel-line" style="width: 48%; height: 10px;"></div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderTopHitsSkeletonShelf() {
    return `
      <div class="flat-horizontal-shelf" style="overflow: hidden;" aria-hidden="true">
        ${[1, 2, 3].map(() => `
          <div class="flat-media-item" style="pointer-events: none;">
            <div class="flat-media-art square muse-skel"></div>
            <div class="flat-media-text" style="gap: 5px;">
              <div class="muse-skel home-skel-line" style="width: 78%; height: 11px;"></div>
              <div class="muse-skel home-skel-line" style="width: 50%; height: 9px;"></div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderVideosSkeletonShelf() {
    return `
      <div class="flat-horizontal-shelf" style="overflow: hidden;" aria-hidden="true">
        ${[1, 2].map(() => `
          <div class="flat-media-item wide" style="pointer-events: none;">
            <div class="flat-media-art wide muse-skel"></div>
            <div class="flat-media-text" style="gap: 5px;">
              <div class="muse-skel home-skel-line" style="width: 74%; height: 11px;"></div>
              <div class="muse-skel home-skel-line" style="width: 48%; height: 9px;"></div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderHomeNetworkErrorHtml() {
    const isOfflineErr = feedLoadError === 'offline' || !isOnline || !navigator.onLine;
    return `
      <div class="home-network-empty-stage" id="home-network-error-panel">
        <div class="home-network-icon-badge ${isOfflineErr ? 'is-offline' : 'is-weak'} ${shakeBadgeOnce ? 'is-shake' : ''}">
          ${isOfflineErr ? Icons.wifiOff(28) : Icons.alertCircle(28)}
        </div>
        <h3 class="home-network-title">${isOfflineErr ? 'You appear to be offline' : 'Weak connection'}</h3>
        <p class="home-network-sub">
          ${isOfflineErr
            ? 'Your connection dropped before your personalized feed could load. Reconnect and tap Retry.'
            : 'The network seems unstable or timed out while loading your feed. Check your connection and try again.'}
        </p>
        <div class="home-network-actions">
          <button type="button" class="btn-black-pill home-retry-btn ${isRetryingFeed ? 'is-retrying' : ''}" id="btn-retry-home-feed" ${isRetryingFeed ? 'disabled aria-busy="true"' : ''}>
            <span class="home-retry-icon">${Icons.sync(15)}</span>
            <span>${isRetryingFeed ? 'Retrying...' : 'Retry'}</span>
          </button>
        </div>
      </div>
    `;
  }

  function buildHtml() {
    const greeting = getGreeting();
    const displayName = formatHeaderName(userProfile.name);
    const initials = getHeaderInitials(userProfile.name);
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
              <h1 class="home-greeting-name compact" title="${escapeAttr(displayName)}">${escapeAttr(displayName)}</h1>
            </div>
          </div>

          <div class="home-top-right-group">
            <button type="button" class="btn-circle-nav compact home-notif-btn home-notif-standalone" id="btn-open-notifications"
                    title="Notifications">
              ${Icons.bell(16)}
              <span class="home-notif-badge ${unreadNotifCount > 0 ? 'visible' : ''}" id="home-notif-badge">${unreadNotifCount > 9 ? '9+' : (unreadNotifCount || '')}</span>
            </button>

            <div class="home-top-actions compact home-right-capsule">
              <button type="button" class="btn-circle-nav compact home-wifi-pill ${isOnline ? 'online-wifi' : 'offline-wifi'}" id="btn-toggle-network"
                      title="${isOnline ? 'Online' : 'Offline'}">
                ${isOnline ? Icons.wifi(15) : Icons.wifiOff(15)}
              </button>
              <button type="button" class="home-profile-avatar-btn" id="btn-open-user-profile" title="${updateInfo.hasUpdate ? `Update available (v${updateInfo.version})` : 'Open Profile'}">
                <div class="user-avatar-circle compact">
                  ${renderAvatarContentHtml(userProfile.photoURL, userProfile.name || displayName, 'user-avatar-img')}
                </div>
                ${updateInfo.hasUpdate ? `<span class="profile-update-badge-dot" title="New update available (v${updateInfo.version})"></span>` : ''}
              </button>
            </div>
          </div>
        </header>

        <!-- Offline Inline Strip -->
        <div class="offline-inline-strip" id="offline-banner" style="display: ${(!isOnline && !(!homeFeed && !isFeedLoading && feedLoadError)) ? 'flex' : 'none'};">
          <span>Offline Mode • Cached & device tracks</span>
          ${Icons.wifiOff(14)}
        </div>

        <!-- Compact Mood Filter Chips (All first, Mix glowing pill second, then moods) -->
        <div class="mood-chips-bar compact" id="home-mood-chips">
          ${MOOD_CHIPS.map((chip, idx) => `
            <button type="button" class="mood-filter-chip compact ${activeMood === chip ? 'active' : ''}" data-mood="${chip}">
              ${chip}
            </button>${idx === 0 ? `
            <button type="button" class="mood-filter-chip compact home-mix-studio-pill" id="btn-home-mix-studio" title="Create Party or Vibe Mix">
              Mix
            </button>` : ''}
          `).join('')}
        </div>

        <!-- Scrollable Feed Content -->
        <div class="home-feed-body compact" id="home-feed-body">
          ${activeMood !== 'All'
            ? renderMoodBody()
            : (!homeFeed && !isFeedLoading && feedLoadError)
            ? renderHomeNetworkErrorHtml()
            : `
            <div class="home-slow-hint ${isSlowConnection ? 'visible' : ''}" id="home-feed-loading-label">
              Connection looks slow — still loading your mix...
            </div>
            <div class="home-feed-sections-wrap">
            <!-- 1. SECTION A: Quick Picks First (In-place skeleton -> lazy image reveal) -->
            <section class="home-section-flat">
              <div class="flat-section-header" id="home-qp-header">
                <div>
                  <span class="section-eyebrow-txt">Personalized for You</span>
                  <div class="section-heading-with-spotlight">
                    <h2 class="flat-section-title">Quick Picks</h2>
                    ${homeFeed?.isSpotlight && homeFeed?.spotlightArtist ? `
                      <span class="spotlight-text-inline">
                        Spotlight on
                        <button type="button" class="spotlight-artist-link" id="btn-spotlight-artist" data-artist="${homeFeed.spotlightArtist.replace(/"/g, '&quot;')}">
                          ${homeFeed.spotlightArtist}
                        </button>
                      </span>
                    ` : ''}
                  </div>
                </div>
              </div>
              <div id="home-qp-slot">
                ${(homeFeed?.quickPicks && homeFeed.quickPicks.length > 0)
                  ? renderQuickPicksShelf(homeFeed.quickPicks)
                  : renderQuickPicksSkeletonRows()}
              </div>
            </section>

            <!-- 2. SECTION B: Top Songs & Video Hits -->
            <section class="home-section-flat">
              <div class="flat-section-header" id="home-hits-header">
                <div>
                  <span class="section-eyebrow-txt">From Your Selection</span>
                  <h2 class="flat-section-title">Top Songs & Video Hits</h2>
                  ${homeFeed?.isFocus && homeFeed?.focusArtist ? `
                    <p class="focus-text-sub">
                      Today's focus is
                      <button type="button" class="focus-artist-link" id="btn-focus-artist" data-artist="${homeFeed.focusArtist.replace(/"/g, '&quot;')}">
                        ${homeFeed.focusArtist}
                      </button>
                    </p>
                  ` : ''}
                </div>
              </div>
              <div id="home-hits-slot">
                ${(homeFeed?.topHits && homeFeed.topHits.length > 0)
                  ? renderTopHitsShelf(homeFeed.topHits)
                  : renderTopHitsSkeletonShelf()}
              </div>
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
              <div id="home-artists-slot">
                ${renderSelectedArtistsInnerHtml()}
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
              <div id="home-videos-slot">
                ${(homeFeed?.recommendedVideos && homeFeed.recommendedVideos.length > 0)
                  ? renderVideosShelf(homeFeed.recommendedVideos)
                  : renderVideosSkeletonShelf()}
              </div>
            </section>
            </div>
          `}
        </div>
      </div>
    `;
  }

  function attachQuickPicksEvents(root = container) {
    if (!root) return;
    root.querySelectorAll('.yt-qp-row[data-qp-idx]').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more')) return;
        const idx = parseInt(row.dataset.qpIdx, 10);
        if (!Number.isNaN(idx) && homeFeed?.quickPicks?.[idx]) {
          playFromPool(homeFeed.quickPicks[idx], homeFeed.quickPicks, idx);
        }
      });
    });
    root.querySelectorAll('.btn-qp-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.qpIdx, 10);
        if (homeFeed?.quickPicks?.[idx]) showTrackActionMenu(homeFeed.quickPicks[idx], { audioEngine });
      });
    });
    bindSwipePlayNext(
      root,
      '.yt-qp-row[data-qp-idx]',
      (row) => {
        const idx = parseInt(row.dataset.qpIdx, 10);
        return !Number.isNaN(idx) ? homeFeed?.quickPicks?.[idx] : null;
      },
      { audioEngine }
    );
  }

  function attachTopHitsEvents(root = container) {
    if (!root) return;
    root.querySelectorAll('.flat-media-item[data-hit-idx]').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more')) return;
        const idx = parseInt(item.dataset.hitIdx, 10);
        if (homeFeed?.topHits?.[idx]) playFromPool(homeFeed.topHits[idx], homeFeed.topHits, idx);
      });
    });
    root.querySelectorAll('.btn-hit-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.hitIdx, 10);
        if (homeFeed?.topHits?.[idx]) showTrackActionMenu(homeFeed.topHits[idx], { audioEngine });
      });
    });
  }

  function attachVideosEvents(root = container) {
    if (!root) return;
    root.querySelectorAll('.flat-media-item[data-vid-idx]').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more')) return;
        const idx = parseInt(item.dataset.vidIdx, 10);
        if (homeFeed?.recommendedVideos?.[idx]) playFromPool(homeFeed.recommendedVideos[idx], homeFeed.recommendedVideos, idx);
      });
    });
    root.querySelectorAll('.btn-vid-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.vidIdx, 10);
        if (homeFeed?.recommendedVideos?.[idx]) showTrackActionMenu(homeFeed.recommendedVideos[idx], { audioEngine });
      });
    });
  }

  function attachArtistsEvents(root = container) {
    if (!root) return;
    root.querySelectorAll('.artist-shelf-item[data-artist-idx]').forEach(el => {
      el.addEventListener('click', () => {
        const idx = parseInt(el.dataset.artistIdx, 10);
        if (userArtists[idx] && onOpenArtist) onOpenArtist(userArtists[idx]);
      });
    });
  }

  function renderAndBind({ immediate = Boolean(existingCached && localShelvesReady) } = {}) {
    clearRevealTimers();
    container.innerHTML = buildHtml();
    hydrateLoadedImages(container, { immediate });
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

    container.querySelector('#btn-open-notifications')?.addEventListener('click', () => {
      if (onOpenNotifications) onOpenNotifications();
    });

    container.querySelector('#btn-toggle-network')?.addEventListener('click', (e) => {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent('melo-toast', {
        detail: { message: networkService.isOnline ? 'Online' : 'Offline' }
      }));
    });

    container.querySelector('#btn-home-mix-studio')?.addEventListener('click', () => {
      if (onOpenMixStudio) onOpenMixStudio();
    });

    // Mood filter chips
    container.querySelectorAll('.mood-filter-chip[data-mood]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMood = btn.dataset.mood;
        if (!nextMood || nextMood === activeMood) return;
        activeMood = nextMood;
        if (activeMood !== 'All') {
          loadActiveMood(activeMood);
          return;
        }
        renderAndBind({ immediate: Boolean(homeFeed && localShelvesReady) });
        if (!homeFeed && !isFeedLoading && !feedLoadError) {
          scheduleLocalShelvesReveal();
          loadLiveFeed(false);
        }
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

    attachQuickPicksEvents(container.querySelector('#home-qp-slot') || container);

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

    attachTopHitsEvents(container.querySelector('#home-hits-slot') || container);

    // Recently Played Shelf + View All
    attachRecentSectionEvents(container.querySelector('#home-recent-section'));

    attachVideosEvents(container.querySelector('#home-videos-slot') || container);

    attachArtistsEvents(container.querySelector('#home-artists-slot') || container);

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

    container.querySelector('#btn-retry-home-feed')?.addEventListener('click', () => {
      if (isRetryingFeed) return;
      isRetryingFeed = true;
      shakeBadgeOnce = false;
      const retryBtn = container.querySelector('#btn-retry-home-feed');
      if (retryBtn) {
        retryBtn.classList.add('is-retrying');
        retryBtn.disabled = true;
        retryBtn.setAttribute('aria-busy', 'true');
        const lbl = retryBtn.querySelector('span:last-child');
        if (lbl) lbl.textContent = 'Retrying...';
      }

      trackTimer(() => {
        if (!container.querySelector('#view-home')) return;
        const canConnect = Boolean(isOnline && navigator.onLine);
        isRetryingFeed = false;

        if (!canConnect) {
          shakeBadgeOnce = true;
          renderAndBind();
          trackTimer(() => { shakeBadgeOnce = false; }, 500);
          window.dispatchEvent(new CustomEvent('melo-toast', {
            detail: { message: 'Still offline — reconnect and try again', isSuccess: false }
          }));
          return;
        }

        feedLoadError = null;
        if (activeMood !== 'All') {
          loadActiveMood(activeMood);
          return;
        }
        isFeedLoading = true;
        isSlowConnection = false;
        localShelvesReady = false;
        renderAndBind({ immediate: false });
        scheduleLocalShelvesReveal();
        loadLiveFeed(true);
      }, 480);
    });
  }

  function scheduleLocalShelvesReveal() {
    if (localShelvesReady) return;
    trackTimer(() => {
      if (localShelvesReady || !container.querySelector('#view-home') || activeMood !== 'All') return;
      localShelvesReady = true;
      const artSlot = container.querySelector('#home-artists-slot');
      if (artSlot) {
        artSlot.innerHTML = renderSelectedArtistsInnerHtml();
        attachArtistsEvents(artSlot);
        hydrateLoadedImages(artSlot, { immediate: false });
      }
      const recSlot = container.querySelector('#home-recent-slot');
      if (recSlot) {
        const recent = Storage.getRecentHistory();
        recSlot.innerHTML = renderRecentlyPlayedInnerHtml(recent);
        attachRecentSectionEvents(container.querySelector('#home-recent-section'));
        hydrateLoadedImages(recSlot, { immediate: false });
      }
    }, 620);
  }

  async function loadLiveFeed(force = false, priorityArtists = []) {
    const seq = ++loadSeq;
    clearTimeout(slowStatusTimer);

    if (!navigator.onLine || !isOnline) {
      isFeedLoading = false;
      isSlowConnection = false;
      if (!homeFeed) {
        feedLoadError = 'offline';
        renderAndBind();
      }
      return;
    }

    isFeedLoading = true;
    feedLoadError = null;
    isSlowConnection = false;

    slowStatusTimer = setTimeout(() => {
      if (seq !== loadSeq || !isFeedLoading) return;
      isSlowConnection = true;
      const lbl = container.querySelector('#home-feed-loading-label');
      if (lbl) {
        lbl.textContent = 'Connection looks slow — still loading your mix...';
        lbl.classList.add('visible');
      }
    }, 4500);

    try {
      const patchSectionInPlace = (sectionName, payload) => {
        if (seq !== loadSeq || activeMood !== 'All' || !container.querySelector('#view-home')) return;
        if (!homeFeed) {
          homeFeed = { quickPicks: [], topHits: [], recommendedVideos: [], isLive: false };
        }
        if (sectionName === 'quickPicks' && Array.isArray(payload?.tracks) && payload.tracks.length > 0) {
          homeFeed.quickPicks = payload.tracks;
          homeFeed.isSpotlight = Boolean(payload.isSpotlight);
          homeFeed.spotlightArtist = payload.spotlightArtist || null;
          const slot = container.querySelector('#home-qp-slot');
          if (slot) {
            slot.innerHTML = renderQuickPicksShelf(homeFeed.quickPicks);
            hydrateLoadedImages(slot);
            attachQuickPicksEvents(slot);
          }
          const hdrSub = container.querySelector('#home-qp-header .section-heading-with-spotlight');
          if (hdrSub && homeFeed.isSpotlight && homeFeed.spotlightArtist && !hdrSub.querySelector('#btn-spotlight-artist')) {
            hdrSub.insertAdjacentHTML('beforeend', `
              <span class="spotlight-text-inline">
                Spotlight on
                <button type="button" class="spotlight-artist-link" id="btn-spotlight-artist" data-artist="${homeFeed.spotlightArtist.replace(/"/g, '&quot;')}">
                  ${homeFeed.spotlightArtist}
                </button>
              </span>
            `);
            hdrSub.querySelector('#btn-spotlight-artist')?.addEventListener('click', (e) => {
              const name = e.currentTarget.dataset.artist;
              const found = userArtists.find(a => a.name.toLowerCase() === name.toLowerCase()) || { name, genre: 'Artist' };
              if (onOpenArtist) onOpenArtist(found);
            });
          }
        } else if (sectionName === 'topHits' && Array.isArray(payload?.tracks) && payload.tracks.length > 0) {
          homeFeed.topHits = payload.tracks;
          homeFeed.isFocus = Boolean(payload.isFocus);
          homeFeed.focusArtist = payload.focusArtist || null;
          const slot = container.querySelector('#home-hits-slot');
          if (slot) {
            slot.innerHTML = renderTopHitsShelf(homeFeed.topHits);
            hydrateLoadedImages(slot);
            attachTopHitsEvents(slot);
          }
          const hdrDiv = container.querySelector('#home-hits-header > div');
          if (hdrDiv && homeFeed.isFocus && homeFeed.focusArtist && !hdrDiv.querySelector('#btn-focus-artist')) {
            hdrDiv.insertAdjacentHTML('beforeend', `
              <p class="focus-text-sub">
                Today's focus is
                <button type="button" class="focus-artist-link" id="btn-focus-artist" data-artist="${homeFeed.focusArtist.replace(/"/g, '&quot;')}">
                  ${homeFeed.focusArtist}
                </button>
              </p>
            `);
            hdrDiv.querySelector('#btn-focus-artist')?.addEventListener('click', (e) => {
              const name = e.currentTarget.dataset.artist;
              const found = userArtists.find(a => a.name.toLowerCase() === name.toLowerCase()) || { name, genre: 'Artist' };
              if (onOpenArtist) onOpenArtist(found);
            });
          }
        } else if (sectionName === 'recommendedVideos' && Array.isArray(payload?.tracks) && payload.tracks.length > 0) {
          homeFeed.recommendedVideos = payload.tracks;
          const slot = container.querySelector('#home-videos-slot');
          if (slot) {
            slot.innerHTML = renderVideosShelf(homeFeed.recommendedVideos);
            hydrateLoadedImages(slot);
            attachVideosEvents(slot);
          }
        }
      };

      const onSectionReady = (sectionName, payload) => {
        if (typeof window !== 'undefined' && window.__museSplashDonePromise) {
          window.__museSplashDonePromise.then(() => patchSectionInPlace(sectionName, payload));
        } else {
          patchSectionInPlace(sectionName, payload);
        }
      };

      const timeoutPromise = new Promise((resolve) => {
        setTimeout(() => resolve({ networkError: true, timeout: true }), 12000);
      });
      const live = await Promise.race([
        homeFeedService.getHomeFeed(favoriteArtistIds, force, priorityArtists, { onSectionReady }),
        timeoutPromise
      ]);

      if (seq !== loadSeq) return;
      clearTimeout(slowStatusTimer);

      // Do not rebuild Home DOM behind the animated launch splash mid-choreography
      if (typeof window !== 'undefined' && window.__museSplashDonePromise) {
        await window.__museSplashDonePromise;
      }

      if (live && live.isLive && !live.networkError) {
        homeFeed = live;
        feedLoadError = null;
        isFeedLoading = false;
        isSlowConnection = false;
        const slowEl = container.querySelector('#home-feed-loading-label');
        if (slowEl) slowEl.classList.remove('visible');
        // Final polish sync if any slot stayed as skeleton after fallback completion
        if (activeMood === 'All' && container.querySelector('#view-home')) {
          const qpSlot = container.querySelector('#home-qp-slot');
          if (qpSlot && !qpSlot.querySelector('.yt-qp-row[data-qp-idx]') && homeFeed.quickPicks?.length > 0) {
            qpSlot.innerHTML = renderQuickPicksShelf(homeFeed.quickPicks);
            hydrateLoadedImages(qpSlot);
            attachQuickPicksEvents(qpSlot);
          }
          const hitsSlot = container.querySelector('#home-hits-slot');
          if (hitsSlot && !hitsSlot.querySelector('.flat-media-item[data-hit-idx]') && homeFeed.topHits?.length > 0) {
            hitsSlot.innerHTML = renderTopHitsShelf(homeFeed.topHits);
            hydrateLoadedImages(hitsSlot);
            attachTopHitsEvents(hitsSlot);
          }
          const vidsSlot = container.querySelector('#home-videos-slot');
          if (vidsSlot && !vidsSlot.querySelector('.flat-media-item[data-vid-idx]') && homeFeed.recommendedVideos?.length > 0) {
            vidsSlot.innerHTML = renderVideosShelf(homeFeed.recommendedVideos);
            hydrateLoadedImages(vidsSlot);
            attachVideosEvents(vidsSlot);
          }
        }
      } else {
        const hadPartial = homeFeed && (homeFeed.quickPicks?.length > 0 || homeFeed.topHits?.length > 0);
        if (!hadPartial) {
          homeFeed = null;
          feedLoadError = (!navigator.onLine || !isOnline) ? 'offline' : 'weak';
        }
        isFeedLoading = false;
        isSlowConnection = false;
        if (activeMood === 'All' && container.querySelector('#view-home')) {
          renderAndBind();
        }
      }
    } catch (e) {
      if (seq !== loadSeq) return;
      clearTimeout(slowStatusTimer);
      isFeedLoading = false;
      isSlowConnection = false;
      const hadPartial = homeFeed && (homeFeed.quickPicks?.length > 0 || homeFeed.topHits?.length > 0);
      if (!hadPartial) {
        homeFeed = null;
        feedLoadError = (!navigator.onLine || !isOnline) ? 'offline' : 'weak';
        if (activeMood === 'All' && container.querySelector('#view-home')) {
          renderAndBind();
        }
      }
    }
  }

  renderAndBind({ immediate: Boolean(existingCached) });
  scheduleLocalShelvesReveal();
  if (!existingCached) {
    loadLiveFeed(false);
  }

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
      if (isOnline) {
        feedLoadError = null;
        if (!homeFeed) {
          isFeedLoading = true;
          renderAndBind();
        }
        loadLiveFeed(false);
      } else if (!homeFeed) {
        clearTimeout(slowStatusTimer);
        loadSeq++;
        isFeedLoading = false;
        feedLoadError = 'offline';
        renderAndBind();
      }
    }
  });

  const unsubscribeAuth = authService.subscribe((user, profile) => {
    if (profile) {
      userProfile = profile;
      const displayName = formatHeaderName(profile.name);
      const nameEl = container.querySelector('.home-greeting-name');
      if (nameEl) {
        nameEl.textContent = displayName;
        nameEl.title = displayName;
      }
      const avatarCircle = container.querySelector('.user-avatar-circle');
      if (avatarCircle) {
        avatarCircle.innerHTML = renderAvatarContentHtml(profile.photoURL, profile.name || displayName, 'user-avatar-img');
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
        hydrateLoadedImages(next, { immediate: true });
        attachRecentSectionEvents(next);
      } else if (!existing && next) {
        // Insert directly above Recommended Music Videos (last section)
        const body = container.querySelector('#home-feed-body');
        const sections = body?.querySelectorAll('.home-section-flat');
        if (sections && sections.length > 0) {
          sections[sections.length - 1].insertAdjacentElement('beforebegin', next);
          hydrateLoadedImages(next, { immediate: true });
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

  const unsubscribeShare = shareService.subscribe((shareState) => {
    unreadNotifCount = Number(shareState?.unreadCount) || 0;
    const badge = container.querySelector('#home-notif-badge');
    if (badge) {
      badge.textContent = unreadNotifCount > 9 ? '9+' : String(unreadNotifCount || '');
      badge.classList.toggle('visible', unreadNotifCount > 0);
    }
  });

  window.addEventListener('melo-recent-changed', onRecentChanged);

  container._cleanupHome = () => {
    clearTimeout(slowStatusTimer);
    clearRevealTimers();
    loadSeq++;
    unsubscribeNetwork?.();
    unsubscribeAuth?.();
    unsubscribeUpdate?.();
    unsubscribeShare?.();
    window.removeEventListener('melo-recent-changed', onRecentChanged);
  };
}
