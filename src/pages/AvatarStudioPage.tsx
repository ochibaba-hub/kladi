import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Camera,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  RotateCcw,
  Save,
  Search,
  Shirt,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_AVATAR_IDENTITY,
  DEFAULT_OUTFIT,
  type AvatarIdentity,
  type HairStyle,
  type OutfitConfig,
  type SavedAvatarRecord,
  type SavedOutfitRecord,
} from '../shared/types';
import { apiFetch } from '../lib/api';
import { syncAvatarToFirestore, syncOutfitToFirestore } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import { KladiAvatarEngine, type CameraPreset, type LoadedGlbInfo } from '../components/avatar/AvatarEngine';

type StudioTab = 'model' | 'web' | 'outfit' | 'accessories' | 'face' | 'hair' | 'body' | 'saved';

interface WebClothingResultItem {
  id: string;
  title: string;
  brand: string;
  store: string;
  priceText: string;
  category: string;
  colorName: string;
  colorHex: string;
  description: string;
  sourceUrl: string;
  outfitPatch: Partial<OutfitConfig>;
  sourceType?: 'grounded_web' | 'ai_catalog' | 'kladi_catalogue';
}

const HAIR_OPTIONS: { value: HairStyle; label: string }[] = [
  { value: 'taper_locs', label: 'Taper Locs' },
  { value: 'afro_short', label: 'Short Afro' },
  { value: 'afro_full', label: 'Full Afro' },
  { value: 'box_braids', label: 'Box Braids' },
  { value: 'buzz_fade', label: 'Buzz Fade' },
  { value: 'curly_shag', label: 'Curly Shag' },
  { value: 'wavy_bob', label: 'Wavy Bob' },
  { value: 'long_straight', label: 'Long Straight' },
  { value: 'long_wavy', label: 'Long Wavy' },
  { value: 'sleek_bun', label: 'Sleek Bun' },
  { value: 'side_part', label: 'Side Part' },
  { value: 'bald', label: 'Bald' },
];

const SKIN_SWATCHES = ['#F2D6C1', '#DEBA9D', '#C6956E', '#9B6B49', '#7C4F35', '#5C3926', '#3E2518'];
const BRAND_SWATCHES = ['#3A4B41', '#2B3830', '#E6CFA7', '#D5BA8A', '#F7F5EF', '#222B26', '#3D2B22', '#6C7570'];

function SliderField({
  label,
  value,
  min = -1,
  max = 1,
  step = 0.05,
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (val: number) => void;
}) {
  return (
    <div>
      <div className="flex justify-between text-xs mb-1.5">
        <span className="text-[#5C655F]">{label}</span>
        <span className="tabular-nums text-[#222B26]">{value.toFixed(2)}</span>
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

export default function AvatarStudioPage() {
  const { user } = useAuth();
  const { pendingAvatarOutfitPatch, setPendingAvatarOutfitPatch, toast } = useCart();

  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<KladiAvatarEngine | null>(null);

  const [identity, setIdentity] = useState<AvatarIdentity>(DEFAULT_AVATAR_IDENTITY);
  const [outfit, setOutfit] = useState<OutfitConfig>(DEFAULT_OUTFIT);
  const [tab, setTab] = useState<StudioTab>('web');
  const [preset, setPreset] = useState<CameraPreset>('full');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [avatarName, setAvatarName] = useState('KLADI Studio Look');
  const [outfitName, setOutfitName] = useState('Feldgrau Tailoring');
  const [savedAvatars, setSavedAvatars] = useState<SavedAvatarRecord[]>([]);
  const [savedOutfits, setSavedOutfits] = useState<SavedOutfitRecord[]>([]);
  const [capabilities, setCapabilities] = useState<{
    photoTo3d: { disclosure: string };
    virtualTryOn: { disclosure: string };
  } | null>(null);

  const glbInputRef = useRef<HTMLInputElement | null>(null);
  const [loadedModel, setLoadedModel] = useState<LoadedGlbInfo | null>(null);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelDragging, setModelDragging] = useState(false);
  const [morphValues, setMorphValues] = useState<Record<string, number>>({});

  // Web Clothing Search state
  const [webQuery, setWebQuery] = useState('');
  const [webLoading, setWebLoading] = useState(false);
  const [webError, setWebError] = useState<string | null>(null);
  const [webItems, setWebItems] = useState<WebClothingResultItem[]>([]);
  const [webSources, setWebSources] = useState<Array<{ title: string; url: string }>>([]);
  const [webNotice, setWebNotice] = useState<string | null>(null);
  const [appliedWebId, setAppliedWebId] = useState<string | null>(null);

  // Apply Marketplace "Try on Avatar" outfit patch handoff if present
  useEffect(() => {
    if (pendingAvatarOutfitPatch) {
      setOutfit((prev) => ({ ...prev, ...pendingAvatarOutfitPatch }));
      setPendingAvatarOutfitPatch(null);
      toast('Applied garment preview to your 3D avatar.', 'success');
    }
  }, [pendingAvatarOutfitPatch, setPendingAvatarOutfitPatch, toast]);

  // Mount Three.js engine once
  useEffect(() => {
    if (!mountRef.current) return;
    const engine = new KladiAvatarEngine(mountRef.current);
    engineRef.current = engine;
    engine.updateAvatar(identity, outfit);
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-render parametric mesh on DNA or outfit changes
  useEffect(() => {
    engineRef.current?.updateAvatar(identity, outfit);
  }, [identity, outfit]);

  // Load capabilities & user's saved library
  useEffect(() => {
    apiFetch<{ photoTo3d: { disclosure: string }; virtualTryOn: { disclosure: string } }>('/api/avatar/capabilities')
      .then(setCapabilities)
      .catch(() => {});
  }, []);

  const refreshSaved = () => {
    if (!user) return;
    Promise.all([
      apiFetch<{ avatars: SavedAvatarRecord[] }>('/api/avatars').catch(() => ({ avatars: [] })),
      apiFetch<{ outfits: SavedOutfitRecord[] }>('/api/outfits').catch(() => ({ outfits: [] })),
    ]).then(([a, o]) => {
      setSavedAvatars(a.avatars);
      setSavedOutfits(o.outfits);
    });
  };

  useEffect(() => {
    refreshSaved();
  }, [user]);

  const handleCamera = (next: CameraPreset) => {
    setPreset(next);
    engineRef.current?.setCameraPreset(next);
  };

  const handleSaveAvatar = async () => {
    if (!user) {
      toast('Sign in to save your avatar.', 'info');
      return;
    }
    try {
      const res = await apiFetch<{ avatar: SavedAvatarRecord }>('/api/avatars', {
        method: 'POST',
        json: {
          name: avatarName.trim() || 'My Avatar',
          source: 'custom',
          identityNotes: 'Created in KLADI 3D Avatar Studio',
          identity,
          lastOutfit: outfit,
        },
      });
      syncAvatarToFirestore(res.avatar).catch(() => {});
      refreshSaved();
      toast('Avatar saved to your studio library.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save avatar.', 'error');
    }
  };

  const handleSaveOutfit = async () => {
    if (!user) {
      toast('Sign in to save outfits.', 'info');
      return;
    }
    try {
      const res = await apiFetch<{ outfit: SavedOutfitRecord }>('/api/outfits', {
        method: 'POST',
        json: {
          name: outfitName.trim() || 'Saved Look',
          outfit,
        },
      });
      syncOutfitToFirestore(res.outfit).catch(() => {});
      refreshSaved();
      toast('Outfit preset saved.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to save outfit.', 'error');
    }
  };

  const handleDeleteAvatar = async (id: string) => {
    await apiFetch(`/api/avatars/${id}`, { method: 'DELETE' }).catch(() => {});
    refreshSaved();
  };

  const handleDeleteOutfit = async (id: string) => {
    await apiFetch(`/api/outfits/${id}`, { method: 'DELETE' }).catch(() => {});
    refreshSaved();
  };

  const handleWebSearch = async (e?: React.FormEvent, presetQuery?: string) => {
    if (e) e.preventDefault();
    const q = (presetQuery ?? webQuery).trim();
    if (q.length < 2) {
      toast('Enter at least 2 characters to search for clothes.', 'info');
      return;
    }
    if (presetQuery) setWebQuery(presetQuery);
    setWebLoading(true);
    setWebError(null);
    setWebNotice(null);
    try {
      const res = await apiFetch<{
        items: WebClothingResultItem[];
        sources: Array<{ title: string; url: string }>;
        notice?: string | null;
      }>('/api/avatar/web-cloth-search', {
        method: 'POST',
        json: { query: q },
      });
      setWebItems(res.items || []);
      setWebSources(res.sources || []);
      setWebNotice(res.notice || null);
      if (!res.items || res.items.length === 0) {
        setWebError('No structured garment matches were found for that search. Try a broader query like "grey tailored blazer".');
      }
    } catch (err) {
      setWebItems([]);
      setWebSources([]);
      setWebNotice(null);
      setWebError(err instanceof Error ? err.message : 'Web clothing search is currently unavailable.');
    } finally {
      setWebLoading(false);
    }
  };

  const handleTryWebItem = (item: WebClothingResultItem) => {
    if (engineRef.current?.hasCustomModel()) {
      engineRef.current.clearCustomModel();
      setLoadedModel(null);
      setMorphValues({});
    }
    setOutfit((prev) => ({ ...prev, ...item.outfitPatch }));
    setAppliedWebId(item.id);
    toast(`Trying "${item.title}" on your 3D avatar.`, 'success');
  };

  const handleImportGlbFile = async (file: File) => {
    const ext = file.name.toLowerCase();
    if (!ext.endsWith('.glb') && !ext.endsWith('.gltf')) {
      toast('Please choose a .glb or .gltf 3D character file.', 'error');
      return;
    }
    if (!engineRef.current) return;
    setModelLoading(true);
    try {
      const buffer = await file.arrayBuffer();
      const info = await engineRef.current.loadGlbFromArrayBuffer(buffer, file.name);
      setLoadedModel(info);
      setAvatarName(file.name.replace(/\.(glb|gltf)$/i, ''));
      const defaults: Record<string, number> = {};
      info.morphTargetNames.forEach((n) => {
        defaults[n] = 0;
      });
      setMorphValues(defaults);
      setTab('model');
      toast(`Loaded ${file.name} (${info.triangleCount.toLocaleString()} tris).`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to parse 3D model file.', 'error');
    } finally {
      setModelLoading(false);
    }
  };

  const handleClearGlbModel = () => {
    engineRef.current?.clearCustomModel();
    setLoadedModel(null);
    setMorphValues({});
    setAvatarName('KLADI Studio Look');
    toast('Switched back to built-in parametric avatar.', 'info');
  };

  const handleMorphChange = (name: string, val: number) => {
    setMorphValues((prev) => ({ ...prev, [name]: val }));
    engineRef.current?.setMorphTargetValue(name, val);
  };

  const resetAll = () => {
    setIdentity(DEFAULT_AVATAR_IDENTITY);
    setOutfit(DEFAULT_OUTFIT);
    setAppliedWebId(null);
    handleCamera('full');
  };

  return (
    <div className="h-full flex flex-col lg:flex-row bg-[#E4D2B2] overflow-hidden">
      {/* 3D Viewport (No backdrop-filter over active WebGL canvas) */}
      <div
        className="relative flex-1 min-h-[380px]"
        onDragOver={(e) => {
          e.preventDefault();
          if (!modelDragging) setModelDragging(true);
        }}
        onDragLeave={() => setModelDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setModelDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) void handleImportGlbFile(file);
        }}
      >
        <div ref={mountRef} className="w-full h-full" />

        {/* Drag-and-drop highlight overlay (solid rgba, no backdrop-filter) */}
        {modelDragging && (
          <div className="absolute inset-3 border-2 border-dashed border-[#3A4B41] bg-[#F7F5EF]/80 flex flex-col items-center justify-center pointer-events-none">
            <Upload className="w-8 h-8 text-[#3A4B41] mb-2" />
            <p className="font-display text-2xl text-[#3A4B41]">Drop .GLB / .GLTF Character</p>
            <p className="text-xs text-[#5C655F] mt-1">Auto-scaled to 1.76m and grounded on the studio pedestal</p>
          </div>
        )}

        {/* Subtle Title Overlay */}
        <div className="absolute top-4 left-4 pointer-events-none">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#3A4B41]">3D Avatar Studio</p>
          <p className="font-display text-2xl text-[#222B26]">{avatarName}</p>
        </div>

        {/* Hidden GLB input */}
        <input
          ref={glbInputRef}
          type="file"
          accept=".glb,.gltf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleImportGlbFile(file);
            e.target.value = '';
          }}
        />

        {/* Toggle Drawer Button (mobile/desktop) */}
        <button
          type="button"
          onClick={() => setDrawerOpen((o) => !o)}
          className="absolute top-4 right-4 bg-[#3A4B41] text-[#F7F5EF] px-3.5 py-2 text-xs inline-flex items-center gap-1.5 hover:bg-[#2B3830]"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#E6CFA7]" />
          {drawerOpen ? 'Hide Controls' : 'Customize'}
        </button>

        {/* Bottom Camera & Reset Bar (opaque surface, not frosted over WebGL) */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-[#F7F5EF] border border-[#DDD8CB] p-1 shadow-sm">
          {(['full', 'portrait', 'footwear'] as CameraPreset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => handleCamera(p)}
              className={`px-3 py-1.5 text-xs capitalize transition-colors ${
                preset === p ? 'bg-[#3A4B41] text-[#F7F5EF]' : 'text-[#5C655F] hover:text-[#222B26]'
              }`}
            >
              <Camera className="w-3 h-3 inline mr-1" />
              {p}
            </button>
          ))}
          <button
            type="button"
            onClick={resetAll}
            className="px-2.5 py-1.5 text-xs text-[#5C655F] hover:text-[#3A4B41] border-l border-[#DDD8CB]"
            title="Reset avatar and outfit"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Right Control Panel */}
      {drawerOpen && (
        <aside className="w-full lg:w-[390px] bg-[#FFFFFF] border-t lg:border-t-0 lg:border-l border-[#DDD8CB] flex flex-col max-h-[52vh] lg:max-h-full">
          {/* Tabs */}
          <div className="flex overflow-x-auto border-b border-[#DDD8CB] bg-[#F7F5EF] shrink-0">
            {(
              [
                ['model', '3D Model'],
                ['web', 'Web Search'],
                ['outfit', 'Outfit'],
                ['accessories', 'Acc.'],
                ['face', 'Face'],
                ['hair', 'Hair'],
                ['body', 'Body'],
                ['saved', 'Saved'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`px-3.5 py-3 text-[11px] uppercase tracking-[0.1em] whitespace-nowrap border-b-2 transition-colors ${
                  tab === key
                    ? 'border-[#3A4B41] text-[#3A4B41] font-semibold bg-white'
                    : 'border-transparent text-[#5C655F] hover:text-[#222B26]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {tab === 'model' && (
              <div className="space-y-4">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold flex items-center gap-1.5">
                    <Box className="w-3.5 h-3.5" /> Import High-Poly Digital Human (.GLB)
                  </p>
                  <p className="text-[11.5px] text-[#5C655F] mt-1 leading-relaxed">
                    Load real sculpted `.glb` or `.gltf` characters exported from MetaHuman, Character Creator 4, Blender, Daz 3D, or MakeHuman directly onto the KLADI studio pedestal with full PBR lighting and live blendshape sliders.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => glbInputRef.current?.click()}
                  disabled={modelLoading}
                  className="w-full border-2 border-dashed border-[#3A4B41]/45 bg-[#F7F5EF] hover:border-[#3A4B41] hover:bg-[#EFECE3] rounded-xl p-5 text-center transition-colors"
                >
                  {modelLoading ? (
                    <Loader2 className="w-6 h-6 text-[#3A4B41] animate-spin mx-auto mb-2" />
                  ) : (
                    <Upload className="w-6 h-6 text-[#3A4B41] mx-auto mb-2" />
                  )}
                  <p className="text-xs font-semibold text-[#222B26]">
                    {modelLoading ? 'Loading 3D mesh...' : 'Choose or Drop a .GLB / .GLTF File'}
                  </p>
                  <p className="text-[11px] text-[#5C655F] mt-1">
                    Auto-centered, scaled to 1.76m, grounded flush on pedestal
                  </p>
                </button>

                {loadedModel && (
                  <div className="bg-[#F7F5EF] border border-[#DDD8CB] rounded-xl p-3.5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase tracking-[0.12em] text-[#5C655F]">Active Custom Model</p>
                        <p className="text-xs font-semibold text-[#222B26] truncate">{loadedModel.name}</p>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearGlbModel}
                        className="text-[11px] text-[#6F2929] hover:underline shrink-0"
                      >
                        Remove
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="bg-white border border-[#DDD8CB] rounded-lg py-2 px-1">
                        <p className="text-[10px] text-[#5C655F]">Triangles</p>
                        <p className="text-xs font-semibold text-[#3A4B41] tabular-nums">
                          {loadedModel.triangleCount.toLocaleString()}
                        </p>
                      </div>
                      <div className="bg-white border border-[#DDD8CB] rounded-lg py-2 px-1">
                        <p className="text-[10px] text-[#5C655F]">Morphs</p>
                        <p className="text-xs font-semibold text-[#3A4B41] tabular-nums">
                          {loadedModel.morphTargetNames.length}
                        </p>
                      </div>
                      <div className="bg-white border border-[#DDD8CB] rounded-lg py-2 px-1">
                        <p className="text-[10px] text-[#5C655F]">Clips</p>
                        <p className="text-xs font-semibold text-[#3A4B41] tabular-nums">
                          {loadedModel.animationNames.length}
                        </p>
                      </div>
                    </div>

                    {loadedModel.morphTargetNames.length > 0 && (
                      <div className="pt-2 border-t border-[#DDD8CB] space-y-2.5 max-h-60 overflow-y-auto pr-1">
                        <p className="text-[10px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold">
                          Live Morph Targets / Blendshapes
                        </p>
                        {loadedModel.morphTargetNames.slice(0, 24).map((name) => (
                          <SliderField
                            key={name}
                            label={name}
                            min={0}
                            max={1}
                            step={0.02}
                            value={morphValues[name] ?? 0}
                            onChange={(v) => handleMorphChange(name, v)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="bg-[#EFECE3] border border-[#DDD8CB] rounded-lg p-3 text-[11px] text-[#5C655F] leading-relaxed space-y-1.5">
                  <p className="font-semibold text-[#3A4B41] inline-flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5" /> Achieving ZBrush / MetaHuman Realism
                  </p>
                  <p>
                    Photorealistic sculpted muscle anatomy, skin pores, and hair cards cannot be generated purely from procedural math in JavaScript. Export a high-poly `.glb` base mesh from Character Creator 4, Blender, Daz 3D, or MetaHuman and drop it here to inspect it live under KLADI studio lighting.
                  </p>
                </div>
              </div>
            )}

            {tab === 'web' && (
              <div className="space-y-4">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5" /> Web Clothing Search & Try-On
                  </p>
                  <p className="text-[11.5px] text-[#5C655F] mt-1 leading-relaxed">
                    Search real garments across the web and preview their style and color directly on your 3D avatar.
                  </p>
                </div>

                <form onSubmit={handleWebSearch} className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-[#5C655F] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={webQuery}
                      onChange={(e) => setWebQuery(e.target.value)}
                      placeholder="e.g. grey tailored blazer, white shirt..."
                      className="w-full border border-[#DDD8CB] rounded-lg pl-8 pr-3 py-2 text-[12.5px] bg-[#F7F5EF] focus:border-[#3A4B41] outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={webLoading}
                    className="bg-[#3A4B41] text-[#E6CFA7] px-3.5 py-2 rounded-lg text-xs font-medium hover:bg-[#2B3830] disabled:opacity-50 inline-flex items-center gap-1.5 shrink-0"
                  >
                    {webLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Search'}
                  </button>
                </form>

                {/* Quick Suggestions */}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Grey tailored blazer',
                    'White linen shirt',
                    'Black Chelsea boots',
                    'Feldgrau midi dress',
                  ].map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => handleWebSearch(undefined, suggestion)}
                      className="text-[11px] bg-[#F7F5EF] border border-[#DDD8CB] rounded-full px-2.5 py-1 text-[#3A4B41] hover:border-[#3A4B41] transition-colors"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>

                {webNotice && (
                  <div className="bg-[#EFECE3] border border-[#DDD8CB] text-[#3A4B41] rounded-lg p-2.5 text-[11px] leading-relaxed flex items-start gap-2">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{webNotice}</span>
                  </div>
                )}

                {webError && (
                  <div className="bg-[#6F2929]/10 border border-[#6F2929]/30 text-[#6F2929] rounded-lg p-3 text-xs leading-relaxed">
                    {webError}
                  </div>
                )}

                {webItems.length > 0 && (
                  <div className="space-y-3">
                    {webItems.map((item) => {
                      const isApplied = appliedWebId === item.id;
                      const isInternal = item.sourceUrl?.startsWith('/product/');
                      const safeHref =
                        item.sourceUrl &&
                        (isInternal || item.sourceUrl.startsWith('https://') || item.sourceUrl.startsWith('http://'))
                          ? item.sourceUrl
                          : '';
                      return (
                        <div
                          key={item.id}
                          className={`border rounded-xl p-3 space-y-2 transition-colors ${
                            isApplied
                              ? 'border-[#3A4B41] bg-[#F7F5EF]'
                              : 'border-[#DDD8CB] bg-white hover:border-[#3A4B41]/60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[10px] uppercase tracking-[0.1em] text-[#5C655F]">
                                {item.sourceType === 'kladi_catalogue' ? 'KLADI · ' : ''}
                                {item.brand ? `${item.brand} · ` : ''}
                                {item.store}
                              </p>
                              <h3 className="text-[13px] font-medium text-[#222B26] leading-snug">
                                {item.title}
                              </h3>
                            </div>
                            <span
                              className="w-5 h-5 rounded-full border border-[#DDD8CB] shrink-0 mt-0.5"
                              style={{ backgroundColor: item.colorHex }}
                              title={item.colorName || item.colorHex}
                            />
                          </div>

                          {item.description && (
                            <p className="text-[11.5px] text-[#5C655F] leading-relaxed">
                              {item.description}
                            </p>
                          )}

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-xs font-semibold text-[#3A4B41] tabular-nums">
                              {item.priceText}
                            </span>
                            <div className="flex items-center gap-2">
                              {safeHref && (
                                <a
                                  href={safeHref}
                                  target={isInternal ? undefined : '_blank'}
                                  rel={isInternal ? undefined : 'noopener noreferrer'}
                                  className="text-[11px] text-[#5C655F] hover:text-[#3A4B41] inline-flex items-center gap-1"
                                >
                                  {item.sourceType === 'kladi_catalogue'
                                    ? 'View'
                                    : item.sourceType === 'ai_catalog'
                                    ? 'Shop'
                                    : 'Source'}{' '}
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => handleTryWebItem(item)}
                                className={`px-3 py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                                  isApplied
                                    ? 'bg-[#E6CFA7] text-[#222B26]'
                                    : 'bg-[#3A4B41] text-[#F7F5EF] hover:bg-[#2B3830]'
                                }`}
                              >
                                <Shirt className="w-3 h-3" />
                                {isApplied ? 'Applied' : 'Try on Avatar'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {webSources.length > 0 && (
                  <div className="border-t border-[#DDD8CB] pt-3 space-y-1.5">
                    <p className="text-[10px] uppercase tracking-[0.12em] text-[#5C655F] font-medium">
                      Grounded Web Sources
                    </p>
                    <div className="flex flex-col gap-1">
                      {webSources.slice(0, 6).map((src) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-[#3A4B41] hover:underline truncate inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" />
                          <span className="truncate">{src.title}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                <div className="bg-[#EFECE3] border border-[#DDD8CB] rounded-lg p-2.5 text-[10.5px] text-[#5C655F] leading-relaxed">
                  Try-on previews map searched garment category, silhouette, and color onto the parametric 3D mannequin. Photographic cloth simulation requires an external VTON provider API.
                </div>
              </div>
            )}

            {tab === 'outfit' && (
              <>
                <div>
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">Inner Top</label>
                  <select
                    value={outfit.innerTop}
                    onChange={(e) => setOutfit((o) => ({ ...o, innerTop: e.target.value as OutfitConfig['innerTop'] }))}
                    className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF] mb-2"
                  >
                    <option value="sweater">Knit Sweater</option>
                    <option value="shirt">Tailored Shirt</option>
                    <option value="tee">Minimal Tee</option>
                    <option value="sport_top">Sport Top</option>
                    <option value="none">None</option>
                  </select>
                  <div className="flex gap-1.5 flex-wrap">
                    {BRAND_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setOutfit((o) => ({ ...o, innerTopColor: hex }))}
                        className={`w-6 h-6 border ${outfit.innerTopColor === hex ? 'ring-2 ring-[#3A4B41] ring-offset-1' : 'border-[#DDD8CB]'}`}
                        style={{ backgroundColor: hex }}
                        aria-label={`Set inner top color ${hex}`}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">Outerwear</label>
                  <select
                    value={outfit.outerwear}
                    onChange={(e) => setOutfit((o) => ({ ...o, outerwear: e.target.value as OutfitConfig['outerwear'] }))}
                    className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF] mb-2"
                  >
                    <option value="blazer">Structured Blazer</option>
                    <option value="jacket">Tailored Jacket</option>
                    <option value="varsity">Varsity</option>
                    <option value="hoodie">Hoodie</option>
                    <option value="puffer">Puffer</option>
                    <option value="zip_track">Zip Track</option>
                    <option value="none">None</option>
                  </select>
                  <div className="flex gap-1.5 flex-wrap">
                    {BRAND_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setOutfit((o) => ({ ...o, outerwearColor: hex }))}
                        className={`w-6 h-6 border ${outfit.outerwearColor === hex ? 'ring-2 ring-[#3A4B41] ring-offset-1' : 'border-[#DDD8CB]'}`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">Bottoms / Dress</label>
                  <div className="grid grid-cols-2 gap-2 mb-2">
                    <select
                      value={outfit.bottom}
                      onChange={(e) => setOutfit((o) => ({ ...o, bottom: e.target.value as OutfitConfig['bottom'], dress: 'none' }))}
                      className="border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="trousers">Trousers</option>
                      <option value="cargo">Cargo</option>
                      <option value="jeans">Jeans</option>
                      <option value="joggers">Joggers</option>
                      <option value="shorts">Shorts</option>
                      <option value="sport_shorts">Sport Shorts</option>
                      <option value="skirt">Skirt</option>
                    </select>
                    <select
                      value={outfit.dress}
                      onChange={(e) => setOutfit((o) => ({ ...o, dress: e.target.value as OutfitConfig['dress'] }))}
                      className="border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">No Dress</option>
                      <option value="midi_dress">Midi Dress</option>
                    </select>
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    {BRAND_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setOutfit((o) => ({ ...o, bottomColor: hex, dressColor: hex }))}
                        className="w-6 h-6 border border-[#DDD8CB]"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">Footwear</label>
                  <select
                    value={outfit.shoes}
                    onChange={(e) => setOutfit((o) => ({ ...o, shoes: e.target.value as OutfitConfig['shoes'] }))}
                    className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF] mb-2"
                  >
                    <option value="boots">Chelsea Boots</option>
                    <option value="loafers">Loafers</option>
                    <option value="sneakers">Sneakers</option>
                    <option value="sandals">Sandals</option>
                    <option value="slides">Slides</option>
                  </select>
                  <div className="flex gap-1.5 flex-wrap">
                    {['#3D2B22', '#1D1815', '#3A4B41', '#E6CFA7', '#F7F5EF'].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setOutfit((o) => ({ ...o, shoeColor: hex }))}
                        className="w-6 h-6 border border-[#DDD8CB]"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === 'accessories' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Eyewear</label>
                    <select
                      value={outfit.glasses}
                      onChange={(e) => setOutfit((o) => ({ ...o, glasses: e.target.value as OutfitConfig['glasses'] }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="round">Round</option>
                      <option value="rectangular">Rectangular</option>
                      <option value="sunglasses">Sunglasses</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Headwear</label>
                    <select
                      value={outfit.headwear}
                      onChange={(e) => setOutfit((o) => ({ ...o, headwear: e.target.value as OutfitConfig['headwear'] }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="cap">Cap</option>
                      <option value="beanie">Beanie</option>
                      <option value="bucket_hat">Bucket Hat</option>
                      <option value="fedora">Fedora</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Bag</label>
                    <select
                      value={outfit.bag}
                      onChange={(e) => setOutfit((o) => ({ ...o, bag: e.target.value as OutfitConfig['bag'] }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="crossbody">Crossbody</option>
                      <option value="tote">Tote</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Watch</label>
                    <select
                      value={outfit.watch}
                      onChange={(e) => setOutfit((o) => ({ ...o, watch: e.target.value as OutfitConfig['watch'] }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="classic">Classic</option>
                      <option value="metal">Metal</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Necklace</label>
                    <select
                      value={outfit.necklace}
                      onChange={(e) => setOutfit((o) => ({ ...o, necklace: e.target.value as OutfitConfig['necklace'] }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="chain">Chain</option>
                      <option value="pendant">Pendant</option>
                      <option value="pearls">Pearls</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Earrings</label>
                    <select
                      value={outfit.earrings}
                      onChange={(e) => setOutfit((o) => ({ ...o, earrings: e.target.value as OutfitConfig['earrings'] }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="studs">Studs</option>
                      <option value="hoops">Hoops</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Bracelet</label>
                    <select
                      value={outfit.bracelet}
                      onChange={(e) => setOutfit((o) => ({ ...o, bracelet: e.target.value as OutfitConfig['bracelet'] }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="cuff">Cuff</option>
                      <option value="beaded">Beaded</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Tattoo</label>
                    <select
                      value={outfit.tattoo}
                      onChange={(e) => setOutfit((o) => ({ ...o, tattoo: e.target.value as OutfitConfig['tattoo'] }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="forearm_band">Forearm Band</option>
                      <option value="sleeve_geo">Geometric Sleeve</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {tab === 'face' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-2">Skin Tone</label>
                  <div className="flex gap-2 flex-wrap">
                    {SKIN_SWATCHES.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setIdentity((i) => ({ ...i, skin: { ...i.skin, colorHex: hex } }))}
                        className={`w-7 h-7 border ${identity.skin.colorHex === hex ? 'ring-2 ring-[#3A4B41] ring-offset-1' : 'border-[#DDD8CB]'}`}
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
                <SliderField label="Head Width" value={identity.face.headWidth} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, headWidth: v } }))} />
                <SliderField label="Face Length" value={identity.face.faceLength} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, faceLength: v } }))} />
                <SliderField label="Jaw Width" value={identity.face.jawWidth} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, jawWidth: v } }))} />
                <SliderField label="Eye Size" value={identity.eyes.size} onChange={(v) => setIdentity((i) => ({ ...i, eyes: { ...i.eyes, size: v } }))} />
                <SliderField label="Eye Spacing" value={identity.eyes.spacing} onChange={(v) => setIdentity((i) => ({ ...i, eyes: { ...i.eyes, spacing: v } }))} />
                <SliderField label="Nose Width" value={identity.nose.width} onChange={(v) => setIdentity((i) => ({ ...i, nose: { ...i.nose, width: v } }))} />
                <SliderField label="Lip Fullness" value={identity.mouth.lipFullness} onChange={(v) => setIdentity((i) => ({ ...i, mouth: { ...i.mouth, lipFullness: v } }))} />
                <SliderField label="Blush" min={0} max={1} value={identity.skin.blush} onChange={(v) => setIdentity((i) => ({ ...i, skin: { ...i.skin, blush: v } }))} />
                <SliderField label="Lipstick" min={0} max={1} value={identity.skin.lipstickIntensity} onChange={(v) => setIdentity((i) => ({ ...i, skin: { ...i.skin, lipstickIntensity: v } }))} />
              </div>
            )}

            {tab === 'hair' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">Hair Style</label>
                  <select
                    value={identity.hair.style}
                    onChange={(e) => setIdentity((i) => ({ ...i, hair: { ...i.hair, style: e.target.value as HairStyle } }))}
                    className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]"
                  >
                    {HAIR_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-2">Hair Color</label>
                  <div className="flex gap-2">
                    {['#1D1714', '#3B281E', '#5E3D28', '#8C6239', '#B99268', '#3A4B41'].map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setIdentity((i) => ({ ...i, hair: { ...i.hair, colorHex: hex }, beard: { ...i.beard, colorHex: hex } }))}
                        className="w-6 h-6 border border-[#DDD8CB]"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                </div>
                <SliderField label="Length" min={0.5} max={1.6} value={identity.hair.length} onChange={(v) => setIdentity((i) => ({ ...i, hair: { ...i.hair, length: v } }))} />
                <SliderField label="Volume" min={0.5} max={1.5} value={identity.hair.volume} onChange={(v) => setIdentity((i) => ({ ...i, hair: { ...i.hair, volume: v } }))} />
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#DDD8CB]">
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Beard</label>
                    <select
                      value={identity.beard.beardStyle}
                      onChange={(e) => setIdentity((i) => ({ ...i, beard: { ...i.beard, beardStyle: e.target.value as AvatarIdentity['beard']['beardStyle'] } }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="stubble">Stubble</option>
                      <option value="goatee">Goatee</option>
                      <option value="short_beard">Short Beard</option>
                      <option value="full_beard">Full Beard</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">Mustache</label>
                    <select
                      value={identity.beard.mustacheStyle}
                      onChange={(e) => setIdentity((i) => ({ ...i, beard: { ...i.beard, mustacheStyle: e.target.value as AvatarIdentity['beard']['mustacheStyle'] } }))}
                      className="w-full border border-[#DDD8CB] px-2.5 py-2 text-sm bg-[#F7F5EF]"
                    >
                      <option value="none">None</option>
                      <option value="classic">Classic</option>
                      <option value="thin">Thin</option>
                      <option value="handlebar">Handlebar</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {tab === 'body' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">Presentation</label>
                  <select
                    value={identity.body.presentation}
                    onChange={(e) => setIdentity((i) => ({ ...i, body: { ...i.body, presentation: e.target.value as AvatarIdentity['body']['presentation'] } }))}
                    className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]"
                  >
                    <option value="androgynous">Androgynous</option>
                    <option value="feminine">Feminine</option>
                    <option value="masculine">Masculine</option>
                  </select>
                </div>
                <SliderField label="Height" min={0.8} max={1.2} value={identity.body.height} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, height: v } }))} />
                <SliderField label="Build" value={identity.body.build} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, build: v } }))} />
                <SliderField label="Shoulders" value={identity.body.shoulders} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, shoulders: v } }))} />
                <SliderField label="Chest" value={identity.body.chest} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, chest: v } }))} />
                <SliderField label="Waist" value={identity.body.waist} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, waist: v } }))} />
                <SliderField label="Hips" value={identity.body.hips} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, hips: v } }))} />
                <SliderField label="Muscle Tone" min={0} max={1} value={identity.body.muscle} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, muscle: v } }))} />
              </div>
            )}

            {tab === 'saved' && (
              <div className="space-y-5">
                <div className="space-y-2 border-b border-[#DDD8CB] pb-4">
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F]">Save Avatar</label>
                  <input
                    value={avatarName}
                    onChange={(e) => setAvatarName(e.target.value)}
                    placeholder="Avatar name"
                    className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]"
                  />
                  <button
                    type="button"
                    onClick={handleSaveAvatar}
                    className="w-full bg-[#3A4B41] text-[#F7F5EF] py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" /> Save Avatar
                  </button>
                </div>

                <div className="space-y-2 border-b border-[#DDD8CB] pb-4">
                  <label className="block text-xs uppercase tracking-[0.12em] text-[#5C655F]">Save Outfit Preset</label>
                  <input
                    value={outfitName}
                    onChange={(e) => setOutfitName(e.target.value)}
                    placeholder="Outfit name"
                    className="w-full border border-[#DDD8CB] px-3 py-2 text-sm bg-[#F7F5EF]"
                  />
                  <button
                    type="button"
                    onClick={handleSaveOutfit}
                    className="w-full border border-[#3A4B41] text-[#3A4B41] py-2 text-xs font-medium hover:bg-[#EFECE3]"
                  >
                    Save Outfit Preset
                  </button>
                </div>

                <div>
                  <h3 className="text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-2">Saved Avatars ({savedAvatars.length})</h3>
                  {savedAvatars.length === 0 ? (
                    <p className="text-xs text-[#5C655F]">No saved avatars yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {savedAvatars.map((av) => (
                        <div key={av.id} className="flex items-center justify-between border border-[#DDD8CB] p-2.5 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setAvatarName(av.name);
                              setIdentity(av.identity);
                              setOutfit(av.lastOutfit);
                            }}
                            className="text-left font-medium text-[#222B26] hover:text-[#3A4B41]"
                          >
                            {av.name}
                          </button>
                          <button type="button" onClick={() => handleDeleteAvatar(av.id)} className="text-[#5C655F] hover:text-[#6F2929]">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-xs uppercase tracking-[0.12em] text-[#5C655F] mb-2">Saved Outfits ({savedOutfits.length})</h3>
                  {savedOutfits.length === 0 ? (
                    <p className="text-xs text-[#5C655F]">No saved outfits yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {savedOutfits.map((of) => (
                        <div key={of.id} className="flex items-center justify-between border border-[#DDD8CB] p-2.5 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setOutfitName(of.name);
                              setOutfit(of.outfit);
                            }}
                            className="text-left font-medium text-[#222B26] hover:text-[#3A4B41]"
                          >
                            {of.name}
                          </button>
                          <button type="button" onClick={() => handleDeleteOutfit(of.id)} className="text-[#5C655F] hover:text-[#6F2929]">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Honest Capability Disclosures */}
                <div className="bg-[#EFECE3] border border-[#DDD8CB] p-3 text-[11px] text-[#5C655F] space-y-2 leading-relaxed">
                  <div className="flex items-center gap-1.5 text-[#3A4B41] font-medium">
                    <Info className="w-3.5 h-3.5" /> External Adapter Status
                  </div>
                  <p>{capabilities?.photoTo3d.disclosure || 'Genuine photo-to-3D mesh reconstruction requires an external provider API.'}</p>
                  <p>{capabilities?.virtualTryOn.disclosure || 'Photographic cloth simulation requires an external VTON provider API.'}</p>
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
