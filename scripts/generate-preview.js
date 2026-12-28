/**
 * Generates an interactive full-page browser preview for the MUSE Update Email template.
 * Shows the email directly on the open page (no card box) with Light/Dark & Device toggles.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { generateUpdateEmail } from './template.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const desktopPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'desktop/package.json'), 'utf8'));

const androidVersion = rootPkg.version || '1.0.12';
const desktopVersion = desktopPkg.version || '1.0.6';

const toDataUri = (relPath, mime, fallbackUrl) => {
  const full = path.join(rootDir, relPath);
  if (fs.existsSync(full)) {
    return `data:${mime};base64,${fs.readFileSync(full).toString('base64')}`;
  }
  return fallbackUrl;
};

const logoDataUri = toDataUri(
  'public/icons/logo-badge-splash.png',
  'image/png',
  'https://raw.githubusercontent.com/purimsq/MeloMusic/main/public/icons/logo-badge-splash.png'
);

const confettiDataUri = toDataUri(
  'scripts/assets/muse-confetti.gif',
  'image/gif',
  'https://raw.githubusercontent.com/purimsq/MeloMusic/main/scripts/assets/muse-confetti.gif'
);

const sampleRecipient = {
  name: 'Dylen',
  androidVersion,
  desktopVersion,
  androidReleaseUrl: `https://github.com/purimsq/MeloMusic/releases/tag/android-v${androidVersion}`,
  androidDownloadUrl: `https://github.com/purimsq/MeloMusic/releases/download/android-v${androidVersion}/MUSE-Android-v${androidVersion}.apk`,
  desktopReleaseUrl: `https://github.com/purimsq/MeloMusic/releases/tag/v${desktopVersion}`,
  desktopDownloadUrl: `https://github.com/purimsq/MeloMusic/releases/download/v${desktopVersion}/MUSE-Setup-${desktopVersion}.exe`,
  allReleasesUrl: 'https://github.com/purimsq/MeloMusic/releases',
  issuesUrl: 'https://github.com/purimsq/MeloMusic/issues',
  logoSource: logoDataUri,
  confettiSource: confettiDataUri
};

const emailOutput = generateUpdateEmail(sampleRecipient);

const previewHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>MUSE Update Email Preview — Android v${androidVersion} &amp; PC v${desktopVersion}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      background: #FFFFFF;
      color: #18181B;
      margin: 0;
      padding: 0;
      transition: background-color 0.2s ease;
    }

    body.dark-shell {
      background: #0D0D10;
      color: #E4E4E7;
    }

    header {
      background: #18181B;
      border-bottom: 1px solid rgba(255,255,255,0.08);
      padding: 10px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      position: sticky;
      top: 0;
      z-index: 100;
      flex-wrap: wrap;
      gap: 12px;
    }

    .brand-wrap { display: flex; align-items: center; gap: 12px; }
    .brand-title { font-size: 14px; font-weight: 800; letter-spacing: -0.02em; color: #FFFFFF; }
    .controls-group { display: flex; align-items: center; gap: 8px; }
    .control-label { font-size: 11px; color: #A1A1AA; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; margin-right: 4px; }
    .btn-toggle {
      background: #27272A;
      color: #A1A1AA;
      border: 1px solid rgba(255,255,255,0.08);
      padding: 5px 11px;
      font-size: 12px;
      font-weight: 600;
      border-radius: 7px;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .btn-toggle:hover { background: #3F3F46; color: #FFFFFF; }
    .btn-toggle.active { background: #FFFFFF; color: #09090B; font-weight: 700; }

    .meta-bar {
      background: #121214;
      border-bottom: 1px solid rgba(255,255,255,0.06);
      padding: 8px 24px;
      font-size: 12px;
      color: #A1A1AA;
      display: flex;
      align-items: center;
      gap: 20px;
      flex-wrap: wrap;
    }
    .meta-item strong { color: #FAFAFA; }

    main {
      flex: 1;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      padding: 0;
    }

    .preview-frame-container {
      width: 100%;
      transition: width 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      background: transparent;
      border: none;
      border-radius: 0;
      box-shadow: none;
    }

    .preview-frame-container.device-boxed {
      margin: 24px 0;
      border: 1px solid rgba(128,128,128,0.22);
      border-radius: 16px;
      overflow: hidden;
    }

    iframe {
      width: 100%;
      height: 100px;
      border: none;
      display: block;
      background: transparent;
    }
  </style>
</head>
<body>

  <header>
    <div class="brand-wrap">
      <span class="brand-title">MUSE Update Email Preview &middot; Android v${androidVersion} &amp; PC v${desktopVersion}</span>
    </div>

    <div class="controls-group">
      <span class="control-label">Theme:</span>
      <button class="btn-toggle active" id="btnThemeLight" onclick="setTheme('light', this)">Light</button>
      <button class="btn-toggle" id="btnThemeDark" onclick="setTheme('dark', this)">Dark</button>
    </div>

    <div class="controls-group">
      <span class="control-label">Device:</span>
      <button class="btn-toggle active" onclick="setView('desktop', this)">Full Page (PC)</button>
      <button class="btn-toggle" onclick="setView('tablet', this)">Tablet (480px)</button>
      <button class="btn-toggle" onclick="setView('mobile', this)">Mobile (360px)</button>
    </div>
  </header>

  <div class="meta-bar">
    <div class="meta-item">Subject: <strong>${emailOutput.subject}</strong></div>
    <div class="meta-item">Logo: <strong>Hosted Inline Image (No Attachments)</strong></div>
    <div class="meta-item">Layout: <strong>Full-Page Editorial + Background Confetti</strong></div>
  </div>

  <main id="mainContainer">
    <div id="frameWrapper" class="preview-frame-container">
      <iframe id="previewFrame" title="MUSE Update Email"></iframe>
    </div>
  </main>

  <script>
    const rawEmailHtml = ${JSON.stringify(emailOutput.html)};
    const frame = document.getElementById('previewFrame');
    let currentTheme = 'light';

    function loadEmail() {
      const doc = frame.contentWindow.document;
      doc.open();

      let htmlToLoad = rawEmailHtml;
      if (currentTheme === 'light') {
        const lightOverride = \`
          <style>
            html, body { height: auto !important; }
            html, body, .email-page { background-color: #FFFFFF !important; color: #121212 !important; }
            .hero-soft-veil { background: radial-gradient(ellipse at center, rgba(255,255,255,0.92) 42%, rgba(255,255,255,0.62) 72%, rgba(255,255,255,0) 100%) !important; }
            .reading-soft-veil { background: linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.88) 11%, rgba(255,255,255,0.88) 89%, rgba(255,255,255,0) 100%) !important; }
            .logo-aura { background: transparent !important; }
            .hairline { background-color: #ECECE8 !important; }
            .text-title { color: #111111 !important; }
            .text-body { color: #3F3F46 !important; }
            .text-muted { color: #71717A !important; }
            .eyebrow-accent, .chapter-num, .bullet-dot, .inline-link { color: #1E7227 !important; }
            .callout-quote { border-left-color: #1E7227 !important; color: #3F3F46 !important; }
            .btn-primary { background-color: #111111 !important; color: #FFFFFF !important; border-color: #111111 !important; }
            .footer-zone { border-top-color: #ECECE8 !important; }
            .footer-lead { color: #52525B !important; }
            .footer-sub { color: #71717A !important; }
            .footer-link { color: #52525B !important; }
          </style>
        \`;
        htmlToLoad = htmlToLoad.replace('</head>', lightOverride + '</head>');
      } else {
        const darkOverride = \`
          <style>
            html, body { height: auto !important; }
            html, body, .email-page { background-color: #0D0D10 !important; color: #F4F4F5 !important; }
            .hero-soft-veil { background: radial-gradient(ellipse at center, rgba(13,13,16,0.92) 42%, rgba(13,13,16,0.65) 72%, rgba(13,13,16,0) 100%) !important; }
            .reading-soft-veil { background: linear-gradient(90deg, rgba(13,13,16,0) 0%, rgba(13,13,16,0.88) 11%, rgba(13,13,16,0.88) 89%, rgba(13,13,16,0) 100%) !important; }
            .logo-aura { background: radial-gradient(circle, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.14) 52%, rgba(255,255,255,0) 74%) !important; }
            .hairline { background-color: #24242A !important; }
            .text-title { color: #FAFAFA !important; }
            .text-body { color: #D4D4D8 !important; }
            .text-muted { color: #A1A1AA !important; }
            .eyebrow-accent, .chapter-num, .bullet-dot, .inline-link { color: #4ADE80 !important; }
            .callout-quote { border-left-color: #4ADE80 !important; color: #E4E4E7 !important; }
            .btn-primary { background-color: #FFFFFF !important; color: #111111 !important; border-color: #FFFFFF !important; }
            .footer-zone { border-top-color: #24242A !important; }
            .footer-lead { color: #D4D4D8 !important; }
            .footer-sub { color: #71717A !important; }
            .footer-link { color: #A1A1AA !important; }
          </style>
        \`;
        htmlToLoad = htmlToLoad.replace('</head>', darkOverride + '</head>');
      }

      doc.write(htmlToLoad);
      doc.close();

      frame.style.height = '1px';
      setTimeout(() => {
        try {
          const rootTable = frame.contentWindow.document.querySelector('table.email-page');
          const measuredHeight = rootTable
            ? rootTable.offsetHeight
            : frame.contentWindow.document.documentElement.scrollHeight;
          if (measuredHeight) {
            frame.style.height = measuredHeight + 'px';
          }
        } catch (e) {}
      }, 120);
    }

    function setView(mode, btn) {
      document.querySelectorAll('.controls-group:last-child .btn-toggle').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const wrapper = document.getElementById('frameWrapper');
      if (mode === 'desktop') {
        wrapper.style.width = '100%';
        wrapper.classList.remove('device-boxed');
      } else if (mode === 'tablet') {
        wrapper.style.width = '480px';
        wrapper.classList.add('device-boxed');
      } else if (mode === 'mobile') {
        wrapper.style.width = '360px';
        wrapper.classList.add('device-boxed');
      }
      setTimeout(loadEmail, 150);
    }

    function setTheme(mode, btn) {
      currentTheme = mode;
      document.getElementById('btnThemeLight').classList.toggle('active', mode === 'light');
      document.getElementById('btnThemeDark').classList.toggle('active', mode === 'dark');
      document.body.classList.toggle('dark-shell', mode === 'dark');
      loadEmail();
    }

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', loadEmail);
    } else {
      loadEmail();
    }
  </script>
</body>
</html>`;

const previewPath = path.join(__dirname, 'preview-email.html');
fs.writeFileSync(previewPath, previewHtml, 'utf8');
console.log(`[OK] Preview generated successfully: ${previewPath}`);
