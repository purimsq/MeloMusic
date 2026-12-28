// Vercel Serverless Endpoint: Push Notifications via Firebase Cloud Messaging HTTP v1
// Works with built-in Node `crypto` (zero heavy SDK cold-start) using FIREBASE_SERVICE_ACCOUNT_JSON
import crypto from 'crypto';

const PROJECT_ID = process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || 'melo-bc6cc';

const globalPushCache = globalThis.__musePushCache || (globalThis.__musePushCache = {
  oauthToken: '',
  oauthExpiresAt: 0
});

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') {
      resolve(req.body);
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
      if (body.length > 64 * 1024) {
        reject(new Error('Request payload too large.'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error('Invalid JSON request body.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(payload));
}

export function getServiceAccountConfig() {
  const rawJson = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed?.client_email && parsed?.private_key) {
        return {
          projectId: String(parsed.project_id || PROJECT_ID),
          clientEmail: String(parsed.client_email),
          privateKey: String(parsed.private_key).replace(/\\n/g, '\n')
        };
      }
    } catch {}
  }

  const clientEmail = String(process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  if (clientEmail && privateKey) {
    return { projectId: PROJECT_ID, clientEmail, privateKey };
  }
  return null;
}

export function buildPushNotificationCopy({ type = 'track', senderName = 'MUSE Listener', itemTitle = '', note = '' } = {}) {
  const cleanSender = String(senderName || 'A MUSE Listener').trim().slice(0, 80);
  const cleanItem = String(itemTitle || '').trim().slice(0, 90);
  const cleanNote = String(note || '').trim().slice(0, 140);
  const kindLabel = type === 'playlist' ? 'a playlist' : 'a song';

  const title = cleanItem
    ? `${cleanSender} sent ${cleanItem}`
    : `${cleanSender} shared ${kindLabel} with you`;

  let body = type === 'playlist'
    ? (cleanItem ? `${cleanSender} sent you the playlist "${cleanItem}"` : `${cleanSender} sent you a playlist`)
    : (cleanItem ? `${cleanSender} sent you "${cleanItem}"` : `${cleanSender} sent you a track`);

  if (cleanNote) {
    body = `${body} — "${cleanNote}"`;
  }

  return {
    title: title.slice(0, 120),
    body: body.slice(0, 220)
  };
}

export function extractFcmTokensFromFirestoreDoc(docJson) {
  const values = docJson?.fields?.fcmTokens?.arrayValue?.values;
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  for (const item of values) {
    const tok = String(item?.stringValue || '').trim();
    if (tok && tok.length >= 20) seen.add(tok);
  }
  return Array.from(seen).slice(0, 6);
}

async function verifyFirebaseIdToken(idToken) {
  const cleanToken = String(idToken || '').trim();
  if (!cleanToken) throw new Error('Missing Firebase auth token.');

  const apiKey = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '';
  if (!apiKey) {
    const parts = cleanToken.split('.');
    if (parts.length !== 3) throw new Error('Invalid auth token.');
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const uid = payload.user_id || payload.sub;
    if (!uid) throw new Error('Invalid auth payload.');
    if (payload.exp && (payload.exp * 1000) < Date.now()) throw new Error('Expired auth token.');
    return uid;
  }

  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: cleanToken })
  });
  if (!res.ok) {
    throw new Error('Unauthorized Firebase session.');
  }
  const data = await res.json();
  const uid = data?.users?.[0]?.localId;
  if (!uid) throw new Error('Unauthorized Firebase session.');
  return uid;
}

async function getFcmAccessToken(serviceAccount) {
  if (globalPushCache.oauthToken && Date.now() < globalPushCache.oauthExpiresAt - 60000) {
    return globalPushCache.oauthToken;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const claimB64 = Buffer.from(JSON.stringify({
    iss: serviceAccount.clientEmail,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600
  })).toString('base64url');

  const unsignedJwt = `${headerB64}.${claimB64}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  const signatureB64 = signer.sign(serviceAccount.privateKey, 'base64url');
  const assertion = `${unsignedJwt}.${signatureB64}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    })
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`OAuth token exchange failed (${tokenRes.status}): ${errText.slice(0, 140)}`);
  }

  const tokenJson = await tokenRes.json();
  if (!tokenJson?.access_token) {
    throw new Error('OAuth response missing access_token.');
  }

  globalPushCache.oauthToken = tokenJson.access_token;
  globalPushCache.oauthExpiresAt = Date.now() + ((Number(tokenJson.expires_in) || 3500) * 1000);
  return tokenJson.access_token;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  try {
    const authHeader = String(req.headers.authorization || '');
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const senderUid = await verifyFirebaseIdToken(idToken);

    const body = await readJsonBody(req);
    const recipientUid = String(body?.recipientUid || '').trim();
    const notifId = String(body?.notifId || '').trim().slice(0, 120);
    const type = body?.type === 'playlist' ? 'playlist' : 'track';
    const senderName = String(body?.senderName || '').trim();
    const itemTitle = String(body?.itemTitle || '').trim();
    const note = String(body?.note || '').trim();
    const rawCover = String(body?.coverUrl || '').trim();
    const coverUrl = /^https?:\/\//i.test(rawCover) ? rawCover : '';

    if (!recipientUid || recipientUid === senderUid) {
      return sendJson(res, 400, { error: 'Invalid push recipient.' });
    }

    const serviceAccount = getServiceAccountConfig();
    if (!serviceAccount) {
      return sendJson(res, 200, {
        ok: true,
        sent: 0,
        configured: false,
        reason: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured on backend yet.'
      });
    }

    const projectId = serviceAccount.projectId || PROJECT_ID;

    // Fetch recipient's registered FCM device tokens from profiles/{recipientUid}
    const profileUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/profiles/${encodeURIComponent(recipientUid)}`;
    const profileRes = await fetch(profileUrl, {
      headers: { Authorization: `Bearer ${idToken}` }
    });

    if (!profileRes.ok) {
      return sendJson(res, 200, { ok: true, sent: 0, configured: true, reason: 'No recipient profile found.' });
    }

    const profileJson = await profileRes.json();
    const tokens = extractFcmTokensFromFirestoreDoc(profileJson);
    if (tokens.length === 0) {
      return sendJson(res, 200, { ok: true, sent: 0, configured: true, reason: 'Recipient has no registered device tokens.' });
    }

    const accessToken = await getFcmAccessToken(serviceAccount);
    const { title, body: notifBody } = buildPushNotificationCopy({ type, senderName, itemTitle, note });
    const fcmUrl = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;

    const results = await Promise.allSettled(
      tokens.map((deviceToken) =>
        fetch(fcmUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            message: {
              token: deviceToken,
              notification: {
                title,
                body: notifBody
              },
              data: {
                action: 'open_notifications',
                notifId,
                type,
                senderName: senderName.slice(0, 80),
                itemTitle: itemTitle.slice(0, 90)
              },
              android: {
                priority: 'HIGH',
                collapse_key: notifId ? `muse_${notifId}` : 'muse_social_share',
                notification: {
                  channel_id: 'muse_social_channel',
                  icon: 'ic_stat_muse',
                  color: '#1E7227',
                  sound: 'default',
                  ...(coverUrl ? { image: coverUrl } : {}),
                  ...(notifId ? { tag: notifId } : {})
                }
              }
            }
          })
        })
      )
    );

    let sent = 0;
    for (const outcome of results) {
      if (outcome.status === 'fulfilled' && outcome.value.ok) {
        sent += 1;
      }
    }

    return sendJson(res, 200, { ok: true, configured: true, attempted: tokens.length, sent });
  } catch (err) {
    console.warn('[API Push] Error:', err?.message || err);
    const msg = err?.message || 'Push request failed.';
    const status = msg.includes('Unauthorized') || msg.includes('auth') ? 401 : 400;
    return sendJson(res, status, { error: msg });
  }
}
