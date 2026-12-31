import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Camera, Loader2, RefreshCw, Sparkles, Trash2, Upload } from 'lucide-react';
import type { ProductRecord, TryOnCategory, TryOnMode, TryOnRecord } from '../shared/types';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { ProductImage } from './Layout';

interface TryOnStatusResponse {
  configured: boolean;
  provider: 'fashn';
  endpoint: string;
  missingEnvVars: string[];
  note: string;
}

const ACCEPTED_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

function defaultCategoryForProduct(slug?: string): TryOnCategory {
  if (slug === 'trousers') return 'bottoms';
  if (slug === 'dresses') return 'one-pieces';
  if (slug === 'outerwear' || slug === 'knitwear' || slug === 'tops') return 'tops';
  return 'auto';
}

export default function VirtualTryOnPanel({
  currentProduct,
  compact = false,
}: {
  currentProduct?: ProductRecord;
  compact?: boolean;
}) {
  const { user } = useAuth();
  const { toast } = useCart();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [status, setStatus] = useState<TryOnStatusResponse | null>(null);
  const [catalogue, setCatalogue] = useState<ProductRecord[]>(currentProduct ? [currentProduct] : []);
  const [selectedProductId, setSelectedProductId] = useState(currentProduct?.id || '');
  const [category, setCategory] = useState<TryOnCategory>(() =>
    defaultCategoryForProduct(currentProduct?.categorySlug)
  );
  const [mode, setMode] = useState<TryOnMode>('balanced');

  const [personPreviewUrl, setPersonPreviewUrl] = useState<string | null>(null);
  const [personBase64, setPersonBase64] = useState<string | null>(null);
  const [personMimeType, setPersonMimeType] = useState<'image/jpeg' | 'image/png' | 'image/webp' | null>(null);

  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeResult, setActiveResult] = useState<TryOnRecord | null>(null);
  const [history, setHistory] = useState<TryOnRecord[]>([]);

  useEffect(() => {
    if (!currentProduct) return;
    setSelectedProductId(currentProduct.id);
    setCategory(defaultCategoryForProduct(currentProduct.categorySlug));
  }, [currentProduct]);

  useEffect(() => {
    apiFetch<TryOnStatusResponse>('/api/tryon/status')
      .then(setStatus)
      .catch(() => setStatus(null));

    apiFetch<{ products: ProductRecord[] }>('/api/products?limit=40')
      .then((res) => {
        if (Array.isArray(res.products) && res.products.length > 0) {
          if (currentProduct) {
            const hasCurrent = res.products.some((p) => p.id === currentProduct.id);
            setCatalogue(hasCurrent ? res.products : [currentProduct, ...res.products]);
          } else {
            setCatalogue(res.products);
            setSelectedProductId((prev) => prev || res.products[0]!.id);
            setCategory((prev) =>
              prev === 'auto' ? defaultCategoryForProduct(res.products[0]!.categorySlug) : prev
            );
          }
        }
      })
      .catch(() => setCatalogue(currentProduct ? [currentProduct] : []));
  }, [currentProduct]);

  useEffect(() => {
    if (!user) {
      setHistory([]);
      return;
    }
    apiFetch<{ results: TryOnRecord[] }>('/api/tryon/history')
      .then((res) => setHistory(Array.isArray(res.results) ? res.results : []))
      .catch(() => {});
  }, [user]);

  const selectedProduct = catalogue.find((p) => p.id === selectedProductId) || currentProduct || catalogue[0];

  const compressPhotoIfNeeded = (file: File): Promise<{ dataUrl: string; mime: 'image/jpeg' | 'image/png' | 'image/webp' }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read photo file.'));
      reader.onload = () => {
        const rawUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!rawUrl) {
          reject(new Error('Unable to read the selected image.'));
          return;
        }
        const safeMime = (ACCEPTED_MIMES.includes(file.type) ? file.type : 'image/jpeg') as
          | 'image/jpeg'
          | 'image/png'
          | 'image/webp';
        // Skip canvas re-encode for already-compact images under 1.2 MB
        if (file.size <= 1.2 * 1024 * 1024) {
          resolve({ dataUrl: rawUrl, mime: safeMime });
          return;
        }
        const img = new Image();
        img.onload = () => {
          const maxEdge = 1280;
          const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
          const targetW = Math.max(1, Math.round(img.width * scale));
          const targetH = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve({ dataUrl: rawUrl, mime: safeMime });
            return;
          }
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const jpegUrl = canvas.toDataURL('image/jpeg', 0.9);
          resolve({ dataUrl: jpegUrl, mime: 'image/jpeg' });
        };
        img.onerror = () => resolve({ dataUrl: rawUrl, mime: safeMime });
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);

    if (!ACCEPTED_MIMES.includes(file.type)) {
      setErrorMsg('Please upload a JPEG, PNG, or WebP photograph.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg('Photo must be smaller than 8 MB.');
      return;
    }

    void compressPhotoIfNeeded(file)
      .then(({ dataUrl, mime }) => {
        setPersonPreviewUrl(dataUrl);
        setPersonBase64(dataUrl);
        setPersonMimeType(mime);
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to read photo file.');
      });
  };

  const handleGenerate = async () => {
    if (!user) {
      toast('Please sign in to run photographic virtual try-on.', 'info');
      return;
    }
    if (!selectedProduct) {
      setErrorMsg('Select a marketplace garment first.');
      return;
    }
    if (!personBase64 || !personMimeType) {
      setErrorMsg('Upload a clear front-facing photo first.');
      return;
    }

    setGenerating(true);
    setErrorMsg(null);

    try {
      const res = await apiFetch<{ tryOn: TryOnRecord }>('/api/tryon/generate', {
        method: 'POST',
        json: {
          productId: selectedProduct.id,
          personImageBase64: personBase64,
          personImageMimeType: personMimeType,
          category,
          mode,
        },
      });
      setActiveResult(res.tryOn);
      setHistory((prev) => [res.tryOn, ...prev.filter((item) => item.id !== res.tryOn.id)]);
      toast('Virtual try-on generated.', 'success');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Virtual try-on failed. Please try again.';
      setErrorMsg(message);
    } finally {
      setGenerating(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/tryon/${id}`, { method: 'DELETE' });
      setHistory((prev) => prev.filter((item) => item.id !== id));
      if (activeResult?.id === id) setActiveResult(null);
      toast('Removed saved try-on.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not delete try-on.', 'error');
    }
  };

  return (
    <section className={compact ? 'space-y-4' : 'mt-16 border-t border-[#DDD8CB] pt-10'} id="virtual-try-on">
      <div className={compact ? 'space-y-2' : 'flex flex-wrap items-end justify-between gap-4 mb-6'}>
        <div>
          <p className="text-[10.5px] uppercase tracking-[0.16em] text-[#5C655F] mb-1">
            Photographic Fitting · FASHN AI v1.6
          </p>
          {compact ? (
            <p className="text-[11.5px] text-[#5C655F] leading-relaxed">
              Upload your photo to realistically fit any marketplace garment using FASHN AI v1.6.
            </p>
          ) : (
            <>
              <h2 className="font-display text-3xl text-[#3A4B41]">Virtual Try-On</h2>
              <p className="text-sm text-[#5C655F] mt-1">
                Upload your photo to fit this marketplace garment photographically. This is separate from the 3D avatar preview.
              </p>
            </>
          )}
        </div>
        {status && !status.configured && (
          <div className="flex items-start gap-2 border border-[#D5BA8A] bg-[#E6CFA7]/25 px-3 py-2 text-[11px] text-[#222B26] max-w-md">
            <AlertCircle className="w-4 h-4 text-[#3A4B41] shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">Server key required</p>
              <p className="text-[#5C655F]">
                Add <span className="font-mono">FAL_KEY</span> on the server to enable live FASHN AI v1.6 generation.
              </p>
            </div>
          </div>
        )}
      </div>

      <div className={compact ? 'space-y-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-8'}>
        {/* Controls Column */}
        <div className={compact ? 'bg-[#F7F5EF] border border-[#DDD8CB] p-3.5 space-y-3.5' : 'lg:col-span-5 bg-white border border-[#DDD8CB] p-6 space-y-5'}>
          <div>
            <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">
              Selected Garment
            </label>
            <select
              value={selectedProduct?.id || ''}
              onChange={(e) => {
                const next = catalogue.find((p) => p.id === e.target.value);
                setSelectedProductId(e.target.value);
                if (next) setCategory(defaultCategoryForProduct(next.categorySlug));
              }}
              className="w-full border border-[#DDD8CB] bg-white px-2.5 py-2 text-xs text-[#222B26]"
            >
              {catalogue.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.categorySlug})
                </option>
              ))}
            </select>
            {selectedProduct && (
              <div className="mt-2.5 flex items-center gap-3 p-2 border border-[#DDD8CB] bg-white">
                <div className="w-11 h-11 bg-[#EFECE3] overflow-hidden shrink-0">
                  <ProductImage
                    src={selectedProduct.images[0]}
                    alt={selectedProduct.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#222B26] truncate">{selectedProduct.title}</p>
                  <p className="text-[10.5px] text-[#5C655F]">{selectedProduct.sellerShopName}</p>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">
              Your Photo (JPEG, PNG, or WebP · Max 8 MB)
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full border border-dashed border-[#3A4B41]/50 bg-[#F7F5EF] hover:bg-[#EFECE3] transition-colors p-4 flex items-center justify-center gap-2 text-sm text-[#222B26]"
            >
              {personPreviewUrl ? (
                <>
                  <Camera className="w-4 h-4 text-[#3A4B41]" />
                  Replace Photo
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4 text-[#3A4B41]" />
                  Upload Front-Facing Photo
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">
                Garment Type
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TryOnCategory)}
                className="w-full border border-[#DDD8CB] bg-[#F7F5EF] px-2.5 py-2 text-sm text-[#222B26]"
              >
                <option value="auto">Auto-detect</option>
                <option value="tops">Tops / Outerwear</option>
                <option value="bottoms">Bottoms / Trousers</option>
                <option value="one-pieces">Dress / One-piece</option>
              </select>
            </div>
            <div>
              <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">
                Render Mode
              </label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as TryOnMode)}
                className="w-full border border-[#DDD8CB] bg-[#F7F5EF] px-2.5 py-2 text-sm text-[#222B26]"
              >
                <option value="balanced">Balanced</option>
                <option value="performance">Fast</option>
                <option value="quality">High Quality</option>
              </select>
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 border border-red-300 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p>{errorMsg}</p>
                {personBase64 && (
                  <button
                    type="button"
                    onClick={() => void handleGenerate()}
                    className="inline-flex items-center gap-1 underline font-medium"
                  >
                    <RefreshCw className="w-3 h-3" /> Retry
                  </button>
                )}
              </div>
            </div>
          )}

          {user ? (
            <button
              type="button"
              disabled={generating || !personBase64}
              onClick={() => void handleGenerate()}
              className="w-full bg-[#3A4B41] text-[#F7F5EF] py-3 text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-[#2B3830] disabled:opacity-50 transition-colors"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin text-[#E6CFA7]" />
                  Generating Try-On…
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4 text-[#E6CFA7]" />
                  Generate Photographic Try-On
                </>
              )}
            </button>
          ) : (
            <Link
              to="/auth"
              className="w-full bg-[#3A4B41] text-[#F7F5EF] py-3 text-sm font-medium inline-flex items-center justify-center hover:bg-[#2B3830] transition-colors"
            >
              Sign in to Try On Garments
            </Link>
          )}
        </div>

        {/* Preview / Result Column */}
        <div className={compact ? 'space-y-3' : 'lg:col-span-7 space-y-5'}>
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-[#EFECE3] border border-[#DDD8CB] aspect-[3/4] relative overflow-hidden flex items-center justify-center">
              {personPreviewUrl ? (
                <img
                  src={personPreviewUrl}
                  alt="Uploaded person preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center px-6">
                  <Camera className="w-7 h-7 text-[#5C655F] mx-auto mb-2" />
                  <p className="text-xs text-[#5C655F]">Your uploaded photo will appear here</p>
                </div>
              )}
              <span className="absolute bottom-2 left-2 bg-[#222B26]/80 text-[#F7F5EF] text-[10px] uppercase tracking-[0.12em] px-2 py-1">
                Input Photo
              </span>
            </div>

            <div className="bg-[#EFECE3] border border-[#DDD8CB] aspect-[3/4] relative overflow-hidden flex items-center justify-center">
              {generating ? (
                <div className="text-center px-6">
                  <Loader2 className="w-7 h-7 text-[#3A4B41] animate-spin mx-auto mb-2" />
                  <p className="text-xs text-[#222B26] font-medium">Fitting garment via FASHN AI v1.6…</p>
                  <p className="text-[11px] text-[#5C655F] mt-1">This typically takes 10–25 seconds.</p>
                </div>
              ) : activeResult ? (
                <img
                  src={activeResult.resultImageUrl}
                  alt={`Try-on result for ${activeResult.productTitle}`}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center px-6">
                  <Sparkles className="w-7 h-7 text-[#5C655F] mx-auto mb-2" />
                  <p className="text-xs text-[#5C655F]">Generated try-on result will appear here</p>
                </div>
              )}
              <span className="absolute bottom-2 left-2 bg-[#3A4B41]/90 text-[#F7F5EF] text-[10px] uppercase tracking-[0.12em] px-2 py-1">
                Try-On Result
              </span>
            </div>
          </div>

          {history.length > 0 && (
            <div className="border-t border-[#DDD8CB] pt-4">
              <h3 className="text-xs uppercase tracking-[0.14em] text-[#5C655F] mb-3">
                Saved Try-On History ({history.length})
              </h3>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-3">
                {history.slice(0, 10).map((item) => (
                  <div
                    key={item.id}
                    className={`relative group border overflow-hidden bg-[#EFECE3] ${
                      activeResult?.id === item.id ? 'border-[#3A4B41]' : 'border-[#DDD8CB]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveResult(item)}
                      className="block w-full aspect-[3/4]"
                    >
                      <img
                        src={item.resultImageUrl}
                        alt={item.productTitle}
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      aria-label="Delete try-on"
                      className="absolute top-1 right-1 bg-[#222B26]/80 text-[#F7F5EF] p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
