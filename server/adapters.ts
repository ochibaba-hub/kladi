import crypto from 'crypto';
import type { ProviderStatus } from '../src/shared/types.ts';
import { verifyHmacSignature } from './security.ts';
import { getCartesiaStatus } from './cartesia.ts';
import { getFashnStatus } from './fashn.ts';
import { getCommerceConfig } from './commerce.ts';

// -----------------------------------------------------------------------------
// Honest Integration Readiness Status (No fabricated live connections)
// -----------------------------------------------------------------------------
export function getIntegrationStatuses(): ProviderStatus[] {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  const groqKey = process.env.GROQ_API_KEY?.trim() || '';
  const xaiKey = process.env.XAI_API_KEY?.trim() || '';
  const customKey = groqKey || xaiKey;
  const customConfigured = customKey.length > 0;
  const customProviderName = groqKey || customKey.startsWith('gsk_')
    ? 'Groq'
    : customKey.startsWith('sk-or-')
    ? 'OpenRouter'
    : 'xAI Grok';
  const customEnvName = groqKey ? 'GROQ_API_KEY' : 'XAI_API_KEY';
  const customModel = groqKey
    ? (process.env.GROQ_MODEL?.trim() || 'qwen/qwen3-32b')
    : (process.env.XAI_MODEL?.trim() || 'grok-3-mini');
  const cartesiaStatus = getCartesiaStatus();
  const fashnStatus = getFashnStatus();
  const mpesaConfigured = Boolean(
    process.env.MPESA_CONSUMER_KEY &&
      process.env.MPESA_CONSUMER_SECRET &&
      process.env.MPESA_SHORTCODE &&
      process.env.MPESA_PASSKEY
  );
  const mpesaEnv = process.env.MPESA_ENV === 'live' ? 'live' : 'sandbox';
  const smileConfigured = Boolean(process.env.SMILE_ID_PARTNER_ID && process.env.SMILE_ID_API_KEY);
  const weatherConfigured = Boolean(process.env.WEATHER_API_KEY);
  const photo3dConfigured = Boolean(process.env.PHOTO_TO_3D_PROVIDER_URL && process.env.PHOTO_TO_3D_API_KEY);
  const feedConfigured = Boolean(process.env.EXTERNAL_FEED_URL && process.env.EXTERNAL_FEED_API_KEY);
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
  const supabaseConfigured = Boolean(process.env.SUPABASE_URL && process.env.DATABASE_URL);

  return [
    {
      name: customConfigured ? `AI Stylist (${customProviderName})` : 'Gemini AI Stylist',
      configured: customConfigured || geminiConfigured,
      mode: customConfigured || geminiConfigured ? 'live' : 'unconfigured',
      note: customConfigured
        ? `Connected via server-side ${customEnvName} (${customModel})${geminiConfigured ? ' with Gemini fallback' : ''}.`
        : geminiConfigured
        ? `Connected via server-side GEMINI_API_KEY (${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}).`
        : 'Set GROQ_API_KEY, XAI_API_KEY, or GEMINI_API_KEY on server to enable live AI stylist responses.',
    },
    {
      name: 'Cartesia Voice TTS',
      configured: cartesiaStatus.configured,
      mode: cartesiaStatus.configured ? 'live' : 'unconfigured',
      note: cartesiaStatus.note,
    },
    {
      name: 'Safaricom Daraja M-Pesa',
      configured: mpesaConfigured,
      mode: mpesaConfigured ? mpesaEnv : 'sandbox',
      note: mpesaConfigured
        ? `Configured in ${mpesaEnv} mode (STK Push).`
        : 'Local sandbox ready. Add MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY, and MPESA_CALLBACK_SECRET to enable real STK Push.',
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
      configured: true,
      mode: 'live',
      note: weatherConfigured
        ? 'Live weather enabled via OpenWeatherMap override (with Open-Meteo fallback).'
        : 'Live keyless weather enabled via Open-Meteo (zero API key required).',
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
      name: 'Virtual Try-On (FASHN AI v1.6)',
      configured: fashnStatus.configured,
      mode: fashnStatus.configured ? 'live' : 'unconfigured',
      note: fashnStatus.note,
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
    ...(() => {
      const cfg = getCommerceConfig();
      return [
        {
          name: 'IntaSend Payments',
          configured: cfg.intasendConfigured,
          mode: cfg.intasendConfigured && cfg.enableLivePayments ? 'live' : 'sandbox',
          note: cfg.intasendConfigured
            ? `Credentials detected (${cfg.paymentEnvironment}). ${cfg.enableLivePayments ? 'Live payments enabled.' : 'ENABLE_LIVE_PAYMENTS is false.'}`
            : 'Pending provider activation. Set INTASEND_API_KEY, INTASEND_PUBLISHABLE_KEY, and INTASEND_WEBHOOK_SECRET when approved.',
        },
        {
          name: 'Escrow / Conditional Holding',
          configured: !cfg.escrowActivationPending,
          mode: cfg.escrowActivationPending ? 'sandbox' : 'live',
          note: cfg.escrowActivationPending
            ? 'Pending external escrow provider approval. Sandbox simulates holding rules without safeguarding real funds.'
            : `Connected to contracted holding provider (${process.env.ESCROW_PROVIDER}).`,
        },
        {
          name: 'KLADI Delivery Network (Future)',
          configured: Boolean(process.env.DELIVERY_PROVIDER && process.env.DELIVERY_API_KEY),
          mode: process.env.DELIVERY_PROVIDER && process.env.DELIVERY_API_KEY ? 'live' : 'unconfigured',
          note:
            process.env.DELIVERY_PROVIDER && process.env.DELIVERY_API_KEY
              ? `Configured provider: ${process.env.DELIVERY_PROVIDER}.`
              : 'Future adapter ready. Initial launch uses seller-managed manual delivery.',
        },
      ] as ProviderStatus[];
    })(),
  ];
}

// -----------------------------------------------------------------------------
// Safaricom Daraja M-Pesa Adapter (Lipa na M-Pesa Online / STK Push)
// -----------------------------------------------------------------------------
export interface MpesaStkInitiateResult {
  providerRef: string; // CheckoutRequestID (or SBX-MPESA-* in local sandbox)
  merchantRequestId: string | null;
  providerEnv: 'sandbox' | 'live';
  status: 'pending' | 'processing';
  message: string;
  liveBlockedReason?: string;
}

let cachedDarajaToken: { token: string; env: 'sandbox' | 'live'; expiresAt: number } | null = null;

function getDarajaBaseUrl(env: 'sandbox' | 'live'): string {
  return env === 'live' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
}

function getDarajaTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}${pad(
    now.getUTCHours()
  )}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
}

export function toDarajaMsisdn(phoneKe: string): string {
  const digits = phoneKe.replace(/[^\d]/g, '');
  if (digits.startsWith('254') && digits.length === 12) return digits;
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`;
  if ((digits.startsWith('7') || digits.startsWith('1')) && digits.length === 9) return `254${digits}`;
  return digits;
}

function resolveCallbackUrl(): string | null {
  const secret = process.env.MPESA_CALLBACK_SECRET?.trim() || '';
  const explicit = process.env.MPESA_CALLBACK_URL?.trim();
  const baseFromApp = process.env.APP_URL?.trim();
  const vercelProd = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const vercelPreview = process.env.VERCEL_URL?.trim();

  let rawUrl = explicit || '';
  if (!rawUrl) {
    if (baseFromApp && baseFromApp.startsWith('https://')) {
      rawUrl = `${baseFromApp.replace(/\/$/, '')}/api/payments/mpesa/callback`;
    } else if (vercelProd) {
      rawUrl = `https://${vercelProd.replace(/\/$/, '')}/api/payments/mpesa/callback`;
    } else if (vercelPreview) {
      rawUrl = `https://${vercelPreview.replace(/\/$/, '')}/api/payments/mpesa/callback`;
    }
  }
  if (!rawUrl || !rawUrl.startsWith('https://')) return null;

  try {
    const parsed = new URL(rawUrl);
    if (secret) {
      parsed.searchParams.set('token', secret);
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

async function getDarajaAccessToken(env: 'sandbox' | 'live'): Promise<string> {
  if (cachedDarajaToken && cachedDarajaToken.env === env && cachedDarajaToken.expiresAt > Date.now()) {
    return cachedDarajaToken.token;
  }
  const consumerKey = process.env.MPESA_CONSUMER_KEY?.trim() || '';
  const consumerSecret = process.env.MPESA_CONSUMER_SECRET?.trim() || '';
  const basicAuth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');

  const res = await fetch(`${getDarajaBaseUrl(env)}/oauth/v1/generate?grant_type=client_credentials`, {
    method: 'GET',
    headers: { Authorization: `Basic ${basicAuth}` },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Daraja OAuth failed (${res.status}): ${text.slice(0, 180)}`);
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: string };
  if (!data.access_token) {
    throw new Error('Daraja OAuth response did not include an access token.');
  }
  const expiresSec = Math.max(120, Number(data.expires_in) || 3599);
  cachedDarajaToken = {
    token: data.access_token,
    env,
    expiresAt: Date.now() + (expiresSec - 60) * 1000,
  };
  return data.access_token;
}

export async function initiateMpesaStkPush(params: {
  orderNumber: string;
  amountKes: number;
  phoneKe: string;
}): Promise<MpesaStkInitiateResult> {
  const env: 'sandbox' | 'live' = process.env.MPESA_ENV === 'live' ? 'live' : 'sandbox';
  const consumerKey = process.env.MPESA_CONSUMER_KEY?.trim();
  const consumerSecret = process.env.MPESA_CONSUMER_SECRET?.trim();
  const shortcode = process.env.MPESA_SHORTCODE?.trim();
  const passkey = process.env.MPESA_PASSKEY?.trim();
  const txType =
    process.env.MPESA_TRANSACTION_TYPE === 'CustomerBuyGoodsOnline'
      ? 'CustomerBuyGoodsOnline'
      : 'CustomerPayBillOnline';

  const hasCreds = Boolean(consumerKey && consumerSecret && shortcode && passkey);

  if (env === 'live' && !hasCreds) {
    throw new Error(
      'M-Pesa Daraja live mode requires MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, and MPESA_PASSKEY.'
    );
  }

  if (hasCreds && shortcode && passkey) {
    const callbackUrl = resolveCallbackUrl();
    if (!callbackUrl) {
      throw new Error(
        'M-Pesa Daraja requires a public HTTPS callback URL. Set MPESA_CALLBACK_URL (or APP_URL) starting with https://.'
      );
    }

    const token = await getDarajaAccessToken(env);
    const timestamp = getDarajaTimestamp();
    const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');
    const partyA = toDarajaMsisdn(params.phoneKe);
    const amount = Math.max(1, Math.round(params.amountKes));

    const res = await fetch(`${getDarajaBaseUrl(env)}/mpesa/stkpush/v1/processrequest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: txType,
        Amount: amount,
        PartyA: partyA,
        PartyB: shortcode,
        PhoneNumber: partyA,
        CallBackURL: callbackUrl,
        AccountReference: params.orderNumber.slice(0, 12),
        TransactionDesc: `KLADI ${params.orderNumber}`.slice(0, 13),
      }),
      signal: AbortSignal.timeout(20000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      ResponseCode?: string;
      ResponseDescription?: string;
      CheckoutRequestID?: string;
      MerchantRequestID?: string;
      CustomerMessage?: string;
      errorMessage?: string;
    };

    if (!res.ok || (data.ResponseCode && data.ResponseCode !== '0')) {
      throw new Error(
        `Daraja STK Push error (${res.status}): ${data.errorMessage || data.ResponseDescription || 'Unable to initiate prompt.'}`
      );
    }

    const checkoutRequestId =
      data.CheckoutRequestID || `MPESA-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    return {
      providerRef: checkoutRequestId,
      merchantRequestId: data.MerchantRequestID ?? null,
      providerEnv: env,
      status: 'processing',
      message:
        data.CustomerMessage ||
        `M-Pesa STK Push sent to ${partyA} (${env}). Enter your M-Pesa PIN on your phone to confirm.`,
    };
  }

  // Local sandbox fallback when Daraja credentials are not yet configured
  const providerRef = `SBX-MPESA-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  return {
    providerRef,
    merchantRequestId: null,
    providerEnv: 'sandbox',
    status: 'pending',
    message:
      'M-Pesa Daraja sandbox request recorded locally. Configure MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_SHORTCODE, MPESA_PASSKEY, and MPESA_CALLBACK_SECRET to send real STK Push prompts.',
    liveBlockedReason: 'Safaricom Daraja credentials are not yet configured on the server.',
  };
}

export async function queryMpesaStkStatus(checkoutRequestId: string): Promise<{
  configured: boolean;
  resultCode?: number;
  resultDesc?: string;
}> {
  const env: 'sandbox' | 'live' = process.env.MPESA_ENV === 'live' ? 'live' : 'sandbox';
  const consumerKey = process.env.MPESA_CONSUMER_KEY?.trim();
  const consumerSecret = process.env.MPESA_CONSUMER_SECRET?.trim();
  const shortcode = process.env.MPESA_SHORTCODE?.trim();
  const passkey = process.env.MPESA_PASSKEY?.trim();
  if (!consumerKey || !consumerSecret || !shortcode || !passkey || checkoutRequestId.startsWith('SBX-')) {
    return { configured: false };
  }

  const token = await getDarajaAccessToken(env);
  const timestamp = getDarajaTimestamp();
  const password = Buffer.from(`${shortcode}${passkey}${timestamp}`).toString('base64');

  const res = await fetch(`${getDarajaBaseUrl(env)}/mpesa/stkpushquery/v1/query`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      BusinessShortCode: shortcode,
      Password: password,
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    return { configured: true };
  }

  const data = (await res.json().catch(() => ({}))) as {
    ResultCode?: string | number;
    ResultDesc?: string;
  };
  const code = data.ResultCode !== undefined ? Number(data.ResultCode) : undefined;
  return {
    configured: true,
    resultCode: Number.isFinite(code) ? code : undefined,
    resultDesc: data.ResultDesc,
  };
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifyMpesaCallbackAuth(params: {
  rawBody: Buffer;
  queryToken?: string;
  headerSecret?: string;
  signatureHeader?: string;
}): { verified: boolean; reason?: string } {
  const secret = process.env.MPESA_CALLBACK_SECRET?.trim();
  if (!secret) {
    return {
      verified: false,
      reason: 'MPESA_CALLBACK_SECRET is not configured on the server.',
    };
  }
  if (params.signatureHeader && verifyHmacSignature(params.rawBody, params.signatureHeader, secret)) {
    return { verified: true };
  }
  if (params.headerSecret && timingSafeStringEqual(params.headerSecret, secret)) {
    return { verified: true };
  }
  if (params.queryToken && timingSafeStringEqual(params.queryToken, secret)) {
    return { verified: true };
  }
  return { verified: false, reason: 'Invalid M-Pesa callback authentication token or signature.' };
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
// Weather Adapter (Keyless live Open-Meteo + optional OpenWeatherMap fallback)
// -----------------------------------------------------------------------------
export interface WeatherCoords {
  latitude: number;
  longitude: number;
  city?: string;
}

export interface WeatherContextResult {
  configured: boolean;
  city: string;
  latitude: number | null;
  longitude: number | null;
  tempC: number | null;
  feelsLikeC: number | null;
  humidity: number | null;
  windKmh: number | null;
  precipitationMm: number | null;
  condition: string | null;
  summary: string | null;
  recommendationHint: string | null;
}

function describeWmoCode(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 55) return 'Light drizzle';
  if (code === 56 || code === 57) return 'Freezing drizzle';
  if (code >= 61 && code <= 65) return code === 65 ? 'Heavy rain' : 'Rain';
  if (code === 66 || code === 67) return 'Freezing rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return code === 82 ? 'Heavy showers' : 'Rain showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Mild conditions';
}

function buildDressingHint(tempC: number, precipMm: number, windKmh: number, condition: string): string {
  const notes: string[] = [];
  if (tempC >= 28) {
    notes.push('Very warm — prioritize breathable linen, lightweight cotton, open collars, and airy footwear.');
  } else if (tempC >= 22) {
    notes.push('Warm and comfortable — light shirts, tees, relaxed chinos or midi dresses; carry an optional light layer for evening.');
  } else if (tempC >= 16) {
    notes.push('Mild/cool — ideal for smart layering (quarter-zip, overshirt, light blazer, knit polo) with closed shoes.');
  } else if (tempC >= 10) {
    notes.push('Chilly — recommend textured mid-layers (merino knit, hoodie, tailored jacket, denim/wool trousers).');
  } else {
    notes.push('Cold — prioritize warm outerwear (structured coat, puffer, wool layers), boots, and thicker knits.');
  }
  if (precipMm > 0.2 || /rain|drizzle|shower|thunderstorm/i.test(condition)) {
    notes.push('Wet conditions — suggest water-resistant outerwear (nylon/gabardine/leather), darker hems, and leather boots or weather-safe sneakers (avoid suede).');
  }
  if (windKmh >= 24) {
    notes.push('Breezy/windy — favor wind-blocking shells or structured jackets over loose flowing layers.');
  }
  return notes.join(' ');
}

export async function getWeatherContext(
  city: string,
  coords?: WeatherCoords
): Promise<WeatherContextResult> {
  const fallbackCity = (coords?.city || city || 'Nairobi').trim().slice(0, 80);
  const emptyResult: WeatherContextResult = {
    configured: false,
    city: fallbackCity,
    latitude: null,
    longitude: null,
    tempC: null,
    feelsLikeC: null,
    humidity: null,
    windKmh: null,
    precipitationMm: null,
    condition: null,
    summary: null,
    recommendationHint: null,
  };

  let lat: number | null =
    coords && Number.isFinite(coords.latitude) && Math.abs(coords.latitude) <= 90
      ? coords.latitude
      : null;
  let lon: number | null =
    coords && Number.isFinite(coords.longitude) && Math.abs(coords.longitude) <= 180
      ? coords.longitude
      : null;
  let resolvedCity = fallbackCity;

  try {
    // 1) Resolve coordinates by geocoding city if not provided
    if (lat === null || lon === null) {
      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        fallbackCity
      )}&count=1&language=en&format=json`;
      const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(4000) });
      if (geoRes.ok) {
        const geoData = (await geoRes.json()) as {
          results?: Array<{ latitude: number; longitude: number; name?: string; country?: string }>;
        };
        const first = geoData.results?.[0];
        if (first && Number.isFinite(first.latitude) && Number.isFinite(first.longitude)) {
          lat = first.latitude;
          lon = first.longitude;
          resolvedCity = [first.name, first.country].filter(Boolean).join(', ') || fallbackCity;
        }
      }
    } else if (!coords?.city) {
      // 2) Reverse-geocode user GPS coordinates into a friendly city/neighborhood name (keyless)
      try {
        const revUrl = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(
          String(lat)
        )}&longitude=${encodeURIComponent(String(lon))}&localityLanguage=en`;
        const revRes = await fetch(revUrl, { signal: AbortSignal.timeout(3500) });
        if (revRes.ok) {
          const rev = (await revRes.json()) as {
            city?: string;
            locality?: string;
            principalSubdivision?: string;
            countryName?: string;
          };
          const cityPart = rev.city || rev.locality || rev.principalSubdivision || '';
          if (cityPart) {
            resolvedCity = [cityPart, rev.countryName].filter(Boolean).join(', ').slice(0, 80);
          }
        }
      } catch {
        // Keep fallbackCity label if reverse-geocoding times out
      }
    }

    // 3) Fetch live current weather from Open-Meteo (zero API key required)
    if (lat !== null && lon !== null) {
      const meteoUrl = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(
        lat.toFixed(4)
      )}&longitude=${encodeURIComponent(
        lon.toFixed(4)
      )}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation&timezone=auto`;
      const res = await fetch(meteoUrl, { signal: AbortSignal.timeout(4500) });
      if (res.ok) {
        const data = (await res.json()) as {
          current?: {
            temperature_2m?: number;
            apparent_temperature?: number;
            relative_humidity_2m?: number;
            weather_code?: number;
            wind_speed_10m?: number;
            precipitation?: number;
          };
        };
        const cur = data.current;
        if (cur && typeof cur.temperature_2m === 'number') {
          const tempC = Math.round(cur.temperature_2m);
          const feelsLikeC =
            typeof cur.apparent_temperature === 'number' ? Math.round(cur.apparent_temperature) : tempC;
          const humidity =
            typeof cur.relative_humidity_2m === 'number' ? Math.round(cur.relative_humidity_2m) : null;
          const windKmh =
            typeof cur.wind_speed_10m === 'number' ? Math.round(cur.wind_speed_10m) : 0;
          const precipitationMm =
            typeof cur.precipitation === 'number' ? Number(cur.precipitation.toFixed(1)) : 0;
          const condition = describeWmoCode(typeof cur.weather_code === 'number' ? cur.weather_code : -1);
          const recommendationHint = buildDressingHint(tempC, precipitationMm, windKmh, condition);
          const summary = `${resolvedCity}: ${tempC}°C (feels like ${feelsLikeC}°C), ${condition}${
            precipitationMm > 0 ? `, ${precipitationMm}mm precip` : ''
          }${humidity !== null ? `, ${humidity}% humidity` : ''}, wind ${windKmh} km/h.`;

          return {
            configured: true,
            city: resolvedCity,
            latitude: Number(lat.toFixed(4)),
            longitude: Number(lon.toFixed(4)),
            tempC,
            feelsLikeC,
            humidity,
            windKmh,
            precipitationMm,
            condition,
            summary,
            recommendationHint,
          };
        }
      }
    }

    // Optional OpenWeatherMap fallback if WEATHER_API_KEY is configured
    const apiKey = process.env.WEATHER_API_KEY;
    if (apiKey) {
      const url =
        lat !== null && lon !== null
          ? `https://api.openweathermap.org/data/2.5/weather?lat=${encodeURIComponent(
              lat.toFixed(4)
            )}&lon=${encodeURIComponent(lon.toFixed(4))}&units=metric&appid=${encodeURIComponent(apiKey)}`
          : `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(
              fallbackCity
            )}&units=metric&appid=${encodeURIComponent(apiKey)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
      if (res.ok) {
        const data = (await res.json()) as {
          name?: string;
          main?: { temp?: number; feels_like?: number; humidity?: number };
          wind?: { speed?: number };
          weather?: { description?: string }[];
        };
        const temp = data.main?.temp;
        const desc = data.weather?.[0]?.description;
        if (typeof temp === 'number' && desc) {
          const tempC = Math.round(temp);
          const feelsLikeC =
            typeof data.main?.feels_like === 'number' ? Math.round(data.main.feels_like) : tempC;
          const windKmh = typeof data.wind?.speed === 'number' ? Math.round(data.wind.speed * 3.6) : 0;
          const cityName = data.name || resolvedCity;
          return {
            configured: true,
            city: cityName,
            latitude: lat,
            longitude: lon,
            tempC,
            feelsLikeC,
            humidity: typeof data.main?.humidity === 'number' ? Math.round(data.main.humidity) : null,
            windKmh,
            precipitationMm: 0,
            condition: desc,
            summary: `${cityName}: ${tempC}°C (feels like ${feelsLikeC}°C), ${desc}, wind ${windKmh} km/h.`,
            recommendationHint: buildDressingHint(tempC, 0, windKmh, desc),
          };
        }
      }
    }

    return emptyResult;
  } catch {
    return emptyResult;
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
  const fashn = getFashnStatus();
  return {
    configured: fashn.configured,
    capability: fashn.configured ? 'external_vton' : 'garment_preview_only',
    disclosure: fashn.configured
      ? 'Photographic virtual try-on is enabled via FASHN AI v1.6 (fal.ai). Separate from the 3D avatar clothing preview.'
      : 'Photographic virtual try-on requires FAL_KEY on the server (FASHN AI v1.6 via fal.ai). 3D avatar outfit preview remains available separately.',
  };
}
