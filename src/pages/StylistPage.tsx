import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import {
  AudioLines,
  EyeOff,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Send,
  Settings2,
  Shirt,
  X,
} from 'lucide-react';
import type {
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

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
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
  const [language, setLanguage] = useState<LanguageCode>('en');
  const [incognito, setIncognito] = useState(false);
  const [draft, setDraft] = useState('');
  const [imagePreview, setImagePreview] = useState<{ base64: string; mime: string; name: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const skipNextFetchRef = useRef<string | null>(null);

  const loadConfig = () => {
    if (!user) return;
    apiFetch<{ config: StylistConfig }>('/api/stylist/config')
      .then((d) => {
        setConfig(d.config);
        setLanguage(d.config.language);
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
    setActiveConvId(null);
    setMessages([]);
    setErrorMsg(null);
    setImagePreview(null);
    if (searchParams.get('chat')) {
      setSearchParams({}, { replace: true });
    }
  };

  // Sync with sidebar URL query (?chat=<id>)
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

  // Listen to global sidebar events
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
      recognitionRef.current?.stop();
    };
  }, []);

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
    const text = draft.trim();
    if (!text || sending) return;

    setSending(true);
    setErrorMsg(null);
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
    const attach = imagePreview;
    setImagePreview(null);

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
      }>('/api/stylist/chat', {
        method: 'POST',
        json: {
          conversationId: user && !incognito ? activeConvId || undefined : undefined,
          message: text,
          language,
          incognito: !user ? true : incognito,
          history: transientHistory,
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
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach AI stylist.');
      setMessages((prev) => prev.filter((m) => m.id !== localTempId));
      setDraft(text);
    } finally {
      setSending(false);
    }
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

  const renderComposer = (centered: boolean) => (
    <form
      onSubmit={handleSend}
      className={centered ? 'w-full max-w-[600px] mx-auto px-4' : 'w-full max-w-[740px] mx-auto px-4'}
    >
      {imagePreview && (
        <div className="mb-2 inline-flex items-center gap-2 bg-[#F7F5EF]/95 border border-[#C9B896] text-[#222B26] px-3 py-1.5 rounded-full text-xs shadow-sm">
          <span className="truncate max-w-[220px]">{imagePreview.name}</span>
          <button
            type="button"
            onClick={() => setImagePreview(null)}
            className="hover:text-[#6F2929]"
            aria-label="Remove attached image"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex items-center gap-2 bg-[#F7F3E8]/90 border border-[#C9B896] rounded-full px-3 py-1.5 shadow-[0_6px_24px_rgba(58,75,65,0.08)] focus-within:border-[#3A4B41] transition-colors">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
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
          title={listening ? 'Stop listening' : 'Voice prompt'}
          aria-label={listening ? 'Stop voice prompt' : 'Start voice prompt'}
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
            onClick={toggleVoiceInput}
            className="w-9 h-9 rounded-full bg-[#3A4B41] text-[#E6CFA7] flex items-center justify-center hover:bg-[#2B3830] transition-colors shrink-0 shadow-sm"
            title="Start voice prompt"
            aria-label="Start voice prompt"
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
      {/* Discreet Top-Right Controls (Incognito icon + compact EN/SW + Persona) */}
      <div className="absolute top-3.5 right-4 z-20 flex items-center gap-1.5">
        {user && (
          <>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              aria-label="Conversation language"
              className="bg-[#F7F3E8]/75 border border-[#C9B896]/70 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#3A4B41] focus:border-[#3A4B41] outline-none"
            >
              <option value="en">EN</option>
              <option value="sw">SW</option>
            </select>
            <button
              type="button"
              onClick={() => setShowConfig((s) => !s)}
              className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors ${
                showConfig
                  ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]'
                  : 'bg-[#F7F3E8]/75 text-[#3A4B41] border-[#C9B896]/70 hover:bg-[#F7F3E8]'
              }`}
              title="Stylist persona settings"
              aria-label="Stylist persona settings"
            >
              <Settings2 className="w-3.5 h-3.5" />
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => {
            setIncognito((v) => !v);
            toast(
              !incognito ? 'Incognito mode enabled — chat will not be saved.' : 'Incognito mode disabled.',
              'info'
            );
          }}
          className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors ${
            incognito
              ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]'
              : 'bg-[#F7F3E8]/75 text-[#3A4B41] border-[#C9B896]/70 hover:bg-[#F7F3E8]'
          }`}
          title={incognito ? 'Incognito mode active' : 'Enable incognito mode'}
          aria-label="Toggle incognito mode"
        >
          <EyeOff className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Persona Settings Popover */}
      {showConfig && config && user && (
        <div className="absolute top-14 right-4 z-30 w-72 bg-[#FAF7F0] border border-[#D4C5A6] rounded-xl shadow-xl p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <p className="font-display text-lg text-[#3A4B41]">Stylist Persona</p>
            <button type="button" onClick={() => setShowConfig(false)} aria-label="Close persona settings">
              <X className="w-4 h-4 text-[#5C655F]" />
            </button>
          </div>
          <div>
            <label className="block text-[#5C655F] mb-1">Stylist Name</label>
            <input
              defaultValue={config.stylistName}
              onBlur={(e) => handleSaveConfig({ stylistName: e.target.value })}
              className="w-full border border-[#DDD8CB] rounded-lg px-2.5 py-1.5 bg-white"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[#5C655F] mb-1">Personality</label>
              <select
                value={config.personality}
                onChange={(e) => handleSaveConfig({ personality: e.target.value as StylistConfig['personality'] })}
                className="w-full border border-[#DDD8CB] rounded-lg px-2 py-1.5 bg-white"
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
                className="w-full border border-[#DDD8CB] rounded-lg px-2 py-1.5 bg-white"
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
              className="w-full border border-[#DDD8CB] rounded-lg px-2.5 py-1.5 bg-white"
            />
          </div>
        </div>
      )}

      {/* Centered Empty State matching exact AI CHAT reference screenshot */}
      {messages.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-4 pb-12">
          <h1 className="font-display text-[32px] sm:text-[38px] font-normal tracking-[-0.01em] text-[#222B26] text-center mb-6">
            {language === 'sw' ? 'Unafikiria vazi lipi leo?' : 'Whats on your mind?'}
          </h1>
          {renderComposer(true)}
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
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 pt-14 pb-6 space-y-5">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`max-w-[740px] mx-auto flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`px-5 py-3.5 text-sm leading-relaxed rounded-2xl max-w-[90%] sm:max-w-[82%] shadow-sm ${
                    m.role === 'user'
                      ? 'bg-[#3A4B41] text-[#F7F5EF]'
                      : 'bg-[#FAF7F0]/95 border border-[#D4C5A6] text-[#222B26]'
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
              </div>
            ))}

            {sending && (
              <div className="max-w-[740px] mx-auto">
                <div className="inline-block bg-[#FAF7F0]/90 border border-[#D4C5A6] rounded-2xl px-5 py-3 text-xs text-[#3A4B41]">
                  Styling recommendation in progress...
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="max-w-[740px] mx-auto bg-[#6F2929]/10 border border-[#6F2929]/30 text-[#6F2929] rounded-lg px-4 py-3 text-xs">
                {errorMsg}
              </div>
            )}

            <div ref={endRef} />
          </div>

          {/* Bottom-Anchored Pill Composer */}
          <div className="pb-5 pt-2 shrink-0">{renderComposer(false)}</div>
        </>
      )}
    </div>
  );
}
