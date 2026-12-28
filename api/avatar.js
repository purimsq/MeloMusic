import crypto from 'node:crypto';

const PRODUCTION_PUBLIC_BASE = 'https://melo-music-azure.vercel.app';
const B2_AUTH_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_AVATAR_BYTES = 2.5 * 1024 * 1024;
const ALLOWED_MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};
const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp'
};
const SAFE_UID_RE = /^[A-Za-z0-9_-]{6,128}$/;
const SAFE_FILE_RE = /^avatars\/([A-Za-z0-9_-]{6,128})\/avatar_[0-9]{10,16}\.(jpg|jpeg|png|webp)$/;

const globalB2Cache = globalThis.__museB2AuthCache || (globalThis.__museB2AuthCache = { session: null });

function getB2Config() {
  return {
    keyId: process.env.B2_KEY_ID || '',
    applicationKey: process.env.B2_APPLICATION_KEY || '',
    bucketId: process.env.B2_BUCKET_ID || '',
    bucketName: process.env.B2_BUCKET_NAME || 'Muse-Music'
  };
}

function encodeB2Path(fileName) {
  return String(fileName || '')
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');

  return await new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 4 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      raw += chunk.toString();
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'));
      } catch (err) {
        reject(new Error('Invalid JSON payload'));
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

async function authorizeB2(forceRefresh = false) {
  const { keyId, applicationKey, bucketId, bucketName } = getB2Config();
  if (!keyId || !applicationKey || !bucketId) {
    throw new Error('Backblaze B2 credentials are not configured on the server.');
  }

  const cached = globalB2Cache.session;
  if (!forceRefresh && cached && (Date.now() - cached.fetchedAt) < B2_AUTH_TTL_MS) {
    return { ...cached, bucketId, bucketName };
  }

  const basicAuth = Buffer.from(`${keyId}:${applicationKey}`).toString('base64');
  const authRes = await fetch('https://api.backblazeb2.com/b2api/v3/b2_authorize_account', {
    headers: { Authorization: `Basic ${basicAuth}` }
  });

  if (!authRes.ok) {
    const errText = await authRes.text().catch(() => '');
    throw new Error(`Backblaze B2 auth failed (${authRes.status}): ${errText.slice(0, 160)}`);
  }

  const data = await authRes.json();
  const apiUrl = data.apiInfo?.storageApi?.apiUrl;
  const downloadUrl = data.apiInfo?.storageApi?.downloadUrl;
  const authToken = data.authorizationToken;
  if (!apiUrl || !downloadUrl || !authToken) {
    throw new Error('Invalid Backblaze B2 authorization response.');
  }

  globalB2Cache.session = {
    apiUrl,
    downloadUrl,
    authToken,
    accountId: data.accountId,
    fetchedAt: Date.now()
  };

  return { ...globalB2Cache.session, bucketId, bucketName };
}

async function verifyFirebaseIdToken(idToken, expectedUid) {
  const cleanToken = String(idToken || '').trim();
  if (!cleanToken) {
    throw new Error('Missing Firebase auth token.');
  }

  const apiKey = process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '';
  if (!apiKey) {
    // Decode JWT payload minimally when API key isn't injected in env; require matching sub/user_id and non-expired exp
    const parts = cleanToken.split('.');
    if (parts.length !== 3) throw new Error('Invalid auth token format.');
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const tokenUid = payload.user_id || payload.sub;
    if (!tokenUid || tokenUid !== expectedUid) throw new Error('Token UID mismatch.');
    if (payload.exp && (payload.exp * 1000) < Date.now()) throw new Error('Expired auth token.');
    return tokenUid;
  }

  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken: cleanToken })
  });
  if (!res.ok) {
    throw new Error('Unauthorized Firebase session. Please sign in again.');
  }
  const data = await res.json();
  const verifiedUser = data?.users?.[0];
  if (!verifiedUser?.localId || verifiedUser.localId !== expectedUid) {
    throw new Error('Session user mismatch.');
  }
  return verifiedUser.localId;
}

async function deleteOldUserAvatars(session, uid, keepFileId = null) {
  const prefix = `avatars/${uid}/`;
  try {
    const listRes = await fetch(`${session.apiUrl}/b2api/v3/b2_list_file_versions`, {
      method: 'POST',
      headers: {
        Authorization: session.authToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        bucketId: session.bucketId,
        prefix,
        maxFileCount: 50
      })
    });
    if (!listRes.ok) return;
    const listData = await listRes.json();
    const files = Array.isArray(listData?.files) ? listData.files : [];
    const targets = files.filter((f) => f?.fileId && f.fileId !== keepFileId && String(f.fileName || '').startsWith(prefix));
    await Promise.allSettled(targets.map((f) =>
      fetch(`${session.apiUrl}/b2api/v3/b2_delete_file_version`, {
        method: 'POST',
        headers: {
          Authorization: session.authToken,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          fileId: f.fileId,
          fileName: f.fileName
        })
      })
    ));
  } catch (e) {
    console.warn('[B2 Avatar] Old version cleanup warning:', e?.message || e);
  }
}

async function handleGetAvatar(req, res, urlObj) {
  let fileName = urlObj.searchParams.get('f') || '';
  const uidParam = urlObj.searchParams.get('uid') || '';

  if (fileName) {
    if (!SAFE_FILE_RE.test(fileName)) {
      return sendJson(res, 400, { error: 'Invalid avatar path' });
    }
  } else if (uidParam) {
    if (!SAFE_UID_RE.test(uidParam)) {
      return sendJson(res, 400, { error: 'Invalid uid' });
    }
  } else {
    return sendJson(res, 400, { error: 'Missing avatar identifier' });
  }

  let session = await authorizeB2(false);

  if (!fileName && uidParam) {
    const listRes = await fetch(`${session.apiUrl}/b2api/v3/b2_list_file_names`, {
      method: 'POST',
      headers: {
        Authorization: session.authToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        bucketId: session.bucketId,
        prefix: `avatars/${uidParam}/`,
        maxFileCount: 25
      })
    });
    if (listRes.ok) {
      const listData = await listRes.json();
      const files = (listData?.files || []).sort((a, b) => (b.uploadTimestamp || 0) - (a.uploadTimestamp || 0));
      fileName = files[0]?.fileName || '';
    }
    if (!fileName) {
      return sendJson(res, 404, { error: 'Avatar not found' });
    }
  }

  const fetchFromB2 = async (activeSession) => {
    const targetUrl = `${activeSession.downloadUrl}/file/${encodeURIComponent(activeSession.bucketName)}/${encodeB2Path(fileName)}`;
    return await fetch(targetUrl, {
      headers: { Authorization: activeSession.authToken }
    });
  };

  let fileRes = await fetchFromB2(session);
  if (fileRes.status === 401 || fileRes.status === 403) {
    session = await authorizeB2(true);
    fileRes = await fetchFromB2(session);
  }

  if (fileRes.status === 404) {
    return sendJson(res, 404, { error: 'Avatar not found' });
  }
  if (!fileRes.ok) {
    return sendJson(res, 502, { error: `Backblaze download failed (${fileRes.status})` });
  }

  const extMatch = fileName.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'jpg';
  const contentType = fileRes.headers.get('content-type') || EXT_TO_MIME[ext] || 'image/jpeg';
  const arrayBuf = await fileRes.arrayBuffer();

  res.statusCode = 200;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader(
    'Cache-Control',
    urlObj.searchParams.get('f')
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=60'
  );
  res.end(Buffer.from(arrayBuf));
}

async function handleUploadAvatar(req, res) {
  const body = await readJsonBody(req);
  const uid = String(body?.uid || '').trim();
  const idToken = String(body?.idToken || '').trim();
  const imageDataUrl = String(body?.imageDataUrl || '').trim();

  if (!SAFE_UID_RE.test(uid)) {
    return sendJson(res, 400, { error: 'Invalid user ID' });
  }

  await verifyFirebaseIdToken(idToken, uid);

  const match = imageDataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    return sendJson(res, 400, { error: 'Unsupported image format. Please choose a JPEG, PNG, or WebP photo.' });
  }

  const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  const ext = ALLOWED_MIME_EXT[mime] || 'jpg';
  const buffer = Buffer.from(match[2], 'base64');

  if (!buffer.length || buffer.length > MAX_AVATAR_BYTES) {
    return sendJson(res, 413, { error: 'Profile photo is too large (max 2.5 MB).' });
  }

  let session = await authorizeB2(false);

  const getUploadTarget = async (activeSession) => {
    return await fetch(`${activeSession.apiUrl}/b2api/v3/b2_get_upload_url`, {
      method: 'POST',
      headers: {
        Authorization: activeSession.authToken,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ bucketId: activeSession.bucketId })
    });
  };

  let upUrlRes = await getUploadTarget(session);
  if (upUrlRes.status === 401) {
    session = await authorizeB2(true);
    upUrlRes = await getUploadTarget(session);
  }

  if (!upUrlRes.ok) {
    return sendJson(res, 502, { error: 'Could not obtain upload slot from Backblaze B2.' });
  }

  const uploadMeta = await upUrlRes.json();
  const fileName = `avatars/${uid}/avatar_${Date.now()}.${ext}`;
  const sha1Hex = crypto.createHash('sha1').update(buffer).digest('hex');

  const uploadRes = await fetch(uploadMeta.uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: uploadMeta.authorizationToken,
      'X-Bz-File-Name': encodeB2Path(fileName),
      'Content-Type': mime,
      'Content-Length': String(buffer.length),
      'X-Bz-Content-Sha1': sha1Hex,
      'X-Bz-Info-Uid': uid
    },
    body: buffer
  });

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    return sendJson(res, 502, { error: `Backblaze upload failed (${uploadRes.status}): ${errText.slice(0, 140)}` });
  }

  const uploadedFile = await uploadRes.json();
  deleteOldUserAvatars(session, uid, uploadedFile.fileId).catch(() => {});

  const reqHost = String(req.headers?.host || '').toLowerCase();
  const publicBase = reqHost && !reqHost.includes('localhost') && !reqHost.includes('127.0.0.1')
    ? `https://${reqHost}`
    : PRODUCTION_PUBLIC_BASE;
  const photoURL = `${publicBase}/api/avatar?f=${encodeURIComponent(fileName)}`;

  return sendJson(res, 200, {
    ok: true,
    fileName,
    photoURL
  });
}

async function handleDeleteAvatar(req, res) {
  const body = await readJsonBody(req);
  const uid = String(body?.uid || '').trim();
  const idToken = String(body?.idToken || '').trim();

  if (!SAFE_UID_RE.test(uid)) {
    return sendJson(res, 400, { error: 'Invalid user ID' });
  }

  await verifyFirebaseIdToken(idToken, uid);
  const session = await authorizeB2(false);
  await deleteOldUserAvatars(session, uid, null);

  return sendJson(res, 200, { ok: true });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.statusCode = 200;
    return res.end();
  }

  try {
    const urlObj = new URL(req.url || '/api/avatar', 'http://localhost');
    if (req.method === 'GET') {
      return await handleGetAvatar(req, res, urlObj);
    }
    if (req.method === 'POST') {
      return await handleUploadAvatar(req, res);
    }
    if (req.method === 'DELETE') {
      return await handleDeleteAvatar(req, res);
    }
    return sendJson(res, 405, { error: 'Method Not Allowed' });
  } catch (err) {
    console.error('[API Avatar] Error:', err);
    const status = /Unauthorized|Token|mismatch|Expired|Missing Firebase/i.test(String(err?.message || '')) ? 401 : 500;
    return sendJson(res, status, { error: err?.message || 'Avatar service error' });
  }
}

