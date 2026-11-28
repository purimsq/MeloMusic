// Dedicated Full-Page Artist View (PC-Parity Loading, Smooth Reveal & Mobile-Styled Sections)
import { Icons } from './icons.js';
import { ARTISTS } from '../data/artists.js';
import { DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { Storage } from '../services/storage.js';
import { homeFeedService } from '../services/homeFeedService.js';
import { getTrackArtworkUrl } from '../services/artworkService.js';
import { showTrackActionMenu, bindSwipePlayNext } from '../utils/uiHelpers.js';

export function renderArtistView(container, { artist, audioEngine, onBack, onOpenPlayer, onOpenAlbum, onOpenArtist }) {
  if (typeof container._cleanupArtist === 'function') {
    container._cleanupArtist();
  }

  const artistName = artist?.name || 'Artist';
  const knownArtist = ARTISTS.find(a => a.name.toLowerCase() === artistName.toLowerCase()) || artist;
  const fallbackPhoto =
    knownArtist?.photo ||
    artist?.photo ||
    artist?.image ||
    artist?.avatar ||
    DEFAULT_FALLBACK_COVER;

  let isArtistLoading = true;
  let artistProfile = null;
  let hasAnimatedReveal = false;

  function formatTime(sec) {
    if (!sec || isNaN(sec)) return '3:20';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  }

  function escapeAttr(str) {
    return String(str || '').replace(/"/g, '&quot;');
  }

  function renderHtml() {
    const displayName = artistProfile?.name || artistName;
    const displayBanner = artistProfile?.banner || fallbackPhoto;
    const displayPhoto = artistProfile?.photo || fallbackPhoto;
    const subscribers = artistProfile?.subscribers || '15.4M subscribers';
    const genre = artistProfile?.genre || knownArtist?.genre || 'Official Artist Channel';
    const topSongs = artistProfile?.topSongs || [];
    const albums = artistProfile?.albums || [];
    const singles = artistProfile?.singles || [];
    const videos = artistProfile?.videos || [];
    const related = artistProfile?.related || [];

    const currentId = audioEngine?.currentTrack?.id;
    const isPlaying = audioEngine?.isPlaying;

    const shouldAnimateReveal = !isArtistLoading && !hasAnimatedReveal;
    if (!isArtistLoading) {
      hasAnimatedReveal = true;
    }

    container.innerHTML = `
      <div class="view view-artist active" id="view-artist">
        <div class="page-top-bar ambient-top-bar">
          <button type="button" class="btn-circle-nav" id="btn-artist-view-back" title="Go Back">
            ${Icons.chevronLeft(20)}
          </button>
          <span class="page-top-title">${displayName}</span>
          <div style="width: 38px;"></div>
        </div>

        <div class="page-scroll-body page-ambient-scroll">
          ${isArtistLoading ? `
            <div class="page-loading-center">
              <div class="ceramic-spinner"></div>
              <span>Loading official artist profile...</span>
            </div>
          ` : `
            <div class="artist-profile-content ${shouldAnimateReveal ? 'artist-reveal' : ''}">
              <!-- Hero Banner (Banner Photo + Scrim + Prominent Circular Profile Portrait) -->
              <section class="artist-hero-banner">
                <div class="artist-banner-art-wrap">
                  <img
                    src="${displayBanner}"
                    alt="${escapeAttr(displayName)}"
                    class="artist-banner-photo"
                    onerror="this.onerror=null;this.src='${fallbackPhoto}'"
                  />
                  <div class="artist-banner-gradient"></div>
                </div>

                <div class="artist-hero-info">
                  <div class="artist-hero-profile-row">
                    <div class="artist-hero-avatar-wrap">
                      <img
                        src="${displayPhoto}"
                        alt="${escapeAttr(displayName)}"
                        onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'"
                      />
                    </div>
                    <div class="artist-hero-meta-details">
                      <div class="artist-badge-verified">
                        <span class="check-icon">${Icons.check(10)}</span>
                        <span>Verified Artist</span>
                      </div>
                      <h1 class="artist-hero-name">${displayName}</h1>
                      <span class="artist-hero-stats">${subscribers} • ${genre}</span>
                    </div>
                  </div>

                  <div class="artist-hero-cta-row">
                    <button type="button" class="btn-artist-play" id="btn-artist-play-all" ${topSongs.length === 0 ? 'disabled' : ''}>
                      ${Icons.play(15)}
                      <span>Play All</span>
                    </button>
                    <button type="button" class="btn-artist-shuffle" id="btn-artist-shuffle" ${topSongs.length === 0 ? 'disabled' : ''}>
                      ${Icons.shuffle(14)}
                      <span>Shuffle</span>
                    </button>
                  </div>
                </div>
              </section>

              <!-- 1. Top Songs Section -->
              <section class="artist-section-block page-list-inset">
                <div class="flat-section-header">
                  <div>
                    <span class="section-eyebrow-txt">Popular</span>
                    <h2 class="flat-section-title">Top Songs</h2>
                  </div>
                </div>

                <div class="flat-track-list" id="artist-tracks-list">
                  ${topSongs.length === 0 ? `
                    <div class="flat-empty-state">
                      <div class="flat-empty-icon">${Icons.music(28)}</div>
                      <p class="flat-empty-title">No top songs available</p>
                      <span class="flat-empty-sub">Check your connection and try opening ${displayName} again.</span>
                    </div>
                  ` : topSongs.map((t, idx) => {
                    const isCurrent = currentId === t.id || (t.youtubeId && audioEngine?.currentTrack?.youtubeId === t.youtubeId);
                    const isLiked = Storage.isSongLiked(t.id);
                    const durText = t.durationFormatted || formatTime(t.duration);
                    return `
                      <div class="flat-track-row ${isCurrent ? 'playing' : ''}" data-idx="${idx}">
                        <span class="flat-row-num">
                          ${isCurrent && isPlaying ? `
                            <div class="mini-eq-bars"><span></span><span></span><span></span></div>
                          ` : (idx + 1)}
                        </span>
                        <img class="flat-row-thumb" src="${getTrackArtworkUrl(t)}" alt="${escapeAttr(t.title)}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
                        <div class="flat-row-info">
                          <span class="flat-row-title ${isCurrent ? 'active' : ''}">${t.title}</span>
                          <span class="flat-row-sub">${t.album || displayName}</span>
                        </div>
                        <div class="flat-row-trailing">
                          <button type="button" class="btn-row-heart ${isLiked ? 'liked' : ''}" data-artist-like="${idx}" title="Save to Liked">
                            ${Icons.heart(16, isLiked)}
                          </button>
                          <button type="button" class="btn-flat-more" data-idx="${idx}" title="More options">
                            ${Icons.moreVertical(16)}
                          </button>
                          <span class="flat-row-dur">${durText}</span>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </section>

              <!-- 2. Albums Carousel Section (Mobile Flat Horizontal Shelf) -->
              ${albums.length > 0 ? `
                <section class="artist-section-block page-list-inset">
                  <div class="flat-section-header">
                    <div>
                      <span class="section-eyebrow-txt">Discography</span>
                      <h2 class="flat-section-title">Albums</h2>
                    </div>
                  </div>
                  <div class="flat-horizontal-shelf">
                    ${albums.map((alb, aIdx) => `
                      <div class="flat-media-item artist-album-item" data-alb-idx="${aIdx}" title="Open ${escapeAttr(alb.title)}">
                        <div class="flat-media-art square artist-release-art">
                          <img src="${alb.cover}" alt="${escapeAttr(alb.title)}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
                          <span class="release-play-badge">${Icons.play(13)}</span>
                        </div>
                        <div class="flat-media-caption-row">
                          <div class="flat-media-text">
                            <span class="flat-media-title">${alb.title}</span>
                            <span class="flat-media-sub">${alb.year || 'Album'}</span>
                          </div>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                </section>
              ` : ''}

              <!-- 3. Singles & EPs Carousel Section (Mobile Flat Horizontal Shelf) -->
              ${singles.length > 0 ? `
                <section class="artist-section-block page-list-inset">
                  <div class="flat-section-header">
                    <div>
                      <span class="section-eyebrow-txt">Latest Drops</span>
                      <h2 class="flat-section-title">Singles & EPs</h2>
                    </div>
                  </div>
                  <div class="flat-horizontal-shelf">
                    ${singles.map((sgl, sIdx) => `
                      <div class="flat-media-item artist-single-item" data-sgl-idx="${sIdx}" title="Open ${escapeAttr(sgl.title)}">
                        <div class="flat-media-art square artist-release-art">
                          <img src="${sgl.cover}" alt="${escapeAttr(sgl.title)}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
                          <span class="release-play-badge">${Icons.play(13)}</span>
                        </div>
                        <div class="flat-media-caption-row">
                          <div class="flat-media-text">
                            <span class="flat-media-title">${sgl.title}</span>
                            <span class="flat-media-sub">${sgl.year || 'Single'}</span>
                          </div>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                </section>
              ` : ''}

              <!-- 4. Music Videos Carousel Section (Mobile 16:9 Widescreen Shelf) -->
              ${videos.length > 0 ? `
                <section class="artist-section-block page-list-inset">
                  <div class="flat-section-header">
                    <div>
                      <span class="section-eyebrow-txt">Watch</span>
                      <h2 class="flat-section-title">Music Videos</h2>
                    </div>
                  </div>
                  <div class="flat-horizontal-shelf">
                    ${videos.map((vid, vIdx) => `
                      <div class="flat-media-item wide artist-video-item" data-vid-idx="${vIdx}" title="Play ${escapeAttr(vid.title)}">
                        <div class="flat-media-art wide artist-release-art">
                          <img src="${vid.cover}" alt="${escapeAttr(vid.title)}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
                          <span class="flat-video-tag">VIDEO</span>
                          <span class="release-play-badge">${Icons.play(13)}</span>
                        </div>
                        <div class="flat-media-caption-row">
                          <div class="flat-media-text">
                            <span class="flat-media-title">${vid.title}</span>
                            <span class="flat-media-sub">${vid.views || 'Music Video'}</span>
                          </div>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                </section>
              ` : ''}

              <!-- 5. Fans Also Like Carousel Section -->
              ${related.length > 0 ? `
                <section class="artist-section-block page-list-inset">
                  <div class="flat-section-header">
                    <div>
                      <span class="section-eyebrow-txt">Similar Artists</span>
                      <h2 class="flat-section-title">Fans Also Like</h2>
                    </div>
                  </div>
                  <div class="artists-circular-shelf">
                    ${related.map((rel, rIdx) => `
                      <div class="artist-shelf-item artist-related-item" data-rel-idx="${rIdx}">
                        <div class="artist-shelf-ring">
                          <img src="${rel.photo}" alt="${escapeAttr(rel.name)}" loading="lazy" onerror="this.onerror=null;this.src='${DEFAULT_FALLBACK_COVER}'" />
                        </div>
                        <span class="artist-shelf-name">${rel.name}</span>
                        <span class="artist-shelf-genre">${rel.subscribers || 'Artist'}</span>
                      </div>
                    `).join('')}
                  </div>
                </section>
              ` : ''}
            </div>
          `}
        </div>
      </div>
    `;

    bindEvents(topSongs, albums, singles, videos, related, displayName);
  }

  function bindEvents(topSongs, albums, singles, videos, related, displayName) {
    container.querySelector('#btn-artist-view-back')?.addEventListener('click', () => {
      if (onBack) onBack();
    });

    if (isArtistLoading) return;

    container.querySelector('#btn-artist-play-all')?.addEventListener('click', () => {
      if (topSongs.length === 0) return;
      audioEngine.sourceStates.youtube.isShuffle = false;
      audioEngine.setQueue(topSongs, 0, true, 'youtube');
      if (onOpenPlayer) onOpenPlayer();
    });

    container.querySelector('#btn-artist-shuffle')?.addEventListener('click', () => {
      if (topSongs.length === 0) return;
      const rand = Math.floor(Math.random() * topSongs.length);
      audioEngine.sourceStates.youtube.isShuffle = true;
      audioEngine.setQueue(topSongs, rand, true, 'youtube');
      if (onOpenPlayer) onOpenPlayer();
    });

    container.querySelectorAll('#artist-tracks-list .flat-track-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.btn-flat-more') || e.target.closest('.btn-row-heart')) return;
        const idx = parseInt(row.dataset.idx, 10);
        if (!isNaN(idx) && topSongs[idx]) {
          audioEngine.setQueue(topSongs, idx, true, 'youtube');
          if (onOpenPlayer) onOpenPlayer();
        }
      });
    });

    container.querySelectorAll('[data-artist-like]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.artistLike, 10);
        if (isNaN(idx) || !topSongs[idx]) return;
        const liked = await Storage.toggleLikeSong(topSongs[idx]);
        btn.classList.toggle('liked', liked);
        btn.innerHTML = Icons.heart(16, liked);
      });
    });

    container.querySelectorAll('.btn-flat-more').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.idx, 10);
        if (!isNaN(idx) && topSongs[idx]) {
          showTrackActionMenu(topSongs[idx], { audioEngine });
        }
      });
    });

    const artistTracksList = container.querySelector('#artist-tracks-list');
    if (artistTracksList) {
      bindSwipePlayNext(
        artistTracksList,
        '.flat-track-row',
        (row) => topSongs[parseInt(row.dataset.idx, 10)],
        { audioEngine }
      );
    }

    container.querySelectorAll('.artist-album-item').forEach(item => {
      item.addEventListener('click', () => {
        const aIdx = parseInt(item.dataset.albIdx, 10);
        const alb = albums[aIdx];
        if (!alb) return;
        if (onOpenAlbum) {
          onOpenAlbum(alb, displayName);
        } else {
          homeFeedService.getAlbumDetails(alb, displayName).then(details => {
            if (details?.tracks?.length > 0) {
              audioEngine.setQueue(details.tracks, 0, true, 'youtube');
              if (onOpenPlayer) onOpenPlayer();
            }
          });
        }
      });
    });

    container.querySelectorAll('.artist-single-item').forEach(item => {
      item.addEventListener('click', () => {
        const sIdx = parseInt(item.dataset.sglIdx, 10);
        const sgl = singles[sIdx];
        if (!sgl) return;
        if (onOpenAlbum) {
          onOpenAlbum(sgl, displayName);
        } else {
          homeFeedService.getAlbumDetails(sgl, displayName).then(details => {
            if (details?.tracks?.length > 0) {
              audioEngine.setQueue(details.tracks, 0, true, 'youtube');
              if (onOpenPlayer) onOpenPlayer();
            }
          });
        }
      });
    });

    container.querySelectorAll('.artist-video-item').forEach(item => {
      item.addEventListener('click', () => {
        const vIdx = parseInt(item.dataset.vidIdx, 10);
        const vid = videos[vIdx];
        if (!vid) return;
        audioEngine.setQueue(videos, vIdx, true, 'youtube');
        if (onOpenPlayer) onOpenPlayer();
      });
    });

    container.querySelectorAll('.artist-related-item').forEach(item => {
      item.addEventListener('click', () => {
        const rIdx = parseInt(item.dataset.relIdx, 10);
        const rel = related[rIdx];
        if (rel && onOpenArtist) {
          onOpenArtist(rel);
        }
      });
    });
  }

  const refreshIfReady = () => {
    if (!isArtistLoading && container.querySelector('#view-artist')) {
      renderHtml();
    }
  };
  const onLikedChanged = () => refreshIfReady();
  const unsubTrack = audioEngine?.subscribe('trackChange', refreshIfReady);
  const unsubPlay = audioEngine?.subscribe('playStateChange', refreshIfReady);

  let isUnmounted = false;
  window.addEventListener('melo-liked-changed', onLikedChanged);
  container._cleanupArtist = () => {
    isUnmounted = true;
    window.removeEventListener('melo-liked-changed', onLikedChanged);
    if (typeof unsubTrack === 'function') unsubTrack();
    if (typeof unsubPlay === 'function') unsubPlay();
  };

  renderHtml();

  homeFeedService.getArtistProfile(artistName, artist?.browseId, knownArtist).then(profile => {
    if (isUnmounted) return;
    artistProfile = profile;
    isArtistLoading = false;
    if (container.querySelector('#view-artist')) {
      renderHtml();
    }
  }).catch(() => {
    if (isUnmounted) return;
    isArtistLoading = false;
    if (container.querySelector('#view-artist')) {
      renderHtml();
    }
  });
}
