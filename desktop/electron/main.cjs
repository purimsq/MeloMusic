const { app, BrowserWindow, shell, ipcMain, session, nativeImage, Notification } = require('electron');
const path = require('path');
const http = require('http');
const fs = require('fs');

// Ensure Chromium permits media playback without blocking on initial user gesture
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Enable Windows Hardware Media Key Handling and System Media Transport Controls (SMTC for Seelen UI, Windows flyout, etc.)
app.commandLine.appendSwitch('enable-features', 'HardwareMediaKeyHandling,MediaSessionService');

let mainWindow = null;
let localServer = null;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf'
};

const PREFERRED_PORT = 49721;

function startLocalServer(distDir) {
  return new Promise((resolve) => {
    if (localServer) {
      const port = localServer.address().port;
      return resolve(port);
    }
    localServer = http.createServer((req, res) => {
      let reqPath = (req.url || '/').split('?')[0];
      if (reqPath === '/' || reqPath === '') reqPath = '/index.html';
      const safePath = path.normalize(reqPath).replace(/^(\.\.[\/\\])+/, '');
      let filePath = path.join(distDir, safePath);

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html');
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Access-Control-Allow-Origin': '*'
      });
      fs.createReadStream(filePath).pipe(res);
    });

    localServer.on('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        console.warn(`Port ${PREFERRED_PORT} in use, allocating ephemeral port fallback.`);
        localServer.listen(0, 'localhost', () => {
          resolve(localServer.address().port);
        });
      } else {
        console.error('Local server error:', err);
      }
    });

    localServer.listen(PREFERRED_PORT, 'localhost', () => {
      const port = localServer.address().port;
      resolve(port);
    });
  });
}

// Enforce single instance lock
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// Set Windows Application User Model ID for taskbar branding and notifications
if (process.platform === 'win32') {
  app.setAppUserModelId('com.purimsq.melomusic');
}

function createWindow() {
  const iconPath = process.platform === 'win32'
    ? path.join(__dirname, 'icon.ico')
    : path.join(__dirname, 'icon.png');
  const appIcon = nativeImage.createFromPath(iconPath);

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#EBEBE9',
    title: 'MUSE - Hi-Fi Streaming',
    icon: !appIcon.isEmpty() ? appIcon : iconPath,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#EBEBE9',
      symbolColor: '#121212',
      height: 38
    },
    autoHideMenuBar: true,
    show: false, // Show when ready-to-show to prevent blank screen flicker
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true
    }
  });

  mainWindow.setMenuBarVisibility(false);
  if (!appIcon.isEmpty()) {
    mainWindow.setIcon(appIcon);
  }

  // Strip Electron identifier from User-Agent so YouTube Music and Iframe player operate without restrictions
  const defaultUA = session.defaultSession.getUserAgent();
  const cleanUA = defaultUA.replace(/Electron\/[0-9\.]+\s/, '');
  session.defaultSession.setUserAgent(cleanUA);

  // Handle external link clicks safely, while allowing internal Firebase auth popups
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // If it's an internal auth popup (Firebase, about:blank), allow as an internal popup window with clean UA
    if (
      url.includes('/__/auth/') ||
      url.includes('firebaseapp.com') ||
      url === 'about:blank'
    ) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 540,
          height: 720,
          autoHideMenuBar: true,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true
          }
        }
      };
    }

    if (url.startsWith('http:') || url.startsWith('https:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Reveal window smoothly when contents are painted
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5174';
  const isDev = !app.isPackaged && !process.argv.includes('--production');

  if (isDev) {
    // In development mode, load Vite dev server
    mainWindow.loadURL(devServerUrl).catch(() => {
      // Retry once after 1s if Vite server was still warming up
      setTimeout(() => {
        mainWindow.loadURL(devServerUrl).catch((err) => {
          console.error('Failed to load dev server:', err);
        });
      }, 1000);
    });
  } else {
    // In production build, serve dist via local loopback server so YouTube Iframe API has a valid origin and autoplay permissions
    startLocalServer(path.join(__dirname, '../dist')).then((port) => {
      if (mainWindow) {
        mainWindow.loadURL(`http://localhost:${port}`);
      }
    });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (localServer) {
      try {
        localServer.close();
      } catch {}
      localServer = null;
    }
  });
}

// IPC Handlers for update checks
ipcMain.handle('app:get-version', () => app.getVersion());

ipcMain.on('app:open-external', (_event, url) => {
  if (url && (url.startsWith('http:') || url.startsWith('https:'))) {
    shell.openExternal(url);
  }
});

let autoUpdaterInitialized = false;
function setupAutoUpdater() {
  if (autoUpdaterInitialized) return;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:checking-for-update');
      }
    });

    autoUpdater.on('update-available', (info) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:update-available', info);
      }
    });

    autoUpdater.on('update-not-available', (info) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:update-not-available', info);
      }
    });

    autoUpdater.on('download-progress', (progressObj) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:download-progress', progressObj);
      }
    });

    autoUpdater.on('update-downloaded', (info) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:update-downloaded', info);
      }
    });

    autoUpdater.on('error', (err) => {
      console.warn('[Electron] autoUpdater event error:', err);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:update-error', err?.message || String(err));
      }
    });

    autoUpdaterInitialized = true;
  } catch (err) {
    console.warn('[Electron] electron-updater setup note:', err?.message || err);
  }
}

ipcMain.on('app:check-for-updates', () => {
  if (!app.isPackaged) {
    console.log('[Electron] Update check requested in dev mode');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:update-not-available', { devMode: true });
    }
    return;
  }

  setupAutoUpdater();
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.checkForUpdates().catch((err) => {
      console.warn('[Electron] checkForUpdates catch:', err);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:update-error', err?.message || String(err));
      }
    });
  } catch (err) {
    console.warn('[Electron] autoUpdater invocation error:', err);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:update-error', err?.message || String(err));
    }
  }
});

ipcMain.on('app:download-update', () => {
  setupAutoUpdater();
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.downloadUpdate().catch((err) => {
      console.warn('[Electron] downloadUpdate catch:', err);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('app:update-error', err?.message || String(err));
      }
    });
  } catch (err) {
    console.warn('[Electron] downloadUpdate error:', err);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:update-error', err?.message || String(err));
    }
  }
});

ipcMain.on('app:quit-and-install', () => {
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.quitAndInstall(false, true);
  } catch (err) {
    console.warn('[Electron] quitAndInstall error:', err);
  }
});

ipcMain.on('window:set-titlebar-overlay', (_event, options) => {
  if (mainWindow && typeof mainWindow.setTitleBarOverlay === 'function') {
    try {
      mainWindow.setTitleBarOverlay(options);
    } catch (e) {
      console.warn('Error setting titleBarOverlay:', e);
    }
  }
});

ipcMain.on('app:show-notification', (_event, payload = {}) => {
  try {
    if (!Notification || !Notification.isSupported()) return;
    const notifId = String(payload.notifId || '').trim();
    const title = String(payload.title || 'MUSE').slice(0, 120);
    const body = String(payload.body || '').slice(0, 260);
    const iconPath = process.platform === 'win32'
      ? path.join(__dirname, 'icon.ico')
      : path.join(__dirname, 'icon.png');
    const notif = new Notification({
      title,
      body,
      icon: iconPath,
      silent: false
    });
    notif.on('click', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('app:notification-clicked', { notifId });
      }
    });
    notif.show();
  } catch (err) {
    console.warn('[Electron] Show notification notice:', err?.message || err);
  }
});

// Direct YouTube Music InnerTube query handler in Node.js process (zero CORS, works standalone in packaged .exe)
ipcMain.handle('yt:innertube', async (_event, { endpoint, payload }) => {
  try {
    const cleanEndpoint = String(endpoint || '').replace(/^\/+/, '');
    const url = `https://music.youtube.com/youtubei/v1/${cleanEndpoint}?prettyPrint=false`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Origin': 'https://music.youtube.com',
        'Referer': 'https://music.youtube.com/'
      },
      body: JSON.stringify(payload)
    });
    if (!response.ok) {
      return { error: `HTTP ${response.status}`, status: response.status };
    }
    const data = await response.json();
    return data;
  } catch (err) {
    console.error(`[Electron Main] InnerTube error on ${endpoint}:`, err);
    return { error: err.message };
  }
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
