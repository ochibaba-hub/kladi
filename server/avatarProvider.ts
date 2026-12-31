import crypto from 'crypto';

export type AvatarProviderId = 'avaturn' | 'generic_photo_to_3d' | 'local_parametric';

export interface AvatarPhotoInput {
  frontBase64: string;
  frontMimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  sideLeftBase64?: string;
  sideLeftMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  sideRightBase64?: string;
  sideRightMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  fullBodyBase64?: string;
  fullBodyMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  bodyType: 'male' | 'female';
  telephoto?: boolean;
}

export interface AvatarProviderCapabilities {
  activeProvider: AvatarProviderId;
  configured: boolean;
  providers: Array<{
    id: AvatarProviderId;
    name: string;
    configured: boolean;
    mode: 'live' | 'fallback';
    requiredEnvVars: string[];
    note: string;
  }>;
  disclosure: string;
}

export interface ProviderGenerationResult {
  provider: AvatarProviderId;
  status: 'queued' | 'processing' | 'ready' | 'requires_credentials' | 'failed';
  externalAvatarId: string | null;
  glbUrl: string | null;
  message: string;
  missingEnvVars?: string[];
  retryable?: boolean;
}

export interface AvaturnSessionResult {
  configured: boolean;
  sessionUrl: string | null;
  externalUserId: string | null;
  message: string;
}

const DEFAULT_AVATURN_API_BASE = 'https://api.avaturn.me';

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Block loopback / private metadata hosts (SSRF protection)
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getAvaturnBaseUrl(): string {
  const configured = process.env.AVATURN_API_BASE?.trim();
  if (configured && isSafeHttpsUrl(configured)) {
    return configured.replace(/\/$/, '');
  }
  return DEFAULT_AVATURN_API_BASE;
}

function stripDataPrefix(base64: string): Buffer {
  const idx = base64.indexOf(',');
  const clean = idx >= 0 ? base64.slice(idx + 1) : base64;
  return Buffer.from(clean, 'base64');
}

function extForMime(mime: string): string {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  retries = 2,
  timeoutMs = 15000
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Provider network request failed.');
}

export function getAvatarProviderCapabilities(): AvatarProviderCapabilities {
  const avaturnKey = process.env.AVATURN_API_KEY?.trim();
  const avaturnConfigured = Boolean(avaturnKey && avaturnKey.length > 8);

  const genericUrl = process.env.PHOTO_TO_3D_PROVIDER_URL?.trim();
  const genericKey = process.env.PHOTO_TO_3D_API_KEY?.trim();
  const genericConfigured = Boolean(genericUrl && isSafeHttpsUrl(genericUrl) && genericKey);

  const activeProvider: AvatarProviderId = avaturnConfigured
    ? 'avaturn'
    : genericConfigured
    ? 'generic_photo_to_3d'
    : 'local_parametric';

  return {
    activeProvider,
    configured: avaturnConfigured || genericConfigured,
    providers: [
      {
        id: 'avaturn',
        name: 'Avaturn 3D Avatar API',
        configured: avaturnConfigured,
        mode: avaturnConfigured ? 'live' : 'fallback',
        requiredEnvVars: ['AVATURN_API_KEY', 'AVATURN_WEBHOOK_SECRET'],
        note: avaturnConfigured
          ? 'Connected via server-side AVATURN_API_KEY (POST /avatars/new + multipart photo upload + avatar.ready webhook).'
          : 'Requires an Avaturn developer API key (https://developer.avaturn.me) stored server-side as AVATURN_API_KEY.',
      },
      {
        id: 'generic_photo_to_3d',
        name: 'External Photo-to-3D Provider',
        configured: genericConfigured,
        mode: genericConfigured ? 'live' : 'fallback',
        requiredEnvVars: ['PHOTO_TO_3D_PROVIDER_URL', 'PHOTO_TO_3D_API_KEY'],
        note: genericConfigured
          ? 'Connected to custom HTTPS photo-to-3D reconstruction endpoint.'
          : 'Optional pluggable REST adapter for Ready Player Me / Meshy / custom reconstruction backends.',
      },
      {
        id: 'local_parametric',
        name: 'KLADI Local Studio + GLB Import',
        configured: true,
        mode: 'fallback',
        requiredEnvVars: [],
        note: 'Always active offline with zero API keys: samples skin/hair/undertone from uploaded photos locally and supports importing rigged .glb/.gltf avatars.',
      },
    ],
    disclosure:
      activeProvider === 'local_parametric'
        ? 'No cloud 3D reconstruction key is configured yet. KLADI will never fake a neural mesh from a static photo. Add AVATURN_API_KEY (or PHOTO_TO_3D_PROVIDER_URL + PHOTO_TO_3D_API_KEY) on the server to enable real photo-to-3D avatar generation, or import an exported .glb avatar directly.'
        : `Active photo-to-3D provider: ${activeProvider === 'avaturn' ? 'Avaturn REST API' : 'External Photo-to-3D API'}.`,
  };
}

/**
 * Generates a personalised rigged 3D avatar via the active provider abstraction.
 * Follows the documented Avaturn REST workflow:
 *   1) POST https://api.avaturn.me/avatars/new (Bearer AVATURN_API_KEY) -> { id, url }
 *   2) POST multipart/form-data to temporary upload URL with image-frontal, image-side-1, image-side-2, body-type
 *   3) Await avatar.ready webhook or poll job status.
 */
export async function startAvatarGeneration(
  input: AvatarPhotoInput
): Promise<ProviderGenerationResult> {
  const avaturnKey = process.env.AVATURN_API_KEY?.trim();
  const genericUrl = process.env.PHOTO_TO_3D_PROVIDER_URL?.trim();
  const genericKey = process.env.PHOTO_TO_3D_API_KEY?.trim();

  // 1) Primary Provider: Avaturn REST API
  if (avaturnKey && avaturnKey.length > 8) {
    const baseUrl = getAvaturnBaseUrl();
    const initRes = await fetchWithRetry(`${baseUrl}/avatars/new`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${avaturnKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });

    if (!initRes.ok) {
      const errText = await initRes.text().catch(() => '');
      return {
        provider: 'avaturn',
        status: 'failed',
        externalAvatarId: null,
        glbUrl: null,
        message: `Avaturn /avatars/new returned HTTP ${initRes.status}${errText ? `: ${errText.slice(0, 140)}` : '.'}`,
        retryable: initRes.status >= 500 || initRes.status === 429,
      };
    }

    const initText = await initRes.text().catch(() => '');
    let initData: {
      id?: string;
      avatar_id?: string;
      url?: string;
      upload_url?: string;
    };
    try {
      initData = JSON.parse(initText) as typeof initData;
    } catch {
      return {
        provider: 'avaturn',
        status: 'failed',
        externalAvatarId: null,
        glbUrl: null,
        message: 'Avaturn API returned a non-JSON response. Verify AVATURN_API_BASE and AVATURN_API_KEY on the server.',
        retryable: false,
      };
    }
    const uploadUrl = initData.url || initData.upload_url || '';
    const externalAvatarId = initData.id || initData.avatar_id || null;

    if (!uploadUrl || !isSafeHttpsUrl(uploadUrl)) {
      return {
        provider: 'avaturn',
        status: 'failed',
        externalAvatarId,
        glbUrl: null,
        message: 'Avaturn did not return a valid HTTPS upload URL.',
        retryable: false,
      };
    }

    const form = new FormData();
    form.append('body-type', input.bodyType);
    form.append('telephoto', input.telephoto ? 'true' : 'false');

    const frontBuf = stripDataPrefix(input.frontBase64);
    form.append(
      'image-frontal',
      new Blob([new Uint8Array(frontBuf)], { type: input.frontMimeType }),
      `front.${extForMime(input.frontMimeType)}`
    );

    const side1B64 = input.sideLeftBase64 || input.frontBase64;
    const side1Mime = input.sideLeftMimeType || input.frontMimeType;
    form.append(
      'image-side-1',
      new Blob([new Uint8Array(stripDataPrefix(side1B64))], { type: side1Mime }),
      `side1.${extForMime(side1Mime)}`
    );

    const side2B64 = input.sideRightBase64 || input.sideLeftBase64 || input.frontBase64;
    const side2Mime = input.sideRightMimeType || input.sideLeftMimeType || input.frontMimeType;
    form.append(
      'image-side-2',
      new Blob([new Uint8Array(stripDataPrefix(side2B64))], { type: side2Mime }),
      `side2.${extForMime(side2Mime)}`
    );

    const uploadRes = await fetchWithRetry(uploadUrl, { method: 'POST', body: form }, 1, 25000);
    if (!uploadRes.ok) {
      const errText = await uploadRes.text().catch(() => '');
      return {
        provider: 'avaturn',
        status: 'failed',
        externalAvatarId,
        glbUrl: null,
        message: `Avaturn photo upload failed (HTTP ${uploadRes.status})${errText ? `: ${errText.slice(0, 140)}` : '.'}`,
        retryable: uploadRes.status >= 500 || uploadRes.status === 429,
      };
    }

    return {
      provider: 'avaturn',
      status: 'processing',
      externalAvatarId,
      glbUrl: null,
      message:
        'Photos submitted to Avaturn. Your rigged 3D avatar is being generated and will appear once Avaturn sends the avatar.ready webhook.',
      retryable: false,
    };
  }

  // 2) Secondary Pluggable Provider: Generic HTTPS Photo-to-3D Endpoint
  if (genericUrl && isSafeHttpsUrl(genericUrl) && genericKey) {
    const res = await fetchWithRetry(
      genericUrl,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${genericKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          bodyType: input.bodyType,
          photos: {
            front: { data: input.frontBase64, mimeType: input.frontMimeType },
            sideLeft: input.sideLeftBase64
              ? { data: input.sideLeftBase64, mimeType: input.sideLeftMimeType || 'image/jpeg' }
              : undefined,
            sideRight: input.sideRightBase64
              ? { data: input.sideRightBase64, mimeType: input.sideRightMimeType || 'image/jpeg' }
              : undefined,
            fullBody: input.fullBodyBase64
              ? { data: input.fullBodyBase64, mimeType: input.fullBodyMimeType || 'image/jpeg' }
              : undefined,
          },
        }),
      },
      1,
      25000
    );

    if (!res.ok) {
      return {
        provider: 'generic_photo_to_3d',
        status: 'failed',
        externalAvatarId: null,
        glbUrl: null,
        message: `External photo-to-3D provider returned HTTP ${res.status}.`,
        retryable: res.status >= 500 || res.status === 429,
      };
    }

    const rawText = await res.text().catch(() => '');
    let data: {
      id?: string;
      status?: string;
      glbUrl?: string;
      modelUrl?: string;
    };
    try {
      data = JSON.parse(rawText) as typeof data;
    } catch {
      return {
        provider: 'generic_photo_to_3d',
        status: 'failed',
        externalAvatarId: null,
        glbUrl: null,
        message:
          'External photo-to-3D endpoint returned a non-JSON response (likely a landing page or invalid API URL). Check PHOTO_TO_3D_PROVIDER_URL or configure AVATURN_API_KEY on the server.',
        retryable: false,
      };
    }
    const rawGlb = data.glbUrl || data.modelUrl || null;
    const safeGlb = rawGlb && isSafeHttpsUrl(rawGlb) ? rawGlb : null;

    return {
      provider: 'generic_photo_to_3d',
      status: safeGlb ? 'ready' : 'processing',
      externalAvatarId: data.id || null,
      glbUrl: safeGlb,
      message: safeGlb
        ? 'Your 3D avatar is ready and loaded into KLADI Studio.'
        : 'Generation job accepted by external photo-to-3D provider.',
      retryable: false,
    };
  }

  // 3) Honest fallback when no cloud reconstruction API key is configured
  return {
    provider: 'local_parametric',
    status: 'requires_credentials',
    externalAvatarId: null,
    glbUrl: null,
    missingEnvVars: ['AVATURN_API_KEY', 'AVATURN_WEBHOOK_SECRET'],
    message:
      'Real photo-to-3D mesh generation requires server credentials (AVATURN_API_KEY from developer.avaturn.me or PHOTO_TO_3D_PROVIDER_URL + PHOTO_TO_3D_API_KEY). In the meantime, your photos stay local to match skin/hair tones on the rigged KLADI human, or you can import any exported .glb avatar directly.',
    retryable: false,
  };
}

/**
 * Optional Avaturn interactive Webview session creation flow (POST /users/new -> POST /sessions/new).
 */
export async function createAvaturnWebSession(userId: string): Promise<AvaturnSessionResult> {
  const avaturnKey = process.env.AVATURN_API_KEY?.trim();
  if (!avaturnKey || avaturnKey.length <= 8) {
    return {
      configured: false,
      sessionUrl: null,
      externalUserId: null,
      message: 'AVATURN_API_KEY is not configured on the server.',
    };
  }
  const baseUrl = getAvaturnBaseUrl();
  const userRes = await fetchWithRetry(`${baseUrl}/users/new`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${avaturnKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ external_id: userId }),
  });

  if (!userRes.ok) {
    throw new Error(`Avaturn /users/new failed (HTTP ${userRes.status}).`);
  }
  const userData = (await userRes.json()) as { id?: string };
  const extUserId = userData.id;
  if (!extUserId) {
    throw new Error('Avaturn did not return a user ID.');
  }

  const sessRes = await fetchWithRetry(`${baseUrl}/sessions/new`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${avaturnKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      user_id: extUserId,
      config: { type: 'create_or_edit_existing' },
    }),
  });
  if (!sessRes.ok) {
    throw new Error(`Avaturn /sessions/new failed (HTTP ${sessRes.status}).`);
  }
  const sessData = (await sessRes.json()) as { url?: string };
  if (!sessData.url || !isSafeHttpsUrl(sessData.url)) {
    throw new Error('Avaturn did not return a valid HTTPS session URL.');
  }

  return {
    configured: true,
    sessionUrl: sessData.url,
    externalUserId: extUserId,
    message: 'Avaturn studio session created.',
  };
}

/**
 * Verifies Avaturn webhook secret (HMAC-SHA256 header or shared secret token).
 * Fails closed when AVATURN_WEBHOOK_SECRET is not set.
 */
export function verifyAvaturnWebhookAuth(params: {
  rawBody: Buffer;
  signatureHeader?: string;
  tokenQuery?: string;
}): boolean {
  const secret = process.env.AVATURN_WEBHOOK_SECRET?.trim();
  if (!secret) return false;

  if (params.tokenQuery) {
    const a = Buffer.from(params.tokenQuery, 'utf8');
    const b = Buffer.from(secret, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  }

  if (params.signatureHeader) {
    const clean = params.signatureHeader.replace(/^sha256=/i, '').trim();
    const expected = crypto.createHmac('sha256', secret).update(params.rawBody).digest('hex');
    const a = Buffer.from(clean, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  }

  return false;
}
