import nodemailer from 'nodemailer';

const FEEDBACK_DAILY_LIMIT = 3;
const IP_GLOBAL_DAILY_LIMIT = 12;
const WINDOW_MS = 24 * 60 * 60 * 1000;
const COOLDOWN_MS = 25 * 1000;
const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;
const MAX_BUCKETS = 2000;

// Persist warm-instance buckets across invocations in the same serverless container
const rateStore = globalThis.__museFeedbackRateStore || (globalThis.__museFeedbackRateStore = {
  buckets: new Map(), // key -> number[] (timestamps)
  recentHashes: new Map() // key -> timestamp
});

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'] || req.headers?.['x-real-ip'] || '';
  const first = Array.isArray(fwd) ? fwd[0] : String(fwd).split(',')[0];
  return (first || req.socket?.remoteAddress || 'unknown').trim().slice(0, 64);
}

function pruneBuckets(now) {
  const cutoff = now - WINDOW_MS;
  for (const [key, list] of rateStore.buckets.entries()) {
    const valid = list.filter((ts) => ts > cutoff);
    if (valid.length === 0) {
      rateStore.buckets.delete(key);
    } else if (valid.length !== list.length) {
      rateStore.buckets.set(key, valid);
    }
  }
  const dupCutoff = now - DUPLICATE_WINDOW_MS;
  for (const [k, ts] of rateStore.recentHashes.entries()) {
    if (ts <= dupCutoff) rateStore.recentHashes.delete(k);
  }
  while (rateStore.buckets.size > MAX_BUCKETS) {
    const oldestKey = rateStore.buckets.keys().next().value;
    rateStore.buckets.delete(oldestKey);
  }
}

export function checkAndConsumeFeedbackRateLimit({ uid, ip, category, message, now = Date.now() }) {
  pruneBuckets(now);

  const isRealUid = Boolean(uid) && uid !== 'anonymous' && !String(uid).startsWith('guest_');
  const actorKey = isRealUid ? `uid:${uid}` : `anon:${ip}`;
  const ipKey = `ip:${ip}`;

  const dupSignature = `${actorKey}|${category}|${String(message).trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 240)}`;
  const lastDupTs = rateStore.recentHashes.get(dupSignature);
  if (lastDupTs && (now - lastDupTs) < DUPLICATE_WINDOW_MS) {
    return {
      allowed: false,
      retryAfterSec: Math.ceil((DUPLICATE_WINDOW_MS - (now - lastDupTs)) / 1000),
      remaining: Math.max(0, FEEDBACK_DAILY_LIMIT - (rateStore.buckets.get(actorKey)?.length || 0)),
      reason: 'You already sent this exact feedback a moment ago.'
    };
  }

  const actorHits = (rateStore.buckets.get(actorKey) || []).filter((ts) => ts > now - WINDOW_MS);
  const lastHit = actorHits[actorHits.length - 1] || 0;
  if (lastHit && (now - lastHit) < COOLDOWN_MS) {
    const waitSec = Math.max(1, Math.ceil((COOLDOWN_MS - (now - lastHit)) / 1000));
    return {
      allowed: false,
      retryAfterSec: waitSec,
      remaining: Math.max(0, FEEDBACK_DAILY_LIMIT - actorHits.length),
      reason: `Please wait ${waitSec}s before sending another message.`
    };
  }

  if (actorHits.length >= FEEDBACK_DAILY_LIMIT) {
    const resetMs = Math.max(60000, (actorHits[0] + WINDOW_MS) - now);
    const hrs = Math.floor(resetMs / 3600000);
    const mins = Math.ceil((resetMs % 3600000) / 60000);
    const waitLabel = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
    return {
      allowed: false,
      retryAfterSec: Math.ceil(resetMs / 1000),
      remaining: 0,
      reason: `Daily limit reached (3/day). You can submit again in ${waitLabel}.`
    };
  }

  const ipHits = (rateStore.buckets.get(ipKey) || []).filter((ts) => ts > now - WINDOW_MS);
  if (ipHits.length >= IP_GLOBAL_DAILY_LIMIT) {
    const resetMs = Math.max(60000, (ipHits[0] + WINDOW_MS) - now);
    return {
      allowed: false,
      retryAfterSec: Math.ceil(resetMs / 1000),
      remaining: 0,
      reason: 'Too many submissions from this network today. Please try again later.'
    };
  }

  actorHits.push(now);
  ipHits.push(now);
  rateStore.buckets.set(actorKey, actorHits);
  rateStore.buckets.set(ipKey, ipHits);
  rateStore.recentHashes.set(dupSignature, now);

  return {
    allowed: true,
    remaining: Math.max(0, FEEDBACK_DAILY_LIMIT - actorHits.length)
  };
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
    const rawType = String(parsedBody.type || 'issue').toLowerCase().trim();
    const category = rawType === 'idea' ? 'idea' : 'issue';
    const subject = String(parsedBody.subject || '').trim().slice(0, 120);
    const message = String(parsedBody.message || '').trim().slice(0, 4000);
    const userName = String(parsedBody.userName || 'MUSE Listener').trim().slice(0, 80);
    const userEmail = String(parsedBody.userEmail || '').trim().slice(0, 160);
    const uid = String(parsedBody.uid || 'anonymous').trim().slice(0, 80);
    const appVersion = String(parsedBody.appVersion || 'unknown').trim().slice(0, 32);
    const platform = String(parsedBody.platform || 'Mobile').trim().slice(0, 80);

    if (!message || message.length < 5) {
      return res.status(400).json({ error: 'Please share a few more details (at least 5 characters).' });
    }

    const emailUser = process.env.EMAIL_USER;
    const emailPass = process.env.EMAIL_PASS;

    if (!emailUser || !emailPass) {
      return res.status(500).json({ error: 'Server email credentials not configured in environment' });
    }

    const ip = getClientIp(req);
    const limitResult = checkAndConsumeFeedbackRateLimit({ uid, ip, category, message });
    if (!limitResult.allowed) {
      res.setHeader('Retry-After', String(limitResult.retryAfterSec || 60));
      return res.status(429).json({
        error: limitResult.reason,
        retryAfterSec: limitResult.retryAfterSec,
        remaining: limitResult.remaining,
        limit: FEEDBACK_DAILY_LIMIT
      });
    }

    const targetEmail = (process.env.FEEDBACK_TO_EMAIL || 'dylengitaka@gmail.com').trim();
    const isValidReplyEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(userEmail) && !userEmail.endsWith('@muse.local');

    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: emailUser,
        pass: emailPass
      }
    });

    const isIdea = category === 'idea';
    const badgeLabel = isIdea ? 'FEATURE IDEA' : 'ISSUE REPORT';
    const badgeBg = isIdea ? '#E9F5EB' : '#FEE2E2';
    const badgeBorder = isIdea ? '#BCE0C2' : '#FECACA';
    const badgeColor = isIdea ? '#1E7227' : '#B91C1C';
    const eyebrowText = isIdea ? 'COMMUNITY SUGGESTION' : 'BUG & DIAGNOSTIC REPORT';
    const effectiveSubject = subject || (isIdea ? 'New Feature Idea' : 'App Issue Report');
    const submittedAt = new Date().toISOString();
    const submittedReadable = new Date().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short'
    });

    const logoUrl = 'https://raw.githubusercontent.com/purimsq/MeloMusic/main/public/icons/logo-badge-splash.png';
    const safeMessageHtml = escapeHtml(message).replace(/\r?\n/g, '<br />');
    const safeName = escapeHtml(userName);
    const safeInitial = escapeHtml((userName || 'M')[0].toUpperCase());
    const safeEmailLabel = isValidReplyEmail ? escapeHtml(userEmail) : 'Guest / No email on file';
    const replyHref = isValidReplyEmail
      ? `mailto:${encodeURIComponent(userEmail)}?subject=${encodeURIComponent(`Re: ${effectiveSubject} — MUSE`)}`
      : '';

    const html = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="format-detection" content="telephone=no, date=no, address=no, email=no" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>MUSE ${badgeLabel} — ${escapeHtml(effectiveSubject)}</title>
  <style type="text/css">
    :root {
      color-scheme: light dark;
      supported-color-schemes: light dark;
    }
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; outline: none; text-decoration: none; }
    body { height: 100% !important; margin: 0 !important; padding: 0 !important; width: 100% !important; }

    @media only screen and (max-width: 540px) {
      .email-wrapper { padding: 12px 6px !important; }
      .email-card { padding: 24px 18px !important; border-radius: 20px !important; }
      .headline { font-size: 21px !important; line-height: 1.24 !important; }
      .reply-cell { display: block !important; width: 100% !important; padding-top: 12px !important; text-align: left !important; }
    }

    @media (prefers-color-scheme: dark) {
      html, body, .email-body { background-color: #0B0B0D !important; color: #F4F4F5 !important; }
      .email-card { background-color: #151518 !important; border-color: #26262B !important; }
      .brand-logo-tile { background-color: #EFECE6 !important; border-color: rgba(255,255,255,0.18) !important; }
      .text-title { color: #FAFAFA !important; }
      .text-body { color: #E4E4E7 !important; }
      .text-muted { color: #A1A1AA !important; }
      .header-divider { background-color: #26262B !important; }
      .surface-box { background-color: #1C1C21 !important; border-color: #2A2A32 !important; }
      .avatar-circle { background-color: #FAFAFA !important; color: #111111 !important; }
      .reply-btn { background-color: #FFFFFF !important; color: #111111 !important; border-color: #FFFFFF !important; }
      .badge-idea { background-color: #16261B !important; border-color: #23422C !important; color: #4ADE80 !important; }
      .badge-issue { background-color: #2B1517 !important; border-color: #542327 !important; color: #F87171 !important; }
      .eyebrow-idea { color: #4ADE80 !important; }
      .eyebrow-issue { color: #F87171 !important; }
    }

    [data-ogsc] .email-body { background-color: #0B0B0D !important; }
    [data-ogsc] .email-card { background-color: #151518 !important; border-color: #26262B !important; }
    [data-ogsc] .brand-logo-tile { background-color: #EFECE6 !important; }
    [data-ogsc] .surface-box { background-color: #1C1C21 !important; border-color: #2A2A32 !important; }
    [data-ogsc] .text-title { color: #FAFAFA !important; }
    [data-ogsc] .text-body { color: #E4E4E7 !important; }
    [data-ogsc] .text-muted { color: #A1A1AA !important; }
    [data-ogsc] .reply-btn { background-color: #FFFFFF !important; color: #111111 !important; }
  </style>
</head>
<body class="email-body" style="margin: 0; padding: 24px 10px; background-color: #EBEBE9; font-family: -apple-system, BlinkMacSystemFont, 'Plus Jakarta Sans', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #121212;">

  <!-- Preheader -->
  <div style="display: none; font-size: 1px; color: #EBEBE9; line-height: 1px; max-height: 0; max-width: 0; opacity: 0; overflow: hidden;">
    ${badgeLabel} from ${safeName}: ${escapeHtml(effectiveSubject)}
  </div>

  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
    <tr>
      <td align="center" class="email-wrapper" style="padding: 12px 8px;">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="580" style="max-width: 580px; width: 100%;">

          <tr>
            <td class="email-card" style="background-color: #FFFFFF; border-radius: 24px; padding: 30px 30px 32px 30px; border: 1px solid #E2E2DE; box-shadow: 0 8px 30px rgba(0, 0, 0, 0.04);">

              <!-- Brand Header + Type Badge -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="left" valign="middle">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                      <tr>
                        <td valign="middle" style="padding-right: 11px;">
                          <table role="presentation" border="0" cellpadding="0" cellspacing="0" class="brand-logo-tile" style="width: 42px; height: 42px; border-radius: 13px; background-color: #F4F4F1; border: 1px solid #E4E4DF;">
                            <tr>
                              <td align="center" valign="middle" style="padding: 5px;">
                                <img src="${logoUrl}" alt="MUSE" width="30" height="30" style="display: block; width: 30px; height: 30px;" />
                              </td>
                            </tr>
                          </table>
                        </td>
                        <td valign="middle">
                          <div class="text-title" style="font-size: 23px; font-weight: 900; letter-spacing: -0.045em; line-height: 1.0; color: #111111;">
                            muse<span style="color: #1E7227;">.</span>
                          </div>
                          <div class="text-muted" style="font-size: 9.5px; font-weight: 800; letter-spacing: 0.16em; text-transform: uppercase; color: #71717A; margin-top: 4px;">
                            Feedback Dispatch
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                  <td align="right" valign="middle">
                    <span class="${isIdea ? 'badge-idea' : 'badge-issue'}" style="display: inline-block; background-color: ${badgeBg}; border: 1px solid ${badgeBorder}; color: ${badgeColor}; font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em; padding: 6px 12px; border-radius: 9999px; white-space: nowrap;">
                      ${badgeLabel}
                    </span>
                  </td>
                </tr>
              </table>

              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr><td style="padding: 18px 0 18px 0;"><div class="header-divider" style="height: 1px; background-color: #EFEFEA; line-height: 1px;">&nbsp;</div></td></tr>
              </table>

              <!-- Eyebrow & Subject -->
              <div class="${isIdea ? 'eyebrow-idea' : 'eyebrow-issue'}" style="font-size: 10.5px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: ${badgeColor}; margin-bottom: 6px;">
                ${eyebrowText}
              </div>
              <h1 class="headline text-title" style="margin: 0 0 18px 0; font-size: 24px; font-weight: 900; line-height: 1.2; letter-spacing: -0.03em; color: #111111;">
                ${escapeHtml(effectiveSubject)}
              </h1>

              <!-- Sender Card -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 16px;">
                <tr>
                  <td class="surface-box" style="background-color: #F7F7F4; border: 1px solid #EAEAE4; border-radius: 16px; padding: 14px 16px;">
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                      <tr>
                        <td valign="middle">
                          <table role="presentation" border="0" cellpadding="0" cellspacing="0">
                            <tr>
                              <td valign="middle" style="padding-right: 11px;">
                                <div class="avatar-circle" style="width: 36px; height: 36px; border-radius: 50%; background-color: #111111; color: #FFFFFF; font-size: 14px; font-weight: 800; line-height: 36px; text-align: center;">
                                  ${safeInitial}
                                </div>
                              </td>
                              <td valign="middle">
                                <div class="text-title" style="font-size: 14px; font-weight: 800; color: #111111; line-height: 1.25;">${safeName}</div>
                                <div class="text-muted" style="font-size: 12px; color: #71717A; margin-top: 2px;">${safeEmailLabel}</div>
                              </td>
                            </tr>
                          </table>
                        </td>
                        ${isValidReplyEmail ? `
                        <td class="reply-cell" align="right" valign="middle">
                          <a href="${replyHref}" class="reply-btn" style="display: inline-block; background-color: #111111; color: #FFFFFF; font-size: 12px; font-weight: 700; text-decoration: none; padding: 9px 15px; border-radius: 9999px; border: 1px solid #111111; white-space: nowrap;">
                            Reply to ${safeName}
                          </a>
                        </td>
                        ` : ''}
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- User Message -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 18px;">
                <tr>
                  <td class="surface-box" style="background-color: #FAFAFA; border: 1px solid #EAEAE5; border-radius: 16px; padding: 18px 18px;">
                    <div class="text-muted" style="font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: #71717A; margin-bottom: 8px;">
                      Message
                    </div>
                    <div class="text-body" style="font-size: 14.5px; line-height: 1.65; color: #18181B;">
                      ${safeMessageHtml}
                    </div>
                  </td>
                </tr>
              </table>

              <!-- Diagnostics Strip -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td class="surface-box" style="background-color: #F6F6F3; border: 1px solid #EAEAE4; border-radius: 14px; padding: 14px 16px;">
                    <div class="text-muted" style="font-size: 10px; font-weight: 800; letter-spacing: 0.12em; text-transform: uppercase; color: #71717A; margin-bottom: 8px;">
                      Session Diagnostics
                    </div>
                    <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="font-size: 12px; line-height: 1.65;">
                      <tr>
                        <td class="text-muted" style="color: #71717A; padding: 2px 0; width: 32%;">App Version</td>
                        <td class="text-title" style="color: #111111; font-weight: 700; padding: 2px 0;">v${escapeHtml(appVersion)}</td>
                      </tr>
                      <tr>
                        <td class="text-muted" style="color: #71717A; padding: 2px 0;">Platform</td>
                        <td class="text-title" style="color: #111111; font-weight: 700; padding: 2px 0;">${escapeHtml(platform)}</td>
                      </tr>
                      <tr>
                        <td class="text-muted" style="color: #71717A; padding: 2px 0;">Account UID</td>
                        <td class="text-body" style="color: #3F3F46; font-family: 'SF Mono', Menlo, Consolas, monospace; font-size: 11px; padding: 2px 0; word-break: break-all;">${escapeHtml(uid)}</td>
                      </tr>
                      <tr>
                        <td class="text-muted" style="color: #71717A; padding: 2px 0;">Submitted</td>
                        <td class="text-body" style="color: #3F3F46; padding: 2px 0;" title="${escapeHtml(submittedAt)}">${escapeHtml(submittedReadable)}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

            </td>
          </tr>

          <!-- Minimal Footer -->
          <tr>
            <td align="center" style="padding: 18px 10px 4px 10px; text-align: center;">
              <div class="text-muted" style="font-size: 11.5px; color: #71717A;">
                MUSE In-App Feedback Relay &bull; Hitting Reply responds straight to the user
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>

</body>
</html>`;

    const text = [
      `MUSE ${badgeLabel}: ${effectiveSubject}`,
      `From: ${userName} (${isValidReplyEmail ? userEmail : 'No reply email'})`,
      '',
      message,
      '',
      `--- Diagnostics ---`,
      `Version: v${appVersion}`,
      `Platform: ${platform}`,
      `UID: ${uid}`,
      `Submitted: ${submittedAt}`
    ].join('\n');

    await transporter.sendMail({
      from: `"MUSE Feedback" <${emailUser}>`,
      to: targetEmail,
      ...(isValidReplyEmail ? { replyTo: userEmail } : {}),
      subject: `[MUSE ${isIdea ? 'Idea' : 'Issue'}] ${effectiveSubject}`,
      text,
      html
    });

    return res.status(200).json({
      success: true,
      message: 'Feedback sent to MUSE team',
      remaining: limitResult.remaining,
      limit: FEEDBACK_DAILY_LIMIT
    });
  } catch (err) {
    console.error('Serverless send-feedback error:', err);
    return res.status(500).json({ error: 'Could not send feedback right now. Please try again.' });
  }
}
