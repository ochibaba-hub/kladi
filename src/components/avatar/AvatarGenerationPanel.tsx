import React, { useRef, useState } from 'react';
import {
  Box,
  Camera,
  CheckCircle2,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';
import type {
  AvatarGenerationJobRecord,
  AvatarIdentity,
} from '../../shared/types';
import { apiFetch } from '../../lib/api';
import type { LoadedGlbInfo } from './AvatarEngine';
import GuidedCapturePanel from './GuidedCapturePanel';
import {
  analyzePhotoForLocalLikeness,
  type LocalPhotoAnalysis,
} from './localFaceLikeness';

type PhotoSlot = 'front' | 'sideLeft' | 'sideRight' | 'fullBody';

interface UploadedPhoto {
  dataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

const SLOT_META: Array<{ id: PhotoSlot; label: string; required?: boolean; hint: string }> = [
  { id: 'front', label: 'Front Face', required: true, hint: 'Neutral expression, even light' },
  { id: 'sideLeft', label: 'Left Profile', hint: 'Ear & jawline profile' },
  { id: 'sideRight', label: 'Right Profile', hint: 'Balanced depth mapping' },
  { id: 'fullBody', label: 'Full Body', hint: 'Optional proportion guide' },
];

export interface ProviderCapState {
  activeProvider: 'avaturn' | 'generic_photo_to_3d' | 'local_parametric';
  configured: boolean;
  providers: Array<{
    id: string;
    name: string;
    configured: boolean;
    mode: 'live' | 'fallback';
    requiredEnvVars: string[];
    note: string;
  }>;
  disclosure: string;
}

interface AvatarGenerationPanelProps {
  providerInfo: ProviderCapState | null;
  jobs: AvatarGenerationJobRecord[];
  loadedModel: LoadedGlbInfo | null;
  modelLoading: boolean;
  morphValues: Record<string, number>;
  faceLikenessPreviewUrl: string | null;
  faceLikenessBlend: number;
  getMaxAnisotropy: () => number;
  onApplyFaceLikeness: (analysis: LocalPhotoAnalysis, bodyType: 'male' | 'female') => void;
  onLikenessBlendChange: (blend: number) => void;
  onClearFaceLikeness: () => void;
  onRequestGlbPick: () => void;
  onClearGlbModel: () => void;
  onLoadGlbUrl: (url: string, label: string) => void;
  onMorphChange: (name: string, val: number) => void;
  onApplyLocalAppearance: (patch: {
    skinHex: string;
    hairHex: string;
    undertone: AvatarIdentity['skin']['undertone'];
  }) => void;
  onRefreshJobs: () => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  isSignedIn: boolean;
}

export default function AvatarGenerationPanel({
  providerInfo,
  jobs,
  loadedModel,
  modelLoading,
  morphValues,
  faceLikenessPreviewUrl,
  faceLikenessBlend,
  getMaxAnisotropy,
  onApplyFaceLikeness,
  onLikenessBlendChange,
  onClearFaceLikeness,
  onRequestGlbPick,
  onClearGlbModel,
  onLoadGlbUrl,
  onMorphChange,
  onApplyLocalAppearance,
  onRefreshJobs,
  onToast,
  isSignedIn,
}: AvatarGenerationPanelProps) {
  const [photos, setPhotos] = useState<Partial<Record<PhotoSlot, UploadedPhoto>>>({});
  const [bodyType, setBodyType] = useState<'male' | 'female'>('male');
  const [telephoto, setTelephoto] = useState(false);
  const [creatingLocal, setCreatingLocal] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [showCloudOptions, setShowCloudOptions] = useState(false);
  const [lastResult, setLastResult] = useState<{
    status: string;
    message: string;
    missingEnvVars?: string[];
  } | null>(null);
  const [launchingAvaturn, setLaunchingAvaturn] = useState(false);
  const [avaturnSessionUrl, setAvaturnSessionUrl] = useState<string | null>(null);
  const [showLocalCapture, setShowLocalCapture] = useState(false);

  const fileInputs = useRef<Partial<Record<PhotoSlot, HTMLInputElement | null>>>({});

  const handleSlotFile = (slot: PhotoSlot, file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onToast('Upload a JPEG, PNG, or WebP photograph.', 'error');
      return;
    }
    if (file.size > 4_000_000) {
      onToast('Keep each photograph under 4 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPhotos((prev) => ({
          ...prev,
          [slot]: {
            dataUrl: reader.result as string,
            mimeType: file.type as UploadedPhoto['mimeType'],
          },
        }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateLocalAvatar = async () => {
    if (!photos.front) {
      onToast('Upload at least a Front Face photograph to build your 3D avatar.', 'info');
      return;
    }
    setCreatingLocal(true);
    setLastResult(null);
    try {
      const analysis = await analyzePhotoForLocalLikeness({
        frontDataUrl: photos.front.dataUrl,
        fullBodyDataUrl: photos.fullBody?.dataUrl,
        maxAniso: getMaxAnisotropy(),
      });
      onApplyFaceLikeness(analysis, bodyType);
      setLastResult({
        status: 'ready',
        message: analysis.summary,
      });
      onToast('Personalised 3D likeness applied locally — zero API keys needed.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not process photograph locally.';
      setLastResult({ status: 'failed', message: msg });
      onToast(msg, 'error');
    } finally {
      setCreatingLocal(false);
    }
  };

  const handleGenerate = async () => {
    if (!photos.front) {
      onToast('Upload at least a Front Face photograph to generate your avatar.', 'info');
      return;
    }
    setGenerating(true);
    setLastResult(null);
    try {
      const res = await apiFetch<{
        job: AvatarGenerationJobRecord;
        requiresCredentials: boolean;
        missingEnvVars: string[];
      }>('/api/avatar/generate', {
        method: 'POST',
        json: {
          frontBase64: photos.front.dataUrl,
          frontMimeType: photos.front.mimeType,
          sideLeftBase64: photos.sideLeft?.dataUrl,
          sideLeftMimeType: photos.sideLeft?.mimeType,
          sideRightBase64: photos.sideRight?.dataUrl,
          sideRightMimeType: photos.sideRight?.mimeType,
          fullBodyBase64: photos.fullBody?.dataUrl,
          fullBodyMimeType: photos.fullBody?.mimeType,
          bodyType,
          telephoto,
        },
      });
      setLastResult({
        status: res.job.status,
        message: res.job.message,
        missingEnvVars: res.missingEnvVars,
      });
      onRefreshJobs();
      if (res.job.glbUrl) {
        onLoadGlbUrl(res.job.glbUrl, 'Generated Avatar');
      } else if (res.requiresCredentials) {
        onToast('Cloud 3D provider credentials are not configured on the server yet.', 'info');
      } else {
        onToast('Avatar generation job submitted.', 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start avatar generation.';
      setLastResult({ status: 'failed', message: msg });
      onToast(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleLaunchAvaturn = async () => {
    if (!isSignedIn) {
      onToast('Sign in to start an Avaturn studio session.', 'info');
      return;
    }
    setLaunchingAvaturn(true);
    try {
      const res = await apiFetch<{
        configured: boolean;
        sessionUrl: string | null;
        message: string;
      }>('/api/avatar/avaturn/session', { method: 'POST' });
      if (res.configured && res.sessionUrl) {
        setAvaturnSessionUrl(res.sessionUrl);
        onToast('Avaturn session link ready.', 'success');
      } else {
        onToast(res.message || 'AVATURN_API_KEY is not set on the server.', 'info');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to open Avaturn session.', 'error');
    } finally {
      setLaunchingAvaturn(false);
    }
  };

  const avaturnConfigured = Boolean(
    providerInfo?.providers.find((p) => p.id === 'avaturn')?.configured
  );

  return (
    <div className="space-y-5">
      {/* Zero-API-Key Local Studio banner */}
      <div className="bg-[#F7F5EF] border border-[#DDD8CB] p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" /> KLADI Studio Creator
          </p>
          <span className="text-[10px] uppercase tracking-[0.08em] px-2 py-0.5 bg-[#3A4B41] text-[#E6CFA7]">
            No API Key
          </span>
        </div>
        <p className="text-[11px] text-[#5C655F] leading-relaxed">
          Upload a clear front-facing photo to match your skin, undertone, eyes, brows, lips, hair, and face proportions — then blend your portrait directly onto KLADI&apos;s sculpted 3D human privately in your browser.
        </p>
      </div>

      {/* Multi-photo upload slots */}
      <div className="space-y-2.5">
        <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
          Multi-Angle Photo Upload
        </p>
        <div className="grid grid-cols-2 gap-2">
          {SLOT_META.map((slot) => {
            const uploaded = photos[slot.id];
            return (
              <div
                key={slot.id}
                className="relative border border-[#DDD8CB] bg-[#F7F5EF] overflow-hidden"
              >
                <input
                  ref={(el) => {
                    fileInputs.current[slot.id] = el;
                  }}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    handleSlotFile(slot.id, e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                {uploaded ? (
                  <div className="relative h-[88px]">
                    <img
                      src={uploaded.dataUrl}
                      alt={slot.label}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setPhotos((prev) => {
                          const next = { ...prev };
                          delete next[slot.id];
                          return next;
                        })
                      }
                      className="absolute top-1 right-1 bg-[#222B26]/80 text-[#F7F5EF] p-1 hover:bg-[#6F2929]"
                      title={`Remove ${slot.label}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                    <span className="absolute bottom-1 left-1 bg-[#3A4B41]/90 text-[#F7F5EF] px-1.5 py-0.5 text-[9.5px] inline-flex items-center gap-1">
                      <CheckCircle2 className="w-2.5 h-2.5 text-[#E6CFA7]" />
                      {slot.label}
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputs.current[slot.id]?.click()}
                    className="w-full h-[88px] flex flex-col items-center justify-center p-2 text-center hover:bg-[#EFECE3] transition-colors"
                  >
                    <Camera className="w-4 h-4 text-[#3A4B41] mb-1" />
                    <span className="text-[11px] font-medium text-[#222B26]">
                      {slot.label}
                      {slot.required ? ' *' : ''}
                    </span>
                    <span className="text-[9.5px] text-[#5C655F] leading-tight mt-0.5">
                      {slot.hint}
                    </span>
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="grid grid-cols-2 border border-[#DDD8CB] bg-[#F7F5EF]">
            {(['male', 'female'] as const).map((bt) => (
              <button
                key={bt}
                type="button"
                onClick={() => setBodyType(bt)}
                className={`py-1.5 text-[11px] capitalize ${
                  bodyType === bt
                    ? 'bg-[#3A4B41] text-[#F7F5EF] font-medium'
                    : 'text-[#5C655F]'
                }`}
              >
                {bt}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 px-2.5 border border-[#DDD8CB] bg-white text-[11px] text-[#5C655F] cursor-pointer">
            <input
              type="checkbox"
              checked={telephoto}
              onChange={(e) => setTelephoto(e.target.checked)}
              className="accent-[#3A4B41]"
            />
            Telephoto lens
          </label>
        </div>

        <button
          type="button"
          onClick={() => void handleCreateLocalAvatar()}
          disabled={creatingLocal}
          className="w-full bg-[#3A4B41] text-[#E6CFA7] py-2.5 text-xs font-semibold hover:bg-[#2B3830] disabled:opacity-50 inline-flex items-center justify-center gap-2"
        >
          {creatingLocal ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Building Your 3D Likeness...
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              Create 3D Avatar from Photos
            </>
          )}
        </button>

        {/* Live Face Likeness Blend Control when active */}
        {faceLikenessPreviewUrl && (
          <div className="bg-white border border-[#DDD8CB] p-3 space-y-2">
            <div className="flex items-center gap-2.5">
              <img
                src={faceLikenessPreviewUrl}
                alt="Extracted face likeness preview"
                className="w-11 h-11 object-cover border border-[#DDD8CB] bg-[#EFECE3]"
              />
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-semibold text-[#222B26]">Photo Likeness Active</p>
                <p className="text-[10px] text-[#5C655F]">Blended onto 3D face sculpt</p>
              </div>
              <button
                type="button"
                onClick={onClearFaceLikeness}
                className="text-[10.5px] text-[#6F2929] hover:underline shrink-0"
              >
                Clear
              </button>
            </div>
            <div>
              <div className="flex justify-between text-[11px] mb-1">
                <span className="text-[#5C655F]">Portrait Blend</span>
                <span className="tabular-nums font-medium text-[#222B26]">
                  {Math.round(faceLikenessBlend * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={faceLikenessBlend}
                onChange={(e) => onLikenessBlendChange(Number(e.target.value))}
                className="kladi-slider"
              />
            </div>
          </div>
        )}

        {/* Optional Cloud 3D Provider (collapsed cleanly unless user wants external API) */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowCloudOptions((s) => !s)}
            className="w-full flex items-center justify-between text-[10.5px] uppercase tracking-[0.1em] text-[#5C655F] hover:text-[#3A4B41] py-1"
          >
            <span className="inline-flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5" /> Optional Cloud 3D API (Avaturn)
            </span>
            <span>{showCloudOptions ? 'Hide' : 'Show'}</span>
          </button>
          {showCloudOptions && (
            <div className="mt-2 p-2.5 bg-[#F7F5EF] border border-[#DDD8CB] space-y-2">
              <p className="text-[10.5px] text-[#5C655F] leading-relaxed">
                {providerInfo?.disclosure || 'Connect a server-side AVATURN_API_KEY to generate external neural meshes.'}
              </p>
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={generating}
                className="w-full border border-[#3A4B41] text-[#3A4B41] py-1.5 text-[11px] font-medium hover:bg-[#EFECE3] disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                {generating ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <UserCheck className="w-3 h-3" />
                )}
                Submit to Cloud Provider
              </button>
              {avaturnConfigured && (
                <button
                  type="button"
                  onClick={() => void handleLaunchAvaturn()}
                  disabled={launchingAvaturn}
                  className="w-full border border-[#3A4B41] text-[#3A4B41] py-1.5 text-[11px] font-medium hover:bg-[#EFECE3] inline-flex items-center justify-center gap-1.5"
                >
                  {launchingAvaturn ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <ExternalLink className="w-3 h-3" />
                  )}
                  Open Avaturn Interactive Creator
                </button>
              )}
              {avaturnSessionUrl && (
                <a
                  href={avaturnSessionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-center text-[11px] text-[#3A4B41] underline py-0.5"
                >
                  Launch created Avaturn session →
                </a>
              )}
            </div>
          )}
        </div>

        {lastResult && (
          <div
            className={`border p-3 text-[11px] leading-relaxed space-y-1.5 ${
              lastResult.status === 'failed'
                ? 'bg-[#6F2929]/10 border-[#6F2929]/30 text-[#6F2929]'
                : 'bg-[#EFECE3] border-[#DDD8CB] text-[#222B26]'
            }`}
          >
            <p className="font-semibold uppercase tracking-[0.08em] text-[10px]">
              Status: {lastResult.status.replace(/_/g, ' ')}
            </p>
            <p>{lastResult.message}</p>
            {lastResult.missingEnvVars && lastResult.missingEnvVars.length > 0 && (
              <p className="text-[10.5px] text-[#5C655F]">
                Required server vars: {lastResult.missingEnvVars.join(', ')}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Recent Generation Jobs */}
      {isSignedIn && jobs.length > 0 && (
        <div className="border-t border-[#DDD8CB] pt-4 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#5C655F] font-semibold">
              Recent Jobs ({jobs.length})
            </p>
            <button
              type="button"
              onClick={onRefreshJobs}
              className="text-[10.5px] text-[#3A4B41] hover:underline inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
          </div>
          <div className="space-y-1.5 max-h-[160px] overflow-y-auto">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="border border-[#DDD8CB] bg-white px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#222B26] capitalize truncate">
                    {job.provider.replace(/_/g, ' ')} · {job.status.replace(/_/g, ' ')}
                  </p>
                  <p className="text-[10px] text-[#5C655F]">
                    {job.photoCount} photo{job.photoCount === 1 ? '' : 's'} · {job.bodyType}
                  </p>
                </div>
                {job.glbUrl && (
                  <button
                    type="button"
                    onClick={() => onLoadGlbUrl(job.glbUrl!, `${job.provider} avatar`)}
                    className="bg-[#3A4B41] text-[#E6CFA7] px-2.5 py-1 text-[10px] shrink-0"
                  >
                    Load 3D
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Import .GLB / .GLTF Avaturn / Blender / CC4 mesh */}
      <div className="border-t border-[#DDD8CB] pt-4 space-y-2.5">
        <p className="text-[10.5px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold inline-flex items-center gap-1.5">
          <Box className="w-3.5 h-3.5" /> Import Rigged .GLB / .GLTF Avatar
        </p>
        <button
          type="button"
          onClick={onRequestGlbPick}
          disabled={modelLoading}
          className="w-full border border-dashed border-[#3A4B41]/60 bg-[#F7F5EF] hover:bg-[#EFECE3] p-4 text-center transition-colors"
        >
          {modelLoading ? (
            <Loader2 className="w-5 h-5 text-[#3A4B41] animate-spin mx-auto mb-1.5" />
          ) : (
            <Upload className="w-5 h-5 text-[#3A4B41] mx-auto mb-1.5" />
          )}
          <p className="text-xs font-medium text-[#222B26]">
            {modelLoading ? 'Importing 3D mesh...' : 'Import .GLB / .GLTF Character'}
          </p>
          <p className="text-[10.5px] text-[#5C655F] mt-0.5">
            Supports Avaturn, MetaHuman, CC4, Blender &amp; RPM rigs
          </p>
        </button>

        {loadedModel && (
          <div className="bg-[#F7F5EF] border border-[#DDD8CB] p-3 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[9.5px] uppercase tracking-[0.1em] text-[#5C655F]">Active GLB</p>
                <p className="text-xs font-semibold text-[#222B26] truncate">{loadedModel.name}</p>
              </div>
              <button
                type="button"
                onClick={onClearGlbModel}
                className="text-[11px] text-[#6F2929] hover:underline shrink-0"
              >
                Remove
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
              <div className="bg-white border border-[#DDD8CB] py-1.5">
                <p className="text-[#5C655F]">Tris</p>
                <p className="font-semibold text-[#3A4B41] tabular-nums">
                  {loadedModel.triangleCount.toLocaleString()}
                </p>
              </div>
              <div className="bg-white border border-[#DDD8CB] py-1.5">
                <p className="text-[#5C655F]">Morphs</p>
                <p className="font-semibold text-[#3A4B41] tabular-nums">
                  {loadedModel.morphTargetNames.length}
                </p>
              </div>
              <div className="bg-white border border-[#DDD8CB] py-1.5">
                <p className="text-[#5C655F]">Clips</p>
                <p className="font-semibold text-[#3A4B41] tabular-nums">
                  {loadedModel.animationNames.length}
                </p>
              </div>
            </div>

            {loadedModel.morphTargetNames.length > 0 && (
              <div className="space-y-2 max-h-48 overflow-y-auto pt-2 border-t border-[#DDD8CB]">
                <p className="text-[10px] uppercase tracking-[0.1em] text-[#3A4B41] font-semibold">
                  Blendshapes
                </p>
                {loadedModel.morphTargetNames.slice(0, 20).map((name) => (
                  <div key={name}>
                    <div className="flex justify-between text-[10.5px]">
                      <span className="text-[#5C655F] truncate">{name}</span>
                      <span className="tabular-nums text-[#222B26]">
                        {(morphValues[name] ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={morphValues[name] ?? 0}
                      onChange={(e) => onMorphChange(name, Number(e.target.value))}
                      className="kladi-slider"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expandable Local 3-Angle Tone Sampler (Zero API Key) */}
      <div className="border-t border-[#DDD8CB] pt-3">
        <button
          type="button"
          onClick={() => setShowLocalCapture((s) => !s)}
          className="w-full flex items-center justify-between text-[11px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold py-1"
        >
          <span className="inline-flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5" /> Local Tone Matcher (No API Key)
          </span>
          <span>{showLocalCapture ? 'Hide' : 'Open'}</span>
        </button>
        {showLocalCapture && (
          <div className="pt-3">
            <GuidedCapturePanel onApplyAppearance={onApplyLocalAppearance} onToast={onToast} />
          </div>
        )}
      </div>
    </div>
  );
}
