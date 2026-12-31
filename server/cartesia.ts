import type { LanguageCode } from '../src/shared/types.ts';
import { stripMarkdownForSpeech } from './gemini.ts';

type VoiceGender = 'female' | 'male';

const CARTESIA_TTS_BYTES_URL = 'https://api.cartesia.ai/tts/bytes';
const DEFAULT_CARTESIA_MODEL_ID = 'sonic-2';
const DEFAULT_CARTESIA_API_VERSION = '2024-11-13';

export class CartesiaError extends Error {
  status: number;
  code: 'missing_credentials' | 'auth_failed' | 'rate_limited' | 'invalid_input' | 'provider_error' | 'timeout';
  missingEnvVars?: string[];

  constructor(
    message: string,
    opts: {
      status: number;
      code: CartesiaError['code'];
      missingEnvVars?: string[];
    }
  ) {
    super(message);
    this.name = 'CartesiaError';
    this.status = opts.status;
    this.code = opts.code;
    this.missingEnvVars = opts.missingEnvVars;
  }
}

export interface CartesiaStatus {
  configured: boolean;
  hasApiKey: boolean;
  hasFemaleVoiceId: boolean;
  hasMaleVoiceId: boolean;
  modelId: string;
  apiVersion: string;
  missingEnvVars: string[];
  note: string;
}

function getCartesiaApiKey(): string | null {
  const key = process.env.CARTESIA_API_KEY?.trim();
  return key && key.length > 0 ? key : null;
}

function getFemaleVoiceId(): string | null {
  const explicit = process.env.CARTESIA_FEMALE_VOICE_ID?.trim();
  if (explicit) return explicit;
  const fallback = process.env.CARTESIA_VOICE_ID?.trim();
  return fallback || null;
}

function getMaleVoiceId(): string | null {
  const explicit = process.env.CARTESIA_MALE_VOICE_ID?.trim();
  return explicit || null;
}

function getModelId(): string {
  return process.env.CARTESIA_MODEL_ID?.trim() || DEFAULT_CARTESIA_MODEL_ID;
}

function getApiVersion(): string {
  return process.env.CARTESIA_API_VERSION?.trim() || DEFAULT_CARTESIA_API_VERSION;
}

export function getCartesiaStatus(): CartesiaStatus {
  const hasApiKey = Boolean(getCartesiaApiKey());
  const hasFemaleVoiceId = Boolean(getFemaleVoiceId());
  const hasMaleVoiceId = Boolean(getMaleVoiceId());
  const modelId = getModelId();
  const apiVersion = getApiVersion();

  const missingEnvVars: string[] = [];
  if (!hasApiKey) missingEnvVars.push('CARTESIA_API_KEY');
  if (!hasFemaleVoiceId) missingEnvVars.push('CARTESIA_FEMALE_VOICE_ID');

  const configured = hasApiKey && (hasFemaleVoiceId || hasMaleVoiceId);

  let note: string;
  if (!hasApiKey && !hasFemaleVoiceId && !hasMaleVoiceId) {
    note =
      'Unconfigured. Set CARTESIA_API_KEY and CARTESIA_FEMALE_VOICE_ID (plus optional CARTESIA_MALE_VOICE_ID) on the server.';
  } else if (!hasApiKey) {
    note = 'Missing server-side CARTESIA_API_KEY.';
  } else if (!hasFemaleVoiceId && !hasMaleVoiceId) {
    note = 'CARTESIA_API_KEY is set, but CARTESIA_FEMALE_VOICE_ID (or CARTESIA_VOICE_ID) and CARTESIA_MALE_VOICE_ID are missing.';
  } else if (!hasFemaleVoiceId) {
    note = 'Male Cartesia voice configured, but CARTESIA_FEMALE_VOICE_ID is still missing.';
  } else if (!hasMaleVoiceId) {
    note = `Cartesia ${modelId} female voice configured. Add CARTESIA_MALE_VOICE_ID to enable the male stylist voice.`;
  } else {
    note = `Cartesia ${modelId} configured for both female and male stylist voices.`;
  }

  return {
    configured,
    hasApiKey,
    hasFemaleVoiceId,
    hasMaleVoiceId,
    modelId,
    apiVersion,
    missingEnvVars,
    note,
  };
}

export interface CartesiaSpeechResult {
  wavBuffer: Buffer;
  mimeType: 'audio/wav';
  voiceId: string;
  modelId: string;
  provider: 'cartesia';
}

export async function synthesizeCartesiaSpeech(params: {
  text: string;
  voiceGender: VoiceGender;
  language: LanguageCode;
}): Promise<CartesiaSpeechResult> {
  const apiKey = getCartesiaApiKey();
  if (!apiKey) {
    throw new CartesiaError(
      'Cartesia voice synthesis is not configured. Set CARTESIA_API_KEY on the server.',
      {
        status: 503,
        code: 'missing_credentials',
        missingEnvVars: ['CARTESIA_API_KEY'],
      }
    );
  }

  const voiceId =
    params.voiceGender === 'male' ? getMaleVoiceId() : getFemaleVoiceId();

  if (!voiceId) {
    const missing =
      params.voiceGender === 'male'
        ? ['CARTESIA_MALE_VOICE_ID']
        : ['CARTESIA_FEMALE_VOICE_ID'];
    throw new CartesiaError(
      `Cartesia ${params.voiceGender} voice ID is not configured. Set ${missing[0]} on the server.`,
      {
        status: 503,
        code: 'missing_credentials',
        missingEnvVars: missing,
      }
    );
  }

  const transcript = stripMarkdownForSpeech(params.text).slice(0, 1400).trim();
  if (!transcript) {
    throw new CartesiaError('No speakable text provided for Cartesia synthesis.', {
      status: 400,
      code: 'invalid_input',
    });
  }

  const modelId = getModelId();
  const apiVersion = getApiVersion();

  let res: Response;
  try {
    res = await fetch(CARTESIA_TTS_BYTES_URL, {
      method: 'POST',
      headers: {
        'X-API-Key': apiKey,
        'Cartesia-Version': apiVersion,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model_id: modelId,
        transcript,
        voice: {
          mode: 'id',
          id: voiceId,
        },
        language: params.language === 'sw' ? 'en' : 'en',
        output_format: {
          container: 'wav',
          encoding: 'pcm_s16le',
          sample_rate: 24000,
        },
      }),
      signal: AbortSignal.timeout(25000),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || /timeout|abort/i.test(err.message));
    throw new CartesiaError(
      isTimeout
        ? 'Cartesia voice request timed out. Please try again.'
        : 'Unable to reach Cartesia TTS service.',
      {
        status: isTimeout ? 504 : 502,
        code: isTimeout ? 'timeout' : 'provider_error',
      }
    );
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) {
      throw new CartesiaError('Cartesia rejected CARTESIA_API_KEY. Verify your server-side API key.', {
        status: 502,
        code: 'auth_failed',
      });
    }
    if (res.status === 402 || res.status === 429) {
      throw new CartesiaError('Cartesia voice quota or rate limit reached.', {
        status: 429,
        code: 'rate_limited',
      });
    }
    if (res.status === 404) {
      throw new CartesiaError(
        `Cartesia could not find the configured ${params.voiceGender} voice ID. Verify the voice ID env var.`,
        {
          status: 502,
          code: 'invalid_input',
        }
      );
    }
    throw new CartesiaError(
      `Cartesia TTS failed (HTTP ${res.status})${errText ? `: ${errText.slice(0, 160)}` : '.'}`,
      {
        status: 502,
        code: 'provider_error',
      }
    );
  }

  const audioArrayBuffer = await res.arrayBuffer();
  const wavBuffer = Buffer.from(audioArrayBuffer);
  if (wavBuffer.length < 100) {
    throw new CartesiaError('Cartesia returned an empty audio response.', {
      status: 502,
      code: 'provider_error',
    });
  }

  return {
    wavBuffer,
    mimeType: 'audio/wav',
    voiceId,
    modelId,
    provider: 'cartesia',
  };
}
