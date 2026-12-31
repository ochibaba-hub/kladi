import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import {
  AudioLines,
  Camera,
  Check,
  ChevronDown,
  CloudSun,
  EyeOff,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Plus,
  ScanSearch,
  Send,
  Settings2,
  Shirt,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type {
  FashionAnalysisResult,
  LanguageCode,
  ProductRecord,
  StylistConfig,
  StylistConversation,
  StylistMessage,
} from '../shared/types';
import { formatKes } from '../shared/validation';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { ProductImage } from '../components/Layout';
import FashionAnalysisViewer from '../components/FashionAnalysisViewer';
import { MorphingGlassPopover } from '../components/LiquidGlass';
import { StylePulsePlayer, WeavingPulse, type StylePulseState } from '../components/KladiAnimations';
import { KLADI_EASE, KLADI_SPRINGS } from '../lib/motion';

type VoiceGender = 'female' | 'male';
type VoiceCallStatus = 'idle' | 'listening' | 'thinking' | 'speaking';

interface SpeechRecognitionResultItem {
  isFinal?: boolean;
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultItem>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous?: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e?: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

const VOICE_OPTIONS: Record<VoiceGender, { defaultVoice: 'Kore' | 'Charon'; altVoice: 'Zephyr' | 'Puck'; label: string }> = {
  female: { defaultVoice: 'Kore', altVoice: 'Zephyr', label: 'Female' },
  male: { defaultVoice: 'Charon', altVoice: 'Puck', label: 'Male' },
};

function stripMarkdownForBrowserVoice(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export default function StylistPage() {
  const { user } = useAuth();
  const { toast, setPendingAvatarOutfitPatch } = useCart();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [config, setConfig] = useState<StylistConfig | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<StylistMessage[]>([]);
  const [recommendedMap, setRecommendedMap] = useState<Record<string, ProductRecord[]>>({});
  const [weatherNoteMap, setWeatherNoteMap] = useState<Record<string, string>>({});
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [incognito, setIncognito] = useState(false);
  const [draft, setDraft] = useState('');
  const [imagePreview, setImagePreview] = useState<{ base64: string; mime: string; name: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [weatherInfo, setWeatherInfo] = useState<{
    city: string;
    latitude: number;
    longitude: number;
    tempC: number;
    condition: string;
    summary: string;
  } | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [showLocPopover, setShowLocPopover] = useState(false);
  const [manualCity, setManualCity] = useState('');

  // Human-like Voice Conversation State
  const [voiceGender, setVoiceGender] = useState<VoiceGender>(() => {
    try {
      const saved = localStorage.getItem('kladi_stylist_voice_gender');
      return saved === 'male' ? 'male' : 'female';
    } catch {
      return 'female';
    }
  });
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);
  const [voiceCallStatus, setVoiceCallStatus] = useState<VoiceCallStatus>('idle');
  const [voiceShowingLook, setVoiceShowingLook] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [lastSpokenReply, setLastSpokenReply] = useState('');
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [ttsLoadingId, setTtsLoadingId] = useState<string | null>(null);
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const [voiceEngineNotice, setVoiceEngineNotice] = useState<string | null>(null);

  // Interactive Fashion Photo Analysis State (pins + scanning animation)
  const [analysisEntry, setAnalysisEntry] = useState<{
    imageSrc: string;
    result: FashionAnalysisResult | null;
    loading: boolean;
    stageMessage: string;
    error: string | null;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const skipNextFetchRef = useRef<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const analysisAbortRef = useRef<AbortController | null>(null);
  const analysisReqIdRef = useRef(0);
  const lastAnalysisInputRef = useRef<{ base64: string; mime: string; name: string } | null>(null);
  const voiceCallOpenRef = useRef(false);
  const voiceGenderRef = useRef<VoiceGender>(voiceGender);
  const languageRef = useRef<LanguageCode>(language);
  const sendingRef = useRef(false);
  const handleVoiceSubmitRef = useRef<(transcript: string) => void>(() => {});
  const startCallListeningRef = useRef<() => void>(() => {});

  useEffect(() => {
    voiceCallOpenRef.current = voiceCallOpen;
  }, [voiceCallOpen]);
  useEffect(() => {
    voiceGenderRef.current = voiceGender;
  }, [voiceGender]);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);
  useEffect(() => {
    sendingRef.current = sending;
  }, [sending]);

  const stopAllSpeech = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMsgId(null);
    setTtsLoadingId(null);
    if (voiceCallOpenRef.current && !sendingRef.current) {
      setVoiceCallStatus('idle');
    }
  }, []);

  const stopRecognition = useCallback(() => {
    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // ignore already stopped
      }
      recognitionRef.current = null;
    }
    setListening(false);
  }, []);

  const speakText = useCallback(
    async (
      text: string,
      msgId: string,
      opts?: {
        gender?: VoiceGender;
        onFinished?: () => void;
      }
    ) => {
      const gender = opts?.gender ?? voiceGenderRef.current;
      const lang = languageRef.current;
      stopAllSpeech();
      setVoiceEngineNotice(null);
      setTtsLoadingId(msgId);
      if (voiceCallOpenRef.current) {
        setVoiceCallStatus('speaking');
      }

      const controller = new AbortController();
      ttsAbortRef.current = controller;

      try {
        const res = await fetch('/api/stylist/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          signal: controller.signal,
          body: JSON.stringify({
            text: text.slice(0, 1400),
            voiceGender: gender,
            language: lang,
          }),
        });

        if (!res.ok) {
          let errMsg = 'Cartesia neural voice is unavailable.';
          try {
            const payload = (await res.json()) as { error?: string; missingEnvVars?: string[] };
            if (payload?.error) errMsg = payload.error;
            if (Array.isArray(payload?.missingEnvVars) && payload.missingEnvVars.length > 0) {
              errMsg = `${errMsg} (Missing: ${payload.missingEnvVars.join(', ')})`;
            }
          } catch {
            // ignore non-json error
          }
          if (controller.signal.aborted) return;
          setTtsLoadingId(null);
          setSpeakingMsgId(null);
          setVoiceEngineNotice(errMsg);
          if (voiceCallOpenRef.current) {
            setVoiceCallStatus('idle');
          }
          opts?.onFinished?.();
          return;
        }

        const blob = await res.blob();
        if (controller.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;

        setTtsLoadingId(null);
        setSpeakingMsgId(msgId);

        audio.onended = () => {
          if (audioUrlRef.current === url) {
            URL.revokeObjectURL(url);
            audioUrlRef.current = null;
          }
          audioRef.current = null;
          setSpeakingMsgId(null);
          opts?.onFinished?.();
        };
        audio.onerror = () => {
          if (audioUrlRef.current === url) {
            URL.revokeObjectURL(url);
            audioUrlRef.current = null;
          }
          audioRef.current = null;
          setSpeakingMsgId(null);
          setVoiceEngineNotice('Cartesia audio playback failed. Please try again.');
          if (voiceCallOpenRef.current) {
            setVoiceCallStatus('idle');
          }
          opts?.onFinished?.();
        };

        await audio.play();
      } catch (err) {
        if (controller.signal.aborted) return;
        setTtsLoadingId(null);
        setSpeakingMsgId(null);
        const msg = err instanceof Error ? err.message : 'Unable to reach Cartesia voice service.';
        setVoiceEngineNotice(msg);
        if (voiceCallOpenRef.current) {
          setVoiceCallStatus('idle');
        }
        opts?.onFinished?.();
      }
    },
    [stopAllSpeech]
  );

  const handleChangeVoiceGender = (next: VoiceGender) => {
    setVoiceGender(next);
    voiceGenderRef.current = next;
    try {
      localStorage.setItem('kladi_stylist_voice_gender', next);
    } catch {
      // ignore storage errors
    }
    if (user) {
      apiFetch<{ config: StylistConfig }>('/api/stylist/config', {
        method: 'PATCH',
        json: { voiceGender: next },
      })
        .then((res) => setConfig(res.config))
        .catch(() => {});
    }
  };

  const handlePreviewVoice = async (gender: VoiceGender) => {
    setPreviewingVoice(true);
    const sample =
      language === 'sw'
        ? gender === 'male'
          ? 'Habari! Mimi ni mshauri wako wa mitindo wa KLADI. Niambie unatoka kwenda wapi leo nikupangie vazi zuri.'
          : 'Mambo! Mimi ni mshauri wako wa mitindo wa KLADI. Leo ungependa kuvaa nini? Tuchague pamoja!'
        : gender === 'male'
        ? "Hey! I'm your KLADI personal stylist. Tell me where you're headed today and we'll put together a sharp look."
        : "Hey! I'm your KLADI personal stylist. Tell me what you're in the mood to wear today and we'll build the look together.";
    try {
      await speakText(sample, 'preview', {
        gender,
        onFinished: () => setPreviewingVoice(false),
      });
    } finally {
      setTimeout(() => setPreviewingVoice(false), 400);
    }
  };

  const fetchWeatherByCoords = async (latitude: number, longitude: number, city?: string) => {
    setLocLoading(true);
    try {
      const qs = new URLSearchParams({
        lat: String(latitude),
        lon: String(longitude),
        ...(city ? { city } : {}),
      });
      const data = await apiFetch<{
        configured: boolean;
        city: string;
        latitude: number | null;
        longitude: number | null;
        tempC: number | null;
        condition: string | null;
        summary: string | null;
      }>(`/api/weather?${qs.toString()}`);
      if (data.configured && data.tempC !== null && data.latitude !== null && data.longitude !== null) {
        const info = {
          city: data.city,
          latitude: data.latitude,
          longitude: data.longitude,
          tempC: data.tempC,
          condition: data.condition || 'Mild',
          summary: data.summary || `${data.city}: ${data.tempC}°C`,
        };
        setWeatherInfo(info);
        try {
          localStorage.setItem(
            'kladi_stylist_location',
            JSON.stringify({ latitude: info.latitude, longitude: info.longitude, city: info.city })
          );
        } catch {
          // ignore storage quota errors
        }
        return info;
      }
      return null;
    } catch {
      return null;
    } finally {
      setLocLoading(false);
    }
  };

  const fetchWeatherByCity = async (city: string) => {
    const clean = city.trim();
    if (clean.length < 2) return;
    setLocLoading(true);
    try {
      const data = await apiFetch<{
        configured: boolean;
        city: string;
        latitude: number | null;
        longitude: number | null;
        tempC: number | null;
        condition: string | null;
        summary: string | null;
      }>(`/api/weather?city=${encodeURIComponent(clean)}`);
      if (data.configured && data.tempC !== null && data.latitude !== null && data.longitude !== null) {
        const info = {
          city: data.city,
          latitude: data.latitude,
          longitude: data.longitude,
          tempC: data.tempC,
          condition: data.condition || 'Mild',
          summary: data.summary || `${data.city}: ${data.tempC}°C`,
        };
        setWeatherInfo(info);
        setShowLocPopover(false);
        setManualCity('');
        try {
          localStorage.setItem(
            'kladi_stylist_location',
            JSON.stringify({ latitude: info.latitude, longitude: info.longitude, city: info.city })
          );
        } catch {
          // ignore storage errors
        }
        toast(`Weather updated for ${info.city} (${info.tempC}°C).`, 'success');
      } else {
        toast('Could not find live weather for that city.', 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to look up city weather.', 'error');
    } finally {
      setLocLoading(false);
    }
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setShowLocPopover(true);
      toast('Location is unavailable in this browser — enter a city instead.', 'info');
      return;
    }
    setLocLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const info = await fetchWeatherByCoords(pos.coords.latitude, pos.coords.longitude);
        if (info) {
          setShowLocPopover(false);
          toast(`Using ${info.city} (${info.tempC}°C, ${info.condition}).`, 'success');
        } else {
          toast('Could not fetch live weather for your location.', 'error');
        }
      },
      () => {
        setLocLoading(false);
        setShowLocPopover(true);
        toast('Location access denied — enter your city below for weather-aware outfits.', 'info');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 }
    );
  };

  useEffect(() => {
    try {
      const raw = localStorage.getItem('kladi_stylist_location');
      if (raw) {
        const saved = JSON.parse(raw) as { latitude?: number; longitude?: number; city?: string };
        if (typeof saved.latitude === 'number' && typeof saved.longitude === 'number') {
          void fetchWeatherByCoords(saved.latitude, saved.longitude, saved.city);
        }
      }
    } catch {
      // ignore invalid cache
    }
  }, []);

  const loadConfig = () => {
    if (!user) return;
    apiFetch<{ config: StylistConfig }>('/api/stylist/config')
      .then((d) => {
        setConfig(d.config);
        setLanguage(d.config.language);
        if (d.config.voiceGender === 'male' || d.config.voiceGender === 'female') {
          setVoiceGender(d.config.voiceGender);
          voiceGenderRef.current = d.config.voiceGender;
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadConfig();
  }, [user]);

  const openConversation = async (id: string) => {
    if (!user) return;
    setIncognito(false);
    setActiveConvId(id);
    setErrorMsg(null);
    try {
      const data = await apiFetch<{ conversation: StylistConversation; messages: StylistMessage[] }>(
        `/api/stylist/conversations/${id}`
      );
      setMessages(data.messages);
      setLanguage(data.conversation.language);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load conversation.', 'error');
    }
  };

  const startNewChat = () => {
    stopAllSpeech();
    stopRecognition();
    setVoiceCallOpen(false);
    setActiveConvId(null);
    setMessages([]);
    setErrorMsg(null);
    setImagePreview(null);
    setAnalysisEntry(null);
    if (searchParams.get('chat')) {
      setSearchParams({}, { replace: true });
    }
  };

  useEffect(() => {
    const chatId = searchParams.get('chat');
    if (chatId && chatId === skipNextFetchRef.current) {
      skipNextFetchRef.current = null;
      return;
    }
    if (chatId && user && chatId !== activeConvId) {
      openConversation(chatId);
    }
  }, [searchParams, user]);

  useEffect(() => {
    const onNewChat = () => startNewChat();
    const onDeleted = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string }>).detail;
      if (detail?.id && detail.id === activeConvId) {
        startNewChat();
      }
    };
    window.addEventListener('kladi:new-chat', onNewChat);
    window.addEventListener('kladi:conversation-deleted', onDeleted);
    return () => {
      window.removeEventListener('kladi:new-chat', onNewChat);
      window.removeEventListener('kladi:conversation-deleted', onDeleted);
    };
  }, [activeConvId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    return () => {
      stopRecognition();
      stopAllSpeech();
    };
  }, [stopAllSpeech, stopRecognition]);

  const handleSaveConfig = async (patch: Partial<StylistConfig>) => {
    try {
      const res = await apiFetch<{ config: StylistConfig }>('/api/stylist/config', {
        method: 'PATCH',
        json: patch,
      });
      setConfig(res.config);
      toast('Stylist preferences updated.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not update preferences.', 'error');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast('Please choose a JPEG, PNG, or WebP image.', 'error');
      return;
    }
    if (file.size > 3_500_000) {
      toast('Image must be smaller than 3.5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImagePreview({ base64: reader.result, mime: file.type, name: file.name });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const runOutfitAnalysis = async (current: { base64: string; mime: string; name: string }) => {
    analysisAbortRef.current?.abort();
    const controller = new AbortController();
    analysisAbortRef.current = controller;
    const reqId = ++analysisReqIdRef.current;
    lastAnalysisInputRef.current = current;

    setAnalysisEntry({
      imageSrc: current.base64,
      result: null,
      loading: true,
      stageMessage: 'KLADI is examining your outfit...',
      error: null,
    });

    try {
      const res = await fetch('/api/stylist/analyze-photo/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        signal: controller.signal,
        body: JSON.stringify({
          imageBase64: current.base64,
          imageMimeType: current.mime,
          language: languageRef.current,
        }),
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errPayload.error || 'Photo styling analysis is unavailable.');
      }

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('text/event-stream') || !res.body) {
        const json = (await res.json()) as { analysis: FashionAnalysisResult };
        if (analysisReqIdRef.current !== reqId) return;
        setAnalysisEntry({
          imageSrc: current.base64,
          result: json.analysis,
          loading: false,
          stageMessage: '',
          error: null,
        });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let finalResult: FashionAnalysisResult | null = null;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (analysisReqIdRef.current !== reqId) {
          void reader.cancel().catch(() => {});
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop() || '';
        for (const chunk of parts) {
          const eventMatch = chunk.match(/^event:\s*(.+)$/m);
          const dataMatch = chunk.match(/^data:\s*(.+)$/m);
          if (!eventMatch || !dataMatch) continue;
          const evType = eventMatch[1]!.trim();
          const payload = JSON.parse(dataMatch[1]!) as {
            message?: string;
            analysis?: FashionAnalysisResult;
            error?: string;
          };
          if (evType === 'stage' && payload.message) {
            setAnalysisEntry((prev) =>
              prev && analysisReqIdRef.current === reqId
                ? { ...prev, stageMessage: payload.message! }
                : prev
            );
          } else if (evType === 'result' && payload.analysis) {
            finalResult = payload.analysis;
            setAnalysisEntry({
              imageSrc: current.base64,
              result: payload.analysis,
              loading: false,
              stageMessage: '',
              error: null,
            });
          } else if (evType === 'error') {
            throw new Error(payload.error || 'Photo styling analysis failed.');
          }
        }
      }

      if (!finalResult && analysisReqIdRef.current === reqId) {
        throw new Error('Analysis stream ended without a result.');
      }
    } catch (err) {
      if (controller.signal.aborted || analysisReqIdRef.current !== reqId) return;
      const msg = err instanceof Error ? err.message : 'Unable to analyze outfit photo.';
      setAnalysisEntry({
        imageSrc: current.base64,
        result: null,
        loading: false,
        stageMessage: '',
        error: msg,
      });
    }
  };

  const handleAnalyzeOutfit = async () => {
    if (!imagePreview || analysisEntry?.loading) return;
    if (!user) {
      toast('Sign in to run deep outfit analysis and garment pin identification.', 'info');
      return;
    }

    const current = imagePreview;
    setImagePreview(null);
    await runOutfitAnalysis(current);
  };

  const sendMessage = useCallback(
    async (textRaw: string, opts?: { voiceMode?: boolean; autoSpeak?: boolean }) => {
      const text = textRaw.trim();
      if (!text || sendingRef.current) return;

      setSending(true);
      sendingRef.current = true;
      setErrorMsg(null);
      if (opts?.voiceMode) {
        setVoiceCallStatus('thinking');
      }

      const localTempId = `tmp_${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: localTempId,
          conversationId: activeConvId || (user ? 'new' : 'guest'),
          role: 'user',
          content: text,
          recommendedProductIds: [],
          createdAt: new Date().toISOString(),
        },
      ]);
      setDraft('');
      const attach = opts?.voiceMode ? null : imagePreview;
      if (!opts?.voiceMode) setImagePreview(null);

      const transientHistory =
        !user || incognito
          ? messages.slice(-8).map((m) => ({
              role: m.role,
              content: m.content.slice(0, 1800),
            }))
          : undefined;

      try {
        const res = await apiFetch<{
          conversation?: StylistConversation;
          userMessage: StylistMessage;
          assistantMessage: StylistMessage;
          recommendedProducts: ProductRecord[];
          weatherNote?: string | null;
        }>('/api/stylist/chat', {
          method: 'POST',
          json: {
            conversationId: user && !incognito ? activeConvId || undefined : undefined,
            message: text,
            language: languageRef.current,
            incognito: !user ? true : incognito,
            voiceMode: Boolean(opts?.voiceMode),
            voiceGender: voiceGenderRef.current,
            history: transientHistory,
            location: weatherInfo
              ? {
                  latitude: weatherInfo.latitude,
                  longitude: weatherInfo.longitude,
                  city: weatherInfo.city,
                }
              : undefined,
            imageBase64: attach?.base64,
            imageMimeType: attach?.mime,
          },
        });
        if (res.conversation && user && !incognito) {
          skipNextFetchRef.current = res.conversation.id;
          setActiveConvId(res.conversation.id);
          setSearchParams({ chat: res.conversation.id }, { replace: true });
          window.dispatchEvent(new CustomEvent('kladi:recents-updated'));
        }
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== localTempId),
          res.userMessage,
          res.assistantMessage,
        ]);
        if (res.recommendedProducts?.length > 0) {
          setRecommendedMap((prev) => ({
            ...prev,
            [res.assistantMessage.id]: res.recommendedProducts,
          }));
          if (opts?.voiceMode) {
            setVoiceShowingLook(true);
          }
        } else if (opts?.voiceMode) {
          setVoiceShowingLook(false);
        }
        if (res.weatherNote) {
          setWeatherNoteMap((prev) => ({
            ...prev,
            [res.assistantMessage.id]: res.weatherNote!,
          }));
        }

        if (opts?.autoSpeak) {
          setLastSpokenReply(res.assistantMessage.content);
          void speakText(res.assistantMessage.content, res.assistantMessage.id, {
            gender: voiceGenderRef.current,
            onFinished: () => {
              if (voiceCallOpenRef.current) {
                setTimeout(() => {
                  if (voiceCallOpenRef.current && !sendingRef.current) {
                    setVoiceShowingLook(false);
                    startCallListeningRef.current();
                  }
                }, res.recommendedProducts?.length > 0 ? 1800 : 260);
              }
            },
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach AI stylist.';
        setErrorMsg(msg);
        setMessages((prev) => prev.filter((m) => m.id !== localTempId));
        if (!opts?.voiceMode) {
          setDraft(text);
        } else {
          setVoiceCallStatus('idle');
          toast(msg, 'error');
        }
      } finally {
        setSending(false);
        sendingRef.current = false;
      }
    },
    [activeConvId, imagePreview, incognito, messages, setSearchParams, speakText, toast, user, weatherInfo]
  );

  handleVoiceSubmitRef.current = (transcript: string) => {
    void sendMessage(transcript, { voiceMode: true, autoSpeak: true });
  };

  const startCallListening = useCallback(() => {
    if (!voiceCallOpenRef.current || sendingRef.current) return;
    stopAllSpeech();
    stopRecognition();

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceCallStatus('idle');
      toast('Live microphone recognition is unavailable in this browser — type below or click play on replies.', 'info');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = languageRef.current === 'sw' ? 'sw-KE' : 'en-KE';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;

      let finalText = '';
      setLiveTranscript('');
      setVoiceCallStatus('listening');
      setListening(true);

      rec.onresult = (event) => {
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const r = event.results[i];
          const t = r?.[0]?.transcript || '';
          if (r?.isFinal) finalText += `${t} `;
          else interim += t;
        }
        setLiveTranscript((finalText + interim).trim());
      };

      rec.onerror = (ev) => {
        setListening(false);
        recognitionRef.current = null;
        if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          setVoiceCallStatus('idle');
          toast('Microphone access was denied. Enable mic permission to talk hands-free.', 'error');
          return;
        }
        if (voiceCallOpenRef.current && !sendingRef.current) {
          setVoiceCallStatus('idle');
        }
      };

      rec.onend = () => {
        setListening(false);
        recognitionRef.current = null;
        const clean = finalText.trim();
        if (voiceCallOpenRef.current && clean.length > 0 && !sendingRef.current) {
          setLiveTranscript(clean);
          handleVoiceSubmitRef.current(clean);
        } else if (voiceCallOpenRef.current && !sendingRef.current) {
          setVoiceCallStatus('idle');
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setListening(false);
      setVoiceCallStatus('idle');
      toast('Could not start voice conversation microphone.', 'error');
    }
  }, [stopAllSpeech, stopRecognition, toast]);

  startCallListeningRef.current = startCallListening;

  const openVoiceConversation = () => {
    stopAllSpeech();
    stopRecognition();
    setVoiceShowingLook(false);
    setVoiceCallOpen(true);
    voiceCallOpenRef.current = true;
    setLiveTranscript('');
    setLastSpokenReply('');
    setVoiceEngineNotice(null);
    setTimeout(() => {
      if (voiceCallOpenRef.current) {
        startCallListening();
      }
    }, 120);
  };

  const closeVoiceConversation = () => {
    voiceCallOpenRef.current = false;
    setVoiceCallOpen(false);
    setVoiceCallStatus('idle');
    setVoiceShowingLook(false);
    setLiveTranscript('');
    stopRecognition();
    stopAllSpeech();
  };

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRec) {
      toast('Voice input is not supported in this browser.', 'info');
      return;
    }
    try {
      const rec = new SpeechRec();
      rec.lang = language === 'sw' ? 'sw-KE' : 'en-KE';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setDraft((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setListening(false);
        toast('Could not capture voice input. Please type your message.', 'error');
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
      toast('Could not start microphone.', 'error');
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!draft.trim() || sending) return;
    await sendMessage(draft, { voiceMode: false, autoSpeak: false });
  };

  const handleTryOn = (product: ProductRecord) => {
    const cat = product.categorySlug;
    const rawColor = (product.colors?.[0] || '').trim();
    const colorMap: Record<string, string> = {
      feldgrau: '#3A4B41',
      wheat: '#E6CFA7',
      espresso: '#3D2B22',
      charcoal: '#2B302D',
      black: '#1A1E1C',
      white: '#F7F5EF',
      ivory: '#F5EFE3',
      olive: '#4E5B49',
      navy: '#263447',
      beige: '#D9C5A3',
      brown: '#5C3D28',
    };
    const hex = /^#[0-9a-fA-F]{6}$/.test(rawColor)
      ? rawColor
      : colorMap[rawColor.toLowerCase()] || '#3A4B41';
    const patch: Record<string, string> = {};
    if (cat === 'outerwear') {
      patch.outerwear = 'blazer';
      patch.outerwearColor = hex;
    } else if (cat === 'tops' || cat === 'knitwear') {
      patch.innerTop = cat === 'knitwear' ? 'sweater' : 'shirt';
      patch.innerTopColor = hex;
    } else if (cat === 'trousers') {
      patch.bottom = 'trousers';
      patch.bottomColor = hex;
      patch.dress = 'none';
    } else if (cat === 'dresses') {
      patch.dress = 'midi_dress';
      patch.dressColor = hex;
    } else if (cat === 'footwear') {
      patch.shoes = 'boots';
      patch.shoeColor = hex;
    } else {
      patch.innerTop = 'shirt';
      patch.innerTopColor = hex;
    }
    setPendingAvatarOutfitPatch(patch);
    navigate('/avatar');
  };

  const activeStylistName = config?.stylistName || (voiceGender === 'male' ? 'Amani' : 'Nia');

  const renderComposer = (centered: boolean) => (
    <form
      onSubmit={handleSend}
      className={centered ? 'w-full max-w-[600px] mx-auto px-4' : 'w-full max-w-[740px] mx-auto px-4'}
    >
      {imagePreview && (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 bg-[#F7F5EF]/95 border border-[#C9B896] text-[#222B26] px-3 py-1.5 rounded-full text-xs shadow-sm">
            <img
              src={imagePreview.base64}
              alt="Preview"
              className="w-5 h-5 rounded-full object-cover border border-[#DDD8CB]"
            />
            <span className="truncate max-w-[180px]">{imagePreview.name}</span>
            <button
              type="button"
              onClick={() => setImagePreview(null)}
              className="hover:text-[#6F2929]"
              aria-label="Remove attached image"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => void handleAnalyzeOutfit()}
            disabled={Boolean(analysisEntry?.loading)}
            className="inline-flex items-center gap-1.5 bg-[#3A4B41] text-[#E6CFA7] hover:bg-[#2B3830] px-3.5 py-1.5 rounded-full text-xs font-medium shadow-sm disabled:opacity-60 transition-colors"
            title="Identify garments, brands, history, and interactive clothing pins"
          >
            <ScanSearch className="w-3.5 h-3.5" />
            Analyze Outfit
          </button>
        </div>
      )}

      <div className="flex items-center gap-1.5 kladi-glass-medium rounded-full px-3 py-1.5 focus-within:ring-2 focus-within:ring-[#3A4B41]/25 transition-all">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileChange}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handleFileChange}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-8 h-8 rounded-full flex items-center justify-center text-[#3A4B41] hover:bg-[#E6CFA7]/50 transition-colors shrink-0"
          title="Attach outfit photograph"
          aria-label="Attach outfit photograph"
        >
          <Plus className="w-4 h-4 stroke-[2]" />
        </button>
        <button
          type="button"
          onClick={() => cameraInputRef.current?.click()}
          className="w-8 h-8 rounded-full flex items-center justify-center text-[#3A4B41] hover:bg-[#E6CFA7]/50 transition-colors shrink-0"
          title="Take outfit photo with camera"
          aria-label="Take outfit photo with camera"
        >
          <Camera className="w-4 h-4" />
        </button>

        <input
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            if (errorMsg) setErrorMsg(null);
          }}
          placeholder={language === 'sw' ? 'Uliza Kladi' : 'Ask Kladi'}
          className="flex-1 min-w-0 bg-transparent border-0 outline-none focus:ring-0 text-[14px] text-[#222B26] placeholder:text-[#5C584D] py-1.5"
          aria-label="Ask Kladi"
          autoComplete="off"
        />

        <button
          type="button"
          onClick={toggleVoiceInput}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors shrink-0 ${
            listening
              ? 'bg-[#6F2929] text-white'
              : 'text-[#3A4B41]/80 hover:bg-[#E6CFA7]/50 hover:text-[#3A4B41]'
          }`}
          title={listening ? 'Stop dictating' : 'Dictate message'}
          aria-label={listening ? 'Stop dictating' : 'Dictate message'}
        >
          {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        {draft.trim() || sending ? (
          <button
            type="submit"
            disabled={sending}
            className="w-9 h-9 rounded-full bg-[#3A4B41] text-[#E6CFA7] flex items-center justify-center hover:bg-[#2B3830] disabled:opacity-60 transition-colors shrink-0 shadow-sm"
            title={sending ? 'Sending...' : 'Send message'}
            aria-label={sending ? 'Sending message' : 'Send message'}
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          </button>
        ) : (
          <button
            type="button"
            onClick={openVoiceConversation}
            className="w-9 h-9 rounded-full bg-[#3A4B41] text-[#E6CFA7] flex items-center justify-center hover:bg-[#2B3830] transition-colors shrink-0 shadow-sm"
            title={`Start live voice conversation (${VOICE_OPTIONS[voiceGender].label} voice)`}
            aria-label="Start live voice conversation"
          >
            <AudioLines className="w-4 h-4" />
          </button>
        )}
      </div>
    </form>
  );

  return (
    <div
      className="relative h-full w-full flex flex-col overflow-hidden"
      style={{
        background: 'linear-gradient(125deg, #F5EFE3 0%, #EADAB9 54%, #E1C896 100%)',
      }}
    >
      {/* Top-Left Location & Live Weather Morphing Glass Popover */}
      <div className="absolute top-3.5 left-4 z-20 flex items-center gap-1.5">
        <MorphingGlassPopover
          open={showLocPopover}
          onOpenChange={setShowLocPopover}
          layoutId="kladi-stylist-loc-morph"
          align="left"
          tier="deep"
          tone="wheat"
          title="Location & Weather"
          triggerAriaLabel="Location and weather outfit settings"
          triggerClassName="rounded-full px-3 py-1.5 text-[11px] font-medium text-[#3A4B41] inline-flex items-center gap-1.5 hover:bg-[#FBF6EA]/85 transition-colors"
          popoverClassName="w-72 rounded-2xl p-3.5 space-y-2.5 text-xs"
          trigger={
            <>
              {locLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : weatherInfo ? (
                <CloudSun className="w-3.5 h-3.5" />
              ) : (
                <MapPin className="w-3.5 h-3.5" />
              )}
              <span className="max-w-[160px] sm:max-w-[200px] truncate">
                {weatherInfo
                  ? `${weatherInfo.city} · ${weatherInfo.tempC}°C`
                  : locLoading
                  ? 'Locating...'
                  : 'Use my location'}
              </span>
            </>
          }
        >
          {weatherInfo && (
            <p className="text-[11px] text-[#5C655F] leading-snug bg-white/80 border border-[#E5DEC9] rounded-lg px-2.5 py-2">
              {weatherInfo.summary}
            </p>
          )}
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={locLoading}
            className="w-full bg-[#3A4B41] text-[#E6CFA7] rounded-lg py-1.5 text-[11px] font-medium hover:bg-[#2B3830] inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
          >
            <MapPin className="w-3 h-3" /> Detect my current location
          </button>
          <div className="flex gap-1.5 pt-1 border-t border-[#E5DEC9]">
            <input
              type="text"
              value={manualCity}
              onChange={(e) => setManualCity(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void fetchWeatherByCity(manualCity);
                }
              }}
              placeholder="Or enter city (e.g. Mombasa)"
              className="flex-1 min-w-0 border border-[#DDD8CB] rounded-lg px-2.5 py-1.5 bg-white/90 text-[11px]"
            />
            <button
              type="button"
              onClick={() => void fetchWeatherByCity(manualCity)}
              disabled={locLoading || manualCity.trim().length < 2}
              className="px-2.5 py-1.5 rounded-lg border border-[#3A4B41] text-[#3A4B41] text-[11px] font-medium hover:bg-[#EFECE3] disabled:opacity-50 cursor-pointer"
            >
              Set
            </button>
          </div>
          {weatherInfo && (
            <button
              type="button"
              onClick={() => {
                setWeatherInfo(null);
                setShowLocPopover(false);
                try {
                  localStorage.removeItem('kladi_stylist_location');
                } catch {
                  // ignore
                }
              }}
              className="text-[10.5px] text-[#6F2929] hover:underline cursor-pointer"
            >
              Clear saved location
            </button>
          )}
        </MorphingGlassPopover>
      </div>

      {/* Top-Right Controls: Voice Gender Toggle + Talk + EN/SW + Persona + Incognito */}
      <div className="absolute top-3.5 right-4 z-20 flex items-center gap-1.5">
        <div
          data-glass-tone="wheat"
          className="hidden sm:inline-flex items-center kladi-glass-light kladi-refract rounded-full p-0.5 text-[10.5px] font-medium"
          role="group"
          aria-label="Stylist voice gender"
        >
          {(['female', 'male'] as VoiceGender[]).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => handleChangeVoiceGender(g)}
              className={`relative px-2.5 py-1 rounded-full transition-colors cursor-pointer ${
                voiceGender === g ? 'text-[#E6CFA7]' : 'text-[#3A4B41]/80 hover:text-[#222B26]'
              }`}
              title={`Switch stylist voice to ${g}`}
            >
              {voiceGender === g && (
                <motion.span
                  layoutId="stylist-voice-gender-pill"
                  transition={KLADI_SPRINGS.tab}
                  className="absolute inset-0 rounded-full bg-[#3A4B41] shadow-sm"
                />
              )}
              <span className="relative z-10">{g === 'female' ? 'Female' : 'Male'}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={openVoiceConversation}
          className="bg-[#3A4B41] text-[#E6CFA7] hover:bg-[#2B3830] rounded-full px-3 py-1.5 text-[11px] font-medium inline-flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
          title="Start live voice conversation"
        >
          <PhoneCall className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Voice Chat</span>
        </button>

        <MorphingGlassPopover
          open={langMenuOpen}
          onOpenChange={setLangMenuOpen}
          layoutId="kladi-stylist-lang-morph"
          align="right"
          tier="deep"
          tone="wheat"
          title="Language"
          triggerAriaLabel="Conversation language"
          triggerClassName="rounded-full px-2.5 py-1.5 text-[11px] font-medium text-[#3A4B41] inline-flex items-center gap-1 hover:bg-[#FBF6EA]/85 transition-colors"
          popoverClassName="w-40 rounded-2xl p-2 space-y-1 text-xs"
          trigger={
            <>
              <span>{language.toUpperCase()}</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </>
          }
        >
          {(
            [
              ['en', 'English (EN)'],
              ['sw', 'Kiswahili (SW)'],
            ] as Array<[LanguageCode, string]>
          ).map(([code, label]) => (
            <button
              key={code}
              type="button"
              onClick={() => {
                setLanguage(code);
                setLangMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-[11.5px] transition-colors cursor-pointer ${
                language === code
                  ? 'bg-[#3A4B41] text-[#E6CFA7] font-medium'
                  : 'text-[#3A4B41] hover:bg-[#EFECE3]/80'
              }`}
            >
              <span>{label}</span>
              {language === code && <Check className="w-3.5 h-3.5" />}
            </button>
          ))}
        </MorphingGlassPopover>

        {user && config && (
          <MorphingGlassPopover
            open={showConfig}
            onOpenChange={setShowConfig}
            layoutId="kladi-stylist-config-morph"
            align="right"
            tier="deep"
            tone="wheat"
            title="Stylist Persona & Voice"
            triggerAriaLabel="Stylist persona and voice settings"
            triggerClassName={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
              showConfig
                ? 'bg-[#3A4B41] text-[#E6CFA7]'
                : 'text-[#3A4B41] hover:bg-[#FBF6EA]/85'
            }`}
            popoverClassName="w-76 rounded-2xl p-4 space-y-3 text-xs"
            trigger={<Settings2 className="w-3.5 h-3.5" />}
          >
            <div>
              <label className="block text-[#5C655F] mb-1">Stylist Name</label>
              <input
                defaultValue={config.stylistName}
                onBlur={(e) => handleSaveConfig({ stylistName: e.target.value })}
                className="w-full border border-[#DDD8CB] rounded-lg px-2.5 py-1.5 bg-white/90"
              />
            </div>
            <div className="space-y-1.5 border-t border-[#E5DEC9] pt-2.5">
              <label className="block text-[#5C655F]">Human Voice</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(['female', 'male'] as VoiceGender[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => handleChangeVoiceGender(g)}
                    className={`py-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                      voiceGender === g
                        ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]'
                        : 'bg-white/90 text-[#3A4B41] border-[#DDD8CB] hover:border-[#3A4B41]'
                    }`}
                  >
                    {g === 'female' ? 'Female (Kore)' : 'Male (Charon)'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void handlePreviewVoice(voiceGender)}
                disabled={previewingVoice}
                className="w-full border border-[#3A4B41]/40 text-[#3A4B41] hover:bg-[#EFECE3] rounded-lg py-1.5 text-[11px] inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
              >
                {previewingVoice ? <Loader2 className="w-3 h-3 animate-spin" /> : <Volume2 className="w-3 h-3" />}
                Preview {voiceGender} voice
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[#5C655F] mb-1">Personality</label>
                <select
                  value={config.personality}
                  onChange={(e) => handleSaveConfig({ personality: e.target.value as StylistConfig['personality'] })}
                  className="w-full border border-[#DDD8CB] rounded-lg px-2 py-1.5 bg-white/90"
                >
                  <option value="editorial">Editorial</option>
                  <option value="warm">Warm</option>
                  <option value="minimalist">Minimalist</option>
                  <option value="bold">Bold</option>
                  <option value="streetwear">Streetwear</option>
                </select>
              </div>
              <div>
                <label className="block text-[#5C655F] mb-1">Tone</label>
                <select
                  value={config.voiceTone}
                  onChange={(e) => handleSaveConfig({ voiceTone: e.target.value as StylistConfig['voiceTone'] })}
                  className="w-full border border-[#DDD8CB] rounded-lg px-2 py-1.5 bg-white/90"
                >
                  <option value="refined">Refined</option>
                  <option value="casual">Casual</option>
                  <option value="direct">Direct</option>
                  <option value="playful">Playful</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-[#5C655F] mb-1">City</label>
              <input
                defaultValue={config.climateCity}
                onBlur={(e) => handleSaveConfig({ climateCity: e.target.value })}
                className="w-full border border-[#DDD8CB] rounded-lg px-2.5 py-1.5 bg-white/90"
              />
            </div>
          </MorphingGlassPopover>
        )}

        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          data-glass-tone="wheat"
          onClick={() => {
            setIncognito((v) => !v);
            toast(
              !incognito ? 'Incognito mode enabled — chat will not be saved.' : 'Incognito mode disabled.',
              'info'
            );
          }}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            incognito
              ? 'bg-[#3A4B41] text-[#E6CFA7] border border-[#3A4B41] shadow-sm'
              : 'kladi-glass-light kladi-refract text-[#3A4B41] hover:bg-[#FBF6EA]/85'
          }`}
          title={incognito ? 'Incognito mode active' : 'Enable incognito mode'}
          aria-label="Toggle incognito mode"
        >
          <EyeOff className="w-3.5 h-3.5" />
        </motion.button>
      </div>

      {/* Centered Empty State */}
      {messages.length === 0 && !analysisEntry ? (
        <div className="flex-1 flex flex-col items-center justify-center px-4 pb-12">
          <h1 className="font-display text-[32px] sm:text-[38px] font-normal tracking-[-0.01em] text-[#222B26] text-center mb-6">
            {language === 'sw' ? 'Unafikiria vazi lipi leo?' : 'Whats on your mind?'}
          </h1>
          {renderComposer(true)}

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={openVoiceConversation}
              className="text-[11.5px] bg-[#3A4B41] text-[#E6CFA7] hover:bg-[#2B3830] rounded-full px-4 py-1.5 inline-flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <AudioLines className="w-3.5 h-3.5" />
              {language === 'sw'
                ? `Zungumza na ${activeStylistName}`
                : `Talk with ${activeStylistName} (${voiceGender === 'male' ? 'Male' : 'Female'} Voice)`}
            </button>

            {weatherInfo && (
              <button
                type="button"
                onClick={() =>
                  setDraft(
                    language === 'sw'
                      ? `Nipendekezee mavazi matatu ya leo kwa hali ya hewa ya ${weatherInfo.city} (${weatherInfo.tempC}°C, ${weatherInfo.condition})`
                      : `Suggest 3 outfits for today's weather in ${weatherInfo.city} (${weatherInfo.tempC}°C, ${weatherInfo.condition})`
                  )
                }
                className="text-[11.5px] text-[#3A4B41] bg-[#FAF7F0]/80 hover:bg-[#FAF7F0] border border-[#C9B896] rounded-full px-3.5 py-1.5 inline-flex items-center gap-1.5 transition-colors"
              >
                <CloudSun className="w-3.5 h-3.5" />
                {language === 'sw'
                  ? `Mavazi ya leo (${weatherInfo.tempC}°C)`
                  : `What should I wear today? (${weatherInfo.tempC}°C)`}
              </button>
            )}
          </div>

          {incognito && (
            <p className="mt-3 text-[11px] text-[#3A4B41]/80 inline-flex items-center gap-1.5">
              <EyeOff className="w-3 h-3" /> Incognito session — messages will not be saved to Recents.
            </p>
          )}
          {errorMsg && (
            <div className="mt-4 max-w-[600px] w-full bg-[#6F2929]/10 border border-[#6F2929]/30 text-[#6F2929] rounded-lg px-4 py-2.5 text-xs text-center">
              {errorMsg}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Conversation Thread */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 pt-16 pb-6 space-y-5">
            {messages.map((m) => {
              const isPlaying = speakingMsgId === m.id;
              const isLoadingAudio = ttsLoadingId === m.id;
              return (
                <motion.div
                  key={m.id}
                  initial={{ opacity: 0, y: 10, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.28, ease: KLADI_EASE }}
                  className={`max-w-[740px] mx-auto flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`px-5 py-3.5 text-sm leading-relaxed rounded-2xl max-w-[90%] sm:max-w-[82%] ${
                      m.role === 'user'
                        ? 'bg-[#3A4B41] text-[#F7F5EF] shadow-[0_8px_22px_rgba(43,56,48,0.16)]'
                        : 'kladi-glass-medium text-[#222B26]'
                    }`}
                  >
                    {m.role === 'assistant' ? (
                      <div className="space-y-2.5 text-sm leading-relaxed text-[#222B26]">
                        <ReactMarkdown
                          components={{
                            h1: ({ children }) => (
                              <h3 className="font-display text-lg font-medium text-[#3A4B41] mt-3 first:mt-0 mb-1">
                                {children}
                              </h3>
                            ),
                            h2: ({ children }) => (
                              <h3 className="font-display text-lg font-medium text-[#3A4B41] mt-3 first:mt-0 mb-1">
                                {children}
                              </h3>
                            ),
                            h3: ({ children }) => (
                              <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#3A4B41] mt-3 first:mt-0 mb-1">
                                {children}
                              </h4>
                            ),
                            p: ({ children }) => <p className="leading-relaxed">{children}</p>,
                            ul: ({ children }) => <ul className="list-disc pl-5 space-y-1.5">{children}</ul>,
                            ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1.5">{children}</ol>,
                            li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                            strong: ({ children }) => (
                              <strong className="font-semibold text-[#1B241F]">{children}</strong>
                            ),
                          }}
                        >
                          {m.content
                            .replace(/\r\n/g, '\n')
                            .replace(/([^\n])\s*(#{2,4}\s+)/g, '$1\n\n$2')
                            .replace(/([.:!?])\s*[\*\-]\s+(\*\*[^*]+\*\*)/g, '$1\n\n- $2')
                            .replace(/([.:!?])\s*-\s+([A-Z][A-Za-z0-9 /&'’-]{1,28}:)/g, '$1\n- $2')}
                        </ReactMarkdown>
                      </div>
                    ) : (
                      m.content
                    )}
                  </div>

                  {m.role === 'assistant' && (
                    <div className="mt-1.5 px-1 flex items-center flex-wrap gap-3 text-[10.5px] text-[#3A4B41]/80">
                      <button
                        type="button"
                        onClick={() => {
                          if (isPlaying || isLoadingAudio) {
                            stopAllSpeech();
                          } else {
                            void speakText(m.content, m.id);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border transition-colors ${
                          isPlaying || isLoadingAudio
                            ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]'
                            : 'bg-[#F7F3E8]/80 text-[#3A4B41] border-[#C9B896] hover:border-[#3A4B41]'
                        }`}
                        title={isPlaying ? 'Stop speaking' : `Listen in ${voiceGender} voice`}
                      >
                        {isLoadingAudio ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : isPlaying ? (
                          <Square className="w-2.5 h-2.5 fill-current" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                        {isLoadingAudio ? 'Generating voice...' : isPlaying ? 'Stop' : `Listen (${voiceGender})`}
                      </button>

                      {weatherNoteMap[m.id] && (
                        <span className="inline-flex items-center gap-1 text-[#3A4B41]/75">
                          <CloudSun className="w-3 h-3 shrink-0" />
                          <span>{weatherNoteMap[m.id]}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {recommendedMap[m.id] && recommendedMap[m.id]!.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 w-full max-w-[82%]">
                      {recommendedMap[m.id]!.map((prod) => (
                        <div
                          key={prod.id}
                          className="flex flex-col bg-white border border-[#D4C5A6] rounded-xl overflow-hidden shadow-sm"
                        >
                          <Link
                            to={`/product/${prod.id}`}
                            className="flex gap-3 p-2.5 hover:bg-[#FAF7F0] transition-colors"
                          >
                            <ProductImage
                              src={prod.images[0]}
                              alt={prod.title}
                              className="w-16 h-16 object-cover rounded-lg bg-[#EFECE3] shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-[10px] uppercase tracking-[0.12em] text-[#5C655F]">
                                {prod.categorySlug}
                              </p>
                              <p className="font-display text-lg text-[#222B26] truncate">{prod.title}</p>
                              <p className="text-xs tabular-nums text-[#3A4B41] font-medium">
                                {formatKes(prod.priceKes)}
                              </p>
                            </div>
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleTryOn(prod)}
                            className="border-t border-[#EFECE3] py-1.5 text-[11px] font-medium text-[#3A4B41] hover:bg-[#3A4B41] hover:text-[#E6CFA7] transition-colors inline-flex items-center justify-center gap-1.5"
                          >
                            <Shirt className="w-3 h-3" /> Try on Avatar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              );
            })}

            {sending && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.22, ease: KLADI_EASE }}
                className="max-w-[740px] mx-auto"
              >
                <div className="inline-flex items-center gap-3 kladi-glass-medium rounded-2xl px-3.5 py-2 text-xs text-[#3A4B41]">
                  <WeavingPulse size={44} />
                  <span>Styling your look…</span>
                </div>
              </motion.div>
            )}

            {voiceEngineNotice && (
              <div className="max-w-[740px] mx-auto text-[11px] bg-[#F7F3E8] border border-[#C9B896] text-[#5C655F] rounded-lg px-3.5 py-2">
                {voiceEngineNotice}
              </div>
            )}

            {errorMsg && (
              <div className="max-w-[740px] mx-auto bg-[#6F2929]/10 border border-[#6F2929]/30 text-[#6F2929] rounded-lg px-4 py-3 text-xs">
                {errorMsg}
              </div>
            )}

            {analysisEntry && (
              <FashionAnalysisViewer
                imageSrc={analysisEntry.imageSrc}
                analysis={analysisEntry.result}
                loading={analysisEntry.loading}
                stageMessage={analysisEntry.stageMessage}
                error={analysisEntry.error}
                onClose={() => {
                  analysisAbortRef.current?.abort();
                  setAnalysisEntry(null);
                }}
                onRetry={
                  lastAnalysisInputRef.current
                    ? () => {
                        if (lastAnalysisInputRef.current) {
                          void runOutfitAnalysis(lastAnalysisInputRef.current);
                        }
                      }
                    : undefined
                }
              />
            )}

            <div ref={endRef} />
          </div>

          {/* Bottom-Anchored Pill Composer */}
          <div className="pb-5 pt-2 shrink-0">{renderComposer(false)}</div>
        </>
      )}

      {/* LIVE HUMAN-LIKE VOICE CONVERSATION OVERLAY */}
      <AnimatePresence>
      {voiceCallOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: KLADI_EASE }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-between p-6 text-[#F7F5EF] backdrop-blur-md"
          style={{
            background: 'radial-gradient(circle at 50% 38%, rgba(71,91,79,0.96) 0%, rgba(43,56,48,0.97) 58%, rgba(24,33,28,0.98) 100%)',
          }}
        >
          {/* Top header */}
          <div className="w-full max-w-xl flex items-center justify-between">
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-[#E6CFA7]/80">
                KLADI Live Stylist
              </p>
              <p className="font-display text-2xl text-[#F7F5EF]">{activeStylistName}</p>
            </div>

            {/* Male / Female Voice Selector inside Call */}
            <div className="flex items-center kladi-glass-dark-deep rounded-full p-0.5 text-[11px]">
              {(['female', 'male'] as VoiceGender[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => handleChangeVoiceGender(g)}
                  className={`relative px-3 py-1 rounded-full transition-colors cursor-pointer ${
                    voiceGender === g ? 'text-[#222B26] font-medium' : 'text-[#F7F5EF]/75 hover:text-white'
                  }`}
                >
                  {voiceGender === g && (
                    <motion.span
                      layoutId="voice-overlay-gender-pill"
                      transition={KLADI_SPRINGS.tab}
                      className="absolute inset-0 rounded-full bg-[#E6CFA7]"
                    />
                  )}
                  <span className="relative z-10">{g === 'female' ? 'Female' : 'Male'}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Center KLADI Style Pulse SVG Player driven by setCurrentTime() state loops */}
          <div className="flex-1 flex flex-col items-center justify-center text-center max-w-md w-full gap-5">
            {(() => {
              const pulseState: StylePulseState =
                voiceCallStatus === 'thinking'
                  ? 'thinking'
                  : voiceShowingLook
                  ? 'your_look'
                  : voiceCallStatus === 'speaking'
                  ? 'speaking'
                  : 'listening';
              return (
                <StylePulsePlayer
                  state={pulseState}
                  onBack={closeVoiceConversation}
                  visualCue={
                    weatherInfo
                      ? { weather: `${weatherInfo.city} ${weatherInfo.condition}` }
                      : undefined
                  }
                />
              );
            })()}

            <div className="space-y-2 min-h-[84px]">
              <p className="text-xs uppercase tracking-[0.18em] text-[#E6CFA7]">
                {voiceCallStatus === 'listening'
                  ? 'Listening to you...'
                  : voiceCallStatus === 'thinking'
                  ? `${activeStylistName} is thinking...`
                  : voiceShowingLook
                  ? `Curating your look · Tap mic to continue`
                  : voiceCallStatus === 'speaking'
                  ? `${activeStylistName} is speaking · Tap mic to interrupt`
                  : 'Tap microphone to speak'}
              </p>

              {liveTranscript && voiceCallStatus !== 'speaking' && (
                <p className="text-base text-[#F7F5EF]/95 leading-relaxed">
                  &ldquo;{liveTranscript}&rdquo;
                </p>
              )}

              {voiceCallStatus === 'speaking' && lastSpokenReply && (
                <p className="text-sm text-[#F7F5EF]/85 leading-relaxed line-clamp-4">
                  {stripMarkdownForBrowserVoice(lastSpokenReply)}
                </p>
              )}

              {weatherInfo && voiceCallStatus === 'idle' && (
                <p className="text-[11px] text-[#E6CFA7]/75 inline-flex items-center gap-1">
                  <CloudSun className="w-3.5 h-3.5" /> Aware of {weatherInfo.city} ({weatherInfo.tempC}°C · {weatherInfo.condition})
                </p>
              )}

              {voiceEngineNotice && (
                <p className="text-[11px] text-[#E6CFA7]/85 kladi-glass-dark-deep rounded-xl px-3 py-1.5">
                  {voiceEngineNotice}
                </p>
              )}
            </div>
          </div>

          {/* Bottom Controls */}
          <div className="flex items-center gap-4">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => {
                if (voiceCallStatus === 'listening') {
                  recognitionRef.current?.stop();
                } else {
                  stopAllSpeech();
                  startCallListening();
                }
              }}
              className="w-13 h-13 rounded-full kladi-glass-dark-deep hover:border-[#E6CFA7] flex items-center justify-center text-[#E6CFA7] transition-colors cursor-pointer"
              title={voiceCallStatus === 'listening' ? 'Done speaking' : 'Speak now'}
              aria-label={voiceCallStatus === 'listening' ? 'Done speaking' : 'Speak now'}
            >
              {voiceCallStatus === 'listening' ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={closeVoiceConversation}
              className="px-6 py-3 rounded-full bg-[#8B3333] hover:bg-[#6F2929] text-white text-xs font-medium inline-flex items-center gap-2 shadow-lg transition-colors cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" /> End Voice Chat
            </motion.button>
          </div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
