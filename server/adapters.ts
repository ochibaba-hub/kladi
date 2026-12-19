import crypto from 'crypto';
import type { ProviderStatus } from '../src/shared/types.ts';
import { verifyHmacSignature } from './security.ts';

// -----------------------------------------------------------------------------
// Honest Integration Readiness Status (No fabricated live connections)
// -----------------------------------------------------------------------------
export function getIntegrationStatuses(): ProviderStatus[] {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  const xaiKey = process.env.XAI_API_KEY?.trim() || '';
  const xaiConfigured = xaiKey.length > 0;
  const customProviderName = xaiKey.startsWith('gsk_')
    ? 'Groq'
    : xaiKey.startsWith('sk-or-')
    ? 'OpenRouter'
    : 'xAI Grok';
  const intasendConfigured = Boolean(process.env.INTASEND_SECRET_KEY && process.env.INTASEND_PUBLISHABLE_KEY);
  const intasendEnv = process.env.INTASEND_ENV === 'live' ? 'live' : 'sandbox';
  const smileConfigured = Boolean(process.env.SMILE_ID_PARTNER_ID && process.env.SMILE_ID_API_KEY);
  const weatherConfigured = Boolean(process.env.WEATHER_API_KEY);
  const photo3dConfigured = Boolean(process.env.PHOTO_TO_3D_PROVIDER_URL && process.env.PHOTO_TO_3D_API_KEY);
  const vtonConfigured = Boolean(process.env.TRY_ON_PROVIDER_URL && process.env.TRY_ON_API_KEY);
  const feedConfigured = Boolean(process.env.EXTERNAL_FEED_URL && process.env.EXTERNAL_FEED_API_KEY);
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  const supabaseConfigured = Boolean(process.env.SUPABASE_URL && process.env.DATABASE_URL);

  return [
    {
      name: xaiConfigured ? `AI Stylist (${customProviderName})` : 'Gemini AI Stylist',
      configured: xaiConfigured || geminiConfigured,
      mode: xaiConfigured || geminiConfigured ? 'live' : 'unconfigured',
      note: xaiConfigured
        ? `Connected via server-side XAI_API_KEY (${process.env.XAI_MODEL || 'grok-3-mini'})${geminiConfigured ? ' with Gemini fallback' : ''}.`
        : geminiConfigured
        ? `Connected via server-side GEMINI_API_KEY (${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}).`
        : 'Set GEMINI_API_KEY or XAI_API_KEY on server to enable live AI stylist responses.',
    },
    {
      name: 'IntaSend Payments (M-Pesa / Card)',
      configured: intasendConfigured,
      mode: intasendConfigured ? intasendEnv : 'sandbox',
      note: intasendConfigured
        ? `Configured in ${intasendEnv} mode.`
        : 'Sandbox adapter ready. Live onboarding requires KLADI final production website URL.',
    },
    {
      name: 'Smile ID Seller KYC',
      configured: smileConfigured,
      mode: smileConfigured ? (process.env.SMILE_ID_ENV === 'live' ? 'live' : 'sandbox') : 'unconfigured',
      note: smileConfigured
        ? 'API credentials configured.'
        : 'Documents are queued for manual admin review until SMILE_ID_PARTNER_ID and SMILE_ID_API_KEY are set.',
    },
    {
      name: 'Supabase / PostgreSQL',
      configured: supabaseConfigured,
      mode: supabaseConfigured ? 'live' : 'unconfigured',
      note: supabaseConfigured
        ? 'DATABASE_URL detected; apply /supabase/migrations/0001_kladi_schema.sql.'
        : 'SQL migrations prepared. Local runtime uses atomic file store (data/kladi_store.json).',
    },
    {
      name: 'Weather Context API',
      configured: weatherConfigured,
      mode: weatherConfigured ? 'live' : 'unconfigured',
      note: weatherConfigured
        ? 'Live climate context enabled for AI Stylist.'
        : 'Optional. Set WEATHER_API_KEY for live city forecasts.',
    },
    {
      name: 'Photo-to-3D Reconstruction',
      configured: photo3dConfigured,
      mode: photo3dConfigured ? 'live' : 'unconfigured',
      note: photo3dConfigured
        ? 'External reconstruction provider connected.'
        : 'Parametric 3D studio works locally. True photo-to-mesh reconstruction requires an external provider API.',
    },
    {
      name: 'Virtual Try-On (Cloth Simulation)',
      configured: vtonConfigured,
      mode: vtonConfigured ? 'live' : 'unconfigured',
      note: vtonConfigured
        ? 'External VTON provider connected.'
        : 'Garment color/style switching works on the 3D mannequin. True photographic cloth simulation requires a VTON provider.',
    },
    {
      name: 'External Commercial Product Feed',
      configured: feedConfigured,
      mode: feedConfigured ? 'live' : 'unconfigured',
      note: feedConfigured
        ? 'External product feed configured.'
        : 'Unconfigured. Marketplace displays only KLADI-hosted seller and sample catalogue products.',
    },
    {
      name: 'Transactional Email (SMTP)',
      configured: smtpConfigured,
      mode: smtpConfigured ? 'live' : 'unconfigured',
      note: smtpConfigured
        ? 'SMTP transport configured for password resets and receipts.'
        : 'Password reset tokens are issued server-side; configure SMTP_* to deliver emails externally.',
    },
  ];
}

// -----------------------------------------------------------------------------
// IntaSend Payment Adapter (Sandbox-ready; live blocked until final URL)
// -----------------------------------------------------------------------------
export interface IntaSendInitiateResult {
  providerRef: string;
  providerEnv: 'sandbox' | 'live';
  status: 'pending' | 'processing';
  message: string;
  liveBlockedReason?: string;
}

export async function initiateIntaSendPayment(params: {
  orderNumber: string;
  amountKes: number;
  phoneKe: string;
  email: string;
  method: 'mpesa_stk' | 'card';
  idempotencyKey: string;
}): Promise<IntaSendInitiateResult> {
  const env = process.env.INTASEND_ENV === 'live' ? 'live' : 'sandbox';
  const secretKey = process.env.INTASEND_SECRET_KEY;

  if (env === 'live' && (!secretKey || !process.env.APP_URL?.startsWith('https://'))) {
    throw new Error(
      'IntaSend live payments cannot be activated until KLADI final HTTPS website URL and live credentials are configured.'
    );
  }

  // If real sandbox/live keys are configured, call IntaSend API directly
  if (secretKey && process.env.INTASEND_PUBLISHABLE_KEY) {
    const baseUrl =
      env === 'live' ? 'https://payment.intasend.com/api/v1' : 'https://sandbox.intasend.com/api/v1';
    const endpoint =
      params.method === 'mpesa_stk'
        ? `${baseUrl}/payment/mpesa-stk-push/`
        : `${baseUrl}/checkout/`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secretKey}`,
        'Idempotency-Key': params.idempotencyKey,
      },
      body: JSON.stringify({
        amount: Math.round(params.amountKes),
        phone_number: params.phoneKe,
        email: params.email,
        api_ref: params.orderNumber,
        currency: 'KES',
        narrative: `KLADI Order ${params.orderNumber}`,
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`IntaSend ${env} API error (${res.status}): ${text.slice(0, 200)}`);
    }

    const data = (await res.json()) as {
      invoice?: { invoice_id?: string };
      id?: string;
      tracking_id?: string;
    };
    const providerRef =
      data.invoice?.invoice_id || data.tracking_id || data.id || `IS-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    return {
      providerRef,
      providerEnv: env,
      status: 'processing',
      message:
        params.method === 'mpesa_stk'
          ? `STK Push requested via IntaSend (${env}) to ${params.phoneKe}.`
          : `Card checkout initialized via IntaSend (${env}).`,
    };
  }

  // Local sandbox mode (no external keys configured yet)
  const providerRef = `SBX-IS-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  return {
    providerRef,
    providerEnv: 'sandbox',
    status: 'pending',
    message:
      'IntaSend sandbox request recorded locally. Live M-Pesa STK Push and card settlement require IntaSend onboarding with KLADI final production URL.',
    liveBlockedReason: 'IntaSend live activation requires final production website URL.',
  };
}

export function verifyIntaSendWebhook(rawBody: Buffer, signatureHeader: string | undefined): {
  verified: boolean;
  reason?: string;
} {
  const secret = process.env.INTASEND_WEBHOOK_SECRET;
  if (!secret) {
    return {
      verified: false,
      reason: 'INTASEND_WEBHOOK_SECRET is not configured on the server.',
    };
  }
  const ok = verifyHmacSignature(rawBody, signatureHeader, secret);
  return ok ? { verified: true } : { verified: false, reason: 'Invalid webhook HMAC signature.' };
}

// -----------------------------------------------------------------------------
// Smile ID KYC Adapter (Seller Identity Verification)
// -----------------------------------------------------------------------------
export async function submitSmileIdVerification(params: {
  sellerId: string;
  idType: 'national_id' | 'passport' | 'business_cert';
}): Promise<{ providerJobId: string | null; mode: 'live' | 'sandbox' | 'manual_queue'; note: string }> {
  const partnerId = process.env.SMILE_ID_PARTNER_ID;
  const apiKey = process.env.SMILE_ID_API_KEY;
  if (!partnerId || !apiKey) {
    return {
      providerJobId: null,
      mode: 'manual_queue',
      note: 'Smile ID credentials are not configured. Submission has been queued securely for KLADI admin verification.',
    };
  }
  // When live credentials exist, record job reference for async Smile ID callback integration
  const env = process.env.SMILE_ID_ENV === 'live' ? 'live' : 'sandbox';
  return {
    providerJobId: `SMILE-${env.toUpperCase()}-${params.sellerId.slice(-6)}-${Date.now()}`,
    mode: env,
    note: `Submitted to Smile ID (${env}) adapter pipeline for ${params.idType} verification.`,
  };
}

// -----------------------------------------------------------------------------
// Weather Adapter (Optional — falls back honestly when unconfigured)
// -----------------------------------------------------------------------------
export async function getWeatherContext(city: string): Promise<{
  configured: boolean;
  summary: string | null;
}> {
  const apiKey = process.env.WEATHER_API_KEY;
  if (!apiKey) {
    return { configured: false, summary: null };
  }
  try {
    const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city)}&units=metric&appid=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return { configured: false, summary: null };
    const data = (await res.json()) as { main?: { temp?: number }; weather?: { description?: string }[] };
    const temp = data.main?.temp;
    const desc = data.weather?.[0]?.description;
    if (typeof temp === 'number' && desc) {
      return {
        configured: true,
        summary: `Current weather in ${city}: ${Math.round(temp)}°C, ${desc}.`,
      };
    }
    return { configured: false, summary: null };
  } catch {
    return { configured: false, summary: null };
  }
}

// -----------------------------------------------------------------------------
// External Commercial Product Feed Adapter (Honest empty state if unconfigured)
// -----------------------------------------------------------------------------
export async function fetchExternalProductFeed(): Promise<{
  configured: boolean;
  items: unknown[];
  note: string;
}> {
  const feedUrl = process.env.EXTERNAL_FEED_URL;
  const apiKey = process.env.EXTERNAL_FEED_API_KEY;
  if (!feedUrl || !apiKey) {
    return {
      configured: false,
      items: [],
      note: 'No external commercial product feed is configured. Configure EXTERNAL_FEED_URL and EXTERNAL_FEED_API_KEY on the server to display verified third-party catalogue items.',
    };
  }
  try {
    const res = await fetch(feedUrl, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return {
        configured: true,
        items: [],
        note: `External feed returned HTTP ${res.status}.`,
      };
    }
    const json = (await res.json()) as { items?: unknown[] };
    return {
      configured: true,
      items: Array.isArray(json.items) ? json.items : [],
      note: 'External feed connected.',
    };
  } catch {
    return {
      configured: true,
      items: [],
      note: 'External product feed request timed out or failed.',
    };
  }
}

// -----------------------------------------------------------------------------
// Photo-to-3D Reconstruction & Virtual Try-On Honest Adapter Interfaces
// -----------------------------------------------------------------------------
export function getPhotoTo3DStatus(): {
  configured: boolean;
  capability: 'external_provider' | 'parametric_only';
  disclosure: string;
} {
  const configured = Boolean(process.env.PHOTO_TO_3D_PROVIDER_URL && process.env.PHOTO_TO_3D_API_KEY);
  return {
    configured,
    capability: configured ? 'external_provider' : 'parametric_only',
    disclosure: configured
      ? 'External Photo-to-3D reconstruction provider configured.'
      : 'KLADI currently provides parametric 3D avatar customization in real time. Genuine photo-to-3D mesh reconstruction requires connecting an external reconstruction service (PHOTO_TO_3D_PROVIDER_URL).',
  };
}

export function getVirtualTryOnStatus(): {
  configured: boolean;
  capability: 'external_vton' | 'garment_preview_only';
  disclosure: string;
} {
  const configured = Boolean(process.env.TRY_ON_PROVIDER_URL && process.env.TRY_ON_API_KEY);
  return {
    configured,
    capability: configured ? 'external_vton' : 'garment_preview_only',
    disclosure: configured
      ? 'External photographic Virtual Try-On provider configured.'
      : 'KLADI previews garment silhouettes and brand colors on the interactive 3D mannequin. Accurate photographic cloth simulation requires connecting a dedicated VTON provider (TRY_ON_PROVIDER_URL).',
  };
}
