import fs from 'fs';
import nodemailer from 'nodemailer';
import path from 'path';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST', 'OPTIONS']);
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const parsedBody = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const { email, name, artists } = parsedBody;

    if (!email) {
      return res.status(400).json({ error: 'Missing email' });
    }

    const emailUser = process.env.EMAIL_USER;
    const emailPass = process.env.EMAIL_PASS;

    if (!emailUser || !emailPass) {
      return res.status(500).json({ error: 'Server email credentials not configured in environment' });
    }

    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: emailUser,
        pass: emailPass
      }
    });

    const safeName = escapeHtml(name || 'Music Lover');
    const artistNames = Array.isArray(artists)
      ? artists.map(a => (typeof a === 'string' ? a : (a?.name || 'Artist'))).filter(Boolean)
      : [];

    const artistListHtml = artistNames.length > 0
      ? artistNames.map(rawArtist => {
          const aName = escapeHtml(rawArtist);
          return `
            <tr style="border-bottom: 1px solid rgba(0, 0, 0, 0.05);">
              <td style="padding: 11px 12px; width: 30px; vertical-align: middle;">
                <div style="width: 24px; height: 24px; border-radius: 50%; background: #E8F5E9; color: #1E7227; font-size: 13px; font-weight: 800; line-height: 24px; text-align: center;">✓</div>
              </td>
              <td style="padding: 11px 0; vertical-align: middle;">
                <div style="font-size: 14px; font-weight: 700; color: #111111; letter-spacing: 0.2px;">${aName}</div>
                <div style="font-size: 11.5px; color: #74747A; margin-top: 2px;">Selected Artist • Personalized Sound Calibration</div>
              </td>
              <td style="padding: 11px 12px; text-align: right; vertical-align: middle;">
                <span style="display: inline-block; background: #E8F5E9; color: #1E7227; font-size: 10.5px; font-weight: 700; padding: 3px 9px; border-radius: 12px; text-transform: uppercase; letter-spacing: 0.5px;">✓ Synced</span>
              </td>
            </tr>
          `;
        }).join('')
      : `
        <tr>
          <td style="padding: 11px 12px; width: 30px; vertical-align: middle;">
            <div style="width: 24px; height: 24px; border-radius: 50%; background: #E8F5E9; color: #1E7227; font-size: 13px; font-weight: 800; line-height: 24px; text-align: center;">✓</div>
          </td>
          <td style="padding: 11px 0; vertical-align: middle;">
            <div style="font-size: 14px; font-weight: 700; color: #111111;">Global Master Audio Catalog</div>
            <div style="font-size: 11.5px; color: #74747A;">Full high-definition streaming access</div>
          </td>
          <td style="padding: 11px 12px; text-align: right; vertical-align: middle;">
            <span style="display: inline-block; background: #E8F5E9; color: #1E7227; font-size: 10.5px; font-weight: 700; padding: 3px 9px; border-radius: 12px;">✓ Active</span>
          </td>
        </tr>
      `;

    const logoPath = path.resolve(process.cwd(), 'public/icons/logo.png');
    const hasLogo = fs.existsSync(logoPath);
    const logoImgHtml = hasLogo
      ? `<img src="cid:melologo" width="82" height="82" alt="MUSE Logo" style="display: block; margin: 0 auto; border-radius: 24px; box-shadow: 0 10px 28px rgba(0,0,0,0.14);" />`
      : '';

    const mailOptions = {
      from: `"MUSE Music" <${emailUser}>`,
      to: email,
      subject: `Welcome to MUSE, ${name || 'Music Lover'} — Your High-Fidelity Sound Sanctuary Is Ready`,
      text: `Welcome to MUSE, ${name || 'Music Lover'}!\n\nYour personalized sound sanctuary is ready.${artistNames.length ? `\n\nSelected Artists: ${artistNames.join(', ')}` : ''}\n\nOpen MUSE: https://melo-music-azure.vercel.app\n\n— MUSE Music`,
      ...(hasLogo ? {
        attachments: [
          {
            filename: 'muse-logo.png',
            path: logoPath,
            cid: 'melologo'
          }
        ]
      } : {}),
      html: `
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Welcome to MUSE</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #EBEBE9; margin: 0; padding: 32px 12px; color: #121212; -webkit-font-smoothing: antialiased; }
            .wrapper { max-width: 620px; margin: 0 auto; background: #FFFFFF; border-radius: 32px; padding: 44px 36px; box-shadow: 0 16px 40px rgba(0,0,0,0.06); border: 1px solid rgba(0,0,0,0.06); }
            .logo-wrap { text-align: center; margin-bottom: 24px; }
            .badge-tag { display: inline-block; background: rgba(0,0,0,0.05); color: #55555B; padding: 5px 14px; border-radius: 20px; font-size: 11px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; margin-bottom: 12px; }
            h1 { font-size: 27px; font-weight: 800; margin: 0 0 10px; color: #111111; letter-spacing: -0.6px; line-height: 1.25; }
            .lead { font-size: 15px; line-height: 1.6; color: #55555B; margin: 0 0 28px; }
            .section-card { background: #F8F8F7; border: 1px solid rgba(0,0,0,0.06); border-radius: 22px; padding: 22px 20px; margin: 26px 0; }
            .section-header { font-size: 11.5px; text-transform: uppercase; letter-spacing: 1px; font-weight: 800; color: #74747A; margin-bottom: 14px; display: flex; align-items: center; gap: 6px; }
            .features-table { width: 100%; border-collapse: separate; border-spacing: 0 10px; margin: 10px 0; }
            .feature-cell { background: #FFFFFF; border: 1px solid rgba(0,0,0,0.06); border-radius: 18px; padding: 18px; vertical-align: top; }
            .feature-icon-title { font-size: 14.5px; font-weight: 800; color: #111111; margin-bottom: 5px; }
            .feature-desc { font-size: 12.5px; line-height: 1.5; color: #66666E; margin: 0; }
            .tips-box { background: #F2F4F2; border-left: 4px solid #1E7227; border-radius: 14px; padding: 16px 18px; margin: 24px 0; text-align: left; }
            .tips-title { font-size: 13px; font-weight: 800; color: #1E7227; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.5px; }
            .tips-desc { font-size: 12.5px; line-height: 1.55; color: #333333; margin: 0; }
            .cta-box { text-align: center; margin: 32px 0 24px; }
            .btn-cta { display: inline-block; background: #111111; color: #FFFFFF !important; font-size: 14px; font-weight: 700; text-decoration: none; padding: 14px 34px; border-radius: 30px; letter-spacing: 0.2px; box-shadow: 0 6px 18px rgba(0,0,0,0.18); }
            .signoff { font-size: 13.5px; line-height: 1.6; color: #55555B; margin-top: 32px; border-top: 1px solid rgba(0,0,0,0.06); padding-top: 24px; }
            .footer { font-size: 11px; line-height: 1.6; color: #9E9EA4; margin-top: 24px; text-align: center; border-top: 1px solid rgba(0,0,0,0.06); padding-top: 18px; }
          </style>
        </head>
        <body>
          <div class="wrapper">
            <!-- Brand Logo Header -->
            <div class="logo-wrap">
              ${logoImgHtml}
              <div style="margin-top: 14px;">
                <span class="badge-tag">Official Member Onboarding</span>
              </div>
            </div>

            <!-- Executive Welcome Headline -->
            <h1 style="text-align: center;">Welcome to MUSE, ${safeName}</h1>
            <p class="lead" style="text-align: center;">
              Your personalized sound sanctuary has been crafted and tuned to perfection. We are thrilled to welcome you to a distraction-free, studio-grade listening experience designed around what matters most: the music.
            </p>

            <!-- Section 1: Selected Artists Checklist with Ticks -->
            <div class="section-card">
              <div class="section-header">
                <span style="display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #1E7227;"></span>
                Your Selected Artist Foundation
              </div>
              <p style="font-size: 12.5px; color: #66666E; margin: 0 0 14px; line-height: 1.45;">
                Your sound universe is algorithmically centered around your personally chosen artists. Your Daily Mixes, Heavy Rotation stream, and Discovery Radios are now synchronized:
              </p>
              <table style="width: 100%; border-collapse: collapse; background: #FFFFFF; border-radius: 16px; overflow: hidden; border: 1px solid rgba(0,0,0,0.06);">
                ${artistListHtml}
              </table>
            </div>

            <!-- Section 2: Comprehensive Guide to What You Now Have -->
            <div style="margin: 32px 0 20px;">
              <div style="font-size: 11.5px; text-transform: uppercase; letter-spacing: 1px; font-weight: 800; color: #74747A; margin-bottom: 8px;">
                Your Complete Suite of Privileges
              </div>
              <h2 style="font-size: 20px; font-weight: 800; color: #111111; margin: 0 0 18px;">Everything Included With Your Account</h2>

              <table class="features-table">
                <tr>
                  <td class="feature-cell" style="width: 50%; padding-right: 14px;">
                    <div class="feature-icon-title">✨ 100% Ad-Free Audio</div>
                    <p class="feature-desc">Stream millions of master tracks without a single advertisement, commercial break, or sponsored popup. Pure, uninterrupted listening from start to finish.</p>
                  </td>
                  <td class="feature-cell" style="width: 50%;">
                    <div class="feature-icon-title">📦 Automated Offline Vault</div>
                    <p class="feature-desc">Every track you tap the heart on automatically downloads to your device in high-speed local storage. Listen on flights or off-grid with zero data usage.</p>
                  </td>
                </tr>
                <tr>
                  <td class="feature-cell" style="width: 50%; padding-right: 14px;">
                    <div class="feature-icon-title">🎛️ 5-Band Studio Equalizer</div>
                    <p class="feature-desc">Engineered Web Audio acoustic frequency shaping. Choose from Bass Boost, Vocal Clarity, Acoustic, Electronic, Rock, or sculpt your own custom curve.</p>
                  </td>
                  <td class="feature-cell" style="width: 50%;">
                    <div class="feature-icon-title">🎤 Live Scrolling Lyrics</div>
                    <p class="feature-desc">Real-time syllable-synchronized lyrics tracking line-by-line as the artist sings, with auto-scroll and manual timing calibration for full sing-along immersion.</p>
                  </td>
                </tr>
                <tr>
                  <td class="feature-cell" style="width: 50%; padding-right: 14px;">
                    <div class="feature-icon-title">💫 Fluid Circular Playhead</div>
                    <p class="feature-desc">Interactive circular orbit scrubber with pause-on-drag precision seeking, loop modes, repeat-one, and smart anti-repetition shuffle algorithms.</p>
                  </td>
                  <td class="feature-cell" style="width: 50%;">
                    <div class="feature-icon-title">📁 Local Device Music & Playlists</div>
                    <p class="feature-desc">Seamlessly import local audio files from your phone or laptop alongside global streaming, and assemble custom playlists with quick search-and-add drawers.</p>
                  </td>
                </tr>
              </table>
            </div>

            <!-- Section 3: Essential Pro Tips -->
            <div class="tips-box">
              <div class="tips-title">💡 3 Quick Tips to Get Started</div>
              <ul style="margin: 6px 0 0; padding-left: 18px; font-size: 12.5px; line-height: 1.55; color: #2E332E;">
                <li style="margin-bottom: 4px;"><strong>Instant Offline Save:</strong> Tap the heart icon on any playing song — it will immediately start caching with live spinner feedback.</li>
                <li style="margin-bottom: 4px;"><strong>Sound Sculpting:</strong> Tap the equalizer sliders icon on the top right of the player to enhance the bass or vocal clarity.</li>
                <li><strong>Native APK App:</strong> Install MUSE directly as a native Android app on your mobile device for uninterrupted background audio.</li>
              </ul>
            </div>

            <!-- CTA Button -->
            <div class="cta-box">
              <a href="https://melo-music-azure.vercel.app" class="btn-cta">Open MUSE & Start Listening</a>
            </div>

            <!-- Executive Signoff -->
            <div class="signoff">
              We built MUSE with the belief that music is not just background noise — it is an emotional sanctuary. Thank you for making MUSE your sound home.<br><br>
              <strong>Warm regards,</strong><br>
              The MUSE Sound Engineering & Acoustic Architecture Team
            </div>

            <!-- Footer -->
            <div class="footer">
              © 2026 MUSE Music Inc. All rights reserved. • High-Fidelity Audio Architecture<br>
              This confirmation was dispatched because your account completed the MUSE universe onboarding.<br>
              MUSE Music • Designed with luxury minimalism & zero compromises.
            </div>
          </div>
        </body>
        </html>
      `
    };

    await transporter.sendMail(mailOptions);
    return res.status(200).json({ success: true, message: 'Welcome email sent' });
  } catch (err) {
    console.error('Serverless send-welcome error:', err);
    return res.status(500).json({ error: 'Failed to send welcome email', details: err.message });
  }
}
