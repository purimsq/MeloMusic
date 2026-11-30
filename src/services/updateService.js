// Enterprise Update Service for MUSE Mobile (Android APK & GitHub Releases)
// Mirrors Desktop updateService.js: silent once-per-launch check, 2-decimal progress, stall watchdog, browser fallback
import pkg from '../../package.json';

const GITHUB_REPO = 'purimsq/MeloMusic';
const SESSION_CHECK_KEY = 'muse_mobile_update_checked_session';

class UpdateService {
  constructor() {
    this.currentVersion = String(pkg?.version || '1.0.10').replace(/^v/, '').trim();
    this.status = 'idle'; // 'idle' | 'checking' | 'available' | 'up-to-date' | 'downloading' | 'verifying' | 'ready' | 'permission-required' | 'error'
    this.latestVersion = null;
    this.releaseNotes = '';
    this.downloadProgress = '0.00';
    this.hasUpdate = false;
    this.downloadUrl = null;
    this.isDirectApkUrl = false;
    this.htmlUrl = `https://github.com/${GITHUB_REPO}/releases/latest`;
    this.retryCount = 0;
    this.downloadWatchdog = null;
    this.resetStatusTimeout = null;
    this.listeners = new Set();
    this._pendingReleaseChecks = new Map();

    // Sync exact installed Android APK versionName if running inside Capacitor native bridge
    if (typeof window !== 'undefined' && window.AndroidMusicBridge && typeof window.AndroidMusicBridge.getAppVersion === 'function') {
      try {
        const nativeVer = window.AndroidMusicBridge.getAppVersion();
        if (nativeVer) {
          this.currentVersion = String(nativeVer).replace(/^v/, '').trim();
        }
      } catch (e) {}
    }

    // Subscribe to real-time native APK download/verify/install events from MainActivity.java
    if (typeof window !== 'undefined') {
      window.addEventListener('muse-update-event', (e) => {
        this._handleNativeUpdateEvent(e?.detail || {});
      });
    }
  }

  _handleNativeUpdateEvent(detail) {
    if (!detail || !detail.type) return;

    if (detail.type === 'progress') {
      const rawPct = Math.max(0, Math.min(100, Number(detail.percent) || 0));
      this.status = 'downloading';
      this.downloadProgress = rawPct.toFixed(2);
      this.resetStallWatchdog();
      this.notify();
    } else if (detail.type === 'verifying') {
      if (this.downloadWatchdog) {
        clearTimeout(this.downloadWatchdog);
        this.downloadWatchdog = null;
      }
      this.status = 'verifying';
      this.downloadProgress = '100.00';
      this.notify();
    } else if (detail.type === 'ready') {
      if (this.downloadWatchdog) {
        clearTimeout(this.downloadWatchdog);
        this.downloadWatchdog = null;
      }
      this.status = 'ready';
      this.downloadProgress = '100.00';
      this.retryCount = 0;
      try { window.__musePersistPlaybackSession?.(); } catch (e) {}
      this.notify();
    } else if (detail.type === 'permission-required') {
      if (this.downloadWatchdog) {
        clearTimeout(this.downloadWatchdog);
        this.downloadWatchdog = null;
      }
      this.status = 'permission-required';
      this.downloadProgress = '100.00';
      this.notify();
    } else if (detail.type === 'permission-result') {
      if (detail.canInstall) {
        this.status = 'ready';
      } else {
        this.status = 'permission-required';
      }
      this.notify();
    } else if (detail.type === 'release-check') {
      const reqId = String(detail.requestId || '');
      const resolver = this._pendingReleaseChecks.get(reqId);
      if (resolver) {
        this._pendingReleaseChecks.delete(reqId);
        resolver(detail);
      }
    } else if (detail.type === 'error') {
      if (this.downloadWatchdog) {
        clearTimeout(this.downloadWatchdog);
        this.downloadWatchdog = null;
      }
      console.warn('[UpdateService Mobile] Native update error:', detail.message);
      this.retryCount = (this.retryCount || 0) + 1;
      if (this.retryCount >= 2) {
        this.fallbackToBrowserDownload();
      } else {
        this.status = 'error';
        this.notify();
      }
    }
  }

  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notify() {
    const payload = this.getState();
    this.listeners.forEach((fn) => {
      try {
        fn(payload);
      } catch (err) {
        console.warn('UpdateService Mobile subscriber error:', err);
      }
    });
  }

  getState() {
    return {
      currentVersion: this.currentVersion,
      status: this.status,
      hasUpdate: this.hasUpdate,
      version: this.latestVersion,
      notes: this.releaseNotes,
      progress: this.downloadProgress,
      downloadUrl: this.downloadUrl,
      htmlUrl: this.htmlUrl
    };
  }

  setUpdateAvailable(version, notes = '', downloadUrl = null, isDirectApk = false, htmlUrl = null) {
    this.hasUpdate = true;
    this.status = 'available';
    this.latestVersion = String(version).replace(/^(?:android-|mobile-)?v/i, '').trim();
    this.releaseNotes = notes || '';
    if (downloadUrl) this.downloadUrl = downloadUrl;
    this.isDirectApkUrl = Boolean(isDirectApk);
    if (htmlUrl) this.htmlUrl = htmlUrl;
    this.notify();
  }

  /**
   * Automatic background check once per cold launch session.
   * Silent when up to date or offline; calls onFoundCallback when a newer APK release exists.
   */
  async checkOnLaunch(onFoundCallback) {
    if (typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    try {
      if (sessionStorage.getItem(SESSION_CHECK_KEY)) return;
    } catch (e) {}

    const found = await this.checkForUpdates(false);
    if (this.status !== 'check-error') {
      try {
        sessionStorage.setItem(SESSION_CHECK_KEY, 'true');
      } catch (e) {}
    }
    if (found && typeof onFoundCallback === 'function') {
      onFoundCallback(this.getState());
    }
  }

  _checkViaNativeBridge() {
    const bridge = typeof window !== 'undefined' ? window.AndroidMusicBridge : null;
    if (!bridge || typeof bridge.checkLatestReleaseNative !== 'function') {
      return Promise.resolve({ ok: false });
    }
    return new Promise((resolve) => {
      const requestId = `rel_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        if (this._pendingReleaseChecks.has(requestId)) {
          this._pendingReleaseChecks.delete(requestId);
          resolve({ ok: false, error: 'Timeout' });
        }
      }, 12000);

      this._pendingReleaseChecks.set(requestId, (detail) => {
        clearTimeout(timer);
        resolve(detail || { ok: false });
      });

      try {
        bridge.checkLatestReleaseNative(requestId, GITHUB_REPO);
      } catch (e) {
        clearTimeout(timer);
        this._pendingReleaseChecks.delete(requestId);
        resolve({ ok: false });
      }
    });
  }

  _pickApkAsset(assets) {
    if (!Array.isArray(assets)) return null;
    const apks = assets.filter((a) => a?.name && a.name.toLowerCase().endsWith('.apk') && a.browser_download_url);
    if (apks.length === 0) return null;
    return (
      apks.find((a) => /muse.*android.*\.apk$/i.test(a.name)) ||
      apks.find((a) => /release/i.test(a.name)) ||
      apks[0]
    );
  }

  async checkForUpdates(isUserInitiated = false) {
    if (this.status === 'checking' || this.status === 'downloading' || this.status === 'verifying') {
      return this.hasUpdate;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (isUserInitiated) {
        this.status = 'idle';
        this.notify();
      }
      return false;
    }

    if (this.resetStatusTimeout) {
      clearTimeout(this.resetStatusTimeout);
      this.resetStatusTimeout = null;
    }

    this.status = 'checking';
    this.notify();

    // Match Desktop's 1100ms minimum visual check state
    const minDelayPromise = new Promise((resolve) => setTimeout(resolve, 1100));

    let foundNewer = false;
    let checkSucceeded = false;
    let remoteVer = null;
    let releaseBody = '';
    let downloadUrl = null;
    let isDirectApk = false;
    let htmlUrl = `https://github.com/${GITHUB_REPO}/releases/latest`;

    const checkGitHub = async () => {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
      try {
        const isNativeAndroid = typeof window !== 'undefined' && !!window.AndroidMusicBridge;

        // Primary on Android: native rate-limit-free check via releases.atom + expanded_assets
        if (isNativeAndroid && typeof window.AndroidMusicBridge.checkLatestReleaseNative === 'function') {
          const nativeRes = await this._checkViaNativeBridge();
          if (nativeRes && nativeRes.ok) {
            if (!nativeRes.version) {
              checkSucceeded = true;
              return;
            }
            if (nativeRes.isDirectApk && nativeRes.downloadUrl) {
              checkSucceeded = true;
              const cleanVer = String(nativeRes.version).replace(/^(?:android-|mobile-)?v/i, '').trim();
              htmlUrl = nativeRes.htmlUrl || htmlUrl;
              downloadUrl = nativeRes.downloadUrl;
              isDirectApk = true;
              if (cleanVer && this.isNewer(cleanVer, this.currentVersion)) {
                foundNewer = true;
                remoteVer = cleanVer;
              }
              return;
            }
          }
        }

        // Secondary / Web PWA: GitHub REST API (with strict ok tracking so 403 rate limits don't masquerade as up-to-date)
        let matchedRelease = null;
        let apkAsset = null;

        const listRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=15`, {
          headers: { Accept: 'application/vnd.github.v3+json' },
          cache: 'no-cache',
          ...(controller ? { signal: controller.signal } : {})
        });

        if (listRes.ok) {
          checkSucceeded = true;
          const releases = await listRes.json();
          if (Array.isArray(releases)) {
            for (const rel of releases) {
              if (!rel || rel.draft || rel.prerelease) continue;
              const asset = this._pickApkAsset(rel.assets);
              if (asset) {
                matchedRelease = rel;
                apkAsset = asset;
                break;
              }
            }
            // In web/PWA fallback (non-APK), allow showing latest release page even if no .apk is attached
            if (!matchedRelease && !isNativeAndroid) {
              matchedRelease = releases.find((r) => r && !r.draft && !r.prerelease) || releases[0] || null;
            }
          }
        }

        // Fallback to /releases/latest only if releases list failed completely
        if (!matchedRelease && (!listRes.ok || !isNativeAndroid)) {
          const latestRes = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
            headers: { Accept: 'application/vnd.github.v3+json' },
            cache: 'no-cache',
            ...(controller ? { signal: controller.signal } : {})
          });
          if (latestRes.ok) {
            checkSucceeded = true;
            const rel = await latestRes.json();
            const asset = this._pickApkAsset(rel?.assets);
            if (asset || !isNativeAndroid) {
              matchedRelease = rel;
              apkAsset = asset;
            }
          }
        }

        if (matchedRelease) {
          const rawTag = matchedRelease.tag_name || matchedRelease.name || '';
          const cleanTag = String(rawTag).replace(/^(?:android-|mobile-)?v/i, '').trim();
          htmlUrl = matchedRelease.html_url || htmlUrl;
          if (apkAsset?.browser_download_url) {
            downloadUrl = apkAsset.browser_download_url;
            isDirectApk = true;
          } else {
            downloadUrl = htmlUrl;
            isDirectApk = false;
          }

          if (cleanTag && this.isNewer(cleanTag, this.currentVersion)) {
            foundNewer = true;
            remoteVer = cleanTag;
            releaseBody = matchedRelease.body || '';
          }
        }
      } catch (err) {
        if (isUserInitiated) console.warn('[UpdateService Mobile] GitHub check error:', err);
      } finally {
        if (timeoutId) clearTimeout(timeoutId);
      }
    };

    await Promise.allSettled([checkGitHub(), minDelayPromise]);

    if (foundNewer && remoteVer) {
      this.setUpdateAvailable(remoteVer, releaseBody, downloadUrl, isDirectApk, htmlUrl);
      return true;
    }

    if (!checkSucceeded) {
      this.hasUpdate = false;
      this.status = 'check-error';
      this.notify();

      this.resetStatusTimeout = setTimeout(() => {
        if (this.status === 'check-error') {
          this.status = 'idle';
          this.notify();
        }
      }, 3000);
      return false;
    }

    this.hasUpdate = false;
    this.status = 'up-to-date';
    this.notify();

    this.resetStatusTimeout = setTimeout(() => {
      if (this.status === 'up-to-date') {
        this.status = 'idle';
        this.notify();
      }
    }, 2500);

    return false;
  }

  /**
   * Compare semver strings (e.g. '1.0.5' > '1.0.4')
   */
  isNewer(remote, current) {
    if (!remote || !current) return false;
    const cleanR = String(remote).replace(/^(?:android-|mobile-)?v/i, '').trim();
    const cleanC = String(current).replace(/^(?:android-|mobile-)?v/i, '').trim();
    const rParts = cleanR.split('.').map((p) => parseInt(p, 10) || 0);
    const cParts = cleanC.split('.').map((p) => parseInt(p, 10) || 0);
    const maxLen = Math.max(rParts.length, cParts.length);
    for (let i = 0; i < maxLen; i++) {
      const r = rParts[i] || 0;
      const c = cParts[i] || 0;
      if (r > c) return true;
      if (r < c) return false;
    }
    return false;
  }

  resetStallWatchdog() {
    if (this.downloadWatchdog) clearTimeout(this.downloadWatchdog);
    this.downloadWatchdog = setTimeout(() => {
      if (this.status === 'downloading') {
        console.warn('[UpdateService Mobile] Download stalled for 35s');
        this.status = 'error';
        this.notify();
      }
    }, 35000);
  }

  fallbackToBrowserDownload() {
    if (this.downloadWatchdog) {
      clearTimeout(this.downloadWatchdog);
      this.downloadWatchdog = null;
    }
    const targetUrl = this.downloadUrl || this.htmlUrl || `https://github.com/${GITHUB_REPO}/releases/latest`;
    if (typeof window !== 'undefined' && window.AndroidMusicBridge && typeof window.AndroidMusicBridge.openExternalUrl === 'function') {
      window.AndroidMusicBridge.openExternalUrl(targetUrl);
    } else if (typeof window !== 'undefined') {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
    this.status = this.hasUpdate ? 'available' : 'idle';
    this.downloadProgress = '0.00';
    this.notify();
  }

  async startDownloadAndInstall({ onBeforeInstall } = {}) {
    if (typeof onBeforeInstall === 'function') {
      try {
        onBeforeInstall();
      } catch (e) {}
    }

    const bridge = typeof window !== 'undefined' ? window.AndroidMusicBridge : null;

    if ((this.status === 'ready' || this.status === 'permission-required') && bridge && typeof bridge.installDownloadedApk === 'function') {
      const launched = bridge.installDownloadedApk();
      if (launched) return;
      if (typeof bridge.canInstallUnknownApps === 'function' && !bridge.canInstallUnknownApps()) {
        this.status = 'permission-required';
        this.notify();
        return;
      }
    }

    if (bridge && typeof bridge.downloadAndInstallApk === 'function' && this.isDirectApkUrl && this.downloadUrl) {
      try {
        this.status = 'downloading';
        this.downloadProgress = '0.00';
        this.notify();
        this.resetStallWatchdog();
        bridge.downloadAndInstallApk(this.downloadUrl);
        return;
      } catch (e) {
        console.warn('[UpdateService Mobile] Native download invoke error:', e);
        this.fallbackToBrowserDownload();
        return;
      }
    }

    this.fallbackToBrowserDownload();
  }
}

export const updateService = new UpdateService();
