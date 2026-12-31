import type { LanguageCode } from '../src/shared/types.ts';
import { stripMarkdownForSpeech } from './gemini.ts';

export interface VoicePipelineStatus {
  mode: 'external_optional';
  whisper: {
    configured: boolean;
    endpointSet: boolean;
    languages: string[];
    note: string;
  };
  kokoro: {
    configured: boolean;
    endpointSet: boolean;
    femaleVoice: string;
    maleVoice: string;
    languages: string[];
    note: string;
  };
  legacyCartesiaOptional: boolean;
}

export function getVoicePipelineStatus(): VoicePipelineStatus {
  const whisperUrl = process.env.WHISPER_STT_URL?.trim() || '';
  const kokoroUrl = process.env.KOKORO_TTS_URL?.trim() || '';
  const femaleVoice = process.env.KOKORO_FEMALE_VOICE?.trim() || 'af_heart';
  const maleVoice = process.env.KOKORO_MALE_VOICE?.trim() || 'am_adam';

  return {
    mode: 'external_optional',
    whisper: {
      configured: Boolean(whisperUrl),
      endpointSet: Boolean(whisperUrl),
      languages: ['en', 'sw'],
      note: whisperUrl
        ? 'External Whisper STT endpoint configured for English and Kiswahili.'
        : 'Unconfigured. Host Whisper separately and set WHISPER_STT_URL (plus optional WHISPER_STT_API_KEY) on the server.',
    },
    kokoro: {
      configured: Boolean(kokoroUrl),
      endpointSet: Boolean(kokoroUrl),
      femaleVoice,
      maleVoice,
      languages: ['en'],
      note: kokoroUrl
        ? 'External Kokoro TTS endpoint configured for sentence-chunked English speech (Kiswahili support depends on deployed voice pack).'
        : 'Unconfigured. Host Kokoro TTS separately and set KOKORO_TTS_URL (plus optional KOKORO_TTS_API_KEY) on the server. Fly.io web container does not run local TTS inference.',
    },
    legacyCartesiaOptional: Boolean(process.env.CARTESIA_API_KEY?.trim()),
  };
}

/**
 * Splits stylist reply text into natural sentence-sized chunks for low-latency
 * streaming playback and clean barge-in interruption.
 */
export function splitIntoSpeechChunks(text: string): string[] {
  const cleaned = stripMarkdownForSpeech(text);
  if (!cleaned) return [];
  return cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function synthesizeKokoroSpeech(params: {
  text: string;
  voiceGender: 'female' | 'male';
  language: LanguageCode;
}): Promise<{ audioBuffer: Buffer; mimeType: string; voice: string; latencyMs: number }> {
  const baseUrl = process.env.KOKORO_TTS_URL?.trim();
  if (!baseUrl) {
    const err = new Error(
      'Kokoro TTS service is not configured. Set server-side KOKORO_TTS_URL to enable self-hosted speech synthesis.'
    );
    (err as { status?: number }).status = 503;
    throw err;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error('Invalid protocol');
    }
  } catch {
    const err = new Error('KOKORO_TTS_URL must be a valid http(s) endpoint.');
    (err as { status?: number }).status = 500;
    throw err;
  }

  const voice =
    params.voiceGender === 'male'
      ? process.env.KOKORO_MALE_VOICE?.trim() || 'am_adam'
      : process.env.KOKORO_FEMALE_VOICE?.trim() || 'af_heart';
  const apiKey = process.env.KOKORO_TTS_API_KEY?.trim();
  const startedAt = Date.now();

  const res = await fetch(parsedUrl.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      input: stripMarkdownForSpeech(params.text).slice(0, 1200),
      voice,
      response_format: 'wav',
      language: params.language,
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    const err = new Error(`Kokoro TTS service returned HTTP ${res.status}.`);
    (err as { status?: number }).status = 502;
    throw err;
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 64) {
    const err = new Error('Kokoro TTS service returned empty audio.');
    (err as { status?: number }).status = 502;
    throw err;
  }

  return {
    audioBuffer: buf,
    mimeType: res.headers.get('content-type') || 'audio/wav',
    voice,
    latencyMs: Date.now() - startedAt,
  };
}

export async function transcribeWithWhisper(params: {
  audioBase64: string;
  mimeType: string;
  language?: LanguageCode;
}): Promise<{ text: string; latencyMs: number }> {
  const baseUrl = process.env.WHISPER_STT_URL?.trim();
  if (!baseUrl) {
    const err = new Error(
      'Whisper STT service is not configured. Set server-side WHISPER_STT_URL to enable self-hosted speech recognition.'
    );
    (err as { status?: number }).status = 503;
    throw err;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(baseUrl);
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error('Invalid protocol');
    }
  } catch {
    const err = new Error('WHISPER_STT_URL must be a valid http(s) endpoint.');
    (err as { status?: number }).status = 500;
    throw err;
  }

  const apiKey = process.env.WHISPER_STT_API_KEY?.trim();
  const cleanB64 = params.audioBase64.includes(',')
    ? params.audioBase64.split(',')[1] || ''
    : params.audioBase64;
  const audioBytes = Buffer.from(cleanB64, 'base64');
  const form = new FormData();
  form.append('file', new Blob([audioBytes], { type: params.mimeType }), 'speech.webm');
  form.append('model', 'whisper-1');
  if (params.language) form.append('language', params.language);

  const startedAt = Date.now();
  const res = await fetch(parsedUrl.toString(), {
    method: 'POST',
    headers: {
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: form,
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    const err = new Error(`Whisper STT service returned HTTP ${res.status}.`);
    (err as { status?: number }).status = 502;
    throw err;
  }

  const data = (await res.json()) as { text?: string };
  return {
    text: (data.text || '').trim(),
    latencyMs: Date.now() - startedAt,
  };
}
