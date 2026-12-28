import React, { useEffect, useRef, useState, forwardRef, useImperativeHandle } from 'react';

/**
 * YouTubePlayerHost (Dual-Deck Edition for MUSE PC)
 * Keeps two persistent YT IFrame instances (`deckA` & `deckB`) inside toggleable slots
 * so promoting standby -> primary swaps audio & video cleanly with zero reload flicker.
 */
export const YouTubePlayerHost = forwardRef(function YouTubePlayerHost({
  videoId,
  isPlaying,
  volume = 0.85,
  isMuted = false,
  playerMode = 'video', // 'video' | 'song'
  isCrossfading = false,
  onReady,
  onStateChange,
  onTimeUpdate,
  onError,
  onStandbyStateChange,
  onStandbyError
}, ref) {
  const playerRef = useRef(null);
  const standbyRef = useRef(null);
  const slotARef = useRef(null);
  const slotBRef = useRef(null);
  const deckOwnersRef = useRef({ A: 'primary', B: 'standby' });
  const [primaryDeckSlot, setPrimaryDeckSlot] = useState('A');

  const timeIntervalRef = useRef(null);
  const currentLoadedVideoIdRef = useRef(null);
  const readyEmittedRef = useRef(false);

  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;

  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;

  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const onStandbyStateChangeRef = useRef(onStandbyStateChange);
  onStandbyStateChangeRef.current = onStandbyStateChange;

  const onStandbyErrorRef = useRef(onStandbyError);
  onStandbyErrorRef.current = onStandbyError;

  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const isCrossfadingRef = useRef(isCrossfading);
  isCrossfadingRef.current = isCrossfading;

  useImperativeHandle(ref, () => ({
    getPrimaryPlayer: () => playerRef.current,
    getStandbyPlayer: () => standbyRef.current,
    syncLoadedVideoId: (vid) => {
      if (vid) currentLoadedVideoIdRef.current = vid;
    },
    promoteStandbyToPrimary: (newVideoId) => {
      const oldPrimary = playerRef.current;
      const incoming = standbyRef.current;
      if (!incoming) return oldPrimary;

      currentLoadedVideoIdRef.current = newVideoId || currentLoadedVideoIdRef.current;
      try {
        oldPrimary?.setVolume?.(0);
        oldPrimary?.pauseVideo?.();
      } catch {}

      try {
        const targetVol = Math.round((isMutedRef.current ? 0 : volumeRef.current) * 100);
        if (isMutedRef.current) incoming.mute?.();
        else {
          incoming.unMute?.();
          incoming.setVolume?.(targetVol);
        }
      } catch {}

      playerRef.current = incoming;
      standbyRef.current = oldPrimary;

      // Flip slot visibility so promoted deck occupies the primary viewport even in Video Mode
      const nextPrimarySlot = deckOwnersRef.current.A === 'standby' ? 'A' : 'B';
      deckOwnersRef.current = nextPrimarySlot === 'A'
        ? { A: 'primary', B: 'standby' }
        : { A: 'standby', B: 'primary' };
      setPrimaryDeckSlot(nextPrimarySlot);

      return incoming;
    }
  }), []);

  useEffect(() => {
    let cancelled = false;
    let retryTimer = null;

    const createSharedVars = () => ({
      autoplay: 0,
      enablejsapi: 1,
      controls: 0,
      disablekb: 1,
      fs: 0,
      rel: 0,
      playsinline: 1,
      modestbranding: 1,
      iv_load_policy: 3,
      cc_load_policy: 0,
      origin: typeof window !== 'undefined' ? window.location.origin : undefined
    });

    const handleDeckReady = (slotName, playerTarget) => {
      if (cancelled) return;
      const isPrimary = deckOwnersRef.current[slotName] === 'primary';
      if (isPrimary) {
        playerRef.current = playerTarget;
        try {
          playerTarget.setVolume(Math.round(volumeRef.current * 100));
          if (isMutedRef.current) playerTarget.mute();
          else playerTarget.unMute();
        } catch {}
        if (!readyEmittedRef.current) {
          readyEmittedRef.current = true;
          onReadyRef.current?.(playerTarget);
        }
      } else {
        standbyRef.current = playerTarget;
        try { playerTarget.setVolume(0); } catch {}
      }
    };

    const handleDeckStateChange = (event) => {
      if (event.target === playerRef.current) {
        if (event.data === 1 && !isCrossfadingRef.current) {
          try {
            event.target.setVolume(Math.round(volumeRef.current * 100));
            if (isMutedRef.current) event.target.mute();
            else event.target.unMute();
          } catch {}
        }
        onStateChangeRef.current?.(event.data, event.target);
        return;
      }
      if (event.target === standbyRef.current) {
        onStandbyStateChangeRef.current?.(event.data, event.target);
      }
    };

    const handleDeckError = (err) => {
      if (err.target === playerRef.current) {
        console.warn('YouTube IFrame Player error:', err.data);
        onErrorRef.current?.(err);
        return;
      }
      if (err.target === standbyRef.current) {
        onStandbyErrorRef.current?.(err);
      }
    };

    const checkAndInit = () => {
      if (cancelled) return;
      if (window.YT && window.YT.Player && slotARef.current && slotBRef.current) {
        if (!playerRef.current) {
          try {
            currentLoadedVideoIdRef.current = videoId || null;
            const cfgA = {
              height: '100%',
              width: '100%',
              playerVars: createSharedVars(),
              events: {
                onReady: (ev) => handleDeckReady('A', ev.target),
                onStateChange: handleDeckStateChange,
                onError: handleDeckError
              }
            };
            if (videoId) cfgA.videoId = videoId;
            playerRef.current = new window.YT.Player(slotARef.current, cfgA);

            if (!standbyRef.current) {
              standbyRef.current = new window.YT.Player(slotBRef.current, {
                height: '100%',
                width: '100%',
                playerVars: createSharedVars(),
                events: {
                  onReady: (ev) => handleDeckReady('B', ev.target),
                  onStateChange: handleDeckStateChange,
                  onError: handleDeckError
                }
              });
            }
          } catch (err) {
            console.warn('YT Player init error:', err);
          }
        }
      } else {
        retryTimer = setTimeout(checkAndInit, 120);
      }
    };

    if (!window.YT) {
      if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const tag = document.createElement('script');
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        document.body.appendChild(tag);
      }
      const prevOnReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof prevOnReady === 'function') prevOnReady();
        checkAndInit();
      };
    }

    checkAndInit();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (timeIntervalRef.current) clearInterval(timeIntervalRef.current);
    };
  }, []);

  // Track progress polling (every 250ms)
  useEffect(() => {
    if (timeIntervalRef.current) clearInterval(timeIntervalRef.current);

    timeIntervalRef.current = setInterval(() => {
      const primary = playerRef.current;
      if (primary && typeof primary.getCurrentTime === 'function') {
        try {
          const current = primary.getCurrentTime() || 0;
          const dur = typeof primary.getDuration === 'function' ? (primary.getDuration() || 0) : 0;
          onTimeUpdateRef.current?.(current, dur);
          if (!isCrossfadingRef.current && typeof primary.getVolume === 'function') {
            const curYtVol = primary.getVolume();
            const targetVol = Math.round((isMutedRef.current ? 0 : volumeRef.current) * 100);
            if (!isMutedRef.current && Math.abs(curYtVol - targetVol) > 2) {
              try { primary.setVolume(targetVol); } catch {}
            }
          }
        } catch {}
      }
    }, 250);

    return () => {
      if (timeIntervalRef.current) clearInterval(timeIntervalRef.current);
    };
  }, []);

  // Handle videoId change & ensure immediate autoplay
  useEffect(() => {
    if (!videoId) return;
    const primary = playerRef.current;
    if (primary && typeof primary.loadVideoById === 'function') {
      if (currentLoadedVideoIdRef.current !== videoId) {
        currentLoadedVideoIdRef.current = videoId;
        try {
          primary.loadVideoById(videoId, 0);
          primary.setVolume(Math.round((isMuted ? 0 : volume) * 100));
          if (isMuted) primary.mute();
          else primary.unMute();
          if (isPlaying && typeof primary.playVideo === 'function') {
            primary.playVideo();
          }
        } catch (e) {
          console.warn('Load video error:', e);
        }
      } else if (isPlaying && typeof primary.playVideo === 'function') {
        const state = typeof primary.getPlayerState === 'function' ? primary.getPlayerState() : -1;
        if (state !== 1 && state !== 3) {
          try {
            primary.playVideo();
          } catch {}
        }
      }
    }
  }, [videoId, isPlaying]);

  // Handle Play/Pause (when crossfading, MainAppView manages both decks explicitly)
  useEffect(() => {
    if (isCrossfading) return;
    const primary = playerRef.current;
    if (primary && typeof primary.playVideo === 'function') {
      try {
        if (isPlaying) {
          primary.playVideo();
        } else {
          primary.pauseVideo();
        }
      } catch {}
    }
  }, [isPlaying, isCrossfading]);

  // Handle Volume & Mute (skip clobbering during active crossfade curves)
  useEffect(() => {
    if (isCrossfading) return;
    const primary = playerRef.current;
    if (primary && typeof primary.setVolume === 'function') {
      try {
        primary.setVolume(Math.round(volume * 100));
        if (isMuted) primary.mute();
        else primary.unMute();
      } catch {}
    }
  }, [volume, isMuted, isCrossfading]);

  const hiddenStyle = {
    position: 'fixed',
    left: -240,
    top: -240,
    width: 1,
    height: 1,
    opacity: 0.001,
    pointerEvents: 'none',
    zIndex: -1
  };

  const activeStyle = {
    width: '100%',
    height: '100%',
    position: 'relative',
    zIndex: 1
  };

  return (
    <div
      className={`muse-yt-frame-wrapper ${playerMode === 'song' ? 'song-mode-hidden' : 'video-mode-visible'}`}
    >
      <div style={primaryDeckSlot === 'A' ? activeStyle : hiddenStyle}>
        <div ref={slotARef} id="muse-yt-iframe-slot" style={{ width: '100%', height: '100%' }} />
      </div>
      <div style={primaryDeckSlot === 'B' ? activeStyle : hiddenStyle}>
        <div ref={slotBRef} id="muse-yt-standby-slot" style={{ width: '100%', height: '100%' }} />
      </div>
    </div>
  );
});
