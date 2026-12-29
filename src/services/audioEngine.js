// Enterprise Unified Audio Controller for Melo (Ad-Free YouTube Master Streams + Web Audio Equalizer + Offline Playback + MediaSession)
import { SAMPLE_TRACKS, DEFAULT_FALLBACK_COVER } from '../data/samples.js';
import { Storage } from './storage.js';
import { LyricsEngine } from './lyricsService.js';
import { musicSearchService } from './musicSearchService.js';
import { homeFeedService } from './homeFeedService.js';
import { tasteEngine } from './tasteEngine.js';
import { getTrackArtworkUrl } from './artworkService.js';

export function isDeviceTrack(track) {
  if (!track) return false;
  return (
    track.source === 'device' ||
    track.isDeviceTrack === true ||
    track.isDeviceMusic === true ||
    (typeof track.id === 'string' && track.id.startsWith('device-')) ||
    (typeof track.contentUri === 'string' && track.contentUri.length > 0) ||
    (track.blob instanceof Blob)
  );
}

const checkIsDeviceTrack = isDeviceTrack;

function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function normalizeDurationSeconds(d) {
  if (typeof d === 'number' && !isNaN(d) && isFinite(d) && d > 0) return d;
  if (typeof d === 'string' && d.includes(':')) {
    const parts = d.trim().split(':').map(n => parseFloat(n));
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return Math.max(0, parts[0] * 60 + parts[1]);
    }
    if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
      return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
    }
  }
  const num = parseFloat(d);
  return (!isNaN(num) && isFinite(num) && num > 0) ? num : 0;
}

class AudioEngine {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';

    // Dedicated background audio keep-alive for Android native lockscreen playback
    this.bgAudio = new Audio('data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQQAAAAAAA==');
    this.bgAudio.loop = true;
    this.bgAudio.volume = 1.0;

    // Playback modes: 'yt' (ad-free YouTube master audio), 'html5' (offline blob), or 'native' (Android MediaStore)
    this.currentMode = 'yt';

    // Strictly Isolated Playback Modes: 'youtube' | 'device'
    this.activeSource = 'youtube';
    this.sourceStates = {
      youtube: {
        queue: [],
        originalQueue: [],
        queueIndex: 0,
        playNextCount: 0,
        isShuffle: false,
        repeatMode: 'all',
        history: [],
        shuffleOrder: [],
        shuffleIndex: 0,
        currentTrack: null,
        currentTime: 0,
        duration: 0
      },
      device: {
        queue: [],
        originalQueue: [],
        queueIndex: 0,
        playNextCount: 0,
        isShuffle: false,
        repeatMode: 'all',
        history: [],
        shuffleOrder: [],
        shuffleIndex: 0,
        currentTrack: null,
        currentTime: 0,
        duration: 0
      }
    };

    // YouTube IFrame Player instance
    this.ytPlayer = null;
    this.ytReady = false;
    this.ytProgressInterval = null;
    this.nativeProgressInterval = null;

    this.currentTrack = null;
    this.isPlaying = false;
    this._playTelemetry = null;
    this.isLoadingTrack = false;
    this.loadingReason = '';
    this.isOfflineBlocked = false;
    this.playerMode = 'song'; // 'song' | 'video'
    this.lastSeekTarget = null;
    this._ytExpectZeroUntil = 0;
    this._lastYtReportedTime = -1;
    this._lastProgressAdvanceAt = Date.now();
    this._trackStartedPlaying = false;
    this._bufferShowTimer = null;
    this._loadingSafetyTimer = null;
    this._lastEnsurePlayAt = 0;
    this._ytStallRecoveryCount = 0;
    this._ytLastRecoveryAt = 0;
    this._ytProgressBaselineOnStall = -1;
    this._ytMessageTime = null;
    this._ytMessageDuration = null;
    this._ytMessageUpdatedAt = 0;
    this.currentTime = 0;
    this.duration = 0;
    this.volume = 0.85;
    this.isMuted = false;
    this.userRequestedPause = false;
    this._pausedByNativeCall = false;

    // Web Audio API Equalizer Nodes
    this.audioContext = null;
    this.sourceNode = null;
    this.eqFilters = [];
    this.eqConnected = false;
    this.currentEqPreset = 'bass';
    this.currentEqGains = [7, 5, 1, 0, -1];

    // Modes
    this.isShuffle = false;
    this.repeatMode = 'all'; // 'off' | 'all' | 'one'

    // Queues & History
    this.queue = [];
    this.queueIndex = 0;
    this.history = []; // rolling list of played track titles/IDs to prevent repetition
    this.isReplenishingQueue = false;
    this.pendingResumeTime = 0;
    this._restoredUnloadedTrack = false;
    this._ytTargetStartSec = 0;
    this.lastSessionSave = 0;

    // Dedicated Mix Studio Crossfade State (0 = inactive; zero effect on normal playback)
    this._mixCrossfadeSec = 0;
    this._mixStandbyPlayer = null;
    this._mixStandbyPromise = null;
    this._mixPreparedTrack = null;
    this._mixPreparedQueueIdx = -1;
    this._mixPreparedTrackKey = '';
    this._mixPreparedReady = false;
    this._mixFadeInterval = null;
    this._isMixCrossfading = false;
    this._mixFadeTargetTrack = null;
    this._mixFadeSession = null;

    // Lyrics
    this.lyricsEngine = new LyricsEngine();

    // Event subscribers
    this.listeners = {
      trackChange: [],
      timeUpdate: [],
      playStateChange: [],
      queueChange: [],
      lyricsUpdate: [],
      lyricsLoaded: [],
      loadingChange: [],
      playerModeChange: []
    };

    this.initAudioListeners();
    this.initYouTubePlayer();
    this.initYouTubeMessageBridge();
    this.initVisibilityListener();
    this.initNativeBridgeListeners();
    this.initNetworkListeners();
  }

  setPlayerMode(mode) {
    const next = mode === 'video' ? 'video' : 'song';
    if (this.playerMode === next) return;
    this.playerMode = next;
    this.notify('playerModeChange', { playerMode: next });
  }

  initYouTubeMessageBridge() {
    if (typeof window === 'undefined') return;
    window.addEventListener('message', (event) => {
      if (!event.origin || (!event.origin.includes('youtube.com') && !event.origin.includes('youtube-nocookie.com'))) {
        return;
      }
      try {
        const activeIframeWin = this.ytPlayer?.getIframe?.()?.contentWindow;
        if (activeIframeWin && event.source && event.source !== activeIframeWin) {
          return;
        }
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!data || !data.info) return;
        const info = data.info;
        if (typeof info.currentTime === 'number' && !isNaN(info.currentTime) && isFinite(info.currentTime)) {
          this._ytMessageTime = info.currentTime;
          this._ytMessageUpdatedAt = Date.now();
        }
        if (typeof info.duration === 'number' && info.duration > 0 && isFinite(info.duration)) {
          this._ytMessageDuration = info.duration;
        }
        if (typeof info.playerState === 'number') {
          this.handleYouTubeStateChange(info.playerState);
        }
      } catch (e) {}
    });
  }

  initNetworkListeners() {
    if (typeof window === 'undefined') return;
    window.addEventListener('offline', () => {
      if (this.activeSource === 'youtube' && this.currentMode !== 'html5' && this.currentTrack) {
        this.isOfflineBlocked = true;
        if (this.isPlaying || this.isLoadingTrack) {
          this.isLoadingTrack = true;
          this.loadingReason = 'Waiting for connection...';
          this.notify('loadingChange', {
            isLoading: true,
            isOffline: true,
            reason: this.loadingReason,
            track: this.currentTrack
          });
        }
      }
    });

    window.addEventListener('online', () => {
      const wasBlocked = this.isOfflineBlocked;
      this.isOfflineBlocked = false;
      if (wasBlocked && this.currentTrack && !checkIsDeviceTrack(this.currentTrack)) {
        if (this.isPlaying && !this.userRequestedPause) {
          this.loadingReason = 'Reconnecting stream...';
          this.notify('loadingChange', {
            isLoading: true,
            isOffline: false,
            reason: this.loadingReason,
            track: this.currentTrack
          });
          if (this.currentMode === 'yt' && this.ytPlayer && this.currentTrack.youtubeId && typeof this.ytPlayer.loadVideoById === 'function') {
            try {
              this.ytPlayer.loadVideoById({
                videoId: this.currentTrack.youtubeId,
                startSeconds: Math.max(0, this.currentTime || 0)
              });
            } catch (e) {}
          } else {
            this.play();
          }
        } else {
          this.isLoadingTrack = false;
          this.loadingReason = '';
          this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track: this.currentTrack });
        }
      }
    });
  }

  initNativeBridgeListeners() {
    if (typeof window !== 'undefined') {
      window.addEventListener('native-media-action', (e) => {
        const action = e.detail?.action;
        if (action === 'toggle') {
          this._pausedByNativeCall = false;
          this.togglePlay();
        } else if (action === 'play') {
          this._pausedByNativeCall = false;
          this.play();
        } else if (action === 'pause') {
          this._pausedByNativeCall = false;
          this.pause();
        } else if (action === 'call-pause') {
          if (this.isPlaying || (!this.userRequestedPause && this.currentTrack)) {
            this._pausedByNativeCall = true;
            this.pause();
          }
        } else if (action === 'call-resume') {
          if (this._pausedByNativeCall) {
            this._pausedByNativeCall = false;
            this.play();
          }
        } else if (action === 'next') {
          this.next();
        } else if (action === 'previous') {
          this.prev();
        } else if (action === 'ensure-playing') {
          this.ensurePlaying();
        } else if (action === 'toggle-like') {
          if (this.currentTrack) {
            Promise.resolve(Storage.toggleLikeSong(this.currentTrack))
              .then(() => this.notifyNativeBridge(this.isPlaying))
              .catch(() => {});
          }
        } else if (action === 'seek' && typeof e.detail?.position === 'number') {
          this.seek(e.detail.position);
        }
      });

      window.addEventListener('melo-liked-changed', () => {
        if (this.currentTrack) {
          this.notifyNativeBridge(this.isPlaying);
        }
      });

      window.addEventListener('native-playback-sync', (e) => {
        const detail = e.detail || {};
        if (this.activeSource === 'device') {
          if (detail.action === 'play' || detail.action === 'playing') {
            this.isPlaying = true;
            this.notify('playStateChange', { isPlaying: true });
            this.startNativeProgressTracker();
          } else if (detail.action === 'pause') {
            this.isPlaying = false;
            this.notify('playStateChange', { isPlaying: false });
            this.stopNativeProgressTracker();
          } else if (detail.action === 'seeked' && typeof detail.position === 'number') {
            this.currentTime = detail.position;
            this.notify('timeUpdate', {
              currentTime: this.currentTime,
              duration: this.duration,
              progress: this.duration > 0 ? this.currentTime / this.duration : 0
            });
          } else if (detail.action === 'trackChange') {
            this.syncFromNativeService();
          }
        }
      });

      window.addEventListener('beforeunload', () => this.savePlaybackSessionState());
      window.addEventListener('pagehide', () => this.savePlaybackSessionState());
      window.addEventListener('blur', () => this.savePlaybackSessionState());
      document.addEventListener('freeze', () => this.savePlaybackSessionState());
      window.__musePersistPlaybackSession = () => this.savePlaybackSessionState();

      // Reconnect to active native background session on startup/resume
      setTimeout(() => this.reconnectNativeSession(), 200);
    }
  }

  reconnectNativeSession() {
    if (typeof window === 'undefined' || !window.AndroidMusicBridge) return false;
    try {
      if (typeof window.AndroidMusicBridge.getNativePlaybackState === 'function') {
        const raw = window.AndroidMusicBridge.getNativePlaybackState();
        if (raw && raw !== '{}') {
          const state = JSON.parse(raw);
          if (state && state.activeSource === 'device' && state.currentTrack && state.currentTrack.id) {
            this.activeSource = 'device';
            this.currentMode = 'native';
            if (Array.isArray(state.queue) && state.queue.length > 0) {
              this.queue = state.queue;
              this.queueIndex = typeof state.queueIndex === 'number' ? state.queueIndex : 0;
              this.sourceStates.device.queue = [...this.queue];
              this.sourceStates.device.originalQueue = [...this.queue];
              this.sourceStates.device.queueIndex = this.queueIndex;
            }
            if (typeof state.isShuffle === 'boolean') {
              this.isShuffle = state.isShuffle;
              this.sourceStates.device.isShuffle = this.isShuffle;
            }
            if (state.repeatMode) {
              this.repeatMode = state.repeatMode;
              this.sourceStates.device.repeatMode = this.repeatMode;
            }
            this.currentTrack = state.currentTrack;
            this.currentTime = state.currentTime || 0;
            this.duration = state.duration || state.currentTrack.duration || 0;
            this.isPlaying = !!state.isPlaying;

            this.updateMediaSessionMetadata();
            this.updateMediaSessionPlaybackState(this.isPlaying ? 'playing' : 'paused');

            this.notify('trackChange', this.currentTrack);
            this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
            this.notify('timeUpdate', {
              currentTime: this.currentTime,
              duration: this.duration,
              progress: this.duration > 0 ? this.currentTime / this.duration : 0
            });
            this.notify('playStateChange', { isPlaying: this.isPlaying });

            if (this.isPlaying) {
              this.startNativeProgressTracker();
            }
            return true;
          }
        }
      }
    } catch (e) {
      console.warn('Native session reconnection fallback:', e);
    }
    return false;
  }

  startNativeProgressTracker() {
    this.stopNativeProgressTracker();
    this.nativeProgressInterval = setInterval(() => {
      if (this.activeSource !== 'device' || !this.isPlaying) return;
      if (typeof window !== 'undefined' && window.AndroidMusicBridge?.getNativePlaybackState) {
        try {
          const raw = window.AndroidMusicBridge.getNativePlaybackState();
          if (raw && raw !== '{}') {
            const state = JSON.parse(raw);
            if (typeof state.currentTime === 'number') {
              this.currentTime = state.currentTime;
              if (state.duration > 0) this.duration = state.duration;
              const cur = this.currentTime;
              const dur = this.duration || this.currentTrack?.duration || 0;
              const prog = dur > 0 ? cur / dur : 0;
              this.notify('timeUpdate', {
                currentTime: cur,
                duration: dur,
                progress: prog
              });
              if ('mediaSession' in navigator && dur > 0) {
                try {
                  navigator.mediaSession.setPositionState({
                    duration: dur,
                    playbackRate: 1,
                    position: cur
                  });
                } catch (e) {}
              }
            }
          }
        } catch (e) {}
      }
    }, 250);
  }

  stopNativeProgressTracker() {
    if (this.nativeProgressInterval) {
      clearInterval(this.nativeProgressInterval);
      this.nativeProgressInterval = null;
    }
  }

  syncFromNativeService() {
    if (typeof window === 'undefined' || !window.AndroidMusicBridge) return;
    try {
      if (typeof window.AndroidMusicBridge.getNativePlaybackState === 'function') {
        const raw = window.AndroidMusicBridge.getNativePlaybackState();
        if (raw && raw !== '{}') {
          const state = JSON.parse(raw);
          if (state && state.currentTrack && state.currentTrack.id) {
            this.currentTrack = state.currentTrack;
            if (typeof state.queueIndex === 'number') {
              this.queueIndex = state.queueIndex;
              this.sourceStates.device.queueIndex = state.queueIndex;
            }
            this.currentTime = state.currentTime || 0;
            this.duration = state.duration || state.currentTrack.duration || 0;
            this.isPlaying = !!state.isPlaying;
            this.updateMediaSessionMetadata();
            this.notify('trackChange', this.currentTrack);
            this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
            this.notify('timeUpdate', {
              currentTime: this.currentTime,
              duration: this.duration,
              progress: this.duration > 0 ? this.currentTime / this.duration : 0
            });
            this.notify('playStateChange', { isPlaying: this.isPlaying });
          }
        }
      }
    } catch (e) {}
  }

  notifyNativeBridge(isPlaying = this.isPlaying) {
    if (typeof window !== 'undefined' && window.AndroidMusicBridge) {
      try {
        if (typeof window.AndroidMusicBridge.setPlaybackActive === 'function') {
          window.AndroidMusicBridge.setPlaybackActive(Boolean(isPlaying && !this.userRequestedPause));
        }
        if (typeof window.AndroidMusicBridge.syncPlaybackSource === 'function') {
          window.AndroidMusicBridge.syncPlaybackSource(this.activeSource);
        }
        const title = this.currentTrack?.title || 'MUSE Track';
        const artist = this.currentTrack?.artist || 'Unknown Artist';
        const album = this.currentTrack?.album || 'MUSE';
        let cover = this.currentTrack?.cover || '';
        if (typeof cover === 'string' && (cover.startsWith('data:image/svg') || cover.startsWith('blob:'))) {
          cover = '';
        }
        const durationSec = (this.duration && this.duration > 0) ? this.duration : (this.currentTrack?.duration || 0);
        const currentSec = this.currentTime || 0;
        const isLiked = this.currentTrack?.id ? Storage.isSongLiked(this.currentTrack.id) : false;

        if (typeof window.AndroidMusicBridge.setLikedState === 'function') {
          window.AndroidMusicBridge.setLikedState(isLiked);
        }

        if (typeof window.AndroidMusicBridge.updateState === 'function') {
          window.AndroidMusicBridge.updateState(
            title,
            artist,
            album,
            cover,
            durationSec,
            currentSec,
            isPlaying
          );
        } else if (typeof window.AndroidMusicBridge.playTrack === 'function') {
          window.AndroidMusicBridge.playTrack(title, artist, isPlaying);
        }
      } catch (e) {
        console.warn('Native bridge notify note:', e);
      }
    }
  }

  snapshotCurrentSource() {
    const curState = this.sourceStates[this.activeSource];
    if (curState) {
      curState.queue = [...this.queue];
      curState.queueIndex = this.queueIndex;
      curState.isShuffle = this.isShuffle;
      curState.repeatMode = this.repeatMode;
      curState.currentTrack = this.currentTrack;
      curState.currentTime = this.currentTime;
      curState.duration = this.duration;
    }
  }

  _sliceQueueForStorage(list = [], curIdx = 0, maxCount = 120) {
    if (!Array.isArray(list) || list.length === 0) return { list: [], index: 0 };
    if (list.length <= maxCount) {
      return { list: [...list], index: Math.max(0, Math.min(curIdx, list.length - 1)) };
    }
    const safeIdx = Math.max(0, Math.min(curIdx, list.length - 1));
    const prefixKeep = Math.min(20, safeIdx);
    const start = Math.max(0, safeIdx - prefixKeep);
    const end = Math.min(list.length, start + maxCount);
    return {
      list: list.slice(start, end),
      index: safeIdx - start
    };
  }

  savePlaybackSessionState() {
    if (!this.currentTrack) return;
    try {
      this.snapshotCurrentSource();

      const mainSliced = this._sliceQueueForStorage(this.queue, this.queueIndex, 120);
      const ytSliced = this._sliceQueueForStorage(
        this.sourceStates.youtube.queue || [],
        this.sourceStates.youtube.queueIndex || 0,
        100
      );
      const devSliced = this._sliceQueueForStorage(
        this.sourceStates.device.queue || [],
        this.sourceStates.device.queueIndex || 0,
        120
      );

      Storage.setPlaybackSession({
        activeSource: this.activeSource,
        currentTrack: this.currentTrack,
        currentTime: Math.floor(this.currentTime || 0),
        duration: Math.floor(this.duration || this.currentTrack.duration || 0),
        queue: mainSliced.list,
        queueIndex: mainSliced.index,
        repeatMode: this.repeatMode,
        isShuffle: this.isShuffle,
        mixCrossfadeSec: this._mixCrossfadeSec || 0,
        sourceStates: {
          youtube: {
            ...this.sourceStates.youtube,
            queue: ytSliced.list,
            queueIndex: ytSliced.index,
            mixCrossfadeSec: this._mixCrossfadeSec || this.sourceStates.youtube?.mixCrossfadeSec || 0,
            originalQueue: (this.sourceStates.youtube.originalQueue || []).slice(0, 100),
            shuffleOrder: (this.sourceStates.youtube.shuffleOrder || []).slice(0, 100)
          },
          device: {
            ...this.sourceStates.device,
            queue: devSliced.list,
            queueIndex: devSliced.index,
            originalQueue: (this.sourceStates.device.originalQueue || []).slice(0, 120),
            shuffleOrder: (this.sourceStates.device.shuffleOrder || []).slice(0, 120)
          }
        },
        timestamp: Date.now()
      });
    } catch (e) {}
  }

  restorePlaybackSession() {
    const session = Storage.getPlaybackSession();
    if (!session || !session.currentTrack) {
      return false;
    }

    try {
      if (session.sourceStates) {
        if (session.sourceStates.youtube) {
          this.sourceStates.youtube = {
            ...this.sourceStates.youtube,
            ...session.sourceStates.youtube
          };
        }
        if (session.sourceStates.device) {
          this.sourceStates.device = {
            ...this.sourceStates.device,
            ...session.sourceStates.device
          };
        }
      }

      this.activeSource = session.activeSource || (isDeviceTrack(session.currentTrack) ? 'device' : 'youtube');

      if (Array.isArray(session.queue) && session.queue.length > 0) {
        this.queue = [...session.queue];
        this.queueIndex = typeof session.queueIndex === 'number' && session.queueIndex >= 0 && session.queueIndex < this.queue.length
          ? session.queueIndex
          : 0;
      } else if (this.sourceStates[this.activeSource]?.queue?.length > 0) {
        this.queue = [...this.sourceStates[this.activeSource].queue];
        this.queueIndex = this.sourceStates[this.activeSource].queueIndex || 0;
      }

      if (session.repeatMode) this.repeatMode = session.repeatMode;
      if (typeof session.isShuffle === 'boolean') this.isShuffle = session.isShuffle;

      const restoredCrossfade = Number(session.mixCrossfadeSec ?? session.sourceStates?.youtube?.mixCrossfadeSec ?? 0);
      this._mixCrossfadeSec = restoredCrossfade > 0 ? Math.max(0, Math.min(10, Math.round(restoredCrossfade))) : 0;
      if (this.sourceStates?.youtube) {
        this.sourceStates.youtube.mixCrossfadeSec = this._mixCrossfadeSec;
      }

      const track = session.currentTrack;
      this.currentTrack = track;
      const savedTime = Math.max(0, Number(session.currentTime) || 0);
      const savedDur = session.duration || track.duration || 0;
      this.currentTime = savedTime;
      this.duration = savedDur;
      this.pendingResumeTime = savedTime;
      this._restoredUnloadedTrack = true;
      this._ytTargetStartSec = savedTime;
      this.currentMode = isDeviceTrack(track)
        ? ((typeof window !== 'undefined' && window.AndroidMusicBridge && (track.contentUri || track.filePath)) ? 'native' : 'html5')
        : 'yt';
      this.isPlaying = false;

      this.lyricsEngine.parseLrc(track.lyrics || '');
      this.lyricsEngine.setTrack(track);
      this.loadTrackLyrics(track);

      this.updateMediaSessionMetadata();
      this.updateMediaSessionPlaybackState('paused');

      this.notify('trackChange', track);
      this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
      this.notify('timeUpdate', {
        currentTime: savedTime,
        duration: savedDur,
        progress: savedDur > 0 ? savedTime / savedDur : 0
      });
      this.notify('playStateChange', { isPlaying: false });

      return true;
    } catch (e) {
      console.warn('Failed to restore playback session:', e);
      return false;
    }
  }

  ensurePlaying() {
    if (!this.isPlaying || this.userRequestedPause) return;
    this.bgAudio.play().catch(() => {});

    if (this.currentMode === 'yt' && this.ytPlayer) {
      try {
        const state = typeof this.ytPlayer.getPlayerState === 'function' ? this.ytPlayer.getPlayerState() : -1;
        if (state !== window.YT?.PlayerState?.PLAYING && state !== window.YT?.PlayerState?.BUFFERING) {
          if (typeof this.ytPlayer.playVideo === 'function') {
            this.ytPlayer.playVideo();
          }
        }
      } catch (e) {}
    } else if (this.currentMode === 'html5' && this.audio && this.audio.paused) {
      this.audio.play().catch(() => {});
    }
  }

  initVisibilityListener() {
    if (typeof document !== 'undefined') {
      const handleVis = () => {
        this.savePlaybackSessionState();
        if (this.isPlaying && !this.userRequestedPause) {
          this.ensurePlaying();
          setTimeout(() => this.ensurePlaying(), 180);
          setTimeout(() => this.ensurePlaying(), 520);
        }
      };
      document.addEventListener('visibilitychange', handleVis);
      window.addEventListener('pagehide', handleVis);
      window.addEventListener('focus', handleVis);
    }
  }

  /**
   * Initializes YouTube IFrame API for background ad-free streaming
   */
  initYouTubePlayer() {
    if (this.ytReady && this.ytPlayer) {
      return Promise.resolve(this.ytPlayer);
    }
    if (this.ytPlayerPromise) {
      return this.ytPlayerPromise;
    }

    this.ytPlayerPromise = new Promise((resolve) => {
      let attempts = 0;
      const maxAttempts = 30; // ~4.5s timeout max

      const init = () => {
        attempts++;
        if (!window.YT || !window.YT.Player) {
          if (attempts >= maxAttempts || !navigator.onLine) {
            console.warn('YouTube Player API unavailable or timed out');
            this.ytPlayerPromise = null;
            resolve(null);
            return;
          }
          setTimeout(init, 150);
          return;
        }

        const container = document.getElementById('melo-yt-container');
        if (!container) {
          if (attempts >= maxAttempts) {
            this.ytPlayerPromise = null;
            resolve(null);
            return;
          }
          setTimeout(init, 150);
          return;
        }

        try {
          new window.YT.Player('melo-yt-container', {
            height: '100%',
            width: '100%',
            playerVars: {
              autoplay: 0,
              enablejsapi: 1,
              controls: 0,
              playsinline: 1,
              disablekb: 1,
              fs: 0,
              rel: 0,
              modestbranding: 1,
              iv_load_policy: 3,
              cc_load_policy: 0,
              origin: window.location.origin
            },
            events: {
              onReady: (event) => {
                this.ytPlayer = event.target;
                this.ytReady = true;
                try {
                  this.ytPlayer.setVolume(Math.round((this.isMuted ? 0 : this.volume) * 100));
                  if (this.isMuted) this.ytPlayer.mute();
                  else this.ytPlayer.unMute();
                } catch (e) {}
                resolve(this.ytPlayer);
              },
              onStateChange: (event) => {
                if (event.target === this.ytPlayer) {
                  this.handleYouTubeStateChange(event.data);
                }
              },
              onError: (err) => {
                if (err.target === this.ytPlayer) {
                  this._handleYouTubePlayerError(err);
                }
              }
            }
          });
        } catch (e) {
          console.warn('Error constructing YT player:', e);
          this.ytPlayerPromise = null;
          resolve(null);
        }
      };

      if (window.YT && window.YT.Player) {
        init();
      } else if (navigator.onLine) {
        if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
          const tag = document.createElement('script');
          tag.src = 'https://www.youtube.com/iframe_api';
          tag.async = true;
          document.body.appendChild(tag);
        }
        const prevReady = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          if (typeof prevReady === 'function') prevReady();
          init();
        };
        setTimeout(init, 300);
      } else {
        this.ytPlayerPromise = null;
        resolve(null);
      }
    });
  }

  async _handleYouTubePlayerError(err) {
    console.warn('YouTube Player error code:', err?.data);
    const errLoadSeq = this._loadSeq;
    const failedId = this.currentTrack?.youtubeId;
    if (this.currentTrack && navigator.onLine && !this._retriedAlternateYt) {
      this._retriedAlternateYt = true;
      const altId = await musicSearchService.resolveYouTubeVideoId(this.currentTrack, {
        customQuery: `${this.currentTrack.title} ${this.currentTrack.artist} audio lyrics`,
        excludeId: failedId
      });
      if (errLoadSeq !== this._loadSeq) return;
      if (altId && this.ytPlayer && typeof this.ytPlayer.loadVideoById === 'function') {
        this.currentTrack.youtubeId = altId;
        try {
          const resumeAlt = Math.max(0, Math.floor(this._ytTargetStartSec || this.currentTime || 0));
          this.ytPlayer.loadVideoById(altId, resumeAlt);
          this.ytPlayer.playVideo();
          return;
        } catch (e) {}
      }
    }
    this.isLoadingTrack = false;
    if (this._loadingSafetyTimer) {
      clearTimeout(this._loadingSafetyTimer);
      this._loadingSafetyTimer = null;
    }
    this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track: this.currentTrack });
    if (this.currentTrack?.audioUrl) {
      this.currentMode = 'html5';
      this.audio.src = this.currentTrack.audioUrl;
      this.audio.play().then(() => {
        this.isPlaying = true;
        this.startYouTubeProgressTracker();
        this.notify('playStateChange', { isPlaying: true });
      }).catch(() => {});
    }
  }

  handleYouTubeStateChange(state) {
    if (!window.YT) return;

    if (state === window.YT.PlayerState.PLAYING) {
      if (this._bufferShowTimer) {
        clearTimeout(this._bufferShowTimer);
        this._bufferShowTimer = null;
      }
      if (this._loadingSafetyTimer) {
        clearTimeout(this._loadingSafetyTimer);
        this._loadingSafetyTimer = null;
      }
      this.isPlaying = true;
      this._trackStartedPlaying = true;
      this.isLoadingTrack = false;
      this.loadingReason = '';
      this.isOfflineBlocked = false;
      this._lastProgressAdvanceAt = Date.now();
      if (this._ytTargetStartSec > 2 && this.currentMode === 'yt' && this.ytPlayer) {
        const targetSec = this._ytTargetStartSec;
        this._ytTargetStartSec = 0;
        try {
          const actual = typeof this.ytPlayer.getCurrentTime === 'function' ? Number(this.ytPlayer.getCurrentTime() || 0) : 0;
          if (actual < targetSec - 3 && typeof this.ytPlayer.seekTo === 'function') {
            this.lastSeekTarget = { time: targetSec, at: Date.now() + 900 };
            this.ytPlayer.seekTo(targetSec, true);
          }
        } catch (e) {}
      } else {
        this._ytTargetStartSec = 0;
      }
      this.bgAudio.play().catch(() => {});
      this.startYouTubeProgressTracker();
      this.updateMediaSessionPlaybackState('playing');
      this.notifyNativeBridge(true);
      this.savePlaybackSessionState();
      this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track: this.currentTrack });
      this.notify('playStateChange', { isPlaying: true });
      this.prefetchNextTrack();
    } else if (state === window.YT.PlayerState.PAUSED) {
      if (this._bufferShowTimer) {
        clearTimeout(this._bufferShowTimer);
        this._bufferShowTimer = null;
      }
      if (this.isPlaying && !this.userRequestedPause) {
        // Android background playback & surface-reattach protection
        this.bgAudio.play().catch(() => {});
        setTimeout(() => {
          if (this.isPlaying && !this.userRequestedPause && this.ytPlayer && typeof this.ytPlayer.playVideo === 'function') {
            try { this.ytPlayer.playVideo(); } catch (e) {}
          }
        }, 70);
        return;
      }
      if (this._loadingSafetyTimer) {
        clearTimeout(this._loadingSafetyTimer);
        this._loadingSafetyTimer = null;
      }
      this.isPlaying = false;
      this.isLoadingTrack = false;
      this.loadingReason = '';
      this.stopYouTubeProgressTracker();
      this.updateMediaSessionPlaybackState('paused');
      this.notifyNativeBridge(false);
      this.savePlaybackSessionState();
      this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track: this.currentTrack });
      this.notify('playStateChange', { isPlaying: false });
    } else if (state === window.YT.PlayerState.CUED || state === window.YT.PlayerState.UNSTARTED) {
      if (this.isPlaying && !this.userRequestedPause && this.ytPlayer && typeof this.ytPlayer.playVideo === 'function') {
        try { this.ytPlayer.playVideo(); } catch (e) {}
      }
    } else if (state === window.YT.PlayerState.BUFFERING) {
      const showImmediate = !this._trackStartedPlaying || !navigator.onLine;
      if (showImmediate) {
        this.isLoadingTrack = true;
        this.isOfflineBlocked = !navigator.onLine;
        this.loadingReason = !navigator.onLine ? 'Waiting for connection...' : 'Loading track...';
        this.notify('loadingChange', {
          isLoading: true,
          isOffline: !navigator.onLine,
          reason: this.loadingReason,
          track: this.currentTrack
        });
      } else if (!this._bufferShowTimer) {
        // Debounce transient YouTube micro-buffering so active playback never flickers
        this._bufferShowTimer = setTimeout(() => {
          this._bufferShowTimer = null;
          if (!this.userRequestedPause && this.currentMode === 'yt') {
            let st = -1;
            try { st = this.ytPlayer?.getPlayerState?.(); } catch (e) {}
            if (st === window.YT?.PlayerState?.BUFFERING || !navigator.onLine) {
              this.isLoadingTrack = true;
              this.isOfflineBlocked = !navigator.onLine;
              this.loadingReason = !navigator.onLine ? 'Waiting for connection...' : '';
              this.notify('loadingChange', {
                isLoading: true,
                isOffline: !navigator.onLine,
                reason: this.loadingReason,
                track: this.currentTrack
              });
            }
          }
        }, 550);
      }
    } else if (state === window.YT.PlayerState.ENDED) {
      if (this._isMixCrossfading) {
        return;
      }
      if (!this._trackStartedPlaying && Date.now() - (this._lastLoadAt || 0) < 2000) {
        return;
      }
      if (this._bufferShowTimer) {
        clearTimeout(this._bufferShowTimer);
        this._bufferShowTimer = null;
      }
      this.isLoadingTrack = false;
      this.stopYouTubeProgressTracker();
      this.handleTrackEnded();
    }
  }

  prefetchNextTrack() {
    if (!this.queue || this.queue.length <= 1 || !navigator.onLine) return;
    const nextIdx = (this.queueIndex + 1) % this.queue.length;
    const nextTrack = this.queue[nextIdx];
    if (!nextTrack || checkIsDeviceTrack(nextTrack)) return;

    if (!nextTrack.youtubeId) {
      musicSearchService.resolveYouTubeVideoId(nextTrack).catch(() => {});
    }
    const art = getTrackArtworkUrl(nextTrack);
    if (art && typeof Image !== 'undefined') {
      const img = new Image();
      img.src = art;
    }
  }

  startYouTubeProgressTracker() {
    this.stopYouTubeProgressTracker();
    this._lastProgressAdvanceAt = Date.now();
    this.ytProgressInterval = setInterval(() => {
      let time = this.currentTime || 0;
      let dur = normalizeDurationSeconds(this.duration || this.currentTrack?.duration || 0);
      let ytState = -1;

      if (this.currentMode === 'yt' && this.ytPlayer && typeof this.ytPlayer.getCurrentTime === 'function') {
        try {
          const ytTime = this.ytPlayer.getCurrentTime();
          const expectingZero = this._ytExpectZeroUntil > Date.now();
          if (expectingZero && typeof ytTime === 'number' && ytTime > 2.5) {
            // Reject stale position from previous paused track while YouTube IFrame swaps videos
            time = 0;
          } else if (typeof ytTime === 'number' && !isNaN(ytTime) && isFinite(ytTime) && ytTime > 0) {
            if (expectingZero && ytTime <= 2.2) {
              this._ytExpectZeroUntil = 0;
            }
            time = ytTime;
          } else if (!expectingZero && this._ytMessageTime !== null && (Date.now() - this._ytMessageUpdatedAt < 2500)) {
            time = this._ytMessageTime;
          } else if (typeof ytTime === 'number' && !isNaN(ytTime) && isFinite(ytTime)) {
            if (ytTime <= 0.5) this._ytExpectZeroUntil = 0;
            time = ytTime;
          }
          if (typeof this.ytPlayer.getPlayerState === 'function') {
            ytState = this.ytPlayer.getPlayerState();
          }
          const ytDur = typeof this.ytPlayer.getDuration === 'function' ? this.ytPlayer.getDuration() : 0;
          if (ytDur > 0 && isFinite(ytDur)) dur = ytDur;
          else if (this._ytMessageDuration > 0) dur = this._ytMessageDuration;
        } catch (e) {}

        // Auto-recover if WebView backgrounding/surface swap paused YouTube without user action
        if (this.isPlaying && !this.userRequestedPause && navigator.onLine) {
          if (ytState === window.YT?.PlayerState?.PAUSED || ytState === window.YT?.PlayerState?.CUED) {
            const now = Date.now();
            if (now - this._lastEnsurePlayAt > 1200) {
              this._lastEnsurePlayAt = now;
              try { this.ytPlayer.playVideo(); } catch (e) {}
            }
          }
        }
      }

      // Read HTML5 audio if it is playing or active
      if ((this.currentMode === 'html5' || time === 0) && this.audio && !isNaN(this.audio.currentTime)) {
        if (this.audio.currentTime > 0 || this.currentMode === 'html5') {
          time = this.audio.currentTime;
        }
        if (this.audio.duration > 0 && !isNaN(this.audio.duration) && isFinite(this.audio.duration)) {
          dur = this.audio.duration;
        }
      }

      // Prevent progress bar from snapping back to pre-seek time while player buffers a seek
      if (this.lastSeekTarget) {
        const age = Date.now() - this.lastSeekTarget.at;
        if (age < 950 && Math.abs(time - this.lastSeekTarget.time) > 1.5) {
          time = this.lastSeekTarget.time;
        } else if (age >= 950 || Math.abs(time - this.lastSeekTarget.time) <= 1.5) {
          this.lastSeekTarget = null;
        }
      }

      // Track genuine advancement vs real playback freeze / network drop
      if (this.currentMode === 'yt' && this.isPlaying && !this.userRequestedPause) {
        const hasAdvanced = this._lastYtReportedTime < 0 || Math.abs(time - this._lastYtReportedTime) >= 0.02;
        if (hasAdvanced) {
          this._lastProgressAdvanceAt = Date.now();
          if (this._bufferShowTimer && time > 0.05) {
            clearTimeout(this._bufferShowTimer);
            this._bufferShowTimer = null;
          }
          if (this._ytStallRecoveryCount > 0 && time - (this._ytProgressBaselineOnStall || 0) >= 0.8) {
            this._ytStallRecoveryCount = 0;
          }
          if (this.isLoadingTrack && time > 0.05) {
            this._trackStartedPlaying = true;
            this.isLoadingTrack = false;
            this.loadingReason = '';
            this.isOfflineBlocked = false;
            this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track: this.currentTrack });
          }
        } else if (!navigator.onLine) {
          if (!this.isLoadingTrack) {
            this.isLoadingTrack = true;
            this.isOfflineBlocked = true;
            this.loadingReason = 'Waiting for connection...';
            this.notify('loadingChange', {
              isLoading: true,
              isOffline: true,
              reason: this.loadingReason,
              track: this.currentTrack
            });
          }
        } else {
          const stalledForMs = Date.now() - this._lastProgressAdvanceAt;
          if (stalledForMs > 4000 && ytState !== window.YT?.PlayerState?.PLAYING) {
            if (!this.isLoadingTrack) {
              this.isLoadingTrack = true;
              this.loadingReason = '';
              this.notify('loadingChange', {
                isLoading: true,
                isOffline: false,
                reason: '',
                track: this.currentTrack
              });
            }
          }
          if (stalledForMs > 4500 && (this._ytStallRecoveryCount || 0) < 4 && Date.now() - (this._ytLastRecoveryAt || 0) > 4800) {
            this._recoverYouTubeStall(time, ytState);
          }
        }
        this._lastYtReportedTime = time;
      }

      const durLearned = (this.duration <= 0 && dur > 0);
      this.currentTime = time;
      if (dur > 0) this.duration = dur;
      if (durLearned) {
        this.notifyNativeBridge(this.isPlaying);
      }

      if (Date.now() - this.lastSessionSave > 1500) {
        this.lastSessionSave = Date.now();
        this.savePlaybackSessionState();
      }

      const activeLyricIdx = this.lyricsEngine.getActiveIndex(this.currentTime);
      const safeDur = this.duration > 0 ? this.duration : dur;

      this.notify('timeUpdate', {
        currentTime: this.currentTime,
        duration: safeDur,
        progress: safeDur > 0 ? Math.min(1, Math.max(0, this.currentTime / safeDur)) : 0
      });

      if (this._mixCrossfadeSec > 0) {
        this._tickMixCrossfade(this.currentTime, safeDur);
      }

      this.notify('lyricsUpdate', {
        activeIndex: activeLyricIdx,
        currentTime: this.currentTime
      });

      if ('mediaSession' in navigator && this.duration > 0) {
        try {
          navigator.mediaSession.setPositionState({
            duration: this.duration,
            playbackRate: 1,
            position: this.currentTime
          });
        } catch (e) {}
      }
    }, 200);
  }

  stopYouTubeProgressTracker() {
    if (this.ytProgressInterval) {
      clearInterval(this.ytProgressInterval);
      this.ytProgressInterval = null;
    }
  }

  /**
   * Multi-tier recovery when Android WebView YouTube IFrame stalls mid-track in BUFFERING / UNSTARTED / PAUSED.
   */
  async _recoverYouTubeStall(stalledTime = 0) {
    if (
      this.currentMode !== 'yt'
      || !this.ytPlayer
      || !this.isPlaying
      || this.userRequestedPause
      || !navigator.onLine
      || this._isMixCrossfading
    ) {
      return;
    }

    const track = this.currentTrack;
    const vid = track?.youtubeId;
    if (!track || !vid) return;

    const seq = this._loadSeq;
    const resumeAt = Math.max(0, Math.floor(Number(stalledTime) || Number(this.currentTime) || 0));
    const attempt = this._ytStallRecoveryCount || 0;
    this._ytLastRecoveryAt = Date.now();
    this._ytProgressBaselineOnStall = resumeAt;

    if (attempt === 0) {
      this._ytStallRecoveryCount = 1;
      try {
        if (typeof this.ytPlayer.seekTo === 'function') {
          this.lastSeekTarget = { time: resumeAt, at: Date.now() + 900 };
          this.ytPlayer.seekTo(resumeAt, true);
        }
        this.ytPlayer.playVideo?.();
      } catch {}
      return;
    }

    if (attempt === 1) {
      this._ytStallRecoveryCount = 2;
      this._ytExpectZeroUntil = 0;
      this._ytTargetStartSec = resumeAt;
      try {
        this.lastSeekTarget = resumeAt > 0 ? { time: resumeAt, at: Date.now() + 1800 } : null;
        this.ytPlayer.loadVideoById?.({ videoId: vid, startSeconds: resumeAt });
        this.ytPlayer.playVideo?.();
      } catch {}
      return;
    }

    if (attempt === 2 && !this._retriedAlternateYt) {
      this._ytStallRecoveryCount = 3;
      this._retriedAlternateYt = true;
      try {
        const altId = await musicSearchService.resolveYouTubeVideoId(track, {
          customQuery: `${track.title || ''} ${track.artist || ''} official audio`,
          excludeId: vid
        });
        if (seq !== this._loadSeq || !this.isPlaying || this.userRequestedPause) return;
        if (altId && typeof this.ytPlayer.loadVideoById === 'function') {
          track.youtubeId = altId;
          this._ytExpectZeroUntil = 0;
          this._ytTargetStartSec = resumeAt;
          this.lastSeekTarget = resumeAt > 0 ? { time: resumeAt, at: Date.now() + 1800 } : null;
          this.ytPlayer.loadVideoById({ videoId: altId, startSeconds: resumeAt });
          this.ytPlayer.playVideo?.();
          return;
        }
      } catch {}
    }

    // Final release: never spin forever if stream cannot recover
    this._ytStallRecoveryCount = 4;
    if (track.audioUrl && this.audio) {
      try {
        this.currentMode = 'html5';
        this.audio.src = track.audioUrl;
        this.audio.loop = false;
        this.audio.load();
        await this.audio.play();
        this.isLoadingTrack = false;
        this.loadingReason = '';
        this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track });
        return;
      } catch {}
    }
    this.isLoadingTrack = false;
    this.loadingReason = '';
    this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track });
  }

  updateMediaSessionPlaybackState(state) {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = state;
    }
  }

  initAudioListeners() {
    this.audio.addEventListener('play', () => {
      if (this.currentMode === 'html5') {
        this.isPlaying = true;
        this.updateMediaSessionPlaybackState('playing');
        this.notify('playStateChange', { isPlaying: true });
      }
    });

    this.audio.addEventListener('pause', () => {
      if (this.currentMode === 'html5') {
        this.isPlaying = false;
        this.updateMediaSessionPlaybackState('paused');
        this.notify('playStateChange', { isPlaying: false });
      }
    });

    this.audio.addEventListener('waiting', () => {
      if (this.currentMode === 'html5') {
        this.isLoadingTrack = true;
        this.loadingReason = navigator.onLine ? 'Buffering audio...' : 'Connection lost...';
        this.notify('loadingChange', {
          isLoading: true,
          isOffline: !navigator.onLine,
          reason: this.loadingReason,
          track: this.currentTrack
        });
      }
    });

    this.audio.addEventListener('stalled', () => {
      if (this.currentMode === 'html5' && this.isPlaying) {
        const src = this.audio?.src || '';
        const isLocal = src.startsWith('blob:') || src.startsWith('data:');
        if (!isLocal) {
          this.isLoadingTrack = true;
          this.loadingReason = navigator.onLine ? 'Network slow • Buffering...' : 'Connection lost...';
          this.notify('loadingChange', {
            isLoading: true,
            isOffline: !navigator.onLine,
            reason: this.loadingReason,
            track: this.currentTrack
          });
        }
      }
    });

    this.audio.addEventListener('playing', () => {
      if (this.currentMode === 'html5') {
        this.isLoadingTrack = false;
        this.loadingReason = '';
        this.isOfflineBlocked = false;
        this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track: this.currentTrack });
      }
    });

    this.audio.addEventListener('canplay', () => {
      if (this.currentMode === 'html5') {
        this.isLoadingTrack = false;
        this.notify('loadingChange', { isLoading: false, track: this.currentTrack });
      }
    });

    this.audio.addEventListener('timeupdate', () => {
      if (this.audio.currentTime > 0 || this.currentMode === 'html5') {
        if (this.isLoadingTrack && this.currentMode === 'html5' && this.audio.currentTime > 0) {
          this.isLoadingTrack = false;
          this.loadingReason = '';
          this.isOfflineBlocked = false;
          this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track: this.currentTrack });
        }
        this.currentTime = this.audio.currentTime;
        if (this.audio.duration > 0 && !isNaN(this.audio.duration) && isFinite(this.audio.duration)) {
          this.duration = this.audio.duration;
        }

        const activeLyricIdx = this.lyricsEngine.getActiveIndex(this.currentTime);

        this.notify('timeUpdate', {
          currentTime: this.currentTime,
          duration: this.duration || this.currentTrack?.duration || 0,
          progress: (this.duration > 0) ? (this.currentTime / this.duration) : 0
        });

        this.notify('lyricsUpdate', {
          activeIndex: activeLyricIdx,
          currentTime: this.currentTime
        });

        if ('mediaSession' in navigator && this.duration > 0) {
          try {
            navigator.mediaSession.setPositionState({
              duration: this.duration,
              playbackRate: this.audio.playbackRate || 1,
              position: this.currentTime
            });
          } catch (e) {}
        }
      }
    });

    this.audio.addEventListener('loadedmetadata', () => {
      if (this.audio.duration > 0 && !isNaN(this.audio.duration) && isFinite(this.audio.duration)) {
        this.duration = this.audio.duration;
      }
      this.notify('timeUpdate', {
        currentTime: this.currentTime,
        duration: this.duration,
        progress: (this.duration > 0) ? (this.currentTime / this.duration) : 0
      });
    });

    this.audio.addEventListener('ended', () => {
      if (this.currentMode === 'html5') {
        this.handleTrackEnded();
      }
    });

    this.audio.addEventListener('error', (err) => {
      if (this.currentMode === 'html5') {
        console.warn('Audio playback error', err);
        this.isLoadingTrack = false;
        this.notify('loadingChange', { isLoading: false, track: this.currentTrack });
      }
    });

    this.setupMediaSession();
  }

  setupMediaSession() {
    if ('mediaSession' in navigator) {
      navigator.mediaSession.setActionHandler('play', () => this.play());
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => this.prev());
      navigator.mediaSession.setActionHandler('nexttrack', () => this.next());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (details.seekTime !== undefined) {
          this.seek(details.seekTime);
        }
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        const offset = details.seekOffset || 10;
        this.seek(Math.max(0, this.currentTime - offset));
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        const offset = details.seekOffset || 10;
        this.seek(Math.min(this.duration, this.currentTime + offset));
      });
    }
  }

  initEqualizerAudioContext(canConnectElement = false) {
    try {
      if (!this.audioContext) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.audioContext = new AudioCtx();
      }

      if (this.audioContext.state === 'suspended') {
        this.audioContext.resume();
      }

      if (!this.eqFilters || this.eqFilters.length === 0) {
        const bands = [
          { freq: 60, type: 'lowshelf' },
          { freq: 230, type: 'peaking' },
          { freq: 910, type: 'peaking' },
          { freq: 4000, type: 'peaking' },
          { freq: 14000, type: 'highshelf' }
        ];
        this.eqFilters = bands.map((b, i) => {
          const filter = this.audioContext.createBiquadFilter();
          filter.type = b.type;
          filter.frequency.value = b.freq;
          filter.Q.value = 1.0;
          filter.gain.value = this.currentEqGains?.[i] || 0;
          return filter;
        });
      }

      // Only wire MediaElementAudioSourceNode for same-origin/blob audio so remote non-CORS URLs are never silenced
      if (canConnectElement && !this.eqConnected && this.audio) {
        this.sourceNode = this.audioContext.createMediaElementSource(this.audio);
        let prev = this.sourceNode;
        this.eqFilters.forEach((filter) => {
          prev.connect(filter);
          prev = filter;
        });
        prev.connect(this.audioContext.destination);
        this.eqConnected = true;
      }
    } catch (err) {
      console.warn('Web Audio initialization fallback:', err);
    }
  }

  setEqualizerPreset(presetName) {
    this.currentEqPreset = presetName;
    const presets = {
      'flat': [0, 0, 0, 0, 0],
      'bass': [7, 5, 1, 0, -1],
      'vocal': [-2, 1, 6, 4, 2],
      'acoustic': [3, 2, 1, 3, 4],
      'electronic': [5, 4, 0, 3, 5],
      'rock': [5, 3, -1, 3, 6]
    };
    const gains = presets[presetName] || presets.flat;
    this.currentEqGains = [...gains];
    if (this.eqFilters && this.eqFilters.length === 5) {
      this.eqFilters.forEach((filter, idx) => {
        filter.gain.value = gains[idx] || 0;
      });
    }
  }

  setEqualizerBandGain(index, dbGain) {
    if (this.currentEqGains && index >= 0 && index < 5) {
      this.currentEqGains[index] = dbGain;
    }
    if (this.eqFilters && this.eqFilters[index]) {
      this.eqFilters[index].gain.value = dbGain;
    }
  }

  playTrackAtIndex(index, autoPlay = true) {
    if (index < 0 || index >= this.queue.length) return;
    const targetTrack = this.queue[index];
    // Desktop parity: clicking the active track in queue restarts cleanly without rebuilding
    if (index === this.queueIndex && this.currentTrack && Storage.isSameTrack(this.currentTrack, targetTrack)) {
      this.seek(0);
      if (autoPlay) this.play();
      return;
    }

    const state = this.sourceStates[this.activeSource];
    if (state) {
      // Jumping manually resets pending play-next tail unless stepping sequentially into index+1
      if (index === this.queueIndex + 1) {
        state.playNextCount = Math.max(0, (state.playNextCount || 0) - 1);
      } else {
        state.playNextCount = 0;
      }
      state.queueIndex = index;
      if (this.isShuffle && state.shuffleOrder && state.shuffleOrder.length > 0) {
        const sIdx = state.shuffleOrder.findIndex(t => Storage.isSameTrack(t, targetTrack));
        state.shuffleIndex = sIdx !== -1 ? sIdx : index;
      }
    }

    this.queueIndex = index;
    this.loadTrack(targetTrack, autoPlay, false);
    this.savePlaybackSessionState();
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });

    if (this.activeSource === 'youtube' && this.queueIndex >= this.queue.length - 3) {
      this.ensureQueueDepth();
    }
  }

  /**
   * Plays a song from Played Earlier history even while another track is playing,
   * preserving all Up Next tracks & Play Next order cleanly.
   */
  playFromQueueHistory(historyIdx, autoPlay = true) {
    if (historyIdx < 0 || historyIdx >= this.queue.length) return;
    if (historyIdx >= this.queueIndex) {
      this.playTrackAtIndex(historyIdx, autoPlay);
      return;
    }

    const newQ = [...this.queue];
    const [picked] = newQ.splice(historyIdx, 1);
    const adjustedCur = Math.max(0, this.queueIndex - 1);
    // Insert right after the outgoing track so outgoing enters history and Up Next stays intact
    const newCurIdx = adjustedCur + 1;
    newQ.splice(newCurIdx, 0, picked);

    this.queue = newQ;
    this.queueIndex = newCurIdx;

    const state = this.sourceStates[this.activeSource];
    if (state) {
      state.queue = [...newQ];
      state.queueIndex = newCurIdx;
      if (state.isShuffle && Array.isArray(state.shuffleOrder) && state.shuffleOrder.length > 0) {
        const sIdx = state.shuffleOrder.findIndex(t => Storage.isSameTrack(t, picked));
        let curSIdx = typeof state.shuffleIndex === 'number' ? state.shuffleIndex : adjustedCur;
        if (sIdx !== -1) {
          state.shuffleOrder.splice(sIdx, 1);
          if (sIdx <= curSIdx) curSIdx = Math.max(0, curSIdx - 1);
        }
        const nextSIdx = Math.min(state.shuffleOrder.length, curSIdx + 1);
        state.shuffleOrder.splice(nextSIdx, 0, picked);
        state.shuffleIndex = nextSIdx;
        state.queue = [...state.shuffleOrder];
        this.queue = state.queue;
        this.queueIndex = nextSIdx;
        state.queueIndex = nextSIdx;
      }
    }

    this.loadTrack(picked, autoPlay, false);
    this.savePlaybackSessionState();
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
  }

  /**
   * Reshuffles all upcoming tracks after Now Playing; callable repeatedly anytime.
   */
  reshuffleUpcoming() {
    if (!Array.isArray(this.queue) || this.queue.length <= 1) return false;
    const curIdx = Math.max(0, Math.min(this.queueIndex, this.queue.length - 1));
    const prefix = this.queue.slice(0, curIdx + 1);
    const upcoming = shuffleArray(this.queue.slice(curIdx + 1));
    const reshuffled = [...prefix, ...upcoming];

    this.queue = reshuffled;
    this.isShuffle = true;

    const state = this.sourceStates[this.activeSource];
    if (state) {
      state.isShuffle = true;
      state.playNextCount = 0;
      state.queue = [...reshuffled];
      state.queueIndex = curIdx;
      state.shuffleOrder = [...reshuffled];
      state.shuffleIndex = curIdx;
    }

    this._invalidateMixStandbyIfIdle();
    this.savePlaybackSessionState();
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
    return true;
  }

  /**
   * Moves any track in the queue into the Play Next FIFO tail (2nd added plays after 1st added, etc.)
   */
  moveQueueTrackToPlayNext(targetIdx) {
    if (targetIdx < 0 || targetIdx >= this.queue.length) return false;
    const targetTrack = this.queue[targetIdx];
    const state = this.sourceStates[this.activeSource];
    const pnCount = state?.playNextCount || 0;

    if (targetIdx === this.queueIndex) {
      window.dispatchEvent(new CustomEvent('melo-toast', {
        detail: { message: 'This track is currently playing', isSuccess: false }
      }));
      return false;
    }
    if (targetIdx > this.queueIndex && targetIdx <= this.queueIndex + Math.max(1, pnCount)) {
      window.dispatchEvent(new CustomEvent('melo-toast', {
        detail: { message: `"${targetTrack?.title || 'Track'}" is already queued to play next`, isSuccess: false }
      }));
      return false;
    }

    const newQ = [...this.queue];
    const [moved] = newQ.splice(targetIdx, 1);
    const adjustedCur = targetIdx < this.queueIndex ? this.queueIndex - 1 : this.queueIndex;
    const insertIdx = Math.min(newQ.length, adjustedCur + 1 + pnCount);
    newQ.splice(insertIdx, 0, moved);

    this.queue = newQ;
    this.queueIndex = adjustedCur;

    if (state) {
      state.playNextCount = pnCount + 1;
      state.queue = [...newQ];
      state.queueIndex = adjustedCur;
      if (state.isShuffle && Array.isArray(state.shuffleOrder) && state.shuffleOrder.length > 0) {
        const sIdx = state.shuffleOrder.findIndex(t => Storage.isSameTrack(t, moved));
        let curSIdx = typeof state.shuffleIndex === 'number' ? state.shuffleIndex : adjustedCur;
        if (sIdx !== -1) {
          state.shuffleOrder.splice(sIdx, 1);
          if (sIdx < curSIdx) curSIdx = Math.max(0, curSIdx - 1);
        }
        state.shuffleOrder.splice(Math.min(state.shuffleOrder.length, curSIdx + 1 + pnCount), 0, moved);
        state.shuffleIndex = curSIdx;
        state.queue = [...state.shuffleOrder];
        this.queue = state.queue;
        this.queueIndex = curSIdx;
        state.queueIndex = curSIdx;
      }
    }

    this._invalidateMixStandbyIfIdle();
    this.savePlaybackSessionState();
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
    window.dispatchEvent(new CustomEvent('melo-toast', {
      detail: { message: `Will play next: "${moved.title}"` }
    }));
    return true;
  }

  removeFromQueue(index) {
    if (index < 0 || index >= this.queue.length) return;
    if (index === this.queueIndex && this.queue.length === 1) return;

    const wasCurrent = index === this.queueIndex;
    const state = this.sourceStates[this.activeSource];
    const wasInPlayNextTail = state && index > this.queueIndex && index <= this.queueIndex + (state.playNextCount || 0);
    const removedTrack = this.queue.splice(index, 1)[0];
    if (index < this.queueIndex) {
      this.queueIndex = Math.max(0, this.queueIndex - 1);
    } else if (this.queueIndex >= this.queue.length) {
      this.queueIndex = Math.max(0, this.queue.length - 1);
    }

    if (state) {
      if (wasInPlayNextTail) {
        state.playNextCount = Math.max(0, (state.playNextCount || 0) - 1);
      } else if (wasCurrent) {
        state.playNextCount = 0;
      }
      state.queue = [...this.queue];
      if (state.originalQueue) {
        const origIdx = state.originalQueue.findIndex(t => Storage.isSameTrack(t, removedTrack));
        if (origIdx !== -1) state.originalQueue.splice(origIdx, 1);
      }
      if (state.shuffleOrder && state.shuffleOrder.length > 0) {
        const sIdx = state.shuffleOrder.findIndex(t => Storage.isSameTrack(t, removedTrack));
        if (sIdx !== -1) {
          state.shuffleOrder.splice(sIdx, 1);
          if (sIdx < state.shuffleIndex) {
            state.shuffleIndex = Math.max(0, state.shuffleIndex - 1);
          } else if (state.shuffleIndex >= state.shuffleOrder.length) {
            state.shuffleIndex = Math.max(0, state.shuffleOrder.length - 1);
          }
        }
      }
      state.queueIndex = this.queueIndex;
    }

    if (wasCurrent && this.queue[this.queueIndex]) {
      this.loadTrack(this.queue[this.queueIndex], this.isPlaying, false);
    } else if (this._isMixCrossfading && this._mixFadeTargetTrack && Storage.isSameTrack(removedTrack, this._mixFadeTargetTrack)) {
      this._cancelMixCrossfade({ resetSession: false });
    } else {
      this._invalidateMixStandbyIfIdle();
    }
    this.savePlaybackSessionState();
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
  }

  clearQueue() {
    const state = this.sourceStates[this.activeSource];
    if (state) state.playNextCount = 0;
    if (this.currentTrack) {
      this.queue = [this.currentTrack];
      this.queueIndex = 0;
      if (state) {
        state.queue = [this.currentTrack];
        state.originalQueue = [this.currentTrack];
        state.shuffleOrder = [this.currentTrack];
        state.shuffleIndex = 0;
        state.queueIndex = 0;
      }
    } else {
      this.queue = [];
      this.queueIndex = 0;
      if (state) {
        state.queue = [];
        state.originalQueue = [];
        state.shuffleOrder = [];
        state.shuffleIndex = 0;
        state.queueIndex = 0;
      }
    }
    this._invalidateMixStandbyIfIdle();
    this.savePlaybackSessionState();
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
  }

  setQueue(tracks, startIndex = 0, autoPlay = true, explicitSource = null, options = {}) {
    if (!tracks || tracks.length === 0) return;
    const safeIndex = Math.max(0, Math.min(startIndex, tracks.length - 1));
    const targetTrack = tracks[safeIndex];
    const source = explicitSource || (isDeviceTrack(targetTrack) ? 'device' : 'youtube');
    const state = this.sourceStates[source];

    // Desktop parity: clicking the already-active song preserves current queue & restarts at 0:00
    const isSameTrackPlaying =
      !options.forceRebuild &&
      source === this.activeSource &&
      this.currentTrack &&
      Storage.isSameTrack(this.currentTrack, targetTrack) &&
      state.isShuffle === this.isShuffle;

    const isSameListContext =
      tracks.length === 1 ||
      (Array.isArray(state?.originalQueue) &&
        state.originalQueue.length === tracks.length &&
        Storage.isSameTrack(state.originalQueue[0], tracks[0]) &&
        Storage.isSameTrack(state.originalQueue[tracks.length - 1], tracks[tracks.length - 1]));

    if (isSameTrackPlaying && isSameListContext) {
      if (options?.mixSession && source === 'youtube' && Number(options.crossfadeSec) > 0) {
        this.setMixSessionCrossfade(Number(options.crossfadeSec));
      }
      this.seek(0);
      if (autoPlay) this.play();
      this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
      return;
    }

    if (source !== this.activeSource) {
      this.snapshotCurrentSource();
      this.activeSource = source;
    }

    if (options?.mixSession && source === 'youtube' && Number(options.crossfadeSec) > 0) {
      this.setMixSessionCrossfade(Number(options.crossfadeSec));
    } else if (options?.mixSession === false || options?.crossfadeSec === 0 || source !== 'youtube') {
      this._cancelMixCrossfade({ resetSession: true });
    } else {
      // Starting another online song/playlist preserves active crossfade session while cleanly stopping any in-flight fade
      this._cancelMixCrossfade({ resetSession: false });
    }

    state.originalQueue = [...tracks];
    state.playNextCount = 0;
    state.repeatMode = state.repeatMode || this.repeatMode;

    if (state.isShuffle) {
      const remaining = tracks.filter((_, idx) => idx !== safeIndex);
      const shuffled = shuffleArray(remaining);
      state.shuffleOrder = [targetTrack, ...shuffled];
      state.shuffleIndex = 0;
      state.queue = [...state.shuffleOrder];
      state.queueIndex = 0;
    } else {
      state.queue = [...tracks];
      state.queueIndex = safeIndex;
      state.shuffleOrder = [];
      state.shuffleIndex = 0;
    }

    this.queue = state.queue;
    this.queueIndex = state.queueIndex;
    this.isShuffle = state.isShuffle;
    this.repeatMode = state.repeatMode;

    // Load track immediately; handle Radio Queue population/append below cleanly
    this.loadTrack(this.queue[this.queueIndex], autoPlay, false, {
      preserveMixSession: Boolean(options?.mixSession)
    });
    this.savePlaybackSessionState();
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });

    if (source === 'youtube') {
      if (tracks.length === 1) {
        // Single-song / Search play: build full YouTube Music Radio queue around clicked song
        this.populateSmartQueue(this.queue[this.queueIndex]);
      } else if (tracks.length <= 8 || this.queueIndex >= this.queue.length - 3) {
        // Short playlists/albums (<= 8 tracks) or near-end index: append related Radio tracks smoothly
        this.ensureQueueDepth(true);
      }
    }
  }

  async _fetchRadioAdditionsForSeed(seedTrack) {
    if (!seedTrack) return [];
    const getVid = (t) => t?.youtubeId || t?.videoId ||
      (typeof t?.id === 'string' && t.id.startsWith('yt-') ? t.id.slice(3) : '');

    let vid = getVid(seedTrack);
    if (!vid && navigator.onLine) {
      try {
        vid = await musicSearchService.resolveYouTubeVideoId(seedTrack);
        if (vid) {
          seedTrack.youtubeId = vid;
          seedTrack.videoId = seedTrack.videoId || vid;
        }
      } catch (e) {}
    }

    let candidateTracks = [];
    if (vid && navigator.onLine) {
      try {
        candidateTracks = await homeFeedService.getRadioQueue(vid, seedTrack, {
          queue: this.queue,
          forceFresh: true
        });
      } catch (e) {
        console.warn('InnerTube radio queue error:', e);
      }
    }

    let uniqueNew = (candidateTracks || []).filter(candidate =>
      candidate && !this.queue.some(existing => Storage.isSameTrack(existing, candidate))
    );

    // Desktop parity fallback: if queue already has those radio tracks, try currentTrack's radio
    if (uniqueNew.length < 3 && this.currentTrack && !Storage.isSameTrack(this.currentTrack, seedTrack)) {
      const curVid = getVid(this.currentTrack);
      if (curVid && navigator.onLine) {
        try {
          const curRadio = await homeFeedService.getRadioQueue(curVid, this.currentTrack, {
            queue: this.queue,
            forceFresh: true
          });
          const extra = (curRadio || []).filter(candidate =>
            candidate &&
            !this.queue.some(existing => Storage.isSameTrack(existing, candidate)) &&
            !uniqueNew.some(u => Storage.isSameTrack(u, candidate))
          );
          uniqueNew = [...uniqueNew, ...extra];
        } catch (e) {}
      }
    }

    // Final online catalog fallback if InnerTube repeated tracks
    if (uniqueNew.length < 4 && navigator.onLine) {
      const seenTitles = new Set(this.queue.map(t => (t.title || '').trim().toUpperCase()));
      const fallback = await musicSearchService.getSmartQueueForTrack(
        seedTrack,
        SAMPLE_TRACKS,
        Array.from(seenTitles)
      );
      const rankedFallback = tasteEngine.rankAndDiversifyCandidates(fallback || [], {
        seedTrack,
        queue: [...this.queue, ...uniqueNew]
      });
      const extraFallback = (rankedFallback.length > 0 ? rankedFallback : (fallback || [])).filter(candidate =>
        candidate &&
        !this.queue.some(existing => Storage.isSameTrack(existing, candidate)) &&
        !uniqueNew.some(u => Storage.isSameTrack(u, candidate))
      );
      uniqueNew = [...uniqueNew, ...extraFallback];
    }

    return uniqueNew;
  }

  /**
   * Generates a smart Up Next radio queue tailored to the selected track (YouTube mode ONLY)
   */
  async populateSmartQueue(seedTrack) {
    if (this.activeSource !== 'youtube' || !seedTrack) return;
    if (this.isReplenishingQueue) return;
    this.isReplenishingQueue = true;
    try {
      const additions = await this._fetchRadioAdditionsForSeed(seedTrack);
      if (additions.length > 0 && this.currentTrack && Storage.isSameTrack(this.currentTrack, seedTrack)) {
        this.queue.push(...additions);
        const state = this.sourceStates.youtube;
        if (state) {
          state.originalQueue.push(...additions);
          state.queue = [...this.queue];
          if (state.isShuffle && Array.isArray(state.shuffleOrder)) {
            state.shuffleOrder.push(...additions);
          }
        }
        this.savePlaybackSessionState();
        this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
      }
    } catch (e) {
      console.warn('Smart queue population fallback:', e);
    } finally {
      this.isReplenishingQueue = false;
    }
  }

  /**
   * Endless Queue Auto-Refill (Desktop parity: triggers at queueIndex >= queue.length - 3)
   */
  async ensureQueueDepth(force = false) {
    if (this.activeSource !== 'youtube') return;
    if (this.isReplenishingQueue) return;
    if (!force && this.queueIndex < this.queue.length - 3) return;

    const seedTrack = this.queue[this.queue.length - 1] || this.currentTrack;
    if (!seedTrack) return;

    this.isReplenishingQueue = true;
    try {
      const newAdditions = await this._fetchRadioAdditionsForSeed(seedTrack);
      if (newAdditions.length > 0) {
        this.queue.push(...newAdditions);
        const state = this.sourceStates.youtube;
        if (state) {
          state.originalQueue.push(...newAdditions);
          state.queue = [...this.queue];
          if (state.isShuffle && Array.isArray(state.shuffleOrder)) {
            state.shuffleOrder.push(...newAdditions);
          }
        }
        this.savePlaybackSessionState();
        this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
      }
    } catch (e) {
      console.warn('Endless queue replenishment fallback:', e);
    } finally {
      this.isReplenishingQueue = false;
    }
  }

  updateMediaSessionMetadata() {
    if ('mediaSession' in navigator && this.currentTrack) {
      let coverUrl = getTrackArtworkUrl(this.currentTrack);
      if (!coverUrl || coverUrl.startsWith('data:image/svg')) {
        coverUrl = '/icons/logo.png';
      }
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: this.currentTrack.title || 'MUSE Track',
          artist: this.currentTrack.artist || 'MUSE Artist',
          album: this.currentTrack.album || 'MUSE',
          artwork: [
            { src: coverUrl, sizes: '96x96', type: 'image/jpeg' },
            { src: coverUrl, sizes: '128x128', type: 'image/jpeg' },
            { src: coverUrl, sizes: '256x256', type: 'image/jpeg' },
            { src: coverUrl, sizes: '512x512', type: 'image/jpeg' }
          ]
        });
      } catch (e) {
        console.warn('Error setting MediaSession metadata', e);
      }
    }
  }

  subscribe(event, callback) {
    if (this.listeners[event]) {
      this.listeners[event].push(callback);
    }
    return () => {
      this.listeners[event] = this.listeners[event].filter(cb => cb !== callback);
    };
  }

  notify(event, data) {
    if (event === 'timeUpdate' && this.isPlaying && this.currentTrack && this._playTelemetry) {
      this._tickPlayTelemetry(data?.currentTime ?? this.currentTime, data?.duration ?? this.duration);
    }
    if (this.listeners[event]) {
      this.listeners[event].forEach(cb => cb(data));
    }
  }

  _tickPlayTelemetry(curTime, durSec) {
    const t = this._playTelemetry;
    if (!t || !t.track || !this.currentTrack) return;
    if (!Storage.isSameTrack(t.track, this.currentTrack)) return;

    const pos = Math.max(0, Number(curTime) || 0);
    const delta = pos - t.lastPosSec;
    t.lastPosSec = pos;

    // Only credit continuous real forward playback (ignore seeks / buffer jumps > 3.5s)
    if (delta > 0 && delta <= 3.5) {
      t.accumulatedSec += delta;
    }

    const dur = Number(durSec) || Number(this.duration) || Number(t.track.duration) || 180;
    const thresholdSec = Math.min(28, Math.max(12, dur * 0.35));
    if (!t.verifiedListenLogged && t.accumulatedSec >= thresholdSec) {
      t.verifiedListenLogged = true;
      tasteEngine.recordPlay(t.track);
    }
  }

  async loadTrackLyrics(track) {
    if (!track) return;
    const targetId = track.id;
    this.lyricsEngine.isLoading = true;
    this.notify('lyricsLoaded', { isLoading: true, track });
    try {
      const result = await this.lyricsEngine.fetchLyrics(track);
      if (this.currentTrack?.id === targetId) {
        this.lyricsEngine.isLoading = false;
        this.notify('lyricsLoaded', { isLoading: false, track, result });
      }
    } catch (e) {
      if (this.currentTrack?.id === targetId) {
        this.lyricsEngine.isLoading = false;
        this.notify('lyricsLoaded', { isLoading: false, track, result: { type: 'none', lines: [] } });
      }
    }
  }

  _applyHtml5ResumeTime(startSec) {
    const target = Math.max(0, Number(startSec) || 0);
    if (target <= 0 || !this.audio) return;
    this.currentTime = target;
    this.lastSeekTarget = { time: target, at: Date.now() + 1200 };
    const applySeek = () => {
      try {
        if (!this.audio) return;
        const maxDur = (this.audio.duration && isFinite(this.audio.duration)) ? Math.max(0, this.audio.duration - 0.5) : target;
        this.audio.currentTime = Math.min(target, maxDur > 0 ? maxDur : target);
      } catch (e) {}
    };
    if (this.audio.readyState >= 1) {
      applySeek();
    } else {
      const onReady = () => {
        this.audio.removeEventListener('loadedmetadata', onReady);
        this.audio.removeEventListener('canplay', onReady);
        applySeek();
      };
      this.audio.addEventListener('loadedmetadata', onReady);
      this.audio.addEventListener('canplay', onReady);
    }
  }

  _finalizePlaybackOutcome({ endedNaturally = false } = {}) {
    const telemetry = this._playTelemetry;
    if (!telemetry || !telemetry.track || telemetry.completedLogged) return;
    if (this.currentTrack && !Storage.isSameTrack(telemetry.track, this.currentTrack) && endedNaturally) {
      return;
    }

    const listenedSec = Math.max(0, Number(telemetry.accumulatedSec) || 0);
    const positionSec = Number(this.currentTime) > 0 ? Number(this.currentTime) : listenedSec;
    const durSec = Number(this.duration) || Number(telemetry.track.duration) || 210;

    // Credit verified listen only if genuine natural completion after >= 10s actual playback
    if (!telemetry.verifiedListenLogged && endedNaturally && listenedSec >= 10) {
      telemetry.verifiedListenLogged = true;
      tasteEngine.recordPlay(telemetry.track);
    }

    const isCompleted =
      (endedNaturally && listenedSec >= 10) ||
      (listenedSec >= 45 && durSec > 0 && listenedSec >= durSec * 0.65) ||
      listenedSec >= 120;

    const isEarlySkip =
      !endedNaturally &&
      !isCompleted &&
      !telemetry.verifiedListenLogged &&
      listenedSec >= 1.5 &&
      listenedSec < 25 &&
      (durSec <= 0 || (listenedSec / durSec) < 0.25);

    if (isCompleted || isEarlySkip) {
      telemetry.completedLogged = true;
      tasteEngine.recordTrackOutcome(telemetry.track, {
        completed: isCompleted,
        skippedEarly: isEarlySkip,
        listenedSec: listenedSec || positionSec
      });
    }
  }

  /**
   * Loads track with buffering/loading state & resilient background audio playback
   */
  async loadTrack(track, autoPlay = true, buildSmartQueue = true, { resumeTime = 0, preserveMixSession = false } = {}) {
    if (!track) return;
    this._cancelMixCrossfade({ resetSession: false });
    if (this._playTelemetry?.track && !Storage.isSameTrack(this._playTelemetry.track, track)) {
      this._finalizePlaybackOutcome({ endedNaturally: false });
    }
    const loadSeq = (this._loadSeq || 0) + 1;
    this._loadSeq = loadSeq;
    this._lastLoadAt = Date.now();
    this.userRequestedPause = false;
    if (autoPlay && typeof window !== 'undefined' && window.AndroidMusicBridge?.setPlaybackActive) {
      try { window.AndroidMusicBridge.setPlaybackActive(true); } catch {}
    }
    this._restoredUnloadedTrack = false;
    track.cover = getTrackArtworkUrl(track);
    this.currentTrack = track;
    this.pendingResumeTime = Math.max(0, Number(resumeTime) || 0);
    this._ytTargetStartSec = this.pendingResumeTime;
    this.currentTime = this.pendingResumeTime;
    this._ytExpectZeroUntil = this.pendingResumeTime === 0 ? Date.now() + 2000 : 0;
    this.duration = normalizeDurationSeconds(track.duration);
    this.lastSeekTarget = this.pendingResumeTime > 0 ? { time: this.pendingResumeTime, at: Date.now() + 1800 } : null;
    this._lastProgressAdvanceAt = Date.now();
    this._lastYtReportedTime = -1;
    this._ytMessageTime = null;
    this._ytMessageDuration = null;
    this._ytMessageUpdatedAt = 0;
    this._trackStartedPlaying = false;
    this._retriedAlternateYt = false;
    this._ytStallRecoveryCount = 0;
    this._ytLastRecoveryAt = 0;
    this._ytProgressBaselineOnStall = -1;
    if (this._bufferShowTimer) {
      clearTimeout(this._bufferShowTimer);
      this._bufferShowTimer = null;
    }
    if (this._loadingSafetyTimer) {
      clearTimeout(this._loadingSafetyTimer);
      this._loadingSafetyTimer = null;
    }

    // Preserve resume position when restoring a paused track, otherwise reset to 0
    this.notify('timeUpdate', {
      currentTime: this.pendingResumeTime,
      duration: this.duration,
      progress: (this.pendingResumeTime > 0 && this.duration > 0) ? Math.min(1, this.pendingResumeTime / this.duration) : 0
    });

    const isDeviceTrack = checkIsDeviceTrack(track);
    const targetSource = isDeviceTrack ? 'device' : 'youtube';

    if (targetSource !== this.activeSource) {
      this.snapshotCurrentSource();
      this.activeSource = targetSource;
      const state = this.sourceStates[targetSource];
      this.queue = state.queue;
      this.queueIndex = state.queueIndex;
      this.isShuffle = state.isShuffle;
      this.repeatMode = state.repeatMode;
    }

    // Synchronize queue index with active track
    const existingIndex = this.queue.findIndex(t => t.id === track.id);
    if (existingIndex !== -1) {
      this.queueIndex = existingIndex;
    } else {
      if (this.queue.length === 0 || this.queueIndex === 0) {
        this.queue.unshift(track);
        this.queueIndex = 0;
      } else {
        this.queue.splice(this.queueIndex + 1, 0, track);
        this.queueIndex++;
      }
      if (this.sourceStates[this.activeSource]) {
        this.sourceStates[this.activeSource].originalQueue = [...this.queue];
      }
    }
    if (this.sourceStates[this.activeSource]) {
      this.sourceStates[this.activeSource].queueIndex = this.queueIndex;
    }
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });

    // Load lyrics (instant embedded if available, then live multi-tier LRCLIB fetch)
    this.lyricsEngine.parseLrc(track.lyrics || '');
    this.lyricsEngine.setTrack(track);
    this.loadTrackLyrics(track);

    this.updateMediaSessionMetadata();
    this.notify('trackChange', track);

    // Track recent play history immediately; record verified taste/repeat listen only once real playback threshold passes
    if (autoPlay && track && track.title) {
      Storage.addRecentSong(track);
      this._playTelemetry = {
        track: { ...track },
        startedAt: Date.now(),
        lastPosSec: this.pendingResumeTime || 0,
        accumulatedSec: 0,
        verifiedListenLogged: false,
        completedLogged: false
      };
      const tUpper = (track.title || '').trim().toUpperCase();
      const hist = this.sourceStates[this.activeSource]?.history || this.history;
      if (!hist.includes(tUpper)) {
        hist.push(tUpper);
        if (hist.length > 80) hist.shift();
      }
    }

    // --- 1. DEVICE MODE PLAYBACK (Strict Isolation) ---
    if (isDeviceTrack) {
      this.stopYouTubeProgressTracker();
      if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
        try { this.ytPlayer.pauseVideo(); } catch (e) {}
      }

      // Check if Android Native Bridge is available for reliable ContentResolver playback
      const hasNativeBridge = typeof window !== 'undefined' &&
        window.AndroidMusicBridge &&
        typeof window.AndroidMusicBridge.playDeviceTrackNative === 'function';

      if (hasNativeBridge && (track.contentUri || track.filePath)) {
        this.currentMode = 'native';
        const resumeNativeSec = this.pendingResumeTime || 0;
        this.pendingResumeTime = 0;
        try {
          this.audio.pause();
        } catch (e) {}

        const queueJson = JSON.stringify(this.queue);
        const trackJson = JSON.stringify(track);

        window.AndroidMusicBridge.playDeviceTrackNative(
          trackJson,
          queueJson,
          this.queueIndex,
          this.isShuffle,
          this.repeatMode
        );
        if (resumeNativeSec > 0 && typeof window.AndroidMusicBridge.seekDeviceAudio === 'function') {
          try { window.AndroidMusicBridge.seekDeviceAudio(resumeNativeSec); } catch (e) {}
          setTimeout(() => {
            try { window.AndroidMusicBridge?.seekDeviceAudio?.(resumeNativeSec); } catch (e) {}
          }, 160);
        }

        this.isPlaying = autoPlay;
        this.isLoadingTrack = false;
        this.loadingReason = '';
        this.isOfflineBlocked = false;
        this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track });
        this.updateMediaSessionPlaybackState(autoPlay ? 'playing' : 'paused');
        if (autoPlay) {
          this.startNativeProgressTracker();
        } else {
          this.stopNativeProgressTracker();
        }
        this.notify('playStateChange', { isPlaying: autoPlay });
        this.savePlaybackSessionState();
        return;
      }

      // Web / Browser / Manual Blob Fallback
      this.currentMode = 'html5';
      this.stopNativeProgressTracker();

      let audioSrc = null;
      if (track.blob instanceof Blob) {
        audioSrc = URL.createObjectURL(track.blob);
      } else if (track.contentUri) {
        if (typeof window !== 'undefined' && window.Capacitor && typeof window.Capacitor.convertFileSrc === 'function') {
          audioSrc = window.Capacitor.convertFileSrc(track.contentUri);
        } else {
          audioSrc = track.contentUri;
        }
      } else {
        const audioBlob = await Storage.getOfflineAudioBlob(track.id);
        if (audioBlob instanceof Blob) {
          audioSrc = URL.createObjectURL(audioBlob);
        }
      }

      if (!audioSrc) {
        console.warn('Device audio track is unavailable:', track.title);
        this.isLoadingTrack = false;
        this.notify('loadingChange', { isLoading: false, track });
        window.dispatchEvent(new CustomEvent('melo-toast', {
          detail: {
            message: `Unavailable: ${track.title}`,
            isSuccess: false
          }
        }));
        return;
      }

      try {
        const startSec = this.pendingResumeTime || 0;
        this.pendingResumeTime = 0;
        this.audio.src = audioSrc;
        this.audio.loop = false;
        this.audio.load();
        this._applyHtml5ResumeTime(startSec);
        if (autoPlay) {
          this.play();
        }
        this.savePlaybackSessionState();
        this.notifyNativeBridge(autoPlay);
      } catch (err) {
        console.error('Error loading device track into HTML5 Audio:', err);
      }
      return;
    }

    // --- 2. YOUTUBE MODE PLAYBACK ---
    if (buildSmartQueue) {
      this.populateSmartQueue(track);
    } else {
      this.ensureQueueDepth();
    }

    // Check offline cached audio blob for YouTube track
    let audioBlob = track.blob;
    if (!audioBlob && !navigator.onLine) {
      audioBlob = await Storage.getOfflineAudioBlob(track.id);
    }

    if (audioBlob && (!navigator.onLine || isDeviceTrack)) {
      this.currentMode = 'html5';
      this.stopYouTubeProgressTracker();
      if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
        try { this.ytPlayer.pauseVideo(); } catch (e) {}
      }

      const startSec = this.pendingResumeTime || 0;
      this.pendingResumeTime = 0;
      this.audio.src = URL.createObjectURL(audioBlob);
      this.audio.loop = false;
      this.audio.load();
      this._applyHtml5ResumeTime(startSec);
      this.isLoadingTrack = false;
      this.loadingReason = '';
      this.isOfflineBlocked = false;
      this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track });
      if (autoPlay) this.play();
      this.savePlaybackSessionState();
      this.notifyNativeBridge(autoPlay);
      return;
    }

    // Offline check: if offline and no cached audio blob, notify user
    if (!navigator.onLine) {
      this.isLoadingTrack = false;
      this.notify('loadingChange', { isLoading: false, track });
      window.dispatchEvent(new CustomEvent('melo-toast', {
        detail: {
          message: 'Track not downloaded for offline',
          isSuccess: false
        }
      }));
      return;
    }

    // Online Track: Stream full master track ad-free from YouTube (full length, not 30-sec preview!)
    this.isLoadingTrack = true;
    this.notify('loadingChange', { isLoading: true, track });

    let youtubeId = track.youtubeId || track.videoId ||
      (typeof track.id === 'string' && track.id.startsWith('yt-') && track.id.length === 14 ? track.id.slice(3) : null);
    if (youtubeId && !track.youtubeId) {
      track.youtubeId = youtubeId;
    }
    if (!youtubeId && navigator.onLine) {
      youtubeId = await musicSearchService.resolveYouTubeVideoId(track);
      if (loadSeq !== this._loadSeq) return;
      if (youtubeId) {
        track.youtubeId = youtubeId;
      }
    }

    let playedViaYouTube = false;
    if (youtubeId && navigator.onLine) {
      if (!this.ytPlayer || !this.ytReady) {
        await Promise.race([
          this.initYouTubePlayer(),
          new Promise((r) => setTimeout(() => r(null), 3500))
        ]);
        if (loadSeq !== this._loadSeq) return;
      }

      if (this.ytReady && this.ytPlayer && typeof this.ytPlayer.loadVideoById === 'function') {
        this.currentMode = 'yt';
        this.audio.pause();
        const startSec = this.pendingResumeTime || 0;
        this.pendingResumeTime = 0;
        try {
          this.ytPlayer.loadVideoById({ videoId: youtubeId, startSeconds: startSec });
          this.ytPlayer.setVolume(Math.round((this.isMuted ? 0 : this.volume) * 100));
          if (this.isMuted) this.ytPlayer.mute();
          else this.ytPlayer.unMute();
        } catch (e) {}

        if (autoPlay) {
          this.isPlaying = true;
          this.bgAudio.play().catch(() => {});
          try { this.ytPlayer.playVideo(); } catch (e) {}
          this.startYouTubeProgressTracker();
          this.updateMediaSessionPlaybackState('playing');
          // Failsafe: never leave loading spinner stuck if YT state postMessage delays after playback starts
          if (this._loadingSafetyTimer) clearTimeout(this._loadingSafetyTimer);
          const loadingTrackId = track.id;
          this._loadingSafetyTimer = setTimeout(() => {
            this._loadingSafetyTimer = null;
            if (this.currentTrack?.id === loadingTrackId && this.isLoadingTrack && navigator.onLine && !this.isOfflineBlocked) {
              let st = -1;
              try { st = this.ytPlayer?.getPlayerState?.(); } catch (e) {}
              if (st !== window.YT?.PlayerState?.BUFFERING) {
                this.isLoadingTrack = false;
                this.loadingReason = '';
                this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track: this.currentTrack });
                this.notify('playStateChange', { isPlaying: this.isPlaying });
              }
            }
          }, 3200);
        } else {
          this.isLoadingTrack = false;
          this.notify('loadingChange', { isLoading: false, isOffline: false, reason: '', track: this.currentTrack });
          setTimeout(() => {
            if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
              this.ytPlayer.pauseVideo();
              this.updateMediaSessionPlaybackState('paused');
            }
          }, 120);
        }
        playedViaYouTube = true;
      }
    }

    // Only fallback to audioUrl if YouTube was completely unavailable or failed
    if (!playedViaYouTube) {
      if (youtubeId && navigator.onLine) {
        // Retry once YouTube player finishes initialization instead of dropping to 30s preview
        this.initYouTubePlayer().then((player) => {
          if (player && typeof player.loadVideoById === 'function' && this.currentTrack?.id === track.id) {
            this.currentMode = 'yt';
            this.audio.pause();
            const startSec = this.pendingResumeTime || 0;
            this.pendingResumeTime = 0;
            player.loadVideoById({
              videoId: youtubeId,
              startSeconds: startSec
            });
            if (autoPlay) {
              this.isPlaying = true;
              this.bgAudio.play().catch(() => {});
              this.startYouTubeProgressTracker();
              this.updateMediaSessionPlaybackState('playing');
            }
            this.isLoadingTrack = false;
            this.notify('loadingChange', { isLoading: false, track });
          }
        }).catch(() => {});
      } else if (track.audioUrl) {
        this.currentMode = 'html5';
        this.stopYouTubeProgressTracker();
        if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
          try { this.ytPlayer.pauseVideo(); } catch (e) {}
        }
        this.audio.src = track.audioUrl;
        this.audio.loop = false;
        this.audio.load();
        const startSec = this.pendingResumeTime || 0;
        this.pendingResumeTime = 0;
        this._applyHtml5ResumeTime(startSec);
        if (autoPlay) this.play();
        this.isLoadingTrack = false;
        this.notify('loadingChange', { isLoading: false, track });
      } else {
        window.dispatchEvent(new CustomEvent('melo-toast', {
          detail: {
            message: 'Unable to stream track',
            isSuccess: false
          }
        }));
        this.isLoadingTrack = false;
        this.notify('loadingChange', { isLoading: false, track });
      }
    }

    // Add to internal loop prevention history
    if (!this.history.includes(track.id)) {
      this.history.unshift(track.id);
      if (this.history.length > 50) this.history.pop();
    }
    this.savePlaybackSessionState();
    this.notifyNativeBridge(autoPlay);
  }

  clearPlaybackState() {
    this._cancelMixCrossfade({ resetSession: true });
    this.pause();
    if (typeof window !== 'undefined' && window.AndroidMusicBridge?.setPlaybackActive) {
      try { window.AndroidMusicBridge.setPlaybackActive(false); } catch {}
    }
    this.stopYouTubeProgressTracker();
    this.stopNativeProgressTracker();
    try {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    } catch (e) {}
    this.currentTrack = null;
    this.queue = [];
    this.queueIndex = 0;
    this.history = [];
    this.currentTime = 0;
    this.duration = 0;
    this.pendingResumeTime = 0;
    this._restoredUnloadedTrack = false;
    this._ytTargetStartSec = 0;
    this.sourceStates.youtube = {
      ...this.sourceStates.youtube,
      queue: [],
      originalQueue: [],
      queueIndex: 0,
      playNextCount: 0,
      history: [],
      shuffleOrder: [],
      shuffleIndex: 0,
      currentTrack: null,
      currentTime: 0,
      duration: 0
    };
    this.sourceStates.device = {
      ...this.sourceStates.device,
      queue: [],
      originalQueue: [],
      queueIndex: 0,
      playNextCount: 0,
      history: [],
      shuffleOrder: [],
      shuffleIndex: 0,
      currentTrack: null,
      currentTime: 0,
      duration: 0
    };
    this.lyricsEngine.setTrack(null);
    this.lyricsEngine.parseLrc('');
    Storage.setPlaybackSession(null);
    this.notify('trackChange', null);
    this.notify('queueChange', { queue: [], index: 0 });
    this.notify('timeUpdate', { currentTime: 0, duration: 0, progress: 0 });
    this.notify('playStateChange', { isPlaying: false });
  }

  async play() {
    if (!this.currentTrack && this.queue.length === 0) return;
    this.userRequestedPause = false;
    if (typeof window !== 'undefined' && window.AndroidMusicBridge?.setPlaybackActive) {
      try { window.AndroidMusicBridge.setPlaybackActive(true); } catch {}
    }
    this.bgAudio.play().catch(() => {});
    this.notifyNativeBridge(true);
    if (!this.currentTrack && this.queue.length > 0) {
      this.loadTrack(this.queue[this.queueIndex], true);
      return;
    }

    if (this._restoredUnloadedTrack && this.currentTrack) {
      const resumeAt = Math.max(0, Number(this.pendingResumeTime || this.currentTime || 0));
      this._restoredUnloadedTrack = false;
      await this.loadTrack(this.currentTrack, true, false, { resumeTime: resumeAt, preserveMixSession: true });
      return;
    }

    if (this._isMixCrossfading && this._mixFadeSession) {
      this._resumeActiveMixCrossfade();
      return;
    }

    if (this.activeSource === 'device') {
      if (this.currentMode === 'native' && typeof window !== 'undefined' && window.AndroidMusicBridge && typeof window.AndroidMusicBridge.resumeDeviceAudio === 'function') {
        window.AndroidMusicBridge.resumeDeviceAudio();
        this.isPlaying = true;
        this.startNativeProgressTracker();
        this.updateMediaSessionPlaybackState('playing');
        this.notify('playStateChange', { isPlaying: true });
        this.savePlaybackSessionState();
        return;
      }
    }

    const resumeTime = this.pendingResumeTime;
    this.pendingResumeTime = 0;

    if (this.currentMode === 'yt' && this.ytPlayer && typeof this.ytPlayer.playVideo === 'function') {
      this.audio.pause();
      if (resumeTime > 0 && typeof this.ytPlayer.seekTo === 'function') {
        try { this.ytPlayer.seekTo(resumeTime, true); } catch (e) {}
      }
      this.ytPlayer.playVideo();
      this.isPlaying = true;
      this.startYouTubeProgressTracker();
      this.updateMediaSessionPlaybackState('playing');
      this.notify('playStateChange', { isPlaying: true });
      this.savePlaybackSessionState();
      return;
    }

    const srcStr = this.audio?.src || '';
    const isSameOriginOrBlob = srcStr.startsWith('blob:') || srcStr.startsWith('data:') || (typeof window !== 'undefined' && srcStr.startsWith(window.location.origin));
    this.initEqualizerAudioContext(isSameOriginOrBlob);
    if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
      try { this.ytPlayer.pauseVideo(); } catch (e) {}
    }

    try {
      this.audio.loop = false;
      if (resumeTime > 0) {
        this.audio.currentTime = resumeTime;
      }
      await this.audio.play();
      this.isPlaying = true;
      this.startYouTubeProgressTracker();
      this.updateMediaSessionPlaybackState('playing');
      this.notify('playStateChange', { isPlaying: true });
      this.savePlaybackSessionState();
    } catch (e) {
      console.warn('Playback error', e);
    }
  }

  pause() {
    this.userRequestedPause = true;
    if (this._isMixCrossfading && this._mixFadeSession) {
      this._pauseActiveMixCrossfade();
    }
    if (typeof window !== 'undefined' && window.AndroidMusicBridge?.setPlaybackActive) {
      try { window.AndroidMusicBridge.setPlaybackActive(false); } catch {}
    }
    this.notifyNativeBridge(false);
    this.savePlaybackSessionState();
    try { this.bgAudio.pause(); } catch (e) {}

    if (this.activeSource === 'device') {
      if (this.currentMode === 'native' && typeof window !== 'undefined' && window.AndroidMusicBridge && typeof window.AndroidMusicBridge.pauseDeviceAudio === 'function') {
        window.AndroidMusicBridge.pauseDeviceAudio();
        this.isPlaying = false;
        this.stopNativeProgressTracker();
        this.updateMediaSessionPlaybackState('paused');
        this.notify('playStateChange', { isPlaying: false });
        return;
      }
    }

    if (this.currentMode === 'yt' && this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
      this.ytPlayer.pauseVideo();
      this.isPlaying = false;
      this.stopYouTubeProgressTracker();
      this.updateMediaSessionPlaybackState('paused');
      this.notify('playStateChange', { isPlaying: false });
      return;
    }

    this.audio.pause();
    this.isPlaying = false;
    this.stopYouTubeProgressTracker();
    this.updateMediaSessionPlaybackState('paused');
    this.notify('playStateChange', { isPlaying: false });
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  seek(seconds) {
    if (isNaN(seconds)) return;
    this._cancelMixCrossfade({ resetSession: false });
    const knownDur = normalizeDurationSeconds(this.duration || this.currentTrack?.duration || 0);
    const clamped = Math.max(0, Math.min(seconds, knownDur > 0 ? knownDur : 9999));
    this.currentTime = clamped;
    if (this._restoredUnloadedTrack) {
      this.pendingResumeTime = clamped;
      this._ytTargetStartSec = clamped;
    }
    this.lastSeekTarget = { time: clamped, at: Date.now() };
    this._ytStallTicks = 0;

    const emitImmediateProgress = () => {
      const dur = normalizeDurationSeconds(this.duration || this.currentTrack?.duration || knownDur);
      this.notify('timeUpdate', {
        currentTime: clamped,
        duration: dur,
        progress: dur > 0 ? Math.min(1, Math.max(0, clamped / dur)) : 0
      });
    };

    if (this.activeSource === 'device') {
      if (this.currentMode === 'native' && typeof window !== 'undefined' && window.AndroidMusicBridge && typeof window.AndroidMusicBridge.seekDeviceAudio === 'function') {
        window.AndroidMusicBridge.seekDeviceAudio(clamped);
        emitImmediateProgress();
        return;
      }
    }

    if (this.currentMode === 'yt' && this.ytPlayer && typeof this.ytPlayer.seekTo === 'function') {
      this.ytPlayer.seekTo(clamped, true);
      emitImmediateProgress();
      this.notifyNativeBridge(this.isPlaying);
      return;
    }

    if (this.audio) {
      try {
        this.audio.currentTime = clamped;
      } catch (e) {}
    }
    emitImmediateProgress();
    this.notifyNativeBridge(this.isPlaying);
  }

  seekRatio(ratio) {
    const clamped = Math.max(0, Math.min(ratio, 1));
    const dur = normalizeDurationSeconds(this.duration || this.currentTrack?.duration || 0);
    const target = clamped * dur;
    this.seek(target);
  }

  async next() {
    if (this.queue.length === 0) return;

    if (this.repeatMode === 'one') {
      this.seek(0);
      this.play();
      return;
    }

    const state = this.sourceStates[this.activeSource];

    if (this.isShuffle) {
      let shuffleOrder = (state && state.shuffleOrder && state.shuffleOrder.length > 0)
        ? state.shuffleOrder
        : [...this.queue];

      if (state) state.shuffleOrder = shuffleOrder;
      let shuffleIndex = (state && typeof state.shuffleIndex === 'number') ? state.shuffleIndex : 0;

      // Infinite Radio replenishment in shuffle mode when approaching or hitting end
      if (this.activeSource === 'youtube' && shuffleIndex >= shuffleOrder.length - 1) {
        await this.ensureQueueDepth(true);
        shuffleOrder = state?.shuffleOrder || this.queue;
      }

      if (shuffleIndex < shuffleOrder.length - 1) {
        shuffleIndex++;
        if (state) {
          state.shuffleIndex = shuffleIndex;
          state.playNextCount = Math.max(0, (state.playNextCount || 0) - 1);
        }
        const nextTrack = shuffleOrder[shuffleIndex];
        this.queueIndex = this.queue.findIndex(t => t.id === nextTrack.id);
        if (this.queueIndex === -1) this.queueIndex = 0;
        if (state) state.queueIndex = this.queueIndex;
        this.loadTrack(nextTrack, true, false);
      } else {
        // End of current shuffle cycle! Every eligible track has played once.
        if (this.repeatMode === 'off') {
          this.pause();
          this.seek(0);
          return;
        } else if (this.repeatMode === 'all') {
          // Start a new shuffle cycle avoiding repeating the last track immediately
          const lastTrack = shuffleOrder[shuffleOrder.length - 1];
          const pool = (state && state.originalQueue && state.originalQueue.length > 0)
            ? [...state.originalQueue]
            : [...this.queue];
          let newShuffled = shuffleArray(pool);

          if (newShuffled.length > 1 && lastTrack && newShuffled[0].id === lastTrack.id) {
            const swapIdx = 1 + Math.floor(Math.random() * (newShuffled.length - 1));
            [newShuffled[0], newShuffled[swapIdx]] = [newShuffled[swapIdx], newShuffled[0]];
          }

          if (state) {
            state.shuffleOrder = newShuffled;
            state.shuffleIndex = 0;
            state.playNextCount = 0;
            state.queue = newShuffled;
            state.queueIndex = 0;
          }
          this.queue = newShuffled;
          this.queueIndex = 0;
          this.loadTrack(newShuffled[0], true, false);
        }
      }

      this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
      if (this.activeSource === 'youtube') {
        this.ensureQueueDepth();
      }
      return;
    }

    // --- SEQUENTIAL PLAYBACK (Shuffle OFF) ---
    if (this.activeSource === 'youtube' && this.queueIndex >= this.queue.length - 1) {
      await this.ensureQueueDepth(true);
    }

    if (this.queueIndex < this.queue.length - 1) {
      this.queueIndex++;
      if (state) {
        state.queueIndex = this.queueIndex;
        state.playNextCount = Math.max(0, (state.playNextCount || 0) - 1);
      }
      this.loadTrack(this.queue[this.queueIndex], true, false);
    } else {
      // Reached the end of queue
      if (this.repeatMode === 'all') {
        this.queueIndex = 0;
        if (state) {
          state.queueIndex = 0;
          state.playNextCount = 0;
        }
        this.loadTrack(this.queue[0], true, false);
      } else {
        // Repeat OFF -> stop playback at the end
        this.pause();
        this.seek(0);
      }
    }

    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
    if (this.activeSource === 'youtube') {
      this.ensureQueueDepth();
    }
  }

  prev() {
    if (this.queue.length === 0) return;

    if (this.currentTime > 3) {
      this.seek(0);
      return;
    }

    const state = this.sourceStates[this.activeSource];

    if (this.isShuffle) {
      let shuffleOrder = (state && state.shuffleOrder && state.shuffleOrder.length > 0)
        ? state.shuffleOrder
        : [...this.queue];
      let shuffleIndex = (state && typeof state.shuffleIndex === 'number') ? state.shuffleIndex : 0;

      if (shuffleIndex > 0) {
        shuffleIndex--;
        if (state) state.shuffleIndex = shuffleIndex;
        const prevTrack = shuffleOrder[shuffleIndex];
        this.queueIndex = this.queue.findIndex(t => t.id === prevTrack.id);
        if (this.queueIndex === -1) this.queueIndex = 0;
        if (state) state.queueIndex = this.queueIndex;
        this.loadTrack(prevTrack, true, false);
      } else {
        if (this.repeatMode === 'all') {
          shuffleIndex = Math.max(0, shuffleOrder.length - 1);
          if (state) state.shuffleIndex = shuffleIndex;
          const prevTrack = shuffleOrder[shuffleIndex];
          this.queueIndex = this.queue.findIndex(t => t.id === prevTrack.id);
          if (this.queueIndex === -1) this.queueIndex = 0;
          if (state) state.queueIndex = this.queueIndex;
          this.loadTrack(prevTrack, true, false);
        } else {
          this.seek(0);
        }
      }

      this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
      return;
    }

    // Sequential prev
    if (this.queueIndex > 0) {
      this.queueIndex--;
    } else {
      if (this.repeatMode === 'all') {
        this.queueIndex = this.queue.length - 1;
      } else {
        this.seek(0);
        return;
      }
    }

    if (state) state.queueIndex = this.queueIndex;
    this.loadTrack(this.queue[this.queueIndex], true, false);
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
  }

  handleTrackEnded() {
    this._finalizePlaybackOutcome({ endedNaturally: true });
    if (this.repeatMode === 'one') {
      if (this.currentTrack) {
        this._playTelemetry = {
          track: { ...this.currentTrack },
          startedAt: Date.now(),
          lastPosSec: 0,
          accumulatedSec: 0,
          verifiedListenLogged: false,
          completedLogged: false
        };
      }
      this.seek(0);
      this.play();
    } else {
      this.next();
    }
  }

  toggleRepeat() {
    const modes = ['off', 'all', 'one'];
    const nextIdx = (modes.indexOf(this.repeatMode) + 1) % modes.length;
    this.repeatMode = modes[nextIdx];
    if (this.sourceStates[this.activeSource]) {
      this.sourceStates[this.activeSource].repeatMode = this.repeatMode;
    }
    return this.repeatMode;
  }

  toggleShuffle() {
    this.isShuffle = !this.isShuffle;
    const state = this.sourceStates[this.activeSource];
    if (state) {
      state.isShuffle = this.isShuffle;
    }

    if (this.isShuffle) {
      // Enabling shuffle during playback:
      // Keep the current song playing and shuffle the remaining eligible tracks
      const current = this.currentTrack || this.queue[this.queueIndex];
      const orig = (state && state.originalQueue && state.originalQueue.length > 0)
        ? state.originalQueue
        : [...this.queue];

      if (state) state.originalQueue = [...orig];

      if (current) {
        const remaining = orig.filter(t => t.id !== current.id);
        const shuffled = shuffleArray(remaining);
        const shuffledOrder = [current, ...shuffled];
        if (state) {
          state.shuffleOrder = shuffledOrder;
          state.shuffleIndex = 0;
          state.queue = [...shuffledOrder];
          state.queueIndex = 0;
        }
        this.queue = [...shuffledOrder];
        this.queueIndex = 0;
      } else {
        const shuffledOrder = shuffleArray([...orig]);
        if (state) {
          state.shuffleOrder = shuffledOrder;
          state.shuffleIndex = 0;
          state.queue = [...shuffledOrder];
          state.queueIndex = 0;
        }
        this.queue = [...shuffledOrder];
        this.queueIndex = 0;
      }
    } else {
      // Disabling shuffle:
      // Restore sequential playback from current track's position in original queue
      const current = this.currentTrack || this.queue[this.queueIndex];
      const orig = (state && state.originalQueue && state.originalQueue.length > 0)
        ? state.originalQueue
        : [...this.queue];

      this.queue = [...orig];
      if (state) {
        state.queue = this.queue;
      }

      if (current) {
        const origIdx = orig.findIndex(t => t.id === current.id);
        this.queueIndex = origIdx !== -1 ? origIdx : 0;
      } else {
        this.queueIndex = 0;
      }

      if (state) {
        state.queueIndex = this.queueIndex;
        state.shuffleOrder = [];
        state.shuffleIndex = 0;
      }
    }

    this._invalidateMixStandbyIfIdle();
    this.savePlaybackSessionState();
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
    return this.isShuffle;
  }

  addToQueue(track, playNext = false) {
    if (!track) return false;
    track.cover = getTrackArtworkUrl(track);
    const state = this.sourceStates[this.activeSource];

    // If queue is empty, initialize and start playback cleanly
    if (!this.queue || this.queue.length === 0) {
      this.setQueue([track], 0, true);
      return true;
    }

    if (playNext) {
      const pnCount = state?.playNextCount || 0;
      // Spotify behavior: if A -> B is already mid-crossfade, B is taking over right now,
      // so "Play Next" inserts immediately AFTER B instead of colliding mid-transition.
      const midFadeIdx = (this._isMixCrossfading && this._mixFadeTargetTrack)
        ? this.queue.findIndex((t) => Storage.isSameTrack(t, this._mixFadeTargetTrack))
        : -1;
      const baseQueueIdx = midFadeIdx !== -1 ? midFadeIdx : this.queueIndex;

      const playNextSlice = this.queue.slice(baseQueueIdx + 1, baseQueueIdx + 1 + Math.max(1, pnCount));
      if (playNextSlice.some(t => Storage.isSameTrack(t, track))) {
        window.dispatchEvent(new CustomEvent('melo-toast', {
          detail: { message: `"${track.title}" is already queued to play next`, isSuccess: false }
        }));
        return false;
      }
      const insertAt = Math.min(this.queue.length, baseQueueIdx + 1 + pnCount);
      this.queue.splice(insertAt, 0, track);
      if (state) state.playNextCount = pnCount + 1;

      if (state) {
        state.queue = [...this.queue];
        if (state.originalQueue) {
          const origBase = (this._isMixCrossfading && this._mixFadeTargetTrack)
            ? state.originalQueue.findIndex((t) => Storage.isSameTrack(t, this._mixFadeTargetTrack))
            : -1;
          const effOrigIdx = origBase !== -1 ? origBase : this.queueIndex;
          const origInsertAt = Math.min(state.originalQueue.length, effOrigIdx + (state.playNextCount || 1));
          state.originalQueue.splice(origInsertAt, 0, track);
        }
        if (state.isShuffle && Array.isArray(state.shuffleOrder)) {
          const curSIdx = typeof state.shuffleIndex === 'number' ? state.shuffleIndex : 0;
          const shufFadeIdx = (this._isMixCrossfading && this._mixFadeTargetTrack)
            ? state.shuffleOrder.findIndex((t) => Storage.isSameTrack(t, this._mixFadeTargetTrack))
            : -1;
          const effSIdx = shufFadeIdx !== -1 ? shufFadeIdx : curSIdx;
          const shufInsertAt = Math.min(state.shuffleOrder.length, effSIdx + (state.playNextCount || 1));
          state.shuffleOrder.splice(shufInsertAt, 0, track);
        }
      }

      // If not mid-crossfade yet, clear stale pre-cued standby track so the newly inserted Play Next track gets the 8s crossfade!
      this._invalidateMixStandbyIfIdle();
    } else {
      this.queue.push(track);
      if (state) {
        state.queue = [...this.queue];
        if (state.originalQueue) state.originalQueue.push(track);
        if (state.isShuffle && Array.isArray(state.shuffleOrder)) state.shuffleOrder.push(track);
      }
    }
    this.savePlaybackSessionState();
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
    return true;
  }

  // --- Dedicated Mix Studio Dual-Deck Crossfade (Strictly inactive unless Mix session sets crossfadeSec > 0) ---

  setMixSessionCrossfade(seconds = 0) {
    const clamped = Math.max(0, Math.min(10, Math.round(Number(seconds) || 0)));
    this._mixCrossfadeSec = clamped;
    if (this.sourceStates?.youtube) {
      this.sourceStates.youtube.mixCrossfadeSec = clamped;
    }
    if (clamped === 0) {
      this._cancelMixCrossfade({ resetSession: false });
    }
    this.savePlaybackSessionState();
    return this._mixCrossfadeSec;
  }

  getMixSessionCrossfade() {
    return this._mixCrossfadeSec || 0;
  }

  _invalidateMixStandbyIfIdle() {
    if (this._isMixCrossfading || !this._mixCrossfadeSec) return;
    this._mixPreparedTrack = null;
    this._mixPreparedQueueIdx = -1;
    this._mixPreparedTrackKey = '';
    this._mixPreparedReady = false;
  }

  _cancelMixCrossfade({ resetSession = false, pauseStandby = true } = {}) {
    if (this._mixFadeInterval) {
      clearInterval(this._mixFadeInterval);
      this._mixFadeInterval = null;
    }
    this._isMixCrossfading = false;
    this._mixFadeTargetTrack = null;
    this._mixFadeSession = null;
    this._mixPreparedTrack = null;
    this._mixPreparedQueueIdx = -1;
    this._mixPreparedTrackKey = '';
    this._mixPreparedReady = false;

    if (pauseStandby && this._mixStandbyPlayer) {
      try {
        this._mixStandbyPlayer.setVolume?.(0);
        this._mixStandbyPlayer.pauseVideo?.();
      } catch {}
    }

    if (this.currentMode === 'yt' && this.ytPlayer) {
      try {
        const volPct = Math.round((this.isMuted ? 0 : this.volume) * 100);
        if (this.isMuted) this.ytPlayer.mute?.();
        else {
          this.ytPlayer.unMute?.();
          this.ytPlayer.setVolume?.(volPct);
        }
      } catch {}
    }

    if (resetSession) {
      this._mixCrossfadeSec = 0;
      if (this.sourceStates?.youtube) {
        this.sourceStates.youtube.mixCrossfadeSec = 0;
      }
    }
  }

  _getOrCreateMixStandbyPlayer() {
    if (this._mixStandbyPlayer) return Promise.resolve(this._mixStandbyPlayer);
    if (this._mixStandbyPromise) return this._mixStandbyPromise;
    if (typeof window === 'undefined' || !window.YT?.Player || !navigator.onLine) {
      return Promise.resolve(null);
    }

    this._mixStandbyPromise = new Promise((resolve) => {
      try {
        let holder = document.getElementById('melo-yt-standby-container');
        if (!holder) {
          holder = document.createElement('div');
          holder.id = 'melo-yt-standby-container';
          holder.style.cssText = 'position:fixed;left:-200px;top:-200px;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1;';
          document.body.appendChild(holder);
        }
        new window.YT.Player('melo-yt-standby-container', {
          height: '1',
          width: '1',
          playerVars: {
            autoplay: 0,
            enablejsapi: 1,
            controls: 0,
            playsinline: 1,
            disablekb: 1,
            fs: 0,
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            cc_load_policy: 0,
            origin: window.location.origin
          },
          events: {
            onReady: (event) => {
              this._mixStandbyPlayer = event.target;
              try { event.target.setVolume?.(0); } catch {}
              resolve(this._mixStandbyPlayer);
            },
            onStateChange: (event) => {
              if (event.target === this.ytPlayer) {
                this.handleYouTubeStateChange(event.data);
                return;
              }
              if (event.target === this._mixStandbyPlayer) {
                if (event.data === window.YT?.PlayerState?.CUED) {
                  this._mixPreparedReady = true;
                }
              }
            },
            onError: (err) => {
              if (err.target === this.ytPlayer) {
                this._handleYouTubePlayerError(err);
                return;
              }
              this._mixPreparedReady = false;
              this._mixPreparedTrackKey = '';
            }
          }
        });
      } catch {
        this._mixStandbyPromise = null;
        resolve(null);
      }
    });

    return this._mixStandbyPromise;
  }

  _getNextMixCandidate() {
    if (!Array.isArray(this.queue) || this.queue.length <= 1) return null;
    const state = this.sourceStates[this.activeSource];

    if (this.isShuffle) {
      const shuf = state?.shuffleOrder || this.queue;
      const sIdx = typeof state?.shuffleIndex === 'number' ? state.shuffleIndex : 0;
      const nextSIdx = sIdx + 1 < shuf.length ? sIdx + 1 : (this.repeatMode === 'all' ? 0 : -1);
      if (nextSIdx < 0 || !shuf[nextSIdx]) return null;
      const nextTrack = shuf[nextSIdx];
      const qIdx = this.queue.findIndex((t) => Storage.isSameTrack(t, nextTrack));
      return { track: nextTrack, queueIndex: qIdx >= 0 ? qIdx : 0, shuffleIndex: nextSIdx };
    }

    const nextIdx = this.queueIndex + 1 < this.queue.length
      ? this.queueIndex + 1
      : (this.repeatMode === 'all' ? 0 : -1);
    if (nextIdx < 0 || !this.queue[nextIdx]) return null;
    return { track: this.queue[nextIdx], queueIndex: nextIdx, shuffleIndex: -1 };
  }

  _tickMixCrossfade(currentTime, duration) {
    if (
      this._mixCrossfadeSec <= 0
      || this._isMixCrossfading
      || this.currentMode !== 'yt'
      || this.playerMode === 'video'
      || this.repeatMode === 'one'
      || !this.isPlaying
      || this.userRequestedPause
      || !navigator.onLine
    ) {
      return;
    }

    const dur = Number(duration) || 0;
    const cur = Number(currentTime) || 0;
    if (dur < 22 || cur < 5) return;

    const remaining = dur - cur;
    const fadeSec = Math.min(this._mixCrossfadeSec, Math.max(2, dur * 0.2));
    if (remaining > fadeSec + 11 || remaining <= 0.35) return;

    const candidate = this._getNextMixCandidate();
    if (!candidate?.track || checkIsDeviceTrack(candidate.track)) return;

    const nextTrack = candidate.track;
    const nextKey = String(nextTrack.id || nextTrack.youtubeId || nextTrack.title || '');

    // Step 1: Warm & cue standby player cleanly before crossfade window arrives
    if (this._mixPreparedTrackKey !== nextKey) {
      this._mixPreparedTrackKey = nextKey;
      this._mixPreparedTrack = nextTrack;
      this._mixPreparedQueueIdx = candidate.queueIndex;
      this._mixPreparedReady = false;

      (async () => {
        const standby = await this._getOrCreateMixStandbyPlayer();
        if (!standby || this._mixPreparedTrackKey !== nextKey || this._isMixCrossfading) return;

        let vid = nextTrack.youtubeId || nextTrack.videoId;
        if (!vid) {
          vid = await musicSearchService.resolveYouTubeVideoId(nextTrack).catch(() => null);
          if (vid) {
            nextTrack.youtubeId = vid;
            nextTrack.videoId = nextTrack.videoId || vid;
          }
        }
        if (!vid || this._mixPreparedTrackKey !== nextKey) return;

        try {
          standby.setVolume?.(0);
          standby.unMute?.();
          if (typeof standby.cueVideoById === 'function') {
            standby.cueVideoById({ videoId: vid, startSeconds: 0 });
            this._mixPreparedReady = true;
          }
        } catch {}
      })();
      return;
    }

    // Step 2: Enter equal-power crossfade window cleanly (wait briefly for Deck B PLAYING before fading Deck A)
    if (remaining <= fadeSec + 1.2 && this._mixPreparedReady && this._mixStandbyPlayer && this._mixPreparedTrack) {
      this._startMixCrossfade(candidate, Math.min(fadeSec, Math.max(1.8, remaining)));
    }
  }

  _pauseActiveMixCrossfade() {
    const session = this._mixFadeSession;
    if (!session || !this._isMixCrossfading) return false;
    if (this._mixFadeInterval) {
      clearInterval(this._mixFadeInterval);
      this._mixFadeInterval = null;
    }
    const now = Date.now();
    if (session.startedDeckB && !session.paused) {
      session.elapsedMs = Math.min(
        session.durationMs,
        session.elapsedMs + Math.max(0, now - (session.lastTickAt || now))
      );
    }
    session.lastTickAt = now;
    session.paused = true;
    try { session.toPlayer?.pauseVideo?.(); } catch {}
    return true;
  }

  _resumeActiveMixCrossfade() {
    const session = this._mixFadeSession;
    if (!session || !this._isMixCrossfading) return false;
    if (this._mixFadeInterval) {
      clearInterval(this._mixFadeInterval);
      this._mixFadeInterval = null;
    }
    const now = Date.now();
    session.paused = false;
    session.lastTickAt = now;
    session.triggerAt = now;
    const p = Math.min(1, Math.max(0, session.elapsedMs / Math.max(1, session.durationMs)));
    const maxVol = Math.round((this.isMuted ? 0 : this.volume) * 100);
    const outVol = Math.round(maxVol * Math.cos(p * Math.PI * 0.5));
    const inVol = Math.round(maxVol * Math.sin(p * Math.PI * 0.5));
    try {
      if (this.isMuted) {
        session.fromPlayer?.mute?.();
        session.toPlayer?.mute?.();
      } else {
        session.fromPlayer?.unMute?.();
        session.fromPlayer?.setVolume?.(outVol);
        session.toPlayer?.unMute?.();
        session.toPlayer?.setVolume?.(inVol);
      }
      session.fromPlayer?.playVideo?.();
      session.toPlayer?.playVideo?.();
    } catch {}

    this.isPlaying = true;
    this.startYouTubeProgressTracker();
    this.updateMediaSessionPlaybackState('playing');
    this.notify('playStateChange', { isPlaying: true });
    this.savePlaybackSessionState();
    this._runMixFadeLoop();
    return true;
  }

  _startMixCrossfade(candidate, fadeSec) {
    const incomingTrack = candidate.track;
    const fromPlayer = this.ytPlayer;
    const toPlayer = this._mixStandbyPlayer;
    if (!fromPlayer || !toPlayer || !incomingTrack || this._isMixCrossfading) return;

    this._isMixCrossfading = true;
    this._mixFadeTargetTrack = incomingTrack;
    const now = Date.now();
    this._mixFadeSession = {
      candidate,
      incomingTrack,
      fromPlayer,
      toPlayer,
      durationMs: Math.max(1800, Math.round(fadeSec * 1000)),
      elapsedMs: 0,
      lastTickAt: now,
      startedDeckB: false,
      paused: false,
      triggerAt: now
    };

    try {
      toPlayer.unMute?.();
      toPlayer.setVolume?.(0);
      toPlayer.playVideo?.();
    } catch {
      this._cancelMixCrossfade({ resetSession: false });
      return;
    }

    this._runMixFadeLoop();
  }

  _runMixFadeLoop() {
    if (this._mixFadeInterval) {
      clearInterval(this._mixFadeInterval);
      this._mixFadeInterval = null;
    }

    this._mixFadeInterval = setInterval(() => {
      const session = this._mixFadeSession;
      if (!session || !this._isMixCrossfading) {
        this._cancelMixCrossfade({ resetSession: false });
        return;
      }
      if (!this.isPlaying || this.userRequestedPause) {
        this._pauseActiveMixCrossfade();
        return;
      }

      const now = Date.now();
      if (!session.startedDeckB) {
        let toState = -1;
        try { toState = session.toPlayer?.getPlayerState?.(); } catch {}
        if (toState === window.YT?.PlayerState?.PLAYING || (now - session.triggerAt) > 1100) {
          session.startedDeckB = true;
          session.lastTickAt = now;
        } else {
          session.lastTickAt = now;
          return;
        }
      }

      const delta = Math.max(0, Math.min(250, now - (session.lastTickAt || now)));
      session.lastTickAt = now;
      session.elapsedMs = Math.min(session.durationMs, session.elapsedMs + delta);

      const p = Math.min(1, Math.max(0, session.elapsedMs / session.durationMs));
      const maxVol = Math.round((this.isMuted ? 0 : this.volume) * 100);
      const outVol = Math.round(maxVol * Math.cos(p * Math.PI * 0.5));
      const inVol = Math.round(maxVol * Math.sin(p * Math.PI * 0.5));

      try {
        session.fromPlayer?.setVolume?.(outVol);
        session.toPlayer?.setVolume?.(inVol);
      } catch {}

      if (p >= 1) {
        this._completeMixCrossfade(session, maxVol);
      }
    }, 60);
  }

  _completeMixCrossfade(session, maxVol) {
    const { candidate, incomingTrack, fromPlayer, toPlayer } = session;
    if (this._mixFadeInterval) {
      clearInterval(this._mixFadeInterval);
      this._mixFadeInterval = null;
    }
    this._isMixCrossfading = false;
    this._mixFadeSession = null;

    this._finalizePlaybackOutcome({ endedNaturally: true });

    try {
      fromPlayer?.setVolume?.(0);
      fromPlayer?.pauseVideo?.();
    } catch {}

    try {
      if (this.isMuted) toPlayer?.mute?.();
      else {
        toPlayer?.unMute?.();
        toPlayer?.setVolume?.(maxVol);
      }
    } catch {}

    // Swap primary <-> standby cleanly and flush stale YouTube postMessage time cache
    this.ytPlayer = toPlayer;
    this._mixStandbyPlayer = fromPlayer;
    this._mixFadeTargetTrack = null;
    this._mixPreparedTrack = null;
    this._mixPreparedQueueIdx = -1;
    this._mixPreparedTrackKey = '';
    this._mixPreparedReady = false;
    this._ytMessageTime = null;
    this._ytMessageDuration = null;
    this._ytMessageUpdatedAt = 0;
    this._lastYtReportedTime = -1;
    this._ytExpectZeroUntil = Date.now() + 1200;

    // Re-resolve live queueIndex dynamically in case Play Next mutated the queue mid-crossfade
    const state = this.sourceStates[this.activeSource];
    const liveIdx = this.queue.findIndex((t) => Storage.isSameTrack(t, incomingTrack));
    this.queueIndex = liveIdx !== -1 ? liveIdx : candidate.queueIndex;
    if (state) {
      state.queueIndex = this.queueIndex;
      state.playNextCount = Math.max(0, (state.playNextCount || 0) - 1);
      if (this.isShuffle && Array.isArray(state.shuffleOrder)) {
        const liveSIdx = state.shuffleOrder.findIndex((t) => Storage.isSameTrack(t, incomingTrack));
        state.shuffleIndex = liveSIdx !== -1 ? liveSIdx : Math.max(0, candidate.shuffleIndex);
      }
    }

    incomingTrack.cover = getTrackArtworkUrl(incomingTrack);
    this.currentTrack = incomingTrack;
    this.duration = normalizeDurationSeconds(incomingTrack.duration);
    try {
      const curIn = Number(toPlayer?.getCurrentTime?.() || 0);
      this.currentTime = isFinite(curIn) ? curIn : 0;
      const durIn = Number(toPlayer?.getDuration?.() || 0);
      if (durIn > 0 && isFinite(durIn)) this.duration = durIn;
    } catch {
      this.currentTime = 0;
    }

    this._trackStartedPlaying = true;
    this.isLoadingTrack = false;
    this.loadingReason = '';
    this._ytTargetStartSec = 0;
    this._lastProgressAdvanceAt = Date.now();

    Storage.addRecentSong(incomingTrack);
    this._playTelemetry = {
      track: { ...incomingTrack },
      startedAt: Date.now(),
      lastPosSec: this.currentTime || 0,
      accumulatedSec: 0,
      verifiedListenLogged: false,
      completedLogged: false
    };

    this.lyricsEngine.parseLrc(incomingTrack.lyrics || '');
    this.lyricsEngine.setTrack(incomingTrack);
    this.loadTrackLyrics(incomingTrack);
    this.updateMediaSessionMetadata();
    this.updateMediaSessionPlaybackState('playing');
    this.notifyNativeBridge(true);
    this.savePlaybackSessionState();

    this.notify('trackChange', incomingTrack);
    this.notify('queueChange', { queue: this.queue, index: this.queueIndex });
    this.notify('timeUpdate', {
      currentTime: this.currentTime,
      duration: this.duration,
      progress: this.duration > 0 ? Math.min(1, this.currentTime / this.duration) : 0
    });
    this.notify('playStateChange', { isPlaying: true });
    this.prefetchNextTrack();
    if (this.activeSource === 'youtube') {
      this.ensureQueueDepth();
    }
  }
}

export const audioEngine = new AudioEngine();
if (typeof window !== 'undefined') {
  window.audioEngine = audioEngine;
}
