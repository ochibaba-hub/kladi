import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Heart,
  RotateCcw,
  Scissors,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  AvatarIdentity,
  HairDNA,
  HairParting,
  HairProfileStyle,
  HairStyle,
  HairTexture,
} from '../../shared/types';
import {
  getHairstyleMeta,
  getHairstyleThumbUrl,
  getHairstyleTrioUrl,
  HAIRSTYLE_CATALOG,
  HIGHLIGHT_SHADES,
  NATURAL_HAIR_SHADES,
} from './hairStudioCatalog';

function HairSlider({
  label,
  value,
  min,
  max,
  step = 0.02,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="flex justify-between text-[11.5px] mb-1">
        <span className="text-[#5C655F]">{label}</span>
        <span className="tabular-nums text-[#222B26] font-medium">
          {display ?? value.toFixed(2)}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="kladi-slider"
      />
    </div>
  );
}

interface HairStudioPanelProps {
  hair: HairDNA;
  beard: AvatarIdentity['beard'];
  originalHair: HairDNA;
  showingOriginal: boolean;
  compareMode: boolean;
  compareSlotA: HairDNA | null;
  compareSlotB: HairDNA | null;
  activeCompareSlot: 'A' | 'B';
  onUpdateHair: (patch: Partial<HairDNA>) => void;
  onSelectPreset: (style: HairStyle) => void;
  onUpdateBeard: (patch: Partial<AvatarIdentity['beard']>) => void;
  onToggleOriginal: () => void;
  onRestoreOriginal: () => void;
  onSaveOriginalHere: () => void;
  onSaveFavorite: (name: string) => void;
  onSetCompareSlot: (slot: 'A' | 'B') => void;
  onToggleCompareMode: () => void;
  onSwitchCompareSlot: (slot: 'A' | 'B') => void;
  onPreviewView: (view: 'front' | 'side' | 'back' | 'portrait') => void;
}

export default function HairStudioPanel({
  hair,
  beard,
  originalHair,
  showingOriginal,
  compareMode,
  compareSlotA,
  compareSlotB,
  activeCompareSlot,
  onUpdateHair,
  onSelectPreset,
  onUpdateBeard,
  onToggleOriginal,
  onRestoreOriginal,
  onSaveOriginalHere,
  onSaveFavorite,
  onSetCompareSlot,
  onToggleCompareMode,
  onSwitchCompareSlot,
  onPreviewView,
}: HairStudioPanelProps) {
  const [filter, setFilter] = useState<'all' | 'men' | 'women'>('all');
  const [query, setQuery] = useState('');
  const [saveName, setSaveName] = useState('');

  const activeMeta = getHairstyleMeta(hair.style);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return HAIRSTYLE_CATALOG.filter((item) => {
      if (filter !== 'all' && item.category !== filter) return false;
      if (q && !item.label.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [filter, query]);

  const handleSave = () => {
    const clean = saveName.trim() || `${activeMeta.label}`;
    onSaveFavorite(clean);
    setSaveName('');
  };

  return (
    <div className="space-y-5">
      {/* Header & angle inspection */}
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-[0.14em] text-[#3A4B41] font-semibold inline-flex items-center gap-1.5">
              <Scissors className="w-3.5 h-3.5" /> KLADI Hair Studio
            </p>
            <p className="text-[11px] text-[#5C655F] mt-0.5 leading-snug">
              Live 3D hairstyle swap on your avatar without regenerating the body.
            </p>
          </div>
          <button
            type="button"
            onClick={onRestoreOriginal}
            className="text-[10.5px] text-[#3A4B41] hover:underline inline-flex items-center gap-1 shrink-0 pt-0.5"
            title="Restore your original saved hairstyle"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        </div>

        {/* Front / Side / Rear / Close-up quick inspection buttons */}
        <div className="grid grid-cols-4 gap-1 bg-[#F7F5EF] border border-[#DDD8CB] p-1">
          {(
            [
              ['portrait', 'Close'],
              ['front', 'Front'],
              ['side', 'Side'],
              ['back', 'Rear'],
            ] as const
          ).map(([view, label]) => (
            <button
              key={view}
              type="button"
              onClick={() => onPreviewView(view)}
              className="py-1.5 text-[10.5px] uppercase tracking-[0.06em] text-[#5C655F] hover:bg-white hover:text-[#3A4B41] transition-colors"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Before / After & A/B Comparison */}
      <div className="bg-[#F7F5EF] border border-[#DDD8CB] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
            Compare &amp; History
          </span>
          <button
            type="button"
            onClick={onSaveOriginalHere}
            className="text-[10px] text-[#3A4B41] hover:underline"
          >
            Set as Original
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onToggleOriginal}
            className={`py-1.5 px-2 text-[11px] border transition-colors ${
              showingOriginal
                ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]'
                : 'bg-white text-[#222B26] border-[#DDD8CB] hover:border-[#3A4B41]'
            }`}
          >
            {showingOriginal ? 'Showing Original' : `Before / After`}
          </button>
          <button
            type="button"
            onClick={onToggleCompareMode}
            className={`py-1.5 px-2 text-[11px] border inline-flex items-center justify-center gap-1 transition-colors ${
              compareMode
                ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]'
                : 'bg-white text-[#222B26] border-[#DDD8CB] hover:border-[#3A4B41]'
            }`}
          >
            <ArrowLeftRight className="w-3 h-3" /> Compare A/B
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() =>
              compareMode && compareSlotA ? onSwitchCompareSlot('A') : onSetCompareSlot('A')
            }
            className={`px-2 py-1.5 text-[10.5px] border truncate ${
              compareMode && activeCompareSlot === 'A'
                ? 'bg-[#E6CFA7] text-[#222B26] border-[#3A4B41] font-medium'
                : 'bg-white text-[#5C655F] border-[#DDD8CB] hover:text-[#222B26]'
            }`}
          >
            A: {compareSlotA ? getHairstyleMeta(compareSlotA.style).label : 'Capture A'}
          </button>
          <button
            type="button"
            onClick={() =>
              compareMode && compareSlotB ? onSwitchCompareSlot('B') : onSetCompareSlot('B')
            }
            className={`px-2 py-1.5 text-[10.5px] border truncate ${
              compareMode && activeCompareSlot === 'B'
                ? 'bg-[#E6CFA7] text-[#222B26] border-[#3A4B41] font-medium'
                : 'bg-white text-[#5C655F] border-[#DDD8CB] hover:text-[#222B26]'
            }`}
          >
            B: {compareSlotB ? getHairstyleMeta(compareSlotB.style).label : 'Capture B'}
          </button>
        </div>
        {(compareSlotA || compareSlotB) && (
          <div className="flex justify-between text-[10px] text-[#5C655F]">
            <button
              type="button"
              onClick={() => onSetCompareSlot('A')}
              className="hover:text-[#3A4B41] underline"
            >
              Update A
            </button>
            <span>Orig: {getHairstyleMeta(originalHair.style).label}</span>
            <button
              type="button"
              onClick={() => onSetCompareSlot('B')}
              className="hover:text-[#3A4B41] underline"
            >
              Update B
            </button>
          </div>
        )}
      </div>

      {/* Category Filter + Search */}
      <div className="space-y-2">
        <div className="grid grid-cols-3 border border-[#DDD8CB] bg-[#F7F5EF]">
          {(['all', 'men', 'women'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`py-1.5 text-[11px] uppercase tracking-[0.1em] transition-colors ${
                filter === cat
                  ? 'bg-[#3A4B41] text-[#F7F5EF] font-medium'
                  : 'text-[#5C655F] hover:text-[#222B26]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#5C655F] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search fades, braids, locs, bob..."
            className="w-full border border-[#DDD8CB] bg-[#F7F5EF] pl-8 pr-3 py-1.5 text-xs focus:border-[#3A4B41] outline-none"
          />
        </div>
      </div>

      {/* Visual Thumbnail Hairstyle Gallery */}
      <div className="grid grid-cols-2 gap-2 max-h-[340px] overflow-y-auto pr-0.5">
        {filtered.map((item) => {
          const isSelected = hair.style === item.id;
          const thumbUrl =
            item.hasThumbnail === false ? null : getHairstyleThumbUrl(item.refRow, item.refCol);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectPreset(item.id)}
              className={`group text-left border transition-colors overflow-hidden bg-white ${
                isSelected
                  ? 'border-[#3A4B41] ring-1 ring-[#3A4B41]'
                  : 'border-[#DDD8CB] hover:border-[#3A4B41]/60'
              }`}
            >
              <div className="w-full aspect-[4/4.3] bg-[#A6A8AB] relative overflow-hidden">
                {thumbUrl ? (
                  <img
                    src={thumbUrl}
                    alt={`${item.label} preview`}
                    loading="lazy"
                    className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="w-full h-full bg-[#EFECE3] flex items-center justify-center text-[10px] uppercase tracking-[0.14em] text-[#5C655F]">
                    Clean Shave
                  </div>
                )}
              </div>
              <div className="px-2 py-1.5">
                <p
                  className={`text-[11px] leading-tight truncate ${
                    isSelected ? 'text-[#3A4B41] font-semibold' : 'text-[#222B26]'
                  }`}
                >
                  {item.label}
                </p>
                <p className="text-[9.5px] uppercase tracking-[0.08em] text-[#5C655F]">
                  {item.category}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active style summary + Front / Side / Rear reference trio */}
      <div className="border-t border-[#DDD8CB] pt-3 space-y-2">
        <div>
          <p className="text-xs font-semibold text-[#222B26]">{activeMeta.label}</p>
          <p className="text-[11px] text-[#5C655F] leading-relaxed">{activeMeta.description}</p>
        </div>
        {activeMeta.hasThumbnail !== false && (
          <div className="space-y-1">
            <p className="text-[9.5px] uppercase tracking-[0.12em] text-[#5C655F]">
              Front · Side · Rear Reference
            </p>
            <div className="border border-[#DDD8CB] bg-[#A6A8AB] overflow-hidden">
              <img
                src={getHairstyleTrioUrl(activeMeta.refRow, activeMeta.refCol)}
                alt={`${activeMeta.label} front, side, and rear reference`}
                className="w-full h-auto block"
              />
            </div>
          </div>
        )}
      </div>

      {/* Color & Highlights */}
      <div className="space-y-3 border-t border-[#DDD8CB] pt-4">
        <div className="flex items-center justify-between">
          <label className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
            Natural Hair Shades
          </label>
          <input
            type="color"
            value={hair.colorHex}
            onChange={(e) => onUpdateHair({ colorHex: e.target.value })}
            className="w-6 h-6 border border-[#DDD8CB] bg-transparent cursor-pointer"
            title="Pick custom hair color"
          />
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {NATURAL_HAIR_SHADES.map((shade) => (
            <button
              key={shade.hex}
              type="button"
              onClick={() => onUpdateHair({ colorHex: shade.hex })}
              className={`h-7 border transition-transform ${
                hair.colorHex.toLowerCase() === shade.hex.toLowerCase()
                  ? 'ring-2 ring-[#3A4B41] ring-offset-1 scale-105'
                  : 'border-[#DDD8CB]'
              }`}
              style={{ backgroundColor: shade.hex }}
              title={shade.label}
            />
          ))}
        </div>

        <div className="pt-1 space-y-2">
          <label className="flex items-center justify-between text-xs text-[#222B26] cursor-pointer">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#3A4B41]" /> Subtle Highlights
            </span>
            <input
              type="checkbox"
              checked={Boolean(hair.highlightsEnabled)}
              onChange={(e) =>
                onUpdateHair({
                  highlightsEnabled: e.target.checked,
                  highlightColorHex: hair.highlightColorHex || '#B9884B',
                })
              }
              className="accent-[#3A4B41]"
            />
          </label>
          {hair.highlightsEnabled && (
            <div className="grid grid-cols-6 gap-1.5">
              {HIGHLIGHT_SHADES.map((shade) => (
                <button
                  key={shade.hex}
                  type="button"
                  onClick={() => onUpdateHair({ highlightColorHex: shade.hex })}
                  className={`h-6 border ${
                    (hair.highlightColorHex || '#B9884B').toLowerCase() === shade.hex.toLowerCase()
                      ? 'ring-2 ring-[#3A4B41] ring-offset-1'
                      : 'border-[#DDD8CB]'
                  }`}
                  style={{ backgroundColor: shade.hex }}
                  title={shade.label}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Fine Geometry & Styling Sliders */}
      <div className="space-y-3 border-t border-[#DDD8CB] pt-4">
        <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
          Cut &amp; Volume Controls
        </p>

        <HairSlider
          label="Length"
          min={0.45}
          max={1.7}
          value={hair.length}
          onChange={(v) => onUpdateHair({ length: v })}
        />
        <HairSlider
          label="Volume"
          min={0.45}
          max={1.6}
          value={hair.volume}
          onChange={(v) => onUpdateHair({ volume: v })}
        />
        <HairSlider
          label="Hairline Position"
          min={-1}
          max={1}
          value={hair.hairline}
          onChange={(v) => onUpdateHair({ hairline: v })}
        />
        <HairSlider
          label="Density"
          min={0.35}
          max={1.45}
          value={hair.density ?? 1}
          onChange={(v) => onUpdateHair({ density: v })}
        />
        <HairSlider
          label="Curl Pattern"
          min={0}
          max={1}
          value={hair.curlPattern ?? 0.65}
          onChange={(v) => onUpdateHair({ curlPattern: v })}
        />
        {activeMeta.supportsFade && (
          <HairSlider
            label="Fade Height"
            min={0}
            max={1}
            value={hair.fadeHeight ?? activeMeta.defaultFadeHeight}
            onChange={(v) => onUpdateHair({ fadeHeight: v })}
          />
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <div>
            <label className="block text-[10px] uppercase tracking-[0.08em] text-[#5C655F] mb-1">
              Texture
            </label>
            <select
              value={hair.texture}
              onChange={(e) => onUpdateHair({ texture: e.target.value as HairTexture })}
              className="w-full border border-[#DDD8CB] bg-[#F7F5EF] px-2 py-1.5 text-xs"
            >
              <option value="coily">Coily</option>
              <option value="curly">Curly</option>
              <option value="wavy">Wavy</option>
              <option value="straight">Straight</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] uppercase tracking-[0.08em] text-[#5C655F] mb-1">
              Parting
            </label>
            <select
              value={hair.parting ?? 'none'}
              onChange={(e) => onUpdateHair({ parting: e.target.value as HairParting })}
              className="w-full border border-[#DDD8CB] bg-[#F7F5EF] px-2 py-1.5 text-xs"
            >
              <option value="none">None</option>
              <option value="middle">Middle</option>
              <option value="left">Left</option>
              <option value="right">Right</option>
            </select>
          </div>
          <div className="col-span-2">
            <label className="block text-[10px] uppercase tracking-[0.08em] text-[#5C655F] mb-1">
              Side &amp; Back Profile
            </label>
            <div className="grid grid-cols-3 border border-[#DDD8CB] bg-[#F7F5EF]">
              {(['taper', 'clean', 'full'] as HairProfileStyle[]).map((prof) => (
                <button
                  key={prof}
                  type="button"
                  onClick={() => onUpdateHair({ profileStyle: prof })}
                  className={`py-1.5 text-[11px] capitalize ${
                    (hair.profileStyle ?? 'taper') === prof
                      ? 'bg-[#3A4B41] text-[#F7F5EF]'
                      : 'text-[#5C655F] hover:text-[#222B26]'
                  }`}
                >
                  {prof}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Save Favourite Hairstyle */}
      <div className="border-t border-[#DDD8CB] pt-4 space-y-2">
        <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
          Save Favourite Hairstyle
        </label>
        <div className="flex gap-2">
          <input
            type="text"
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder={`e.g. ${activeMeta.label}`}
            className="flex-1 border border-[#DDD8CB] bg-[#F7F5EF] px-2.5 py-1.5 text-xs outline-none focus:border-[#3A4B41]"
          />
          <button
            type="button"
            onClick={handleSave}
            className="bg-[#3A4B41] text-[#E6CFA7] px-3 py-1.5 text-xs font-medium hover:bg-[#2B3830] inline-flex items-center gap-1 shrink-0"
          >
            <Heart className="w-3.5 h-3.5" /> Save
          </button>
        </div>
      </div>

      {/* Facial Hair */}
      <div className="border-t border-[#DDD8CB] pt-4 space-y-2.5">
        <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
          Facial Hair
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[10px] text-[#5C655F] mb-1">Beard</label>
            <select
              value={beard.beardStyle}
              onChange={(e) =>
                onUpdateBeard({ beardStyle: e.target.value as AvatarIdentity['beard']['beardStyle'] })
              }
              className="w-full border border-[#DDD8CB] bg-[#F7F5EF] px-2 py-1.5 text-xs"
            >
              <option value="none">None</option>
              <option value="stubble">Stubble</option>
              <option value="goatee">Goatee</option>
              <option value="short_beard">Short Beard</option>
              <option value="full_beard">Full Beard</option>
            </select>
          </div>
          <div>
            <label className="block text-[10px] text-[#5C655F] mb-1">Mustache</label>
            <select
              value={beard.mustacheStyle}
              onChange={(e) =>
                onUpdateBeard({
                  mustacheStyle: e.target.value as AvatarIdentity['beard']['mustacheStyle'],
                })
              }
              className="w-full border border-[#DDD8CB] bg-[#F7F5EF] px-2 py-1.5 text-xs"
            >
              <option value="none">None</option>
              <option value="classic">Classic</option>
              <option value="thin">Thin</option>
              <option value="handlebar">Handlebar</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
