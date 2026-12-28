/**
 * MUSE Music — Celebratory Full-Page Update Email Template (Android v1.0.12 & PC v1.0.6)
 *
 * - Sits directly on the open page canvas (NO outer card, NO grey wrapper box)
 * - Tasteful animated confetti backdrop behind the celebratory hero & open margins
 * - Bold, celebratory MUSE logo hero lockup via hosted image URL (NO email attachment)
 * - NO pill tags or feature cards — rich editorial typography, clean chapter numerals, accent quotes & clear bullets
 * - Detailed feature breakdown (without mentioning crossfade)
 * - PC and Android download buttons arranged smoothly inside their matching platform sections
 * - Preserves the clean footer block
 */

export const DEFAULT_HOSTED_LOGO_URL =
  'https://raw.githubusercontent.com/purimsq/MeloMusic/main/public/icons/logo-badge-splash.png';
export const DEFAULT_CONFETTI_GIF_URL =
  'https://raw.githubusercontent.com/purimsq/MeloMusic/main/scripts/assets/muse-confetti.gif';

export function generateUpdateEmail({
  name = 'Music Lover',
  androidVersion = '1.0.13',
  desktopVersion = '1.0.6',
  androidReleaseUrl = 'https://github.com/purimsq/MeloMusic/releases/tag/android-v1.0.13',
  androidDownloadUrl = 'https://github.com/purimsq/MeloMusic/releases/download/android-v1.0.13/MUSE-Android-v1.0.13.apk',
  desktopReleaseUrl = 'https://github.com/purimsq/MeloMusic/releases/tag/v1.0.6',
  desktopDownloadUrl = 'https://github.com/purimsq/MeloMusic/releases/download/v1.0.6/MUSE-Setup-1.0.6.exe',
  allReleasesUrl = 'https://github.com/purimsq/MeloMusic/releases',
  issuesUrl = 'https://github.com/purimsq/MeloMusic/issues',
  logoSource = DEFAULT_HOSTED_LOGO_URL,
  confettiSource = DEFAULT_CONFETTI_GIF_URL
} = {}) {
  const cleanName = (name && String(name).trim()) ? String(name).trim().split(/\s+/)[0] : 'Music Lover';
  const safeName = cleanName.replace(/[<>&"']/g, (ch) => (
    { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[ch]
  ));

  const hour = new Date().getHours();
  let timeOfDayGreeting = 'Good evening';
  if (hour >= 5 && hour < 12) timeOfDayGreeting = 'Good morning';
  else if (hour >= 12 && hour < 17) timeOfDayGreeting = 'Good afternoon';

  const html = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="format-detection" content="telephone=no, date=no, address=no, email=no" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>It's Time to Celebrate — MUSE Update (Android v${androidVersion} &amp; PC v${desktopVersion})</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    html, body { height: auto !important; margin: 0 !important; padding: 0 !important; width: 100% !important; }
    .email-page {
      background-repeat: repeat !important;
      background-position: top center !important;
      background-size: 100% auto !important;
    }

    .hero-soft-veil {
      background: radial-gradient(ellipse at center, rgba(255,255,255,0.92) 42%, rgba(255,255,255,0.62) 72%, rgba(255,255,255,0) 100%);
    }
    .reading-soft-veil {
      background: linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.88) 10%, rgba(255,255,255,0.88) 90%, rgba(255,255,255,0) 100%);
    }

    @media only screen and (max-width: 540px) {
      .page-pad { padding: 12px 32px 28px 32px !important; }
      .reading-soft-veil {
        background: linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.88) 12%, rgba(255,255,255,0.88) 88%, rgba(255,255,255,0) 100%) !important;
      }
      .hero-pad { padding: 40px 24px 26px 24px !important; }
      .hero-title { font-size: 30px !important; line-height: 1.13 !important; }
      .section-heading { font-size: 20px !important; }
      .chapter-num { font-size: 22px !important; }
      .btn-inline { display: block !important; width: 100% !important; box-sizing: border-box !important; text-align: center !important; }
    }

    @media (prefers-color-scheme: dark) {
      html, body, .email-page { background-color: #0D0D10 !important; color: #F4F4F5 !important; height: auto !important; }
      .hero-soft-veil {
        background: radial-gradient(ellipse at center, rgba(13,13,16,0.92) 42%, rgba(13,13,16,0.65) 72%, rgba(13,13,16,0) 100%) !important;
      }
      .reading-soft-veil {
        background: linear-gradient(90deg, rgba(13,13,16,0) 0%, rgba(13,13,16,0.88) 11%, rgba(13,13,16,0.88) 89%, rgba(13,13,16,0) 100%) !important;
      }
      .logo-aura {
        background: radial-gradient(circle, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.14) 52%, rgba(255,255,255,0) 74%) !important;
      }
      .text-title { color: #FAFAFA !important; }
      .text-body { color: #D4D4D8 !important; }
      .text-muted { color: #A1A1AA !important; }
      .eyebrow-accent { color: #4ADE80 !important; }
      .chapter-num { color: #4ADE80 !important; }
      .bullet-dot { color: #4ADE80 !important; }
      .callout-quote { border-left-color: #4ADE80 !important; color: #E4E4E7 !important; }
      .hairline { background-color: #24242A !important; }
      .btn-primary { background-color: #FFFFFF !important; color: #111111 !important; border-color: #FFFFFF !important; }
      .inline-link { color: #4ADE80 !important; }
      .footer-zone { border-top-color: #24242A !important; }
      .footer-lead { color: #D4D4D8 !important; }
      .footer-sub { color: #71717A !important; }
      .footer-link { color: #A1A1AA !important; }
    }

    [data-ogsc] .email-page { background-color: #0D0D10 !important; }
    [data-ogsc] .text-title { color: #FAFAFA !important; }
    [data-ogsc] .text-body { color: #D4D4D8 !important; }
    [data-ogsc] .text-muted { color: #A1A1AA !important; }
    [data-ogsc] .eyebrow-accent { color: #4ADE80 !important; }
    [data-ogsc] .chapter-num { color: #4ADE80 !important; }
    [data-ogsc] .bullet-dot { color: #4ADE80 !important; }
    [data-ogsc] .callout-quote { border-left-color: #4ADE80 !important; color: #E4E4E7 !important; }
    [data-ogsc] .hairline { background-color: #24242A !important; }
    [data-ogsc] .btn-primary { background-color: #FFFFFF !important; color: #111111 !important; border-color: #FFFFFF !important; }
    [data-ogsc] .footer-zone { border-top-color: #24242A !important; }
  </style>
</head>
<body class="email-page" style="margin: 0; padding: 0; background-color: #FFFFFF; font-family: -apple-system, BlinkMacSystemFont, 'Plus Jakarta Sans', 'SF Pro Text', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #121212;">

  <!-- Inbox Preheader -->
  <div style="display: none; font-size: 1px; color: #FFFFFF; line-height: 1px; max-height: 0px; max-width: 0px; opacity: 0; overflow: hidden;">
    It's time to celebrate! Mix Studio, synced Phone &amp; PC taste learning, For You playlists, friend music sharing &amp; profile photos are here.
  </div>

  <!-- Full-Width On-Page Surface with Gentle Animated Confetti Backdrop -->
  <table role="presentation" class="email-page" border="0" cellpadding="0" cellspacing="0" width="100%" background="${confettiSource}" style="background-color: #FFFFFF; background-image: url('${confettiSource}'); background-repeat: repeat; background-position: top center; background-size: 100% auto;">
    <tr>
      <td align="center" style="padding: 0;">

        <!-- Celebratory Full-Width Hero Lockup (Directly on Page, Zero Card Box) -->
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
          <tr>
            <td align="center" class="hero-pad hero-soft-veil" style="padding: 54px 24px 36px 24px;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="620" style="max-width: 620px; width: 100%;">
                <tr>
                  <td align="center">

                    <!-- Actual Hosted MUSE Logo (Prominent, Free-Floating, No Square Card) -->
                    <div class="logo-aura" style="display: inline-block; padding: 10px; border-radius: 9999px;">
                      <img src="${logoSource}" alt="MUSE" width="64" height="64" style="display: block; width: 64px; height: 64px; margin: 0 auto;" />
                    </div>

                    <!-- Bold Brand Mark -->
                    <div class="text-title" style="font-size: 32px; font-weight: 900; letter-spacing: -0.045em; line-height: 1.0; color: #111111; margin-top: 8px;">
                      muse<span style="color: #1E7227;">.</span>
                    </div>

                    <!-- Celebratory Kicker & Headline -->
                    <div class="eyebrow-accent" style="font-size: 11.5px; font-weight: 800; letter-spacing: 0.2em; text-transform: uppercase; color: #1E7227; margin-top: 24px; margin-bottom: 12px;">
                      It&rsquo;s Time to Celebrate
                    </div>
                    <h1 class="hero-title text-title" style="margin: 0 auto 16px auto; max-width: 560px; font-size: 38px; font-weight: 900; line-height: 1.1; letter-spacing: -0.035em; color: #111111;">
                      Your music world just leveled up.
                    </h1>
                    <p class="text-muted" style="margin: 0 auto 24px auto; max-width: 520px; font-size: 15.5px; line-height: 1.65; color: #52525B;">
                      A landmark update for <strong>Android (v${androidVersion})</strong> and <strong>PC (v${desktopVersion})</strong> is officially rolling out &mdash; bringing custom party mixes, shared Phone &amp; PC intelligence, and music sharing with friends.
                    </p>

                    <!-- Clean Celebratory Accent Rule -->
                    <div style="width: 56px; height: 3px; background-color: #1E7227; border-radius: 99px; margin: 0 auto;">&nbsp;</div>

                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>

        <!-- Centered Reading Column Directly on the Open Page (No Card Border / No Box) -->
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="660" style="max-width: 660px; width: 100%;">
          <tr>
            <td align="left" class="page-pad reading-soft-veil" style="padding: 12px 44px 44px 44px;">

              <!-- Personal Opening Note -->
              <p class="text-body" style="margin: 0 0 18px 0; font-size: 16px; line-height: 1.75; color: #27272A;">
                ${timeOfDayGreeting}, <strong>${safeName}</strong> &#9835;
              </p>
              <p class="text-body" style="margin: 0; font-size: 15.5px; line-height: 1.75; color: #3F3F46;">
                From late-night solo sessions to turning a room upside down with friends, we rebuilt the moments you care about most across <strong>both your phone and your computer</strong>. Take a look through everything waiting for you in this release &mdash; there is a lot to celebrate.
              </p>

              <!-- Hairline -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr><td style="padding: 34px 0;"><div class="hairline" style="height: 1px; background-color: #ECECE8; line-height: 1px;">&nbsp;</div></td></tr>
              </table>

              <!-- 01 · MIX STUDIO -->
              <div class="chapter-num" style="font-size: 26px; font-weight: 900; letter-spacing: -0.04em; color: #1E7227; line-height: 1; margin-bottom: 6px;">01</div>
              <div class="eyebrow-accent" style="font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #1E7227; margin-bottom: 8px;">
                Mix Studio &middot; Phone &amp; PC
              </div>
              <h2 class="section-heading text-title" style="margin: 0 0 14px 0; font-size: 23px; font-weight: 800; line-height: 1.24; letter-spacing: -0.025em; color: #111111;">
                Turn any night into a seamless live session
              </h2>
              <p class="text-body" style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.72; color: #3F3F46;">
                Ever wanted a custom playlist that actually feels curated by someone who knows the room &mdash; moving gracefully from one vibe to the next instead of jumping randomly from track to track? <strong>Mix Studio</strong> builds a tailored, flowing mix from scratch in seconds on both Phone and PC.
              </p>
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 16px;">
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>Pick Artists, Genres &amp; Discovery Balance:</strong> Choose the artists and vibes you want in the room, then decide whether to lean heavily into crowd favorites or bring in hidden gems and fresh tracks from artists with the same energy.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>Instant Quick Picks:</strong> In a hurry? Tap ready-made vibes like <strong>Bedroom</strong> or <strong>Dancehall &amp; Twerk</strong> to spin up the exact mood in one click.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B;">
                    <strong>DJ Mashups &amp; Smooth Flow:</strong> Includes mashups and flow-ordered sequencing so the momentum stays locked from the very first song through the late-night stretch.
                  </td>
                </tr>
              </table>
              <div class="callout-quote" style="border-left: 3px solid #1E7227; padding: 4px 0 4px 16px; font-size: 14px; font-style: italic; line-height: 1.65; color: #3F3F46;">
                Look for <strong>Mix</strong> right at the front of your Home screen on Phone or launch Mix Studio on PC anytime the moment calls for it.
              </div>

              <!-- Hairline -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr><td style="padding: 34px 0;"><div class="hairline" style="height: 1px; background-color: #ECECE8; line-height: 1px;">&nbsp;</div></td></tr>
              </table>

              <!-- 02 · SYNCED TASTE & PC BUTTON -->
              <div class="chapter-num" style="font-size: 26px; font-weight: 900; letter-spacing: -0.04em; color: #1E7227; line-height: 1; margin-bottom: 6px;">02</div>
              <div class="eyebrow-accent" style="font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #1E7227; margin-bottom: 8px;">
                Connected Intelligence
              </div>
              <h2 class="section-heading text-title" style="margin: 0 0 14px 0; font-size: 23px; font-weight: 800; line-height: 1.24; letter-spacing: -0.025em; color: #111111;">
                One music brain across your Phone &amp; PC
              </h2>
              <p class="text-body" style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.72; color: #3F3F46;">
                No more repeating the same recommendations every time you open the app. MUSE now learns from your listening habits &mdash; and shares that understanding live between Android and PC so every screen feels genuinely yours.
              </p>
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>Synced Taste Everywhere:</strong> Songs you finish, skip, or heart on your phone immediately guide your PC Quick Picks and Home feed (and vice versa), while keeping your Recently Played history clean and unified.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>Instant Adaptation When You Edit Artists:</strong> Change your Selected Artists anytime and your taste profile updates immediately alongside your daily Spotlight artist picks.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B;">
                    <strong>Purpose-Built Feed Loading:</strong> Your personalized Home loads cleanly with smooth placeholders instead of flashing unrelated fallback tracks, complete with a clean retry screen if your network drops.
                  </td>
                </tr>
              </table>

              <!-- PC CTA Arranged Smoothly Under Cross-Device Desktop Section -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 24px;">
                <tr>
                  <td align="left">
                    <!--[if mso]>
                    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${desktopDownloadUrl}" style="height:44px;v-text-anchor:middle;width:252px;" arcsize="50%" strokecolor="#111111" strokeweight="1px" fillcolor="#111111">
                    <w:anchorlock/>
                    <center style="color:#ffffff;font-family:sans-serif;font-size:13.5px;font-weight:bold;">Download MUSE for PC (v${desktopVersion})</center>
                    </v:roundrect>
                    <![endif]-->
                    <!--[if !mso]><!-->
                    <a href="${desktopDownloadUrl}" class="btn-primary btn-inline" target="_blank" rel="noopener noreferrer" style="display: inline-block; background-color: #111111; color: #FFFFFF; font-size: 13.5px; font-weight: 700; text-decoration: none; padding: 13px 24px; border-radius: 9999px; border: 1px solid #111111;">
                      Download MUSE for PC (v${desktopVersion}) &rarr;
                    </a>
                    <!--<![endif]-->
                    <div class="text-muted" style="font-size: 12px; color: #71717A; margin-top: 9px;">
                      Already on Windows? Open <strong>Profile &rarr; Check for Updates</strong> in MUSE to pull <strong>v${desktopVersion}</strong> automatically, or view <a href="${desktopReleaseUrl}" class="inline-link" target="_blank" rel="noopener noreferrer" style="color: #1E7227; text-decoration: underline;">PC release notes</a>.
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Hairline -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr><td style="padding: 34px 0;"><div class="hairline" style="height: 1px; background-color: #ECECE8; line-height: 1px;">&nbsp;</div></td></tr>
              </table>

              <!-- 03 · FOR YOU AUTO-MIX -->
              <div class="chapter-num" style="font-size: 26px; font-weight: 900; letter-spacing: -0.04em; color: #1E7227; line-height: 1; margin-bottom: 6px;">03</div>
              <div class="eyebrow-accent" style="font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #1E7227; margin-bottom: 8px;">
                Smart Library
              </div>
              <h2 class="section-heading text-title" style="margin: 0 0 14px 0; font-size: 23px; font-weight: 800; line-height: 1.24; letter-spacing: -0.025em; color: #111111;">
                Your personal &ldquo;For You&rdquo; playlist, earned by listening
              </h2>
              <p class="text-body" style="margin: 0; font-size: 15px; line-height: 1.72; color: #3F3F46;">
                Every time you play a track all the way through &mdash; filtering out quick skips &mdash; MUSE notes what you truly come back to. Once over 20 songs reach genuine repeat rotation, a personalized <strong>For You</strong> playlist unlocks automatically right inside your <strong>Library</strong> and stays synced across both devices. New listeners won&rsquo;t see a rushed empty mix on day one, and longtime listeners watch their soundtrack evolve naturally over time.
              </p>

              <!-- Hairline -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr><td style="padding: 34px 0;"><div class="hairline" style="height: 1px; background-color: #ECECE8; line-height: 1px;">&nbsp;</div></td></tr>
              </table>

              <!-- 04 · SMARTER SEARCH -->
              <div class="chapter-num" style="font-size: 26px; font-weight: 900; letter-spacing: -0.04em; color: #1E7227; line-height: 1; margin-bottom: 6px;">04</div>
              <div class="eyebrow-accent" style="font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #1E7227; margin-bottom: 8px;">
                Smarter Search
              </div>
              <h2 class="section-heading text-title" style="margin: 0 0 14px 0; font-size: 23px; font-weight: 800; line-height: 1.24; letter-spacing: -0.025em; color: #111111;">
                The exact track you wanted &mdash; right at the top
              </h2>
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>Official &amp; Most-Played Ranking:</strong> Search now prioritizes official audio, popular versions, and tracks you&rsquo;ve already liked right at #1 instead of burying them under covers or hour-long multi-song compilations.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B;">
                    <strong>Full Playlists Inside Search:</strong> Playlists appear cleanly inline alongside tracks with accurate durations on both Phone and PC &mdash; tap any playlist to explore its tracklist or add it straight to your Library.
                  </td>
                </tr>
              </table>

              <!-- Hairline -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr><td style="padding: 34px 0;"><div class="hairline" style="height: 1px; background-color: #ECECE8; line-height: 1px;">&nbsp;</div></td></tr>
              </table>

              <!-- 05 · SOCIAL SHARING & NOTIFICATIONS -->
              <div class="chapter-num" style="font-size: 26px; font-weight: 900; letter-spacing: -0.04em; color: #1E7227; line-height: 1; margin-bottom: 6px;">05</div>
              <div class="eyebrow-accent" style="font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #1E7227; margin-bottom: 8px;">
                Social &amp; Notifications
              </div>
              <h2 class="section-heading text-title" style="margin: 0 0 14px 0; font-size: 23px; font-weight: 800; line-height: 1.24; letter-spacing: -0.025em; color: #111111;">
                Send songs &amp; full playlists directly inside MUSE
              </h2>
              <p class="text-body" style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.72; color: #3F3F46;">
                Sharing music shouldn&rsquo;t mean leaving the app to paste links. Now you can send any song or playlist straight to another MUSE listener with zero friction.
              </p>
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>Find Friends by Name or Email:</strong> Search friends right inside the share sheet and attach a personal note (up to 500 characters) telling them why you sent it.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>Rich Notifications Bell:</strong> Open the bell next to your profile anytime to see shared songs, 4-cover playlist previews with track counts, and your friend&rsquo;s note &mdash; then hit Play, Import to Library in one tap, or Dismiss cleanly.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B;">
                    <strong>Android Push Alerts:</strong> When someone sends you music while MUSE is closed on Android, a branded push notification drops right onto your phone and takes you straight there when tapped.
                  </td>
                </tr>
              </table>

              <!-- Hairline -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr><td style="padding: 34px 0;"><div class="hairline" style="height: 1px; background-color: #ECECE8; line-height: 1px;">&nbsp;</div></td></tr>
              </table>

              <!-- 06 · PROFILE PICTURES & FEEDBACK -->
              <div class="chapter-num" style="font-size: 26px; font-weight: 900; letter-spacing: -0.04em; color: #1E7227; line-height: 1; margin-bottom: 6px;">06</div>
              <div class="eyebrow-accent" style="font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #1E7227; margin-bottom: 8px;">
                Profile &amp; Voice
              </div>
              <h2 class="section-heading text-title" style="margin: 0 0 14px 0; font-size: 23px; font-weight: 800; line-height: 1.24; letter-spacing: -0.025em; color: #111111;">
                Your photo, your identity, and direct feedback
              </h2>
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>Custom Cropped Profile Pictures:</strong> Pick a photo in Profile, zoom and drag to frame it just how you like, and save &mdash; your portrait syncs automatically across your Home header, friend search, and shared notifications.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B;">
                    <strong>In-App Feedback &amp; Reports:</strong> Have an idea or spotted an issue? Send feedback directly from inside Profile without leaving the app.
                  </td>
                </tr>
              </table>

              <!-- Hairline -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr><td style="padding: 34px 0;"><div class="hairline" style="height: 1px; background-color: #ECECE8; line-height: 1px;">&nbsp;</div></td></tr>
              </table>

              <!-- 07 · PLAYER, CALL HANDLING & REFINEMENTS + ANDROID BUTTON -->
              <div class="chapter-num" style="font-size: 26px; font-weight: 900; letter-spacing: -0.04em; color: #1E7227; line-height: 1; margin-bottom: 6px;">07</div>
              <div class="eyebrow-accent" style="font-size: 11px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #1E7227; margin-bottom: 8px;">
                Player &amp; Everyday Craft
              </div>
              <h2 class="section-heading text-title" style="margin: 0 0 14px 0; font-size: 23px; font-weight: 800; line-height: 1.24; letter-spacing: -0.025em; color: #111111;">
                Full-bleed artwork, call handling &amp; UI refinements
              </h2>
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>One-Tap Full-Bleed Artwork:</strong> Tap the cover on Android Now Playing once to expand into a rich full-bleed cover view with cover-matched waves, or tap again anytime to return.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B; padding-bottom: 8px;">
                    <strong>Automatic Phone Call Pause &amp; Resume:</strong> Incoming phone calls automatically pause your music cleanly on Android and resume right where you left off once you hang up.
                  </td>
                </tr>
                <tr>
                  <td valign="top" width="20" class="bullet-dot" style="font-size: 16px; line-height: 1.65; color: #1E7227; font-weight: 800;">&bull;</td>
                  <td class="text-body" style="font-size: 14.5px; line-height: 1.7; color: #52525B;">
                    <strong>UI Refinements Throughout:</strong> Cleaner typography, tighter spacing, smoother loading states, and thoughtful UI refinements across both Phone and PC.
                  </td>
                </tr>
              </table>

              <!-- Android CTA Arranged Smoothly Under Mobile / Player Section -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 24px;">
                <tr>
                  <td align="left">
                    <!--[if mso]>
                    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${androidDownloadUrl}" style="height:44px;v-text-anchor:middle;width:268px;" arcsize="50%" strokecolor="#111111" strokeweight="1px" fillcolor="#111111">
                    <w:anchorlock/>
                    <center style="color:#ffffff;font-family:sans-serif;font-size:13.5px;font-weight:bold;">Download MUSE for Android (v${androidVersion})</center>
                    </v:roundrect>
                    <![endif]-->
                    <!--[if !mso]><!-->
                    <a href="${androidDownloadUrl}" class="btn-primary btn-inline" target="_blank" rel="noopener noreferrer" style="display: inline-block; background-color: #111111; color: #FFFFFF; font-size: 13.5px; font-weight: 700; text-decoration: none; padding: 13px 24px; border-radius: 9999px; border: 1px solid #111111;">
                      Download MUSE for Android (v${androidVersion}) &rarr;
                    </a>
                    <!--<![endif]-->
                    <div class="text-muted" style="font-size: 12px; color: #71717A; margin-top: 9px;">
                      Already installed on Android? Open <strong>Profile &rarr; Check for Updates</strong> inside MUSE to update to <strong>v${androidVersion}</strong>, or view <a href="${androidReleaseUrl}" class="inline-link" target="_blank" rel="noopener noreferrer" style="color: #1E7227; text-decoration: underline;">Android release notes</a>.
                    </div>
                  </td>
                </tr>
              </table>

            </td>
          </tr>
        </table>

        <!-- Footer (Directly on Page, Preserved Design) -->
        <table role="presentation" class="footer-zone" border="0" cellpadding="0" cellspacing="0" width="100%" style="border-top: 1px solid #ECECE8;">
          <tr>
            <td align="center" style="padding: 26px 18px 28px 18px; text-align: center;">
              <div class="footer-lead" style="font-size: 12.5px; font-weight: 700; color: #52525B; margin-bottom: 6px;">
                &#9825; Made for music lovers. By Muse.
              </div>
              <div class="footer-sub" style="font-size: 11.5px; color: #71717A; line-height: 1.6; margin-bottom: 8px;">
                You received this update email because you have a registered MUSE account.
              </div>
              <div style="font-size: 11.5px; line-height: 1.6;">
                <a href="${androidReleaseUrl}" class="footer-link" target="_blank" rel="noopener noreferrer" style="color: #52525B; text-decoration: underline;">Android Release</a>
                <span class="footer-sub" style="color: #A1A1AA; padding: 0 6px;">&bull;</span>
                <a href="${desktopReleaseUrl}" class="footer-link" target="_blank" rel="noopener noreferrer" style="color: #52525B; text-decoration: underline;">PC Release</a>
                <span class="footer-sub" style="color: #A1A1AA; padding: 0 6px;">&bull;</span>
                <a href="${allReleasesUrl}" class="footer-link" target="_blank" rel="noopener noreferrer" style="color: #52525B; text-decoration: underline;">All Releases</a>
                <span class="footer-sub" style="color: #A1A1AA; padding: 0 6px;">&bull;</span>
                <a href="${issuesUrl}" class="footer-link" target="_blank" rel="noopener noreferrer" style="color: #52525B; text-decoration: underline;">Feedback</a>
              </div>
            </td>
          </tr>
        </table>

      </td>
    </tr>
  </table>

</body>
</html>`;

  const text = `IT'S TIME TO CELEBRATE — MUSE UPDATE (ANDROID v${androidVersion} & PC v${desktopVersion})
============================================================================

${timeOfDayGreeting}, ${cleanName} ♫

Your music world just leveled up. A landmark update for both Android (v${androidVersion}) and PC (v${desktopVersion}) is rolling out now.

01. Mix Studio — Turn Any Room Into a Live Session
Pick favorite artists, blend vibes, or jump straight into Quick Picks like Bedroom and Dancehall & Twerk. Tune discovery balance and let flow-ordered sequencing and DJ mashups carry the night.

02. Connected Intelligence — One Music Brain Across Phone & PC
MUSE now learns from your listening and artist picks across both Phone and PC seamlessly, keeping your Home feed personalized with clean loading and an offline retry view.
-> Download MUSE for PC (v${desktopVersion}): ${desktopDownloadUrl}

03. Your Personal "For You" Playlist
Genuine full-listen repeats (ignoring quick skips) unlock a living For You mix in Library once over 20 favorites reach steady rotation, synced across Phone and PC.

04. Smarter Search Results & Full Playlists
Official tracks, popular releases, and liked favorites rank first without multi-song compilation clutter, while full playlists appear cleanly inside search with accurate durations.

05. Send Songs & Playlists Directly Inside MUSE
Search friends by name or email, send any song or playlist with a short note up to 500 characters, inspect 4-cover playlist previews and 1-tap imports in Notifications, and get Android push alerts.

06. Custom Profile Pictures & In-App Feedback
Upload and crop your profile photo so it travels with you across Home, friend search, and shares — and send feedback straight from Profile.

07. Full-Bleed Player, Call Handling & UI Refinements
Tap Now Playing artwork on Android to toggle full-bleed cover view with adaptive waves, rely on automatic call pause/resume, and enjoy UI refinements across both apps.
-> Download MUSE for Android (v${androidVersion}): ${androidDownloadUrl}

All Releases: ${allReleasesUrl}
♡ Made for music lovers. By Muse.
`;

  return {
    html,
    text,
    subject: `Time to Celebrate: Your Biggest MUSE Update Yet ♫`
  };
}
