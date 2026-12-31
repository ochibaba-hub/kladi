import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { TryOnCategory, TryOnMode } from '../src/shared/types.ts';
import { resolveSafeProductUpload } from './security.ts';

export const DEFAULT_FASHN_ENDPOINT = 'https://fal.run/fal-ai/fashn/tryon/v1.6';
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const TRYON_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'kladi_uploads', 'tryon')
  : path.resolve(process.cwd(), 'uploads', 'tryon');

export class FashnError extends Error {
  status: number;
  code: 'missing_credentials' | 'invalid_input' | 'auth_failed' | 'rate_limited' | 'timeout' | 'provider_error';
  missingEnvVars?: string[];

  constructor(
    message: string,
    opts: {
      status: number;
      code: FashnError['code'];
      missingEnvVars?: string[];
    }
  ) {
    super(message);
    this.name = 'FashnError';
    this.status = opts.status;
    this.code = opts.code;
    this.missingEnvVars = opts.missingEnvVars;
  }
}

export interface FashnStatus {
  configured: boolean;
  provider: 'fashn';
  endpoint: string;
  missingEnvVars: string[];
  note: string;
}

function getFalKey(): string | null {
  const explicit = process.env.FAL_KEY?.trim();
  if (explicit) return explicit;
  const legacy = process.env.TRY_ON_API_KEY?.trim();
  if (legacy) return legacy;
  return null;
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getFashnEndpoint(): string {
  const custom = process.env.TRY_ON_PROVIDER_URL?.trim();
  if (custom && isSafeHttpsUrl(custom)) {
    try {
      const host = new URL(custom).hostname.toLowerCase();
      if (host === 'fal.run' || host.endsWith('.fal.run') || host.endsWith('.fal.ai')) {
        return custom;
      }
    } catch {
      // ignore invalid URL and use default fal.ai endpoint
    }
  }
  return DEFAULT_FASHN_ENDPOINT;
}

export function getFashnStatus(): FashnStatus {
  const falKey = getFalKey();
  const endpoint = getFashnEndpoint();
  const configured = Boolean(falKey);
  return {
    configured,
    provider: 'fashn',
    endpoint,
    missingEnvVars: configured ? [] : ['FAL_KEY'],
    note: configured
      ? `FASHN AI v1.6 connected via fal.ai (${endpoint}).`
      : 'Set server-side FAL_KEY to enable photographic virtual try-on via fal.ai FASHN AI v1.6.',
  };
}

function matchesImageMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    );
  }
  return false;
}

function mimeFromExt(filePath: string): 'image/jpeg' | 'image/png' | 'image/webp' {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

function extFromMime(mime: string): string {
  if (mime === 'image/png') return '.png';
  if (mime === 'image/webp') return '.webp';
  return '.jpg';
}

function validateAndNormalizePersonImage(base64Input: string, mimeType: string): string {
  if (!ALLOWED_MIMES.has(mimeType)) {
    throw new FashnError('Only JPEG, PNG, or WebP photos are supported for virtual try-on.', {
      status: 400,
      code: 'invalid_input',
    });
  }
  const cleanB64 = base64Input.includes(',') ? base64Input.split(',')[1] || '' : base64Input;
  const buffer = Buffer.from(cleanB64, 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new FashnError('Photo must be non-empty and under 8 MB.', {
      status: 400,
      code: 'invalid_input',
    });
  }
  if (!matchesImageMagicBytes(buffer, mimeType)) {
    throw new FashnError('Uploaded photo content does not match the declared image type.', {
      status: 400,
      code: 'invalid_input',
    });
  }
  return `data:${mimeType};base64,${buffer.toString('base64')}`;
}

async function resolveGarmentImage(garmentImageUrl: string): Promise<string> {
  const trimmed = garmentImageUrl.trim();
  if (!trimmed) {
    throw new FashnError('Selected product does not have a garment image.', {
      status: 400,
      code: 'invalid_input',
    });
  }

  // Case 1: Inline safe image data URI
  const dataMatch = trimmed.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
  if (dataMatch) {
    const [, mime, b64] = dataMatch;
    return validateAndNormalizePersonImage(b64, mime.toLowerCase());
  }

  // Case 2: Local uploaded product image (/api/uploads/products/<filename>)
  if (trimmed.startsWith('/api/uploads/products/')) {
    const fileName = trimmed.slice('/api/uploads/products/'.length).split('?')[0] || '';
    const diskPath = resolveSafeProductUpload(fileName);
    if (!diskPath) {
      throw new FashnError('Product garment image file could not be found on the server.', {
        status: 404,
        code: 'invalid_input',
      });
    }
    const buffer = fs.readFileSync(diskPath);
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      throw new FashnError('Product garment image exceeds the 8 MB limit.', {
        status: 400,
        code: 'invalid_input',
      });
    }
    const mime = mimeFromExt(diskPath);
    return `data:${mime};base64,${buffer.toString('base64')}`;
  }

  // Case 3: Local bundled static asset (/assets/..., /src/assets/..., or /...) confined safely
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    const rel = trimmed.split('?')[0].replace(/^\/+/, '');
    const allowedRoots = [
      path.resolve(process.cwd(), 'public'),
      path.resolve(process.cwd(), 'src', 'assets'),
      path.resolve(process.cwd(), 'dist'),
    ];
    let matchedPath: string | null = null;
    for (const root of allowedRoots) {
      const candidate = path.resolve(process.cwd(), rel);
      const underPublic = path.resolve(root, rel);
      if (candidate.startsWith(root + path.sep) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        matchedPath = candidate;
        break;
      }
      if (underPublic.startsWith(root + path.sep) && fs.existsSync(underPublic) && fs.statSync(underPublic).isFile()) {
        matchedPath = underPublic;
        break;
      }
    }
    if (!matchedPath) {
      throw new FashnError('Local product garment image could not be located.', {
        status: 404,
        code: 'invalid_input',
      });
    }
    const buffer = fs.readFileSync(matchedPath);
    if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
      throw new FashnError('Product garment image exceeds the 8 MB limit.', {
        status: 400,
        code: 'invalid_input',
      });
    }
    const mime = mimeFromExt(matchedPath);
    return `data:${mime};base64,${buffer.toString('base64')}`;
  }

  // Case 4: Remote HTTPS product image (SSRF-guarded)
  if (!isSafeHttpsUrl(trimmed)) {
    throw new FashnError('Product garment image URL is not permitted for virtual try-on.', {
      status: 400,
      code: 'invalid_input',
    });
  }

  try {
    const imgRes = await fetch(trimmed, {
      signal: AbortSignal.timeout(12000),
      redirect: 'follow',
    });
    // Prevent redirect-based SSRF to internal/metadata networks
    if (imgRes.url && !isSafeHttpsUrl(imgRes.url)) {
      throw new FashnError('Redirected garment image URL is not permitted.', {
        status: 400,
        code: 'invalid_input',
      });
    }
    if (imgRes.ok) {
      const contentType = (imgRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (ALLOWED_MIMES.has(contentType)) {
        const buf = Buffer.from(await imgRes.arrayBuffer());
        if (buf.length > 0 && buf.length <= MAX_IMAGE_BYTES && matchesImageMagicBytes(buf, contentType)) {
          return `data:${contentType};base64,${buf.toString('base64')}`;
        }
      }
    }
  } catch (err) {
    if (err instanceof FashnError) throw err;
    // Fall back to passing the validated HTTPS URL directly to fal.ai
  }
  return trimmed;
}

function saveTryOnBuffer(buffer: Buffer, mimeType: string): { fileName: string; relativeUrl: string } {
  const ext = extFromMime(mimeType);
  fs.mkdirSync(TRYON_DIR, { recursive: true });
  const fileName = `tryon-${Date.now()}-${crypto.randomBytes(10).toString('hex')}${ext}`;
  const diskPath = path.resolve(TRYON_DIR, fileName);
  if (!diskPath.startsWith(TRYON_DIR + path.sep)) {
    throw new Error('Resolved try-on image path escapes storage directory.');
  }
  fs.writeFileSync(diskPath, buffer);
  return {
    fileName,
    relativeUrl: `/api/tryon/files/${fileName}`,
  };
}

export function resolveSafeTryOnUpload(fileName: string): string | null {
  if (!/^tryon-[0-9]+-[a-f0-9]{20}\.(jpg|jpeg|png|webp)$/.test(fileName)) return null;
  const full = path.resolve(TRYON_DIR, fileName);
  if (!full.startsWith(TRYON_DIR + path.sep)) return null;
  return fs.existsSync(full) ? full : null;
}

async function persistResultImage(rawUrlOrDataUri: string, declaredMime?: string): Promise<string> {
  const dataMatch = rawUrlOrDataUri.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
  if (dataMatch) {
    const [, mime, b64] = dataMatch;
    const buffer = Buffer.from(b64, 'base64');
    if (buffer.length > 0 && buffer.length <= 15 * 1024 * 1024) {
      return saveTryOnBuffer(buffer, mime.toLowerCase()).relativeUrl;
    }
  }

  if (!isSafeHttpsUrl(rawUrlOrDataUri)) {
    throw new FashnError('Virtual try-on provider returned an invalid image URL.', {
      status: 502,
      code: 'provider_error',
    });
  }

  try {
    const download = await fetch(rawUrlOrDataUri, {
      signal: AbortSignal.timeout(20000),
    });
    if (download.ok) {
      const headerMime = (download.headers.get('content-type') || declaredMime || 'image/jpeg')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const safeMime = ALLOWED_MIMES.has(headerMime) ? headerMime : 'image/jpeg';
      const buffer = Buffer.from(await download.arrayBuffer());
      if (buffer.length > 0 && buffer.length <= 15 * 1024 * 1024) {
        return saveTryOnBuffer(buffer, safeMime).relativeUrl;
      }
    }
  } catch {
    // If local caching fails transiently, return the validated HTTPS URL directly
  }

  return rawUrlOrDataUri;
}

function mapCategoryFromProductSlug(slug: string): TryOnCategory {
  if (slug === 'trousers') return 'bottoms';
  if (slug === 'dresses') return 'one-pieces';
  if (slug === 'outerwear' || slug === 'knitwear' || slug === 'tops') return 'tops';
  return 'auto';
}

export interface RunFashnTryOnParams {
  personImageBase64: string;
  personImageMimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  garmentImageUrl: string;
  category?: TryOnCategory;
  productCategorySlug?: string;
  mode?: TryOnMode;
}

export interface RunFashnTryOnResult {
  resultImageUrl: string;
  categoryUsed: TryOnCategory;
  modeUsed: TryOnMode;
  provider: 'fashn';
  endpoint: string;
}

export async function runFashnTryOn(params: RunFashnTryOnParams): Promise<RunFashnTryOnResult> {
  const falKey = getFalKey();
  if (!falKey) {
    throw new FashnError(
      'Photographic Virtual Try-On is not configured yet. Add FAL_KEY on the server to enable FASHN AI v1.6 via fal.ai.',
      {
        status: 503,
        code: 'missing_credentials',
        missingEnvVars: ['FAL_KEY'],
      }
    );
  }

  const modelImage = validateAndNormalizePersonImage(
    params.personImageBase64,
    params.personImageMimeType
  );
  const garmentImage = await resolveGarmentImage(params.garmentImageUrl);

  const requestedCategory = params.category || 'auto';
  const categoryUsed: TryOnCategory =
    requestedCategory === 'auto' && params.productCategorySlug
      ? mapCategoryFromProductSlug(params.productCategorySlug)
      : requestedCategory;
  const modeUsed: TryOnMode = params.mode || 'balanced';
  const endpoint = getFashnEndpoint();

  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Key ${falKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model_image: modelImage,
        garment_image: garmentImage,
        category: categoryUsed,
        mode: modeUsed,
        garment_photo_type: 'auto',
        output_format: 'jpeg',
      }),
      signal: AbortSignal.timeout(90000),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || /timeout|abort/i.test(err.message));
    throw new FashnError(
      isTimeout
        ? 'FASHN AI virtual try-on timed out. Please try again with a smaller or clearer photo.'
        : 'Unable to reach fal.ai FASHN virtual try-on service.',
      {
        status: isTimeout ? 504 : 502,
        code: isTimeout ? 'timeout' : 'provider_error',
      }
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let detail = '';
    try {
      const parsed = JSON.parse(errText) as { detail?: unknown; message?: string; error?: string };
      if (typeof parsed.detail === 'string') detail = parsed.detail;
      else if (typeof parsed.message === 'string') detail = parsed.message;
      else if (typeof parsed.error === 'string') detail = parsed.error;
    } catch {
      detail = errText.slice(0, 180);
    }

    if (res.status === 401 || res.status === 403) {
      throw new FashnError('fal.ai rejected FAL_KEY. Check that your server-side API key is valid.', {
        status: 502,
        code: 'auth_failed',
      });
    }
    if (res.status === 402 || res.status === 429) {
      throw new FashnError(
        'fal.ai virtual try-on quota or rate limit reached. Please wait or check fal.ai billing credits.',
        {
          status: 429,
          code: 'rate_limited',
        }
      );
    }
    if (res.status === 422 || res.status === 400) {
      throw new FashnError(
        detail || 'FASHN AI could not process these images. Use a clear front-facing photo and garment image.',
        {
          status: 400,
          code: 'invalid_input',
        }
      );
    }
    throw new FashnError(
      detail ? `FASHN AI error (HTTP ${res.status}): ${detail}` : `FASHN AI returned HTTP ${res.status}.`,
      {
        status: 502,
        code: 'provider_error',
      }
    );
  }

  let data: {
    images?: Array<{ url?: string; content_type?: string }>;
    image?: { url?: string; content_type?: string };
  };
  try {
    data = (await res.json()) as typeof data;
  } catch {
    throw new FashnError('FASHN AI returned an unreadable response.', {
      status: 502,
      code: 'provider_error',
    });
  }

  const output = data.images?.[0] || data.image;
  if (!output?.url || typeof output.url !== 'string') {
    throw new FashnError('FASHN AI completed without returning a try-on image.', {
      status: 502,
      code: 'provider_error',
    });
  }

  const resultImageUrl = await persistResultImage(output.url, output.content_type);

  return {
    resultImageUrl,
    categoryUsed,
    modeUsed,
    provider: 'fashn',
    endpoint,
  };
}
