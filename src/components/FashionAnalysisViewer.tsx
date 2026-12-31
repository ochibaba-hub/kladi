import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Info,
  Loader2,
  MapPin,
  RotateCcw,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import type { FashionAnalysisPin, FashionAnalysisResult, FashionMatchConfidence } from '../shared/types';
import { FabricScanAnimation } from './KladiAnimations';

function safeExternalUrl(url: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

const CONFIDENCE_META: Record<FashionMatchConfidence, { label: string; className: string }> = {
  exact: {
    label: 'Exact Match',
    className: 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]',
  },
  likely: {
    label: 'Likely Match',
    className: 'bg-[#E6CFA7]/55 text-[#222B26] border-[#C9B896]',
  },
  similar: {
    label: 'Similar Alternative',
    className: 'bg-[#F7F5EF] text-[#5C655F] border-[#DDD8CB]',
  },
};

function AnalysisSection({
  code,
  title,
  items,
}: {
  code: string;
  title: string;
  items: string[];
}) {
  if (!items || items.length === 0) return null;
  return (
    <section className="border-t border-[#E5DEC9] pt-3 space-y-1.5">
      <h4 className="text-[10.5px] uppercase tracking-[0.14em] text-[#3A4B41] font-semibold">
        {code}. {title}
      </h4>
      <ul className="space-y-1 text-[12.5px] text-[#222B26] leading-relaxed list-disc pl-4">
        {items.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

export default function FashionAnalysisViewer({
  imageSrc,
  analysis,
  loading,
  stageMessage,
  error,
  onClose,
  onRetry,
}: {
  imageSrc: string;
  analysis: FashionAnalysisResult | null;
  loading: boolean;
  stageMessage: string;
  error: string | null;
  onClose?: () => void;
  onRetry?: () => void;
}) {
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedPinId(null);
  }, [imageSrc]);

  const selectedPin: FashionAnalysisPin | null =
    analysis?.items.find((p) => p.id === selectedPinId) || null;

  return (
    <div className="w-full max-w-[740px] mx-auto bg-[#FAF7F0] border border-[#D4C5A6] rounded-2xl overflow-hidden shadow-sm">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#E5DEC9] bg-[#F7F5EF]">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-[#3A4B41] shrink-0" />
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.16em] text-[#3A4B41] font-semibold">
              KLADI Fashion Intelligence
            </p>
            <p className="text-xs text-[#5C655F] truncate">
              {loading
                ? stageMessage || 'KLADI is examining your outfit...'
                : analysis
                ? `${analysis.items.length} pinned item${analysis.items.length === 1 ? '' : 's'} · ${analysis.providerLabel}`
                : 'Outfit Breakdown'}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-[#5C655F] hover:text-[#222B26] p-1"
            aria-label="Close outfit analysis"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Photo Stage with Scanning Animation OR Interactive Pins */}
      <div className="p-4 space-y-4">
        <div className="relative w-full overflow-hidden rounded-xl border border-[#D4C5A6] bg-[#EAE3D2]">
          <img
            src={imageSrc}
            alt="Analyzed outfit photograph"
            className="w-full max-h-[460px] object-contain mx-auto block"
          />

          {/* Real-State Scanning Overlay powered by KLADI Fabric Scan SVG (demo cards hidden) */}
          {loading && (
            <div className="absolute inset-0 pointer-events-none bg-[#222B26]/24">
              {/* Framing corner brackets */}
              <div className="absolute top-3 left-3 w-7 h-7 border-t-2 border-l-2 border-[#E6CFA7]" />
              <div className="absolute top-3 right-3 w-7 h-7 border-t-2 border-r-2 border-[#E6CFA7]" />
              <div className="absolute bottom-3 left-3 w-7 h-7 border-b-2 border-l-2 border-[#E6CFA7]" />
              <div className="absolute bottom-3 right-3 w-7 h-7 border-b-2 border-r-2 border-[#E6CFA7]" />

              {/* Animated scanning beam over the user's real photo */}
              <div className="kladi-scan-line absolute left-0 right-0 h-[2px] bg-[#E6CFA7] shadow-[0_0_16px_4px_rgba(230,207,167,0.65)]" />

              {/* Compact Fabric Scan SVG preview synced to live scan state (fixed demo cards hidden) */}
              <div className="absolute top-3 right-3 w-20 h-20 sm:w-24 sm:h-24 rounded-xl border border-[#E6CFA7]/60 shadow-lg overflow-hidden bg-[#F6F1E7]/95">
                <FabricScanAnimation
                  active={loading}
                  className="w-full h-full"
                  label={stageMessage || 'Scanning outfit photograph'}
                />
              </div>

              {/* Live stage label (no fake percentages) */}
              <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-[#222B26]/88 border border-[#E6CFA7]/40 text-[#F7F5EF] px-4 py-2 rounded-full text-xs inline-flex items-center gap-2 max-w-[90%]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E6CFA7] shrink-0" />
                <span className="truncate">{stageMessage || 'KLADI is examining your outfit...'}</span>
              </div>
            </div>
          )}

          {/* Instagram-Style Interactive Garment Pins */}
          {!loading &&
            analysis &&
            analysis.items.map((pin, idx) => {
              const active = selectedPinId === pin.id;
              return (
                <button
                  key={pin.id}
                  type="button"
                  onClick={() => setSelectedPinId(active ? null : pin.id)}
                  style={{ left: `${pin.pinX}%`, top: `${pin.pinY}%` }}
                  aria-label={`Inspect ${pin.label}`}
                  title={`${pin.label} (${CONFIDENCE_META[pin.matchConfidence].label})`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 text-[11px] font-semibold flex items-center justify-center shadow-md transition-transform focus:outline-none focus:ring-2 focus:ring-[#E6CFA7] ${
                    active
                      ? 'bg-[#E6CFA7] text-[#222B26] border-[#3A4B41] scale-125 z-20'
                      : 'bg-[#3A4B41]/92 text-[#F7F5EF] border-[#F7F5EF] hover:scale-110 z-10'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
        </div>

        {/* Selected Pin Detail Drawer (appears cleanly BELOW photo so photo is never covered) */}
        {!loading && selectedPin && (
          <div className="bg-white border border-[#3A4B41] rounded-xl p-4 space-y-2.5 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center flex-wrap gap-1.5">
                  <span
                    className={`px-2 py-0.5 text-[10px] font-medium border ${
                      CONFIDENCE_META[selectedPin.matchConfidence].className
                    }`}
                  >
                    {CONFIDENCE_META[selectedPin.matchConfidence].label}
                  </span>
                  <span className="text-[10px] uppercase tracking-[0.12em] text-[#5C655F]">
                    {selectedPin.category}
                  </span>
                </div>
                <h3 className="font-display text-xl text-[#222B26] leading-tight">
                  {selectedPin.productName || selectedPin.label}
                </h3>
                <p className="text-xs text-[#5C655F]">
                  Brand: <span className="text-[#222B26] font-medium">{selectedPin.brand}</span>
                  {selectedPin.collectionOrSeason && selectedPin.collectionOrSeason !== 'Not verified'
                    ? ` · ${selectedPin.collectionOrSeason}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPinId(null)}
                className="text-[#5C655F] hover:text-[#222B26] p-1 shrink-0"
                aria-label="Close item detail card"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <div className="bg-[#F7F5EF] border border-[#E5DEC9] px-3 py-2">
                <span className="text-[10px] uppercase tracking-[0.1em] text-[#5C655F] block">
                  Estimated Material
                </span>
                <span className="text-[#222B26]">{selectedPin.material}</span>
              </div>
              <div className="bg-[#F7F5EF] border border-[#E5DEC9] px-3 py-2">
                <span className="text-[10px] uppercase tracking-[0.1em] text-[#5C655F] block">
                  Price
                </span>
                <span className="text-[#222B26] font-medium tabular-nums">
                  {selectedPin.priceText || 'Price not verified'}
                </span>
              </div>
            </div>

            {selectedPin.designDetails && (
              <p className="text-xs text-[#222B26] leading-relaxed">{selectedPin.designDetails}</p>
            )}
            {selectedPin.historyNote && (
              <p className="text-xs text-[#5C655F] italic leading-relaxed">{selectedPin.historyNote}</p>
            )}
            {selectedPin.stylingTip && (
              <p className="text-xs text-[#3A4B41] bg-[#F7F5EF] border-l-2 border-[#3A4B41] px-3 py-1.5">
                <strong className="font-semibold">Styling tip:</strong> {selectedPin.stylingTip}
              </p>
            )}

            {safeExternalUrl(selectedPin.retailerUrl) ? (
              <a
                href={safeExternalUrl(selectedPin.retailerUrl)!}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 bg-[#3A4B41] text-[#E6CFA7] hover:bg-[#2B3830] px-3.5 py-2 text-xs font-medium transition-colors"
              >
                <Tag className="w-3.5 h-3.5" />
                View at {selectedPin.retailerName || 'Retailer'}
                <ExternalLink className="w-3 h-3" />
              </a>
            ) : (
              <p className="text-[11px] text-[#5C655F]">
                No verified live retailer link was returned for this exact piece.
              </p>
            )}
          </div>
        )}

        {error && (
          <div className="bg-[#6F2929]/10 border border-[#6F2929]/30 text-[#6F2929] rounded-lg px-4 py-3 text-xs flex items-center justify-between gap-3">
            <span>{error}</span>
            {onRetry && !loading && (
              <button
                type="button"
                onClick={onRetry}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#6F2929]/40 bg-white/80 hover:bg-white text-[11px] font-medium cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Retry
              </button>
            )}
          </div>
        )}

        {/* Structured 7-Section Analysis */}
        {!loading && analysis && (
          <div className="space-y-3.5">
            <p className="text-sm text-[#222B26] leading-relaxed">{analysis.summary}</p>

            {/* Quick Pin Selector Strip (Section G preview + hint) */}
            {analysis.items.length === 0 ? (
              <p className="text-xs text-[#5C655F] bg-[#F7F5EF] border border-[#E5DEC9] rounded-lg px-3 py-2">
                No individual garments could be pinned with confidence in this photograph. Try a clearer, well-lit full-outfit shot.
              </p>
            ) : (
              <div className="space-y-1.5">
                <p className="text-[10.5px] uppercase tracking-[0.14em] text-[#5C655F] font-semibold inline-flex items-center gap-1">
                  <MapPin className="w-3 h-3 text-[#3A4B41]" /> Tap a numbered pin on the photo or below
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {analysis.items.map((pin, idx) => (
                    <button
                      key={pin.id}
                      type="button"
                      onClick={() => setSelectedPinId(selectedPinId === pin.id ? null : pin.id)}
                      className={`px-2.5 py-1 text-[11px] border transition-colors ${
                        selectedPinId === pin.id
                          ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]'
                          : 'bg-white text-[#222B26] border-[#DDD8CB] hover:border-[#3A4B41]'
                      }`}
                    >
                      {idx + 1}. {pin.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <AnalysisSection code="A" title="What You're Wearing" items={analysis.whatYoureWearing} />
            <AnalysisSection code="B" title="Design Breakdown" items={analysis.designBreakdown} />
            <AnalysisSection code="C" title="Brand & Product Identification" items={analysis.brandAndProduct} />
            <AnalysisSection code="D" title="Fashion History" items={analysis.fashionHistory} />
            <AnalysisSection code="E" title="Styling Analysis" items={analysis.stylingAnalysis} />
            <AnalysisSection code="F" title="Styling Recommendations" items={analysis.stylingRecommendations} />

            {/* Section G: Product Discovery + Verified Sources */}
            {analysis.items.length > 0 && (
              <section className="border-t border-[#E5DEC9] pt-3 space-y-2">
                <h4 className="text-[10.5px] uppercase tracking-[0.14em] text-[#3A4B41] font-semibold">
                  G. Product Discovery
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {analysis.items.map((pin, idx) => {
                    const url = safeExternalUrl(pin.retailerUrl);
                    return (
                      <div
                        key={pin.id}
                        className="bg-white border border-[#E5DEC9] p-2.5 flex items-start justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedPinId(pin.id)}
                          className="text-left min-w-0 flex-1 hover:text-[#3A4B41]"
                        >
                          <p className="font-medium text-[#222B26] truncate">
                            {idx + 1}. {pin.label}
                          </p>
                          <p className="text-[10.5px] text-[#5C655F] truncate">
                            {pin.brand} · {pin.priceText || 'Price not verified'}
                          </p>
                        </button>
                        {url && (
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#3A4B41] hover:text-[#2B3830] shrink-0 p-1"
                            title={`Open ${pin.retailerName || 'source'}`}
                            aria-label={`Open verified link for ${pin.label}`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {analysis.paletteSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E5DEC9]">
                <span className="text-[10px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold mr-1">
                  Palette:
                </span>
                {analysis.paletteSuggestions.map((p, i) => (
                  <span
                    key={i}
                    className="text-[11px] bg-white border border-[#DDD8CB] px-2 py-0.5 text-[#222B26]"
                  >
                    {p}
                  </span>
                ))}
              </div>
            )}

            {analysis.sources.length > 0 && (
              <div className="border-t border-[#E5DEC9] pt-3 space-y-1">
                <p className="text-[10px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> Verified Search Sources
                </p>
                <div className="space-y-1">
                  {analysis.sources.map((src) => {
                    const href = safeExternalUrl(src.url);
                    if (!href) return null;
                    return (
                      <a
                        key={href}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-[#3A4B41] hover:underline flex items-center gap-1 truncate"
                      >
                        <ExternalLink className="w-3 h-3 shrink-0" />
                        <span className="truncate">{src.title}</span>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}

            <p className="text-[10.5px] text-[#5C655F] bg-[#F7F5EF] border border-[#E5DEC9] px-3 py-2 flex items-start gap-1.5 leading-relaxed">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#3A4B41]" />
              <span>{analysis.limitationsNote}</span>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
