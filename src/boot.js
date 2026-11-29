// Ultra-lightweight launch controller (<2KB) so the 60fps living splash runs with zero competing JS/CSS load,
// then loads and initializes the full app cleanly once the character settles on the final MUSE emblem.

let resolveSplashDone = null;
if (typeof window !== 'undefined' && !window.__museSplashDonePromise) {
  window.__museSplashDonePromise = new Promise((resolve) => {
    resolveSplashDone = resolve;
  });
}

function finishSplashGate() {
  if (typeof resolveSplashDone === 'function') {
    const fn = resolveSplashDone;
    resolveSplashDone = null;
    fn();
  }
}

if (typeof window !== 'undefined') {
  window.__museFinishSplashGate = finishSplashGate;
}

async function waitForSplashImages(splash) {
  const imgs = Array.from(splash.querySelectorAll('img'));
  await Promise.allSettled(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) {
        return typeof img.decode === 'function' ? img.decode().catch(() => {}) : Promise.resolve();
      }
      return new Promise((res) => {
        const done = () => {
          if (typeof img.decode === 'function') {
            img.decode().catch(() => {}).finally(res);
          } else {
            res();
          }
        };
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', res, { once: true });
      });
    })
  );
}

async function startSplashAndDeferredApp() {
  const splash = document.getElementById('muse-launch-splash');
  if (!splash) {
    await import('./main.js');
    finishSplashGate();
    return;
  }

  let appBootPromise = null;
  const ensureAppBootStarted = () => {
    if (!appBootPromise) {
      appBootPromise = import('./main.js')
        .then((mod) => (typeof mod?.bootstrapApp === 'function' ? mod.bootstrapApp() : null))
        .then(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))))
        .catch((err) => {
          console.error('Deferred app boot failed:', err);
        });
    }
    return appBootPromise;
  };

  // Decode the tiny (20KB/24KB) splash PNGs & wait 2 frames so Android splash handoff never clips Hop In
  await Promise.race([
    waitForSplashImages(splash),
    new Promise((res) => setTimeout(res, 250))
  ]);
  await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));

  const playingStartedAt = performance.now();
  splash.classList.add('is-playing');

  const MIN_LOGO_HOLD_MS = 6150;
  let bootKickTimer = null;
  let subtleWaitTimer = null;
  let dismissing = false;

  const dismissWhenReady = async () => {
    if (dismissing) return;
    dismissing = true;
    clearTimeout(bootKickTimer);

    const waitDot = splash.querySelector('#muse-splash-wait-dot');
    subtleWaitTimer = setTimeout(() => {
      waitDot?.classList.add('visible');
    }, 350);

    await ensureAppBootStarted();
    clearTimeout(subtleWaitTimer);

    const elapsed = performance.now() - playingStartedAt;
    const minRemain = Math.max(0, MIN_LOGO_HOLD_MS - elapsed);
    if (minRemain > 0 && !splash.dataset.userSkipped) {
      await new Promise((res) => setTimeout(res, minRemain));
    }

    splash.classList.add('is-leaving');
    finishSplashGate();
    setTimeout(() => {
      try { splash.remove(); } catch {}
    }, 460);
  };

  // Tap anytime to load & skip cleanly as soon as app initializes
  splash.addEventListener('click', () => {
    splash.dataset.userSkipped = '1';
    dismissWhenReady();
  }, { once: true });

  // Kick off full app load at ~5.62s right after the character reveals the static MUSE. emblem
  bootKickTimer = setTimeout(() => {
    dismissWhenReady();
  }, 5620);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startSplashAndDeferredApp, { once: true });
} else {
  startSplashAndDeferredApp();
}

