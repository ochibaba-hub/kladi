import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Bookmark,
  Camera,
  ExternalLink,
  Gem,
  Globe,
  Heart,
  Info,
  Loader2,
  PersonStanding,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Search,
  Shirt,
  SlidersHorizontal,
  Smile,
  Trash2,
  Upload,
  User,
} from 'lucide-react';
import {
  DEFAULT_AVATAR_IDENTITY,
  DEFAULT_OUTFIT,
  type AvatarGenerationJobRecord,
  type AvatarIdentity,
  type AvatarPoseId,
  type BrandBadgeStyle,
  type ClothingSize,
  type FabricMaterialFinish,
  type FaceShape,
  type FacialMark,
  type GarmentFitEase,
  type HairDNA,
  type HairStyle,
  type MidLayerType,
  type OutfitConfig,
  type SavedAvatarRecord,
  type SavedHairstyleRecord,
  type SavedOutfitRecord,
  type SkinComplexion,
  type Undertone,
} from '../shared/types';
import { apiFetch } from '../lib/api';
import { syncAvatarToFirestore, syncOutfitToFirestore } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import { useCart } from '../context/CartContext';
import {
  KladiAvatarEngine,
  type CameraPreset,
  type LoadedGlbInfo,
  type MountedGarmentRecord,
} from '../components/avatar/AvatarEngine';
import type { GarmentCollisionReport } from '../components/avatar/glbRigSystem';
import { formatKes } from '../shared/validation';
import {
  AVATAR_POSES,
  getHairstyleMeta,
  POSE_CATEGORIES,
  type PoseCategory,
} from '../components/avatar/hairStudioCatalog';
import HairStudioPanel from '../components/avatar/HairStudioPanel';
import VirtualTryOnPanel from '../components/VirtualTryOnPanel';
import {
  clearPersistedGlb,
  loadPersistedGlb,
  loadPersistedStudioState,
  savePersistedGlb,
  savePersistedStudioState,
} from '../lib/avatarStorage';
import type { ProviderCapState } from '../components/avatar/AvatarGenerationPanel';
import { KLADI_SPRINGS } from '../lib/motion';
import { MorphingGlassPopover } from '../components/LiquidGlass';

type StudioSection =
  | 'avatar'
  | 'hair'
  | 'face'
  | 'body'
  | 'clothing'
  | 'accessories'
  | 'saved';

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

const STUDIO_TABS: Array<{
  id: StudioSection;
  label: string;
  shortLabel: string;
  icon: typeof User;
}> = [
  { id: 'avatar', label: 'Avatar', shortLabel: 'Avatar', icon: User },
  { id: 'hair', label: 'Hair Studio', shortLabel: 'Hair', icon: Scissors },
  { id: 'face', label: 'Face', shortLabel: 'Face', icon: Smile },
  { id: 'body', label: 'Body', shortLabel: 'Body', icon: PersonStanding },
  { id: 'clothing', label: 'Clothing', shortLabel: 'Outfit', icon: Shirt },
  { id: 'accessories', label: 'Accessories', shortLabel: 'Acc.', icon: Gem },
  { id: 'saved', label: 'Saved Looks', shortLabel: 'Saved', icon: Bookmark },
];

const SKIN_SWATCHES = ['#F2D6C1', '#DEBA9D', '#C6956E', '#9B6B49', '#7C4F35', '#5C3926', '#3E2518'];
const BRAND_SWATCHES = ['#3A4B41', '#2B3830', '#E6CFA7', '#D5BA8A', '#F7F5EF', '#222B26', '#3D2B22', '#6C7570'];
const EYE_COLORS = ['#2A1D15', '#3B281E', '#5B4028', '#6B7C59', '#5A7B8C', '#4D5154'];
const LIP_COLORS = ['#8A4D46', '#7A4842', '#9D5D56', '#693B35', '#A96B62', '#6B2F34'];
const FACE_SHAPES: FaceShape[] = ['oval', 'round', 'square', 'heart', 'diamond', 'oblong'];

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
      <div className="flex justify-between text-[11.5px] mb-1">
        <span className="text-[#5C655F]">{label}</span>
        <span className="tabular-nums text-[#222B26] font-medium">{value.toFixed(2)}</span>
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
  const {
    pendingAvatarOutfitPatch,
    setPendingAvatarOutfitPatch,
    pendingTryOnProduct,
    setPendingTryOnProduct,
    addToCart,
    toast,
  } = useCart();

  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<KladiAvatarEngine | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);
  const garmentGlbInputRef = useRef<HTMLInputElement | null>(null);
  const restoredForUserRef = useRef<string | null>(null);
  const prevBodyKeyRef = useRef<string>('');
  const prevHairKeyRef = useRef<string>('');
  const prevOutfitKeyRef = useRef<string>('');
  const pendingOutfitPatchRef = useRef<Partial<OutfitConfig> | null>(null);

  const initialPersisted = useRef(loadPersistedStudioState(user?.id));
  const [identity, setIdentity] = useState<AvatarIdentity>(
    initialPersisted.current?.identity || DEFAULT_AVATAR_IDENTITY
  );
  const [outfit, setOutfit] = useState<OutfitConfig>(
    initialPersisted.current?.outfit || DEFAULT_OUTFIT
  );
  const [section, setSection] = useState<StudioSection>('avatar');
  const [glbUrlInput, setGlbUrlInput] = useState('');
  const [clothingSubTab, setClothingSubTab] = useState<'wardrobe' | 'tryon' | 'web'>('wardrobe');
  const [preset, setPreset] = useState<CameraPreset>('full');
  const [pose, setPose] = useState<AvatarPoseId>(initialPersisted.current?.pose || 'natural');
  const [poseCategory, setPoseCategory] = useState<PoseCategory>('natural');
  const [activeClipName, setActiveClipName] = useState<string | null>(null);
  const [garmentsApplied, setGarmentsApplied] = useState<boolean>(
    Boolean(initialPersisted.current?.garmentsApplied)
  );
  const [garmentOverlayMsg, setGarmentOverlayMsg] = useState<string>('');
  const [garmentReport, setGarmentReport] = useState<GarmentCollisionReport | null>(null);
  const [mountedGarments, setMountedGarments] = useState<MountedGarmentRecord[]>([]);
  const [activeTryOnProduct, setActiveTryOnProduct] = useState<typeof pendingTryOnProduct>(null);
  const [addingTryOnToBag, setAddingTryOnToBag] = useState(false);
  const [autoRotate, setAutoRotate] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(true);

  const [avatarName, setAvatarName] = useState(
    initialPersisted.current?.avatarName || 'My 3D Avatar'
  );
  const [outfitName, setOutfitName] = useState('Feldgrau Tailoring');

  // Hair Studio History & A/B Compare
  const [originalHair, setOriginalHair] = useState<HairDNA>(DEFAULT_AVATAR_IDENTITY.hair);
  const [showingOriginal, setShowingOriginal] = useState(false);
  const [compareMenuOpen, setCompareMenuOpen] = useState(false);
  const [savedCurrentHairBeforeOrig, setSavedCurrentHairBeforeOrig] = useState<HairDNA | null>(null);
  const [compareMode, setCompareMode] = useState(false);
  const [compareSlotA, setCompareSlotA] = useState<HairDNA | null>(DEFAULT_AVATAR_IDENTITY.hair);
  const [compareSlotB, setCompareSlotB] = useState<HairDNA | null>(null);
  const [activeCompareSlot, setActiveCompareSlot] = useState<'A' | 'B'>('A');

  // Persisted Records
  const [savedAvatars, setSavedAvatars] = useState<SavedAvatarRecord[]>([]);
  const [savedOutfits, setSavedOutfits] = useState<SavedOutfitRecord[]>([]);
  const [savedHairstyles, setSavedHairstyles] = useState<SavedHairstyleRecord[]>([]);
  const [avatarJobs, setAvatarJobs] = useState<AvatarGenerationJobRecord[]>([]);
  const [compareLookIds, setCompareLookIds] = useState<string[]>([]);

  // Provider capabilities
  const [capabilities, setCapabilities] = useState<{
    photoTo3d: { disclosure: string };
    virtualTryOn: { disclosure: string };
    provider?: ProviderCapState;
  } | null>(null);

  // Imported GLB state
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

  // Apply Marketplace "Try on Avatar" outfit patch handoff (queues safely if GLB is still restoring)
  useEffect(() => {
    if (pendingAvatarOutfitPatch) {
      pendingOutfitPatchRef.current = {
        ...(pendingOutfitPatchRef.current || {}),
        ...pendingAvatarOutfitPatch,
      };
      setOutfit((prev) => ({ ...prev, ...pendingAvatarOutfitPatch }));
      setPendingAvatarOutfitPatch(null);
      setSection('clothing');
      setClothingSubTab('wardrobe');
      if (engineRef.current?.hasCustomModel()) {
        const merged = { ...outfit, ...pendingOutfitPatchRef.current };
        pendingOutfitPatchRef.current = null;
        engineRef.current.updateAvatar(identity, merged, { applyGlbGarments: true });
        setGarmentsApplied(true);
        setGarmentOverlayMsg(engineRef.current.getLastGarmentStatus());
      }
      toast('Applied outfit preview in Avatar Studio.', 'success');
    }
  }, [pendingAvatarOutfitPatch, setPendingAvatarOutfitPatch, toast, identity, outfit]);

  // Capture Marketplace Try-On Product Handoff (preserves product ID, variant, honest 3D asset status & Add-to-Bag)
  useEffect(() => {
    if (!pendingTryOnProduct) return;
    setActiveTryOnProduct(pendingTryOnProduct);
    setPendingTryOnProduct(null);
    setSection('clothing');
    setClothingSubTab('wardrobe');
    if (pendingTryOnProduct.garmentAssetUrl && engineRef.current?.hasCustomModel()) {
      engineRef.current
        .loadProductGarmentAsset(pendingTryOnProduct.garmentAssetUrl, {
          category: pendingTryOnProduct.garmentCategory,
          title: pendingTryOnProduct.title,
          productId: pendingTryOnProduct.productId,
          variantColor: pendingTryOnProduct.color,
          variantSize: pendingTryOnProduct.size,
        })
        .then((rec) => {
          setGarmentsApplied(true);
          setGarmentOverlayMsg(`${rec.title}: ${rec.validation.summary}`);
          toast(`Loaded 3D garment for ${rec.title}.`, rec.assetStatus === 'ready' ? 'success' : 'info');
        })
        .catch((err) => {
          toast(err instanceof Error ? err.message : 'Could not load 3D garment asset.', 'error');
        });
    }
  }, [pendingTryOnProduct, setPendingTryOnProduct, toast]);

  // Mount Three.js engine once (clean empty pedestal — NO procedural cylindrical character)
  useEffect(() => {
    if (!mountRef.current) return;
    const engine = new KladiAvatarEngine(mountRef.current);
    engine.setGarmentReportListener((report) => {
      setGarmentReport(report);
    });
    engine.setMountedGarmentsListener((items) => {
      setMountedGarments(items);
    });
    engineRef.current = engine;
    const { hair, ...bodyParts } = identity;
    prevBodyKeyRef.current = JSON.stringify(bodyParts);
    prevOutfitKeyRef.current = JSON.stringify(outfit);
    prevHairKeyRef.current = JSON.stringify(hair);
    return () => {
      engine.setGarmentReportListener(null);
      engine.setMountedGarmentsListener(null);
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Automatically restore the user's uploaded .glb avatar & studio state on mount / tab return
  useEffect(() => {
    const scopeId = user?.id || 'guest';
    if (restoredForUserRef.current === scopeId) return;
    restoredForUserRef.current = scopeId;
    let cancelled = false;

    const savedState = loadPersistedStudioState(user?.id);
    const activeIdentity = savedState?.identity || identity;
    const activeOutfit = savedState?.outfit || outfit;
    const activePose = savedState?.pose || pose;

    if (savedState) {
      setIdentity(savedState.identity);
      setOutfit(savedState.outfit);
      setPose(savedState.pose);
      setAvatarName(savedState.avatarName);
    }

    setModelLoading(true);
    loadPersistedGlb(user?.id)
      .then(async (savedGlb) => {
        if (cancelled || !savedGlb || !engineRef.current) return;
        const info = await engineRef.current.loadGlbFromArrayBuffer(
          savedGlb.buffer.slice(0),
          savedGlb.fileName,
          activeIdentity,
          activeOutfit
        );
        if (cancelled) return;
        engineRef.current.setPose(activePose, false);
        const queuedPatch = pendingOutfitPatchRef.current;
        const effectiveOutfit = queuedPatch ? { ...activeOutfit, ...queuedPatch } : activeOutfit;
        if (queuedPatch) {
          pendingOutfitPatchRef.current = null;
          setOutfit(effectiveOutfit);
          setClothingSubTab('wardrobe');
        }
        const shouldReapplyGarments = Boolean(savedState?.garmentsApplied || queuedPatch);
        if (shouldReapplyGarments) {
          engineRef.current.updateAvatar(activeIdentity, effectiveOutfit, { applyGlbGarments: true });
          setGarmentsApplied(true);
          setGarmentOverlayMsg(engineRef.current.getLastGarmentStatus());
        }
        const { hair, ...bodyParts } = activeIdentity;
        prevBodyKeyRef.current = JSON.stringify(bodyParts);
        prevOutfitKeyRef.current = JSON.stringify(effectiveOutfit);
        prevHairKeyRef.current = JSON.stringify(hair);
        setLoadedModel(info);
        setAvatarName(savedState?.avatarName || savedGlb.fileName.replace(/\.(glb|gltf)$/i, ''));
        const defaults: Record<string, number> = {};
        info.morphTargetNames.forEach((n) => {
          defaults[n] = 0;
        });
        setMorphValues(defaults);
      })
      .catch(() => {
        // Leave clean empty upload state on read failure
      })
      .finally(() => {
        if (!cancelled) setModelLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Persist studio customization state so switching tabs keeps pose, hair, outfit & look name
  useEffect(() => {
    savePersistedStudioState(
      {
        avatarName,
        identity,
        outfit,
        pose,
        garmentsApplied,
      },
      user?.id
    );
  }, [avatarName, identity, outfit, pose, garmentsApplied, user?.id]);

  // Smart diffed update: applies changes strictly to the imported GLB (never spawns a cylindrical avatar)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engine.hasCustomModel()) return;
    const { hair, ...bodyParts } = identity;
    const bodyKey = JSON.stringify(bodyParts);
    const outfitKey = JSON.stringify(outfit);
    const hairKey = JSON.stringify(hair);
    const bodyChanged = bodyKey !== prevBodyKeyRef.current;
    const outfitChanged = outfitKey !== prevOutfitKeyRef.current;
    const hairChanged = hairKey !== prevHairKeyRef.current;

    if (bodyChanged || outfitChanged) {
      prevBodyKeyRef.current = bodyKey;
      prevOutfitKeyRef.current = outfitKey;
      const shouldWrapGarments = outfitChanged || garmentsApplied;
      engine.updateAvatar(identity, outfit, { applyGlbGarments: shouldWrapGarments });
      if (outfitChanged) {
        setGarmentsApplied(true);
        setGarmentOverlayMsg(engine.getLastGarmentStatus());
      }
      if (hairChanged) {
        prevHairKeyRef.current = hairKey;
        engine.updateHairOnly(identity);
      }
    } else if (hairChanged) {
      prevHairKeyRef.current = hairKey;
      engine.updateHairOnly(identity);
    }
  }, [identity, outfit, garmentsApplied]);

  // Pose updates smoothly with world-space quaternion slerp
  useEffect(() => {
    engineRef.current?.setPose(pose, true);
  }, [pose]);

  // Load capabilities
  useEffect(() => {
    apiFetch<{
      photoTo3d: { disclosure: string };
      virtualTryOn: { disclosure: string };
      provider?: ProviderCapState;
    }>('/api/avatar/capabilities')
      .then(setCapabilities)
      .catch(() => {});
  }, []);

  const refreshSaved = () => {
    if (!user) return;
    Promise.all([
      apiFetch<{ avatars: SavedAvatarRecord[] }>('/api/avatars').catch(() => ({ avatars: [] })),
      apiFetch<{ outfits: SavedOutfitRecord[] }>('/api/outfits').catch(() => ({ outfits: [] })),
      apiFetch<{ hairstyles: SavedHairstyleRecord[] }>('/api/hairstyles').catch(() => ({
        hairstyles: [],
      })),
      apiFetch<{ jobs: AvatarGenerationJobRecord[] }>('/api/avatar/jobs').catch(() => ({
        jobs: [],
      })),
    ]).then(([a, o, h, j]) => {
      setSavedAvatars(a.avatars);
      setSavedOutfits(o.outfits);
      setSavedHairstyles(h.hairstyles);
      setAvatarJobs(j.jobs);
    });
  };

  useEffect(() => {
    refreshSaved();
  }, [user]);

  const handleCamera = (next: CameraPreset) => {
    setPreset(next);
    if (autoRotate) {
      setAutoRotate(false);
      engineRef.current?.setAutoRotate(false);
    }
    engineRef.current?.setCameraPreset(next);
  };

  const toggleAutoRotate = () => {
    const next = !autoRotate;
    setAutoRotate(next);
    engineRef.current?.setAutoRotate(next);
    if (next && engineRef.current?.isSoftwareRenderer()) {
      toast('Software rendering active — drag directly to rotate 360°.', 'info');
    }
  };

  // Hair Studio handlers
  const handleSelectHairPreset = (style: HairStyle) => {
    const meta = getHairstyleMeta(style);
    setShowingOriginal(false);
    setSavedCurrentHairBeforeOrig(null);
    setIdentity((prev) => ({
      ...prev,
      hair: {
        ...prev.hair,
        style,
        texture: meta.defaultTexture,
        length: meta.defaultLength,
        volume: meta.defaultVolume,
        fadeHeight: meta.defaultFadeHeight,
        parting: meta.defaultParting,
        profileStyle: meta.defaultProfile,
      },
    }));
  };

  const handleUpdateHair = (patch: Partial<HairDNA>) => {
    setShowingOriginal(false);
    setSavedCurrentHairBeforeOrig(null);
    setIdentity((prev) => ({
      ...prev,
      hair: { ...prev.hair, ...patch },
    }));
  };

  const handleToggleOriginalHair = () => {
    const engine = engineRef.current;
    if (!showingOriginal) {
      setSavedCurrentHairBeforeOrig(identity.hair);
      prevHairKeyRef.current = JSON.stringify(originalHair);
      setIdentity((prev) => ({ ...prev, hair: originalHair }));
      setShowingOriginal(true);
      if (engine?.hasCustomModel()) {
        engine.restoreOriginalAvatarHair();
      }
    } else {
      const nextHair = savedCurrentHairBeforeOrig || identity.hair;
      if (savedCurrentHairBeforeOrig) {
        prevHairKeyRef.current = JSON.stringify(savedCurrentHairBeforeOrig);
        setIdentity((prev) => ({ ...prev, hair: savedCurrentHairBeforeOrig }));
      }
      setShowingOriginal(false);
      setSavedCurrentHairBeforeOrig(null);
      if (engine?.hasCustomModel()) {
        engine.updateHairOnly({ ...identity, hair: nextHair });
      }
    }
  };

  const handleRestoreOriginalHair = () => {
    prevHairKeyRef.current = JSON.stringify(originalHair);
    setIdentity((prev) => ({ ...prev, hair: originalHair }));
    setShowingOriginal(false);
    setSavedCurrentHairBeforeOrig(null);
    if (engineRef.current?.hasCustomModel()) {
      engineRef.current.restoreOriginalAvatarHair();
    }
    toast('Restored original avatar hairstyle.', 'info');
  };

  const handleSaveFavoriteHair = async (name: string) => {
    if (!user) {
      toast('Sign in to save favourite hairstyles.', 'info');
      return;
    }
    try {
      await apiFetch<{ hairstyle: SavedHairstyleRecord }>('/api/hairstyles', {
        method: 'POST',
        json: {
          name: name.slice(0, 48),
          isFavorite: true,
          hair: identity.hair,
        },
      });
      refreshSaved();
      toast(`Saved "${name}" to your Hair Studio favourites.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not save hairstyle.', 'error');
    }
  };

  const handleDeleteHairstyle = async (id: string) => {
    await apiFetch(`/api/hairstyles/${id}`, { method: 'DELETE' }).catch(() => {});
    refreshSaved();
  };

  // Save Avatar & Outfit
  const handleSaveAvatar = async () => {
    if (!user) {
      toast('Sign in to save your avatar look.', 'info');
      return;
    }
    try {
      const res = await apiFetch<{ avatar: SavedAvatarRecord }>('/api/avatars', {
        method: 'POST',
        json: {
          name: avatarName.trim() || 'My KLADI Look',
          source: loadedModel ? 'external' : 'custom',
          identityNotes: `Hair: ${getHairstyleMeta(identity.hair.style).label} · Pose: ${pose}`,
          externalProvider: loadedModel ? 'local_parametric' : undefined,
          identity,
          lastOutfit: outfit,
        },
      });
      syncAvatarToFirestore(res.avatar).catch(() => {});
      refreshSaved();
      toast('Complete look saved to your studio library.', 'success');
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
          name: outfitName.trim() || 'Saved Outfit',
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
    setCompareLookIds((prev) => prev.filter((x) => x !== id));
    refreshSaved();
  };

  const handleDeleteOutfit = async (id: string) => {
    await apiFetch(`/api/outfits/${id}`, { method: 'DELETE' }).catch(() => {});
    refreshSaved();
  };

  // GLB Import / URL Load / Rigged Garment Import (with IndexedDB persistence across tabs)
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
      const bufferForStorage = buffer.slice(0);
      const info = await engineRef.current.loadGlbFromArrayBuffer(buffer, file.name, identity, outfit);
      const nextName = file.name.replace(/\.(glb|gltf)$/i, '');
      const { hair, ...bodyParts } = identity;
      prevBodyKeyRef.current = JSON.stringify(bodyParts);
      prevOutfitKeyRef.current = JSON.stringify(outfit);
      prevHairKeyRef.current = JSON.stringify(hair);
      setLoadedModel(info);
      setActiveClipName(null);
      setGarmentsApplied(false);
      setGarmentOverlayMsg(info.garmentStatus || '');
      setAvatarName(nextName);
      const defaults: Record<string, number> = {};
      info.morphTargetNames.forEach((n) => {
        defaults[n] = 0;
      });
      setMorphValues(defaults);
      setSection('avatar');
      await savePersistedGlb({
        userId: user?.id,
        fileName: file.name,
        buffer: bufferForStorage,
      }).catch(() => {});
      toast(`Loaded & saved ${file.name} (${info.triangleCount.toLocaleString()} tris).`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to parse 3D model file.', 'error');
    } finally {
      setModelLoading(false);
    }
  };

  const handleLoadGlbUrl = async (url: string, label: string) => {
    if (!engineRef.current) return;
    if (!url.startsWith('https://')) {
      toast('Only secure HTTPS .glb URLs can be loaded.', 'error');
      return;
    }
    setModelLoading(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Unable to fetch avatar GLB (HTTP ${res.status}).`);
      const buffer = await res.arrayBuffer();
      const bufferForStorage = buffer.slice(0);
      const info = await engineRef.current.loadGlbFromArrayBuffer(buffer, label, identity, outfit);
      const { hair, ...bodyParts } = identity;
      prevBodyKeyRef.current = JSON.stringify(bodyParts);
      prevOutfitKeyRef.current = JSON.stringify(outfit);
      prevHairKeyRef.current = JSON.stringify(hair);
      setLoadedModel(info);
      setActiveClipName(null);
      setGarmentsApplied(false);
      setGarmentOverlayMsg(info.garmentStatus || '');
      setAvatarName(label);
      const defaults: Record<string, number> = {};
      info.morphTargetNames.forEach((n) => {
        defaults[n] = 0;
      });
      setMorphValues(defaults);
      await savePersistedGlb({
        userId: user?.id,
        fileName: label.endsWith('.glb') ? label : `${label}.glb`,
        buffer: bufferForStorage,
        sourceUrl: url,
      }).catch(() => {});
      toast(`Loaded & saved ${label} onto studio pedestal.`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Unable to load generated GLB.', 'error');
    } finally {
      setModelLoading(false);
    }
  };

  const handleImportGarmentGlb = async (file: File) => {
    const ext = file.name.toLowerCase();
    if (!ext.endsWith('.glb') && !ext.endsWith('.gltf')) {
      toast('Please choose a .glb or .gltf garment file.', 'error');
      return;
    }
    if (!engineRef.current || !loadedModel) {
      toast('Upload your .glb avatar first before attaching a 3D garment.', 'info');
      return;
    }
    try {
      const buf = await file.arrayBuffer();
      const lower = file.name.toLowerCase();
      const guessedCategory = lower.includes('shoe') || lower.includes('boot') || lower.includes('sneaker')
        ? 'sneakers'
        : lower.includes('pant') || lower.includes('jean') || lower.includes('trouser')
        ? 'trousers'
        : lower.includes('hood') || lower.includes('sweater')
        ? 'hoodies'
        : lower.includes('shirt') || lower.includes('tee') || lower.includes('top')
        ? 'tops'
        : lower.includes('dress')
        ? 'dresses'
        : 'jackets';
      const rec = await engineRef.current.mountGarmentGlbToSlot(buf, {
        category: guessedCategory,
        title: file.name.replace(/\.(glb|gltf)$/i, ''),
      });
      setGarmentsApplied(true);
      setGarmentOverlayMsg(`${rec.title}: ${rec.validation.summary}`);
      toast(`${rec.title} — ${rec.validation.summary}`, rec.assetStatus === 'ready' ? 'success' : 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not attach garment .glb file.', 'error');
    }
  };

  const handleClearGlbModel = () => {
    engineRef.current?.clearCustomModel();
    void clearPersistedGlb(user?.id).catch(() => {});
    setLoadedModel(null);
    setActiveClipName(null);
    setGarmentsApplied(false);
    setGarmentOverlayMsg('');
    setMorphValues({});
    setAvatarName('My 3D Avatar');
    toast('Removed saved .glb avatar from studio.', 'info');
  };

  const handleMorphChange = (name: string, val: number) => {
    setMorphValues((prev) => ({ ...prev, [name]: val }));
    engineRef.current?.setMorphTargetValue(name, val);
  };

  // Web Clothing Search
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
        setWebError('No structured garment matches found. Try "grey tailored blazer".');
      }
    } catch (err) {
      setWebItems([]);
      setWebSources([]);
      setWebNotice(null);
      setWebError(err instanceof Error ? err.message : 'Web clothing search is unavailable.');
    } finally {
      setWebLoading(false);
    }
  };

  const handleTryWebItem = (item: WebClothingResultItem) => {
    // Preserve imported GLB master avatar — apply garment/accessory overlay on top of it
    setOutfit((prev) => ({ ...prev, ...item.outfitPatch }));
    setAppliedWebId(item.id);
    toast(
      loadedModel
        ? `Attached "${item.title}" preview to your imported GLB avatar.`
        : `Trying "${item.title}" on your avatar.`,
      'success'
    );
  };

  const resetAll = () => {
    setIdentity(DEFAULT_AVATAR_IDENTITY);
    setOutfit(DEFAULT_OUTFIT);
    setOriginalHair(DEFAULT_AVATAR_IDENTITY.hair);
    setPose('natural');
    setActiveClipName(null);
    engineRef.current?.playEmbeddedAnimation(null);
    setAppliedWebId(null);
    setShowingOriginal(false);
    handleCamera('full');
  };

  const toggleCompareLookId = (id: string) => {
    setCompareLookIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1]!, id];
      return [...prev, id];
    });
  };

  const comparedLooks = compareLookIds
    .map((id) => savedAvatars.find((a) => a.id === id))
    .filter((a): a is SavedAvatarRecord => Boolean(a));

  return (
    <div className="h-full flex flex-col lg:flex-row bg-[#F7F5EF] overflow-hidden">
      {/* LEFT — Interactive 3D Avatar Viewport (zero backdrop-filter over canvas) */}
      <div
        className="relative flex-1 min-h-[340px] bg-[#E4D2B2]"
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

        {/* Clean empty pedestal prompt — NO procedural cylindrical character shown */}
        {!loadedModel && !modelDragging && (
          <div className="absolute inset-0 flex items-center justify-center p-6 pointer-events-none">
            <div className="pointer-events-auto bg-[#F7F5EF] border border-[#3A4B41]/35 p-6 max-w-sm w-full text-center space-y-3 shadow-sm">
              {modelLoading ? (
                <>
                  <Loader2 className="w-7 h-7 text-[#3A4B41] animate-spin mx-auto" />
                  <p className="font-display text-xl text-[#222B26]">Restoring your 3D avatar…</p>
                </>
              ) : (
                <>
                  <Upload className="w-7 h-7 text-[#3A4B41] mx-auto" />
                  <h3 className="font-display text-2xl text-[#222B26]">Upload Your .glb Avatar</h3>
                  <p className="text-[12px] text-[#5C655F] leading-relaxed">
                    Your imported <strong>.glb</strong> model is saved in your browser so it stays loaded when you switch tabs.
                  </p>
                  <button
                    type="button"
                    onClick={() => glbInputRef.current?.click()}
                    className="w-full bg-[#3A4B41] text-[#F7F5EF] hover:bg-[#2B3830] py-2.5 px-4 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#E6CFA7]" />
                    Choose .glb / .gltf File
                  </button>
                  <a
                    href="https://avatarsdk.com/metaperson-creator/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full border border-[#3A4B41]/40 text-[#3A4B41] hover:bg-[#EFECE3] py-2 px-4 text-[11.5px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    Create Free Avatar on MetaPerson <ExternalLink className="w-3 h-3" />
                  </a>
                </>
              )}
            </div>
          </div>
        )}

        <AnimatePresence>
        {modelDragging && (
          <motion.div
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={KLADI_SPRINGS.snappy}
            data-glass-depth="expanded"
            data-glass-tone="wheat"
            className="absolute inset-3 rounded-2xl border-2 border-dashed border-[#3A4B41]/60 kladi-glass-deep kladi-refract flex flex-col items-center justify-center pointer-events-none z-20"
          >
            <Upload className="w-8 h-8 text-[#3A4B41] mb-2" />
            <p className="font-display text-2xl text-[#3A4B41]">Drop .GLB / .GLTF Character</p>
            <p className="text-xs text-[#5C655F] mt-1">
              Auto-scaled to 1.76m and saved automatically across tabs
            </p>
          </motion.div>
        )}
        </AnimatePresence>

        {/* Top-left minimal editorial title */}
        <div className="absolute top-3.5 left-4 pointer-events-none">
          <p className="text-[10.5px] uppercase tracking-[0.2em] text-[#3A4B41]">
            KLADI 3D Atelier
          </p>
          <p className="font-display text-xl sm:text-2xl text-[#222B26] leading-tight">
            {avatarName}
          </p>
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
        <input
          ref={garmentGlbInputRef}
          type="file"
          accept=".glb,.gltf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleImportGarmentGlb(file);
            e.target.value = '';
          }}
        />

        {/* Top-right floating glass Compare & Customize controls */}
        <div className="absolute top-3.5 right-3.5 flex items-center gap-1.5 z-10">
          <div className="hidden sm:inline-flex">
            <MorphingGlassPopover
              open={compareMenuOpen}
              onOpenChange={setCompareMenuOpen}
              layoutId="kladi-avatar-compare-morph"
              align="right"
              tier="deep"
              tone="wheat"
              title="Compare & View"
              triggerAriaLabel="Compare hairstyle and view options"
              triggerClassName={`inline-flex items-center gap-1 px-3 py-1.5 text-[11px] rounded-xl font-medium transition-colors ${
                showingOriginal || compareMode
                  ? 'bg-[#3A4B41] text-[#E6CFA7] shadow-md'
                  : 'text-[#222B26] hover:bg-[#FBF6EA]/85'
              }`}
              popoverClassName="w-60 rounded-2xl p-2.5 space-y-1.5 text-xs"
              trigger={
                <>
                  <ArrowLeftRight className="w-3 h-3" />
                  {showingOriginal ? 'Original' : 'Compare'}
                </>
              }
            >
              <button
                type="button"
                onClick={() => {
                  handleToggleOriginalHair();
                  setCompareMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[11.5px] font-medium transition-colors cursor-pointer ${
                  showingOriginal
                    ? 'bg-[#3A4B41] text-[#E6CFA7]'
                    : 'text-[#222B26] hover:bg-[#EFECE3]/80'
                }`}
              >
                <span>{showingOriginal ? 'Return to New Style' : 'Show Original Hair'}</span>
                <ArrowLeftRight className="w-3.5 h-3.5 opacity-80" />
              </button>
              {(compareSlotA || compareSlotB) && (
                <button
                  type="button"
                  onClick={() => {
                    setCompareMode((v) => !v);
                    setCompareMenuOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-[11.5px] font-medium transition-colors cursor-pointer ${
                    compareMode
                      ? 'bg-[#3A4B41] text-[#E6CFA7]'
                      : 'text-[#222B26] hover:bg-[#EFECE3]/80'
                  }`}
                >
                  <span>{compareMode ? 'Hide A/B Strip' : 'Toggle A/B Strip'}</span>
                  <Scissors className="w-3.5 h-3.5 opacity-80" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  handleCamera('front');
                  setCompareMenuOpen(false);
                }}
                className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-[11.5px] font-medium text-[#222B26] hover:bg-[#EFECE3]/80 transition-colors cursor-pointer"
              >
                <span>Reset Camera to Front</span>
                <Camera className="w-3.5 h-3.5 opacity-80" />
              </button>
            </MorphingGlassPopover>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.95 }}
            data-glass-tone="feldgrau"
            onClick={() => setDrawerOpen((o) => !o)}
            className="kladi-glass-dark-deep kladi-refract text-[#F7F5EF] px-3.5 py-1.5 rounded-xl text-[11.5px] font-medium inline-flex items-center gap-1.5 hover:opacity-95 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#E6CFA7]" />
            <span className="hidden sm:inline">{drawerOpen ? 'Hide Panel' : 'Customize'}</span>
          </motion.button>
        </div>

        {/* Single Pose Studio lives in the Body tab — no duplicate floating pose strip */}

        {/* Compare A / B Floating Glass Strip */}
        <AnimatePresence>
        {compareMode && (compareSlotA || compareSlotB) && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={KLADI_SPRINGS.snappy}
            className="absolute top-14 left-1/2 -translate-x-1/2 flex items-center gap-1 kladi-glass-medium rounded-xl p-1 z-10"
          >
            {(['A', 'B'] as const).map((slot) => {
              const data = slot === 'A' ? compareSlotA : compareSlotB;
              return (
                <button
                  key={slot}
                  type="button"
                  disabled={!data}
                  onClick={() => {
                    if (!data) return;
                    setActiveCompareSlot(slot);
                    setIdentity((prev) => ({ ...prev, hair: data }));
                  }}
                  className={`px-3 py-1 rounded-lg text-[10.5px] disabled:opacity-40 transition-colors cursor-pointer ${
                    activeCompareSlot === slot
                      ? 'bg-[#3A4B41] text-[#E6CFA7] font-medium shadow-sm'
                      : 'text-[#222B26] hover:bg-white/60'
                  }`}
                >
                  {slot}: {data ? getHairstyleMeta(data.style).label : 'Empty'}
                </button>
              );
            })}
          </motion.div>
        )}
        </AnimatePresence>

        {/* Bottom 360° Camera & Turntable Floating Glass Dock */}
        <div
          data-glass-tone="wheat"
          className="absolute bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-0.5 kladi-glass-medium kladi-refract rounded-2xl p-1 max-w-[96%] overflow-x-auto z-10"
        >
          {(
            [
              ['front', 'Front'],
              ['side', 'Side'],
              ['back', 'Rear'],
              ['portrait', 'Face'],
              ['footwear', 'Shoes'],
            ] as Array<[CameraPreset, string]>
          ).map(([key, label]) => {
            const active = preset === key && !autoRotate;
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleCamera(key)}
                className={`relative px-2.5 py-1.5 rounded-xl text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                  active ? 'text-[#F7F5EF] font-medium' : 'text-[#4A534E] hover:text-[#222B26]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="avatar-camera-active"
                    transition={KLADI_SPRINGS.tab}
                    className="absolute inset-0 rounded-xl bg-[#3A4B41] shadow-sm"
                  />
                )}
                <span className="relative z-10 inline-flex items-center">
                  <Camera className="w-3 h-3 hidden sm:inline mr-1" />
                  {label}
                </span>
              </button>
            );
          })}
          <motion.button
            type="button"
            whileTap={{ scale: 0.94 }}
            onClick={toggleAutoRotate}
            className={`px-2.5 py-1.5 rounded-xl text-[11px] whitespace-nowrap ml-0.5 border-l border-[#DDD8CB]/80 inline-flex items-center gap-1 transition-colors cursor-pointer ${
              autoRotate ? 'bg-[#3A4B41] text-[#E6CFA7]' : 'text-[#3A4B41] hover:bg-white/60'
            }`}
            title="Toggle 360° turntable rotation"
          >
            <RotateCw className={`w-3 h-3 ${autoRotate ? 'animate-spin' : ''}`} />
            360°
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.92 }}
            onClick={resetAll}
            className="px-2 py-1.5 rounded-xl text-[#5C655F] hover:text-[#3A4B41] hover:bg-white/60 border-l border-[#DDD8CB]/80 transition-colors cursor-pointer"
            title="Reset avatar, hair, pose & outfit"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </motion.button>
        </div>
      </div>

      {/* RIGHT DRAWER — Refined Frosted Glass Studio Panel */}
      <AnimatePresence initial={false}>
      {drawerOpen && (
        <motion.aside
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 24 }}
          transition={KLADI_SPRINGS.gentle}
          data-glass-tone="wheat"
          className="w-full lg:w-[392px] xl:w-[416px] kladi-glass-medium kladi-refract border-t lg:border-t-0 lg:border-l border-white/70 flex flex-col max-h-[50vh] lg:max-h-full shrink-0"
        >
          {/* Floating Glass Tab Bar with Shared-Element Active Indicator */}
          <nav
            aria-label="Avatar Studio options"
            className="grid grid-cols-7 border-b border-[#DDD8CB]/70 bg-[#F7F5EF]/60 shrink-0"
          >
            {STUDIO_TABS.map(({ id, shortLabel, label, icon: Icon }) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={label}
                  onClick={() => {
                    setSection(id);
                    if (id === 'hair' || id === 'face') handleCamera('portrait');
                    else if (id === 'body') handleCamera('full');
                  }}
                  className={`relative flex flex-col items-center justify-center gap-0.5 py-2.5 px-1 text-[9.5px] uppercase tracking-[0.06em] transition-colors cursor-pointer ${
                    active
                      ? 'text-[#3A4B41] font-semibold'
                      : 'text-[#5C655F] hover:text-[#222B26] hover:bg-white/40'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="avatar-studio-tab-active"
                      transition={KLADI_SPRINGS.tab}
                      className="absolute inset-0 bg-white/85 border-b-2 border-[#3A4B41]"
                    />
                  )}
                  <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" />
                  <span className="relative z-10 truncate max-w-full">{shortLabel}</span>
                </button>
              );
            })}
          </nav>

          {/* Subtle active section subheader */}
          <div className="px-5 py-2.5 border-b border-[#EFECE3] bg-[#FFFFFF] flex items-center justify-between shrink-0">
            <h2 className="text-[10.5px] uppercase tracking-[0.16em] text-[#3A4B41] font-semibold">
              {STUDIO_TABS.find((i) => i.id === section)?.label}
            </h2>
            <span className="text-[10px] text-[#5C655F]">
              {section === 'hair'
                ? getHairstyleMeta(identity.hair.style).label
                : section === 'avatar'
                ? loadedModel
                  ? 'GLB Saved'
                  : 'Upload .GLB'
                : `Pose: ${pose.replace('_', ' ')}`}
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {section === 'avatar' && (
              <div className="space-y-5">
                <div className="space-y-1.5">
                  <h3 className="text-xs uppercase tracking-[0.14em] text-[#3A4B41] font-semibold">
                    Upload Your 3D Avatar (.glb)
                  </h3>
                  <p className="text-[12px] text-[#5C655F] leading-relaxed">
                    KLADI Studio now loads your own rigged <strong>.glb</strong> or <strong>.gltf</strong> avatar file directly in the browser instead of auto-generating a character.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={modelLoading}
                  onClick={() => glbInputRef.current?.click()}
                  className="w-full border-2 border-dashed border-[#3A4B41]/40 bg-[#F7F5EF] hover:bg-[#EFECE3] transition-colors p-6 flex flex-col items-center justify-center gap-2 text-center"
                >
                  {modelLoading ? (
                    <Loader2 className="w-6 h-6 text-[#3A4B41] animate-spin" />
                  ) : (
                    <Upload className="w-6 h-6 text-[#3A4B41]" />
                  )}
                  <span className="text-sm font-medium text-[#222B26]">
                    {loadedModel ? 'Replace .glb / .gltf Avatar' : 'Choose .glb or .gltf File'}
                  </span>
                  <span className="text-[11px] text-[#5C655F]">
                    Or drag and drop a .glb file onto the 3D pedestal
                  </span>
                </button>

                <div className="space-y-2 border-t border-[#EFECE3] pt-4">
                  <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
                    Load from HTTPS .glb URL
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="url"
                      placeholder="https://.../avatar.glb"
                      value={glbUrlInput}
                      onChange={(e) => setGlbUrlInput(e.target.value)}
                      className="flex-1 border border-[#DDD8CB] bg-[#F7F5EF] px-3 py-2 text-xs text-[#222B26]"
                    />
                    <button
                      type="button"
                      disabled={modelLoading || !glbUrlInput.trim().startsWith('https://')}
                      onClick={() => {
                        const url = glbUrlInput.trim();
                        if (!url.startsWith('https://')) {
                          toast('Enter a valid HTTPS .glb URL.', 'error');
                          return;
                        }
                        void handleLoadGlbUrl(url, 'Imported GLB');
                      }}
                      className="bg-[#3A4B41] text-[#F7F5EF] px-3.5 py-2 text-xs font-medium disabled:opacity-50"
                    >
                      Load
                    </button>
                  </div>
                </div>

                {/* MetaPerson Creator CTA */}
                <div className="border border-[#3A4B41]/30 bg-[#3A4B41]/5 p-4 space-y-2.5">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#3A4B41]">
                      Don&apos;t have a 3D avatar? Create yours for free.
                    </p>
                    <p className="text-[11.5px] text-[#5C655F] leading-relaxed">
                      Generate a realistic humanoid avatar in MetaPerson Creator, export it as a <strong>.glb</strong> file, and import it directly above. Free-tier export limits apply on MetaPerson&apos;s platform.
                    </p>
                  </div>
                  <ol className="list-decimal pl-4 space-y-0.5 text-[11px] text-[#5C655F]">
                    <li>Open MetaPerson Creator and upload a clear selfie.</li>
                    <li>Customize your face and proportions, then export <strong>.glb</strong>.</li>
                    <li>Drop the downloaded <strong>.glb</strong> onto KLADI Studio above.</li>
                  </ol>
                  <a
                    href="https://avatarsdk.com/metaperson-creator/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full bg-[#3A4B41] text-[#E6CFA7] hover:bg-[#2B3830] py-2 px-3 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    Create Your 3D Avatar <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                {loadedModel ? (
                  <div className="border border-[#DDD8CB] bg-[#F7F5EF] p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#222B26] truncate">{loadedModel.name}</p>
                        <p className="text-[11px] text-[#5C655F] tabular-nums mt-0.5">
                          {loadedModel.triangleCount.toLocaleString()} tris · {loadedModel.morphTargetNames.length} morphs · {loadedModel.animationNames.length} clips
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearGlbModel}
                        className="text-[#6F2929] hover:text-[#4F1A1A] p-1"
                        aria-label="Remove uploaded GLB avatar"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {loadedModel.rigCompatibility && (
                      <div className="space-y-2">
                        <p
                          className={`text-[11px] leading-relaxed px-2.5 py-2 border ${
                            loadedModel.rigCompatibility.compatible
                              ? 'bg-white border-[#DDD8CB] text-[#3A4B41]'
                              : 'bg-[#FBF3F2] border-[#E0B8B8] text-[#6F2929]'
                          }`}
                        >
                          {loadedModel.rigCompatibility.message}
                        </p>
                        <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                          <div className="bg-white border border-[#DDD8CB] px-2 py-1">
                            <span className="text-[#5C655F]">Rig:</span>{' '}
                            <span className="font-semibold text-[#222B26] uppercase">
                              {loadedModel.rigCompatibility.rigType}
                            </span>
                          </div>
                          <div className="bg-white border border-[#DDD8CB] px-2 py-1 tabular-nums">
                            <span className="text-[#5C655F]">Bones:</span>{' '}
                            <span className="font-semibold text-[#222B26]">
                              {loadedModel.rigCompatibility.boneCount} ({loadedModel.rigCompatibility.mappedBones.length} mapped)
                            </span>
                          </div>
                          <div className="bg-white border border-[#DDD8CB] px-2 py-1 tabular-nums">
                            <span className="text-[#5C655F]">Skinned Meshes:</span>{' '}
                            <span className="font-semibold text-[#222B26]">
                              {loadedModel.rigCompatibility.skinnedMeshCount}
                            </span>
                          </div>
                          <div className="bg-white border border-[#DDD8CB] px-2 py-1">
                            <span className="text-[#5C655F]">Weights/Bind:</span>{' '}
                            <span className="font-semibold text-[#222B26]">
                              {loadedModel.rigCompatibility.hasValidSkinWeights ? 'OK' : 'Missing'} /{' '}
                              {loadedModel.rigCompatibility.hasBindPose ? 'OK' : 'Missing'}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1 text-[10px]">
                          {(
                            [
                              ['Poses', loadedModel.rigCompatibility.supportsPoses],
                              ['Accessories', loadedModel.rigCompatibility.supportsAccessories],
                              ['Body Scale', loadedModel.rigCompatibility.supportsBodyProportions],
                              ['Face Morphs', loadedModel.rigCompatibility.hasFacialMorphs],
                              ['Garments', loadedModel.rigCompatibility.supportsClothingAttachment],
                            ] as Array<[string, boolean]>
                          ).map(([label, ok]) => (
                            <span
                              key={label}
                              className={`px-1.5 py-0.5 border ${
                                ok
                                  ? 'bg-[#3A4B41]/10 border-[#3A4B41]/30 text-[#3A4B41]'
                                  : 'bg-[#EFECE3] border-[#DDD8CB] text-[#5C655F]'
                              }`}
                            >
                              {ok ? '✓' : '—'} {label}
                            </span>
                          ))}
                        </div>

                        {loadedModel.rigCompatibility.warnings.length > 0 && (
                          <ul className="list-disc pl-4 space-y-0.5 text-[10.5px] text-[#6F2929] bg-[#FBF3F2] border border-[#E0B8B8] p-2">
                            {loadedModel.rigCompatibility.warnings.map((w, idx) => (
                              <li key={idx}>{w}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    {garmentOverlayMsg && (
                      <div className="bg-white border border-[#DDD8CB] p-2.5 text-[10.5px] text-[#5C655F] space-y-1.5">
                        <p>{garmentOverlayMsg}</p>
                        <button
                          type="button"
                          onClick={() => {
                            engineRef.current?.removeGlbGarmentOverlay();
                            setGarmentOverlayMsg('');
                          }}
                          className="text-[10.5px] font-medium text-[#6F2929] hover:underline"
                        >
                          Remove Garment Overlay
                        </button>
                      </div>
                    )}

                    {loadedModel.morphTargetNames.length > 0 && (
                      <div className="space-y-2.5 border-t border-[#DDD8CB] pt-3">
                        <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
                          Model Morph Targets
                        </p>
                        {loadedModel.morphTargetNames.slice(0, 12).map((name) => (
                          <SliderField
                            key={name}
                            label={name}
                            min={0}
                            max={1}
                            step={0.02}
                            value={morphValues[name] ?? 0}
                            onChange={(val) => handleMorphChange(name, val)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="border border-[#DDD8CB] bg-[#FFFFFF] p-4 space-y-2 text-[11.5px] text-[#5C655F]">
                    <p className="font-medium text-[#222B26] flex items-center gap-1.5">
                      <Info className="w-3.5 h-3.5 text-[#3A4B41]" />
                      Tips for best results
                    </p>
                    <ul className="list-disc pl-4 space-y-1">
                      <li>Use a single self-contained binary <strong>.glb</strong> file with embedded PBR textures and a humanoid skeleton (Mixamo, MetaPerson, Avaturn, VRM, or Unreal).</li>
                      <li>Rotate 360°, pose in the Body tab, attach Hair Studio styles cleanly, and fit bone-socket accessories onto your imported model.</li>
                      <li>Facial structure sliders activate automatically when your .glb includes compatible facial morph targets.</li>
                    </ul>
                  </div>
                )}
              </div>
            )}

            {section === 'hair' && (
              <HairStudioPanel
                hair={identity.hair}
                beard={identity.beard}
                originalHair={originalHair}
                showingOriginal={showingOriginal}
                compareMode={compareMode}
                compareSlotA={compareSlotA}
                compareSlotB={compareSlotB}
                activeCompareSlot={activeCompareSlot}
                onUpdateHair={handleUpdateHair}
                onSelectPreset={handleSelectHairPreset}
                onUpdateBeard={(patch) =>
                  setIdentity((prev) => ({ ...prev, beard: { ...prev.beard, ...patch } }))
                }
                onToggleOriginal={handleToggleOriginalHair}
                onRestoreOriginal={handleRestoreOriginalHair}
                onSaveOriginalHere={() => {
                  setOriginalHair(identity.hair);
                  toast('Updated original hairstyle reference.', 'success');
                }}
                onSaveFavorite={(name) => void handleSaveFavoriteHair(name)}
                onSetCompareSlot={(slot) => {
                  if (slot === 'A') setCompareSlotA(identity.hair);
                  else setCompareSlotB(identity.hair);
                  setActiveCompareSlot(slot);
                  setCompareMode(true);
                  toast(`Captured style into Compare slot ${slot}.`, 'info');
                }}
                onToggleCompareMode={() => {
                  if (!compareMode && !compareSlotB) {
                    setCompareSlotA((a) => a || originalHair);
                    setCompareSlotB(identity.hair);
                    setActiveCompareSlot('B');
                  }
                  setCompareMode((m) => !m);
                }}
                onSwitchCompareSlot={(slot) => {
                  const target = slot === 'A' ? compareSlotA : compareSlotB;
                  if (!target) return;
                  setActiveCompareSlot(slot);
                  setIdentity((prev) => ({ ...prev, hair: target }));
                }}
                onPreviewView={(view) => handleCamera(view)}
              />
            )}

            {section === 'face' && (
              <div className="space-y-4">
                {loadedModel && !loadedModel.rigCompatibility?.hasFacialMorphs && (
                  <div className="border border-[#D4C5A6] bg-[#F7F5EF] p-3 text-[11.5px] text-[#3A4B41] space-y-1.5">
                    <p className="font-semibold">No facial morph targets detected in this .glb</p>
                    <p className="text-[#5C655F] leading-relaxed">
                      Your imported model does not expose ARKit or humanoid facial blendshapes, so structure sliders below are disabled rather than simulating fake edits. Export a morph-enabled model (e.g. from MetaPerson Creator) to enable real facial morphing.
                    </p>
                  </div>
                )}
                {loadedModel?.facialMorphSupport && loadedModel.facialMorphSupport.appliedKeys.length > 0 && (
                  <div className="border border-[#3A4B41]/30 bg-[#3A4B41]/5 p-2.5 text-[11px] text-[#3A4B41]">
                    Driving <strong>{loadedModel.facialMorphSupport.appliedKeys.length}</strong> real facial morph target(s) on your imported GLB.
                  </div>
                )}
                <fieldset
                  disabled={Boolean(loadedModel && !loadedModel.rigCompatibility?.hasFacialMorphs)}
                  className={`space-y-4 ${loadedModel && !loadedModel.rigCompatibility?.hasFacialMorphs ? 'opacity-50 pointer-events-none' : ''}`}
                >
                <div>
                  <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold mb-1.5">
                    Face Shape
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {FACE_SHAPES.map((shape) => (
                      <button
                        key={shape}
                        type="button"
                        onClick={() =>
                          setIdentity((i) => ({ ...i, face: { ...i.face, faceShape: shape } }))
                        }
                        className={`py-1.5 text-[11px] capitalize border ${
                          (identity.face.faceShape || 'oval') === shape
                            ? 'bg-[#3A4B41] text-[#F7F5EF] border-[#3A4B41]'
                            : 'bg-[#F7F5EF] text-[#5C655F] border-[#DDD8CB] hover:text-[#222B26]'
                        }`}
                      >
                        {shape}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-[#DDD8CB] pt-3.5">
                  <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
                    Structure &amp; Features
                  </p>
                  <SliderField label="Head Width" value={identity.face.headWidth} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, headWidth: v } }))} />
                  <SliderField label="Face Length" value={identity.face.faceLength} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, faceLength: v } }))} />
                  <SliderField label="Forehead Width" value={identity.face.foreheadWidth} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, foreheadWidth: v } }))} />
                  <SliderField label="Jawline Width" value={identity.face.jawWidth} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, jawWidth: v } }))} />
                  <SliderField label="Jaw Definition" value={identity.face.jawDefinition} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, jawDefinition: v } }))} />
                  <SliderField label="Chin Width" value={identity.face.chinWidth} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, chinWidth: v } }))} />
                  <SliderField label="Chin Length" value={identity.face.chinLength} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, chinLength: v } }))} />
                  <SliderField label="Cheekbones" value={identity.face.cheekboneHeight} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, cheekboneHeight: v } }))} />
                  <SliderField label="Ear Shape" value={identity.face.earShape ?? 0} onChange={(v) => setIdentity((i) => ({ ...i, face: { ...i.face, earShape: v } }))} />
                </div>
                </fieldset>

                <div className="space-y-2.5 border-t border-[#DDD8CB] pt-3.5">
                  <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
                    Eyes, Brows, Nose &amp; Lips
                  </p>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#5C655F]">Eye Color</span>
                    <div className="flex gap-1.5">
                      {EYE_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setIdentity((i) => ({ ...i, eyes: { ...i.eyes, colorHex: hex } }))}
                          className={`w-5 h-5 border ${identity.eyes.colorHex === hex ? 'ring-2 ring-[#3A4B41] ring-offset-1' : 'border-[#DDD8CB]'}`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                  <SliderField label="Eye Size" value={identity.eyes.size} onChange={(v) => setIdentity((i) => ({ ...i, eyes: { ...i.eyes, size: v } }))} />
                  <SliderField label="Eye Spacing" value={identity.eyes.spacing} onChange={(v) => setIdentity((i) => ({ ...i, eyes: { ...i.eyes, spacing: v } }))} />
                  <SliderField label="Eyebrow Thickness" value={identity.brows.thickness} onChange={(v) => setIdentity((i) => ({ ...i, brows: { ...i.brows, thickness: v } }))} />
                  <SliderField label="Nose Width" value={identity.nose.width} onChange={(v) => setIdentity((i) => ({ ...i, nose: { ...i.nose, width: v } }))} />
                  <SliderField label="Nose Bridge" value={identity.nose.bridge} onChange={(v) => setIdentity((i) => ({ ...i, nose: { ...i.nose, bridge: v } }))} />
                  <SliderField label="Lip Fullness" value={identity.mouth.lipFullness} onChange={(v) => setIdentity((i) => ({ ...i, mouth: { ...i.mouth, lipFullness: v } }))} />
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#5C655F]">Lip Shade</span>
                    <div className="flex gap-1.5">
                      {LIP_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setIdentity((i) => ({ ...i, mouth: { ...i.mouth, colorHex: hex } }))}
                          className={`w-5 h-5 border ${identity.mouth.colorHex === hex ? 'ring-2 ring-[#3A4B41] ring-offset-1' : 'border-[#DDD8CB]'}`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Skin Section */}
                <div className="space-y-3 border-t border-[#DDD8CB] pt-3.5">
                  <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
                    Skin &amp; Complexion
                  </p>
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
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] text-[#5C655F] mb-1">Undertone</label>
                      <select
                        value={identity.skin.undertone}
                        onChange={(e) => setIdentity((i) => ({ ...i, skin: { ...i.skin, undertone: e.target.value as Undertone } }))}
                        className="w-full border border-[#DDD8CB] bg-[#F7F5EF] px-2 py-1.5 text-xs"
                      >
                        <option value="warm">Warm</option>
                        <option value="neutral">Neutral</option>
                        <option value="cool">Cool</option>
                        <option value="olive">Olive</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#5C655F] mb-1">Complexion</label>
                      <select
                        value={identity.skin.complexion || 'natural'}
                        onChange={(e) => setIdentity((i) => ({ ...i, skin: { ...i.skin, complexion: e.target.value as SkinComplexion } }))}
                        className="w-full border border-[#DDD8CB] bg-[#F7F5EF] px-2 py-1.5 text-xs"
                      >
                        <option value="matte">Matte</option>
                        <option value="natural">Natural</option>
                        <option value="dewy">Dewy</option>
                      </select>
                    </div>
                  </div>
                  <SliderField label="Skin Texture" min={0} max={1} value={identity.skin.texture} onChange={(v) => setIdentity((i) => ({ ...i, skin: { ...i.skin, texture: v } }))} />
                  <SliderField label="Freckles" min={0} max={1} value={identity.skin.freckles} onChange={(v) => setIdentity((i) => ({ ...i, skin: { ...i.skin, freckles: v } }))} />
                  <div>
                    <label className="block text-[10px] text-[#5C655F] mb-1">Facial Detail / Scar</label>
                    <select
                      value={identity.skin.facialMark}
                      onChange={(e) => setIdentity((i) => ({ ...i, skin: { ...i.skin, facialMark: e.target.value as FacialMark } }))}
                      className="w-full border border-[#DDD8CB] bg-[#F7F5EF] px-2 py-1.5 text-xs"
                    >
                      <option value="none">None</option>
                      <option value="beauty_mark_left">Beauty Mark (Left)</option>
                      <option value="beauty_mark_right">Beauty Mark (Right)</option>
                      <option value="chin_mole">Chin Mole</option>
                      <option value="brow_scar">Subtle Brow Scar</option>
                    </select>
                  </div>
                  <SliderField label="Blush" min={0} max={1} value={identity.skin.blush} onChange={(v) => setIdentity((i) => ({ ...i, skin: { ...i.skin, blush: v } }))} />
                  <SliderField label="Lipstick Intensity" min={0} max={1} value={identity.skin.lipstickIntensity} onChange={(v) => setIdentity((i) => ({ ...i, skin: { ...i.skin, lipstickIntensity: v } }))} />
                </div>
              </div>
            )}

            {section === 'body' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold mb-1.5">
                    Presentation
                  </label>
                  <div className="grid grid-cols-3 border border-[#DDD8CB] bg-[#F7F5EF]">
                    {(['masculine', 'feminine', 'androgynous'] as const).map((pres) => (
                      <button
                        key={pres}
                        type="button"
                        onClick={() =>
                          setIdentity((i) => ({ ...i, body: { ...i.body, presentation: pres } }))
                        }
                        className={`py-2 text-[11px] capitalize ${
                          identity.body.presentation === pres
                            ? 'bg-[#3A4B41] text-[#F7F5EF] font-medium'
                            : 'text-[#5C655F] hover:text-[#222B26]'
                        }`}
                      >
                        {pres}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Single Consolidated Pose Studio */}
                <div className="space-y-2.5 border border-[#DDD8CB] bg-[#F7F5EF] p-3">
                  <div className="flex items-center justify-between">
                    <label className="text-[10.5px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold">
                      Pose Studio
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setPose('natural');
                        setActiveClipName(null);
                        engineRef.current?.resetPoseToNeutral();
                      }}
                      className="text-[10.5px] text-[#3A4B41] hover:underline inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset to Neutral
                    </button>
                  </div>

                  <div className="grid grid-cols-3 border border-[#DDD8CB] bg-white">
                    {POSE_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setPoseCategory(cat.id)}
                        className={`py-1.5 text-[10.5px] uppercase tracking-[0.08em] transition-colors ${
                          poseCategory === cat.id
                            ? 'bg-[#3A4B41] text-[#E6CFA7] font-medium'
                            : 'text-[#5C655F] hover:text-[#222B26]'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {AVATAR_POSES.filter((p) => p.category === poseCategory).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        title={p.description}
                        onClick={() => {
                          setActiveClipName(null);
                          setPose(p.id);
                        }}
                        className={`border px-2.5 py-2 text-left text-[11px] transition-colors ${
                          pose === p.id && !activeClipName
                            ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]'
                            : 'bg-white text-[#222B26] border-[#DDD8CB] hover:border-[#3A4B41]'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {loadedModel && loadedModel.animationNames.length > 0 && (
                    <div className="border-t border-[#DDD8CB] pt-2.5 space-y-1.5">
                      <p className="text-[10px] uppercase tracking-[0.1em] text-[#5C655F] font-semibold">
                        Embedded GLB Animations
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {loadedModel.animationNames.map((clip) => (
                          <button
                            key={clip}
                            type="button"
                            onClick={() => {
                              const next = activeClipName === clip ? null : clip;
                              setActiveClipName(next);
                              engineRef.current?.playEmbeddedAnimation(next);
                            }}
                            className={`px-2 py-1 text-[10.5px] border ${
                              activeClipName === clip
                                ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]'
                                : 'bg-white text-[#222B26] border-[#DDD8CB] hover:border-[#3A4B41]'
                            }`}
                          >
                            {activeClipName === clip ? '■ ' : '▶ '}
                            {clip}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {loadedModel && !loadedModel.rigCompatibility?.supportsBodyProportions && (
                  <p className="text-[11px] bg-[#F7F5EF] border border-[#D4C5A6] p-2.5 text-[#5C655F]">
                    This .glb model lacks mapped humanoid bones for live proportion scaling.
                  </p>
                )}

                <div className="space-y-2.5 border-t border-[#DDD8CB] pt-3.5">
                  <SliderField label="Height" min={0.85} max={1.15} value={identity.body.height} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, height: v } }))} />
                  <SliderField label="Body Build" value={identity.body.build} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, build: v } }))} />
                  <SliderField label="Shoulder Width" value={identity.body.shoulders} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, shoulders: v } }))} />
                  <SliderField label="Chest" value={identity.body.chest} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, chest: v } }))} />
                  <SliderField label="Waist" value={identity.body.waist} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, waist: v } }))} />
                  <SliderField label="Hip Proportions" value={identity.body.hips} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, hips: v } }))} />
                  <SliderField label="Torso Length" value={identity.body.torsoLength} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, torsoLength: v } }))} />
                  <SliderField label="Arm Proportions" value={identity.body.armLength} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, armLength: v } }))} />
                  <SliderField label="Leg Proportions" value={identity.body.legLength} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, legLength: v } }))} />
                  <SliderField label="Muscle Definition" min={0} max={1} value={identity.body.muscle} onChange={(v) => setIdentity((i) => ({ ...i, body: { ...i.body, muscle: v } }))} />
                </div>
              </div>
            )}

            {section === 'clothing' && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 border border-[#DDD8CB] bg-[#F7F5EF]">
                  <button
                    type="button"
                    onClick={() => setClothingSubTab('wardrobe')}
                    className={`py-1.5 text-[10.5px] uppercase tracking-[0.06em] ${
                      clothingSubTab === 'wardrobe'
                        ? 'bg-[#3A4B41] text-[#E6CFA7] font-medium'
                        : 'text-[#5C655F]'
                    }`}
                  >
                    3D Garment
                  </button>
                  <button
                    type="button"
                    onClick={() => setClothingSubTab('tryon')}
                    className={`py-1.5 text-[10.5px] uppercase tracking-[0.06em] ${
                      clothingSubTab === 'tryon'
                        ? 'bg-[#3A4B41] text-[#E6CFA7] font-medium'
                        : 'text-[#5C655F]'
                    }`}
                  >
                    Photo Try-On
                  </button>
                  <button
                    type="button"
                    onClick={() => setClothingSubTab('web')}
                    className={`py-1.5 text-[10.5px] uppercase tracking-[0.06em] inline-flex items-center justify-center gap-1 ${
                      clothingSubTab === 'web'
                        ? 'bg-[#3A4B41] text-[#E6CFA7] font-medium'
                        : 'text-[#5C655F]'
                    }`}
                  >
                    <Globe className="w-3 h-3" /> Web
                  </button>
                </div>

                {clothingSubTab === 'tryon' ? (
                  <VirtualTryOnPanel compact />
                ) : clothingSubTab === 'wardrobe' ? (
                  <>
                    <div className="border border-[#3A4B41]/30 bg-[#F7F5EF] p-3.5 space-y-2.5">
                      <p className="text-[11px] text-[#3A4B41] font-semibold">
                        3D Outfit Fitting on Your Avatar
                      </p>
                      <p className="text-[11px] text-[#5C655F] leading-relaxed">
                        Selecting any garment, color, or fabric below wraps directly onto your imported <strong>.glb</strong> mesh and moves with every pose. You can also import a custom rigged <strong>.glb</strong> garment.
                      </p>
                      <div className="grid grid-cols-1 gap-1.5">
                        <button
                          type="button"
                          disabled={!loadedModel}
                          onClick={() => {
                            if (!engineRef.current || !loadedModel) return;
                            engineRef.current.updateAvatar(identity, outfit, { applyGlbGarments: true });
                            const status = engineRef.current.getLastGarmentStatus();
                            setGarmentsApplied(true);
                            setGarmentOverlayMsg(status);
                            toast('Applied current outfit onto your 3D avatar.', 'success');
                          }}
                          className="w-full bg-[#3A4B41] text-[#E6CFA7] hover:bg-[#2B3830] disabled:opacity-45 py-2 px-3 text-xs font-medium inline-flex items-center justify-center gap-1.5"
                        >
                          {loadedModel ? 'Apply Current Outfit to 3D Avatar' : 'Upload Avatar .glb First'}
                        </button>
                        <button
                          type="button"
                          disabled={!loadedModel}
                          onClick={() => garmentGlbInputRef.current?.click()}
                          className="w-full border border-[#3A4B41]/40 bg-white text-[#3A4B41] hover:bg-[#EFECE3] disabled:opacity-45 py-1.5 px-3 text-[11px] font-medium inline-flex items-center justify-center gap-1.5"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Upload Rigged .glb Garment
                        </button>
                      </div>
                      {activeTryOnProduct && (
                        <div className="bg-white border border-[#3A4B41]/30 p-2.5 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[11px] font-semibold text-[#222B26] truncate">
                                {activeTryOnProduct.title}
                              </p>
                              <p className="text-[10px] text-[#5C655F]">
                                {formatKes(activeTryOnProduct.priceKes)} · {activeTryOnProduct.color} · Size{' '}
                                {activeTryOnProduct.size}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveTryOnProduct(null)}
                              className="text-[10px] text-[#5C655F] hover:text-[#222B26]"
                            >
                              Dismiss
                            </button>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[9.5px] font-semibold uppercase tracking-[0.06em] ${
                                activeTryOnProduct.garmentAssetStatus === 'ready'
                                  ? 'text-[#2D6242]'
                                  : activeTryOnProduct.garmentAssetStatus === 'requires_adjustment'
                                  ? 'text-[#8B4D18]'
                                  : 'text-[#5C655F]'
                              }`}
                            >
                              {activeTryOnProduct.garmentAssetStatus === 'ready'
                                ? 'Ready for 3D Try-On'
                                : activeTryOnProduct.garmentAssetStatus === 'requires_adjustment'
                                ? 'Requires Adjustment'
                                : '3D Asset Unavailable'}
                            </span>
                            <button
                              type="button"
                              disabled={addingTryOnToBag}
                              onClick={async () => {
                                if (!user) {
                                  toast('Please sign in to add items to your bag.', 'info');
                                  return;
                                }
                                setAddingTryOnToBag(true);
                                try {
                                  await addToCart(activeTryOnProduct.productId, {
                                    size: activeTryOnProduct.size,
                                    color: activeTryOnProduct.color,
                                    quantity: 1,
                                  });
                                } catch (err) {
                                  toast(err instanceof Error ? err.message : 'Unable to add item.', 'error');
                                } finally {
                                  setAddingTryOnToBag(false);
                                }
                              }}
                              className="bg-[#3A4B41] text-[#E6CFA7] px-2.5 py-1 text-[10px] font-medium hover:bg-[#2B3830] disabled:opacity-50"
                            >
                              {addingTryOnToBag ? 'Adding…' : 'Add to Bag'}
                            </button>
                          </div>
                        </div>
                      )}
                      {mountedGarments.length > 0 && (
                        <div className="bg-white border border-[#DDD8CB] p-2 space-y-1">
                          <p className="text-[9.5px] uppercase tracking-[0.1em] text-[#3A4B41] font-semibold">
                            Mounted 3D Garment Assets
                          </p>
                          {mountedGarments.map((item) => (
                            <div
                              key={item.slot}
                              className="flex items-center justify-between gap-2 text-[10px] text-[#222B26]"
                            >
                              <span className="truncate">
                                <span className="uppercase text-[#5C655F] mr-1">{item.slot}:</span>
                                {item.title}
                              </span>
                              <button
                                type="button"
                                onClick={() => engineRef.current?.removeGarmentSlot(item.slot)}
                                className="text-[#6F2929] hover:underline shrink-0"
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {(garmentOverlayMsg || garmentsApplied || garmentReport) && (
                        <div className="bg-white border border-[#DDD8CB] p-2.5 text-[10.5px] text-[#5C655F] space-y-1.5">
                          {garmentReport && garmentReport.layers.length > 0 && (
                            <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#EFECE3]">
                              <span
                                className={`font-semibold uppercase tracking-[0.08em] text-[10px] ${
                                  garmentReport.approved ? 'text-[#2D6242]' : 'text-[#8B4D18]'
                                }`}
                              >
                                {garmentReport.approved
                                  ? 'Layers Verified Clean'
                                  : 'Layer Check Attention'}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const next = engineRef.current?.revalidateGarmentCollisions(true);
                                  if (next) {
                                    setGarmentReport(next);
                                    setGarmentOverlayMsg(next.summary);
                                    toast(
                                      next.approved
                                        ? 'Verified clean across front, side, and rear views.'
                                        : next.summary,
                                      next.approved ? 'success' : 'info'
                                    );
                                  }
                                }}
                                className="text-[10px] font-medium text-[#3A4B41] hover:underline"
                              >
                                Re-check
                              </button>
                            </div>
                          )}
                          {garmentOverlayMsg && <p>{garmentOverlayMsg}</p>}
                          {garmentReport && garmentReport.layers.length > 0 && (
                            <p className="text-[10px] text-[#5C655F]/90">
                              Order:{' '}
                              {garmentReport.layers
                                .map((l) => l.id.replace(/_/g, ' '))
                                .join(' → ')}
                              {garmentReport.culledOccludedTriangles > 0
                                ? ` · ${garmentReport.culledOccludedTriangles} hidden inner tris`
                                : ''}
                            </p>
                          )}
                          {garmentReport && garmentReport.totalPairsChecked > 0 && (
                            <p className="text-[10px] text-[#5C655F]/80">
                              Front: {garmentReport.viewCounts.front} · Side:{' '}
                              {garmentReport.viewCounts.side} · Rear:{' '}
                              {garmentReport.viewCounts.rear} overlaps
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              engineRef.current?.removeGlbGarmentOverlay();
                              setGarmentsApplied(false);
                              setGarmentOverlayMsg('');
                              setGarmentReport(null);
                            }}
                            className="text-[10.5px] font-medium text-[#6F2929] hover:underline"
                          >
                            Reset to Original Avatar Clothes
                          </button>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {outfit.innerTop !== 'none' && (
                          <button
                            type="button"
                            onClick={() => setOutfit((o) => ({ ...o, innerTop: 'none' }))}
                            className="text-[9.5px] border border-[#DDD8CB] bg-white px-2 py-0.5 text-[#5C655F] hover:text-[#6F2929] hover:border-[#6F2929]/40"
                          >
                            Remove Inner ×
                          </button>
                        )}
                        {outfit.midLayer && outfit.midLayer !== 'none' && (
                          <button
                            type="button"
                            onClick={() => setOutfit((o) => ({ ...o, midLayer: 'none' }))}
                            className="text-[9.5px] border border-[#DDD8CB] bg-white px-2 py-0.5 text-[#5C655F] hover:text-[#6F2929] hover:border-[#6F2929]/40"
                          >
                            Remove Mid ×
                          </button>
                        )}
                        {outfit.outerwear !== 'none' && (
                          <button
                            type="button"
                            onClick={() => setOutfit((o) => ({ ...o, outerwear: 'none' }))}
                            className="text-[9.5px] border border-[#DDD8CB] bg-white px-2 py-0.5 text-[#5C655F] hover:text-[#6F2929] hover:border-[#6F2929]/40"
                          >
                            Remove Outer ×
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] uppercase tracking-[0.12em] text-[#5C655F] mb-1">
                          Size
                        </label>
                        <select
                          value={outfit.clothingSize || 'M'}
                          onChange={(e) =>
                            setOutfit((o) => ({
                              ...o,
                              clothingSize: e.target.value as ClothingSize,
                            }))
                          }
                          className="w-full border border-[#DDD8CB] px-2 py-1.5 text-xs bg-[#F7F5EF]"
                        >
                          <option value="XS">XS</option>
                          <option value="S">S</option>
                          <option value="M">M</option>
                          <option value="L">L</option>
                          <option value="XL">XL</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-[0.12em] text-[#5C655F] mb-1">
                          Fit / Ease
                        </label>
                        <select
                          value={outfit.fitEase || 'regular'}
                          onChange={(e) =>
                            setOutfit((o) => ({
                              ...o,
                              fitEase: e.target.value as GarmentFitEase,
                            }))
                          }
                          className="w-full border border-[#DDD8CB] px-2 py-1.5 text-xs bg-[#F7F5EF]"
                        >
                          <option value="slim">Slim</option>
                          <option value="regular">Regular</option>
                          <option value="oversized">Oversized</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">
                        Inner Top
                      </label>
                      <select
                        value={outfit.innerTop}
                        onChange={(e) =>
                          setOutfit((o) => ({ ...o, innerTop: e.target.value as OutfitConfig['innerTop'] }))
                        }
                        className="w-full border border-[#DDD8CB] px-3 py-2 text-xs bg-[#F7F5EF] mb-2"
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
                          />
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">
                        Mid-Layer (Under Jacket)
                      </label>
                      <select
                        value={outfit.midLayer || 'none'}
                        onChange={(e) =>
                          setOutfit((o) => ({
                            ...o,
                            midLayer: e.target.value as MidLayerType,
                          }))
                        }
                        className="w-full border border-[#DDD8CB] px-3 py-2 text-xs bg-[#F7F5EF] mb-2"
                      >
                        <option value="none">None</option>
                        <option value="hoodie">Hoodie</option>
                        <option value="sweater">Knit Sweater</option>
                        <option value="zip_track">Zip Track</option>
                        <option value="shirt">Overshirt</option>
                      </select>
                      {outfit.midLayer && outfit.midLayer !== 'none' && (
                        <div className="flex gap-1.5 flex-wrap">
                          {BRAND_SWATCHES.map((hex) => (
                            <button
                              key={hex}
                              type="button"
                              onClick={() => setOutfit((o) => ({ ...o, midLayerColor: hex }))}
                              className={`w-6 h-6 border ${(outfit.midLayerColor || '#4A524D') === hex ? 'ring-2 ring-[#3A4B41] ring-offset-1' : 'border-[#DDD8CB]'}`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">
                        Outerwear
                      </label>
                      <select
                        value={outfit.outerwear}
                        onChange={(e) =>
                          setOutfit((o) => ({ ...o, outerwear: e.target.value as OutfitConfig['outerwear'] }))
                        }
                        className="w-full border border-[#DDD8CB] px-3 py-2 text-xs bg-[#F7F5EF] mb-2"
                      >
                        <option value="varsity">Varsity Jacket</option>
                        <option value="blazer">Structured Blazer</option>
                        <option value="jacket">Tailored Jacket</option>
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
                      <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">
                        Bottoms / Dress
                      </label>
                      <div className="grid grid-cols-2 gap-2 mb-2">
                        <select
                          value={outfit.bottom}
                          onChange={(e) =>
                            setOutfit((o) => ({
                              ...o,
                              bottom: e.target.value as OutfitConfig['bottom'],
                              dress: 'none',
                            }))
                          }
                          className="border border-[#DDD8CB] px-2.5 py-2 text-xs bg-[#F7F5EF]"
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
                          onChange={(e) =>
                            setOutfit((o) => ({ ...o, dress: e.target.value as OutfitConfig['dress'] }))
                          }
                          className="border border-[#DDD8CB] px-2.5 py-2 text-xs bg-[#F7F5EF]"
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
                      <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] mb-1.5">
                        Footwear
                      </label>
                      <select
                        value={outfit.shoes}
                        onChange={(e) =>
                          setOutfit((o) => ({ ...o, shoes: e.target.value as OutfitConfig['shoes'] }))
                        }
                        className="w-full border border-[#DDD8CB] px-3 py-2 text-xs bg-[#F7F5EF] mb-2"
                      >
                        <option value="sneakers">Sneakers</option>
                        <option value="boots">Chelsea Boots</option>
                        <option value="loafers">Loafers</option>
                        <option value="sandals">Sandals</option>
                        <option value="slides">Slides</option>
                      </select>
                      <div className="flex gap-1.5 flex-wrap">
                        {['#1E2220', '#3D2B22', '#3A4B41', '#E6CFA7', '#F7F5EF'].map((hex) => (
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

                    <div className="border-t border-[#DDD8CB] pt-3.5 space-y-2.5">
                      <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold">
                        Materials &amp; Brand Patch
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={outfit.outerwearMaterial || 'auto'}
                          onChange={(e) =>
                            setOutfit((o) => ({
                              ...o,
                              outerwearMaterial: e.target.value as FabricMaterialFinish,
                            }))
                          }
                          className="border border-[#DDD8CB] px-2 py-1.5 text-xs bg-[#F7F5EF]"
                        >
                          <option value="auto">Outer: Auto</option>
                          <option value="wool">Wool Melton</option>
                          <option value="leather">Full-Grain Leather</option>
                          <option value="suede">Brushed Suede</option>
                          <option value="denim">Selvedge Denim</option>
                          <option value="nylon">Ripstop Nylon</option>
                          <option value="linen">Slub Linen</option>
                          <option value="fleece">Brushed Fleece</option>
                          <option value="silk">Pure Silk</option>
                          <option value="satin">Silk Satin</option>
                          <option value="polyester">Technical Polyester</option>
                          <option value="cotton">Heavy Cotton</option>
                        </select>
                        <select
                          value={outfit.bottomMaterial || 'auto'}
                          onChange={(e) =>
                            setOutfit((o) => ({
                              ...o,
                              bottomMaterial: e.target.value as FabricMaterialFinish,
                            }))
                          }
                          className="border border-[#DDD8CB] px-2 py-1.5 text-xs bg-[#F7F5EF]"
                        >
                          <option value="auto">Bottom: Auto</option>
                          <option value="denim">Selvedge Denim</option>
                          <option value="wool">Tailored Wool</option>
                          <option value="linen">Slub Linen</option>
                          <option value="cotton">Cotton Twill</option>
                          <option value="fleece">Brushed Fleece</option>
                          <option value="nylon">Ripstop Nylon</option>
                          <option value="polyester">Technical Polyester</option>
                          <option value="silk">Pure Silk</option>
                          <option value="leather">Full-Grain Leather</option>
                          <option value="suede">Brushed Suede</option>
                        </select>
                      </div>
                      {outfit.midLayer && outfit.midLayer !== 'none' && (
                        <select
                          value={outfit.midLayerMaterial || 'auto'}
                          onChange={(e) =>
                            setOutfit((o) => ({
                              ...o,
                              midLayerMaterial: e.target.value as FabricMaterialFinish,
                            }))
                          }
                          className="w-full border border-[#DDD8CB] px-2 py-1.5 text-xs bg-[#F7F5EF]"
                        >
                          <option value="auto">Mid-Layer Material: Auto</option>
                          <option value="fleece">Brushed Fleece</option>
                          <option value="cotton">Heavy Cotton</option>
                          <option value="wool">Knit Wool</option>
                          <option value="polyester">Technical Polyester</option>
                          <option value="nylon">Ripstop Nylon</option>
                          <option value="linen">Slub Linen</option>
                        </select>
                      )}
                      <select
                        value={outfit.brandBadge || 'kladi'}
                        onChange={(e) =>
                          setOutfit((o) => ({ ...o, brandBadge: e.target.value as BrandBadgeStyle }))
                        }
                        className="w-full border border-[#DDD8CB] px-2.5 py-1.5 text-xs bg-[#F7F5EF]"
                      >
                        <option value="kladi">KLADI Crest</option>
                        <option value="kld">KLD Monogram</option>
                        <option value="nbi">NBI Heritage</option>
                        <option value="savannah">SAVANNAH Label</option>
                        <option value="atelier">ATELIER Label</option>
                        <option value="custom">Custom Text</option>
                        <option value="none">Unbranded</option>
                      </select>
                      {outfit.brandBadge === 'custom' && (
                        <input
                          type="text"
                          maxLength={12}
                          value={outfit.brandText || ''}
                          onChange={(e) => setOutfit((o) => ({ ...o, brandText: e.target.value }))}
                          placeholder="e.g. NAIROBI"
                          className="w-full border border-[#DDD8CB] px-2.5 py-1.5 text-xs bg-[#F7F5EF]"
                        />
                      )}
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    <form onSubmit={handleWebSearch} className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-[#5C655F] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={webQuery}
                          onChange={(e) => setWebQuery(e.target.value)}
                          placeholder="Search blazer, boots, dress..."
                          className="w-full border border-[#DDD8CB] pl-8 pr-2.5 py-1.5 text-xs bg-[#F7F5EF]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={webLoading}
                        className="bg-[#3A4B41] text-[#E6CFA7] px-3 py-1.5 text-xs shrink-0"
                      >
                        {webLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Go'}
                      </button>
                    </form>
                    <div className="flex flex-wrap gap-1.5">
                      {['Grey tailored blazer', 'White linen shirt', 'Chelsea boots'].map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => void handleWebSearch(undefined, s)}
                          className="text-[10.5px] bg-[#F7F5EF] border border-[#DDD8CB] px-2 py-1 text-[#3A4B41] hover:border-[#3A4B41]"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                    {webNotice && (
                      <p className="text-[11px] bg-[#EFECE3] border border-[#DDD8CB] p-2.5 text-[#3A4B41]">
                        {webNotice}
                      </p>
                    )}
                    {webError && (
                      <p className="text-[11px] bg-[#6F2929]/10 border border-[#6F2929]/30 p-2.5 text-[#6F2929]">
                        {webError}
                      </p>
                    )}
                    <div className="space-y-2.5">
                      {webItems.map((item) => (
                        <div key={item.id} className="border border-[#DDD8CB] p-3 space-y-2 bg-white">
                          <div className="flex justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[9.5px] uppercase tracking-[0.08em] text-[#5C655F]">
                                {item.brand ? `${item.brand} · ` : ''}{item.store}
                              </p>
                              <p className="text-xs font-medium text-[#222B26] truncate">{item.title}</p>
                            </div>
                            <span
                              className="w-4 h-4 border border-[#DDD8CB] shrink-0"
                              style={{ backgroundColor: item.colorHex }}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-[#3A4B41] tabular-nums">
                              {item.priceText}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleTryWebItem(item)}
                              className={`px-2.5 py-1 text-[10.5px] ${
                                appliedWebId === item.id
                                  ? 'bg-[#E6CFA7] text-[#222B26]'
                                  : 'bg-[#3A4B41] text-[#F7F5EF]'
                              }`}
                            >
                              {appliedWebId === item.id ? 'Applied' : 'Try On'}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    {webSources.length > 0 && (
                      <div className="border-t border-[#DDD8CB] pt-2 space-y-1">
                        {webSources.slice(0, 4).map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[10.5px] text-[#3A4B41] hover:underline flex items-center gap-1 truncate"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {section === 'accessories' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['Eyewear', 'glasses', ['none', 'round', 'rectangular', 'sunglasses']],
                    ['Headwear', 'headwear', ['none', 'cap', 'beanie', 'bucket_hat', 'fedora']],
                    ['Bag', 'bag', ['none', 'crossbody', 'tote']],
                    ['Watch', 'watch', ['none', 'classic', 'metal']],
                    ['Necklace', 'necklace', ['none', 'chain', 'pendant', 'pearls']],
                    ['Earrings', 'earrings', ['none', 'studs', 'hoops']],
                    ['Bracelet', 'bracelet', ['none', 'cuff', 'beaded']],
                    ['Ring', 'ring', ['none', 'band', 'signet']],
                    ['Belt', 'belt', ['none', 'leather', 'braided']],
                    ['Scarf', 'scarf', ['none', 'draped', 'wrapped']],
                    ['Tattoo', 'tattoo', ['none', 'forearm_band', 'sleeve_geo']],
                  ].map(([label, key, opts]) => (
                    <div key={key as string}>
                      <label className="block text-[10px] uppercase tracking-[0.1em] text-[#5C655F] mb-1">
                        {label as string}
                      </label>
                      <select
                        value={String(outfit[key as keyof OutfitConfig] ?? 'none')}
                        onChange={(e) =>
                          setOutfit((o) => ({ ...o, [key as string]: e.target.value }))
                        }
                        className="w-full border border-[#DDD8CB] px-2.5 py-2 text-xs bg-[#F7F5EF] capitalize"
                      >
                        {(opts as string[]).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt.replace(/_/g, ' ')}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                <div className="border-t border-[#DDD8CB] pt-3.5 space-y-2.5">
                  <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold">
                    Socket Fit Adjustments
                  </p>
                  <SliderField
                    label="Accessory Scale"
                    min={0.6}
                    max={1.5}
                    step={0.05}
                    value={outfit.accessoryScale ?? 1}
                    onChange={(val) => setOutfit((o) => ({ ...o, accessoryScale: val }))}
                  />
                  <SliderField
                    label="Vertical Offset"
                    min={-0.08}
                    max={0.08}
                    step={0.005}
                    value={outfit.accessoryOffsetY ?? 0}
                    onChange={(val) => setOutfit((o) => ({ ...o, accessoryOffsetY: val }))}
                  />
                </div>
              </div>
            )}

            {section === 'saved' && (
              <div className="space-y-5">
                <div className="space-y-2 border-b border-[#DDD8CB] pb-4">
                  <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
                    Save Complete Look
                  </label>
                  <input
                    value={avatarName}
                    onChange={(e) => setAvatarName(e.target.value)}
                    placeholder="Look name"
                    className="w-full border border-[#DDD8CB] px-3 py-2 text-xs bg-[#F7F5EF]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveAvatar()}
                    className="w-full bg-[#3A4B41] text-[#F7F5EF] py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" /> Save Avatar Look
                  </button>
                </div>

                <div className="space-y-2 border-b border-[#DDD8CB] pb-4">
                  <label className="block text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
                    Save Outfit Preset
                  </label>
                  <input
                    value={outfitName}
                    onChange={(e) => setOutfitName(e.target.value)}
                    placeholder="Outfit name"
                    className="w-full border border-[#DDD8CB] px-3 py-2 text-xs bg-[#F7F5EF]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveOutfit()}
                    className="w-full border border-[#3A4B41] text-[#3A4B41] py-2 text-xs font-medium hover:bg-[#EFECE3]"
                  >
                    Save Outfit Only
                  </button>
                </div>

                {/* Saved Hairstyles */}
                <div>
                  <h3 className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold mb-2 inline-flex items-center gap-1.5">
                    <Heart className="w-3 h-3 text-[#3A4B41]" /> Saved Hairstyles ({savedHairstyles.length})
                  </h3>
                  {savedHairstyles.length === 0 ? (
                    <p className="text-[11.5px] text-[#5C655F]">Save hairstyles in Hair Studio to mix &amp; match with outfits.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {savedHairstyles.map((h) => (
                        <div key={h.id} className="flex items-center justify-between border border-[#DDD8CB] px-2.5 py-2 text-xs bg-white">
                          <button
                            type="button"
                            onClick={() => {
                              setIdentity((prev) => ({ ...prev, hair: h.hair }));
                              handleCamera('portrait');
                              toast(`Applied hairstyle "${h.name}".`, 'info');
                            }}
                            className="flex items-center gap-2 text-left min-w-0"
                          >
                            <span
                              className="w-3.5 h-3.5 border border-[#DDD8CB] shrink-0"
                              style={{ backgroundColor: h.hair.colorHex }}
                            />
                            <span className="font-medium text-[#222B26] truncate">{h.name}</span>
                          </button>
                          <button type="button" onClick={() => void handleDeleteHairstyle(h.id)} className="text-[#5C655F] hover:text-[#6F2929]">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Saved Looks + Comparison */}
                <div>
                  <h3 className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold mb-2">
                    Saved Looks ({savedAvatars.length})
                  </h3>
                  {savedAvatars.length === 0 ? (
                    <p className="text-[11.5px] text-[#5C655F]">No saved looks yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {savedAvatars.map((av) => {
                        const isCmp = compareLookIds.includes(av.id);
                        return (
                          <div key={av.id} className={`flex items-center justify-between border px-2.5 py-2 text-xs ${isCmp ? 'border-[#3A4B41] bg-[#F7F5EF]' : 'border-[#DDD8CB] bg-white'}`}>
                            <button
                              type="button"
                              onClick={() => {
                                setAvatarName(av.name);
                                setIdentity(av.identity);
                                setOutfit(av.lastOutfit);
                                setOriginalHair(av.identity.hair);
                              }}
                              className="text-left min-w-0 flex-1"
                            >
                              <p className="font-medium text-[#222B26] truncate">{av.name}</p>
                              <p className="text-[10px] text-[#5C655F] truncate">
                                {getHairstyleMeta(av.identity.hair.style).label} · {av.lastOutfit.outerwear}
                              </p>
                            </button>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => toggleCompareLookId(av.id)}
                                className={`text-[9.5px] px-1.5 py-0.5 border ${isCmp ? 'bg-[#3A4B41] text-[#E6CFA7] border-[#3A4B41]' : 'border-[#DDD8CB] text-[#5C655F]'}`}
                              >
                                Compare
                              </button>
                              <button type="button" onClick={() => void handleDeleteAvatar(av.id)} className="text-[#5C655F] hover:text-[#6F2929]">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {comparedLooks.length === 2 && (
                    <div className="mt-3 bg-[#F7F5EF] border border-[#3A4B41] p-3 text-[11px] space-y-1.5">
                      <p className="text-[10px] uppercase tracking-[0.1em] text-[#3A4B41] font-semibold">
                        Saved Look Comparison
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        {comparedLooks.map((lk) => (
                          <div key={lk.id} className="bg-white border border-[#DDD8CB] p-2 space-y-0.5">
                            <p className="font-semibold text-[#222B26] truncate">{lk.name}</p>
                            <p className="text-[10px] text-[#5C655F]">Hair: {getHairstyleMeta(lk.identity.hair.style).label}</p>
                            <p className="text-[10px] text-[#5C655F] capitalize">Outer: {lk.lastOutfit.outerwear}</p>
                            <p className="text-[10px] text-[#5C655F] capitalize">Bottom: {lk.lastOutfit.bottom}</p>
                            <p className="text-[10px] text-[#5C655F] capitalize">Shoes: {lk.lastOutfit.shoes}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Saved Outfits */}
                <div>
                  <h3 className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold mb-2">
                    Saved Outfits ({savedOutfits.length})
                  </h3>
                  {savedOutfits.length === 0 ? (
                    <p className="text-[11.5px] text-[#5C655F]">No saved outfits yet.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {savedOutfits.map((of) => (
                        <div key={of.id} className="flex items-center justify-between border border-[#DDD8CB] px-2.5 py-2 text-xs bg-white">
                          <button
                            type="button"
                            onClick={() => {
                              setOutfitName(of.name);
                              setOutfit(of.outfit);
                              toast(`Combined outfit "${of.name}" with current hairstyle.`, 'info');
                            }}
                            className="text-left font-medium text-[#222B26] hover:text-[#3A4B41] truncate"
                          >
                            {of.name}
                          </button>
                          <button type="button" onClick={() => void handleDeleteOutfit(of.id)} className="text-[#5C655F] hover:text-[#6F2929]">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Honest Provider Status Disclosure */}
                <div className="bg-[#EFECE3] border border-[#DDD8CB] p-3 text-[10.5px] text-[#5C655F] space-y-1.5 leading-relaxed">
                  <div className="flex items-center gap-1.5 text-[#3A4B41] font-semibold">
                    <Info className="w-3.5 h-3.5" /> Provider Integration Status
                  </div>
                  <p>{capabilities?.provider?.disclosure || capabilities?.photoTo3d.disclosure}</p>
                  <p>{capabilities?.virtualTryOn.disclosure}</p>
                </div>
              </div>
            )}
          </div>
        </motion.aside>
      )}
      </AnimatePresence>
    </div>
  );
}
