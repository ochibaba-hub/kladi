import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Info, Sparkles, Upload, Video, VideoOff } from 'lucide-react';
import type { AvatarIdentity } from '../../shared/types';

type CaptureAngle = 'front' | 'left' | 'right';

interface AngleSample {
  dataUrl: string;
  skinHex: string;
  hairHex: string;
  undertone: AvatarIdentity['skin']['undertone'];
}

const ANGLE_META: Record<CaptureAngle, { label: string; guide: string }> = {
  front: {
    label: 'Front View',
    guide: 'Face straight into soft, even lighting with hair clear of your cheeks.',
  },
  left: {
    label: 'Left Angle (45°)',
    guide: 'Turn your head slightly to your left to balance cheek & hair tone sampling.',
  },
  right: {
    label: 'Right Angle (45°)',
    guide: 'Turn your head slightly to your right to finish your local appearance profile.',
  },
};

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g)
    .toString(16)
    .padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) || 124,
    parseInt(clean.slice(2, 4), 16) || 79,
    parseInt(clean.slice(4, 6), 16) || 53,
  ];
}

function averageRegion(
  ctx: CanvasRenderingContext2D,
  xPct: number,
  yPct: number,
  wPct: number,
  hPct: number,
  cw: number,
  ch: number
): [number, number, number] {
  const sx = Math.max(0, Math.floor(xPct * cw));
  const sy = Math.max(0, Math.floor(yPct * ch));
  const sw = Math.max(4, Math.floor(wPct * cw));
  const sh = Math.max(4, Math.floor(hPct * ch));
  const data = ctx.getImageData(sx, sy, Math.min(sw, cw - sx), Math.min(sh, ch - sy)).data;

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const a = data[i + 3]!;
    if (a < 180) continue;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // Skip blown-out glare or pure shadow pixels
    if (lum < 22 || lum > 246) continue;
    rSum += r;
    gSum += g;
    bSum += b;
    count++;
  }
  if (count === 0) return [124, 79, 53];
  return [rSum / count, gSum / count, bSum / count];
}

function detectUndertone(r: number, g: number, b: number): AvatarIdentity['skin']['undertone'] {
  const warmth = r - b;
  const oliveBias = g - (r + b) * 0.48;
  if (oliveBias > 6 && warmth > 12) return 'olive';
  if (warmth > 36) return 'warm';
  if (warmth < 18) return 'cool';
  return 'neutral';
}

function analyzeCanvasSample(canvas: HTMLCanvasElement): Omit<AngleSample, 'dataUrl'> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { skinHex: '#7C4F35', hairHex: '#1A1412', undertone: 'warm' };
  const cw = canvas.width;
  const ch = canvas.height;

  // Sample left & right cheek zones inside the guide oval
  const [lr, lg, lb] = averageRegion(ctx, 0.34, 0.44, 0.11, 0.1, cw, ch);
  const [rr, rg, rb] = averageRegion(ctx, 0.55, 0.44, 0.11, 0.1, cw, ch);
  const sr = (lr + rr) * 0.5;
  const sg = (lg + rg) * 0.5;
  const sb = (lb + rb) * 0.5;

  // Sample upper crown region for hair tone
  const [hr, hg, hb] = averageRegion(ctx, 0.4, 0.12, 0.2, 0.12, cw, ch);

  return {
    skinHex: rgbToHex(sr, sg, sb),
    hairHex: rgbToHex(hr, hg, hb),
    undertone: detectUndertone(sr, sg, sb),
  };
}

export default function GuidedCapturePanel({
  onApplyAppearance,
  onToast,
}: {
  onApplyAppearance: (patch: {
    skinHex: string;
    hairHex: string;
    undertone: AvatarIdentity['skin']['undertone'];
  }) => void;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}) {
  const [activeAngle, setActiveAngle] = useState<CaptureAngle>('front');
  const [samples, setSamples] = useState<Partial<Record<CaptureAngle, AngleSample>>>({});
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const uploadRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not available in this browser — use photo upload below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
    } catch {
      setCameraError('Camera permission denied. Upload 3 photos instead for local tone matching.');
      setCameraOn(false);
    }
  };

  const recordSample = (sourceCanvas: HTMLCanvasElement, angle: CaptureAngle) => {
    const analyzed = analyzeCanvasSample(sourceCanvas);
    const dataUrl = sourceCanvas.toDataURL('image/jpeg', 0.82);
    setSamples((prev) => {
      const next = {
        ...prev,
        [angle]: { dataUrl, ...analyzed },
      };
      const nextOrder: CaptureAngle[] = ['front', 'left', 'right'];
      const nextEmpty = nextOrder.find((a) => !next[a]);
      if (nextEmpty) {
        setActiveAngle(nextEmpty);
      }
      return next;
    });
    onToast(`Captured ${ANGLE_META[angle].label} locally.`, 'success');
  };

  const handleSnapVideo = () => {
    const video = videoRef.current;
    if (!video || !cameraOn) return;
    const size = 320;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const vw = video.videoWidth || size;
    const vh = video.videoHeight || size;
    const crop = Math.min(vw, vh);
    const sx = (vw - crop) / 2;
    const sy = (vh - crop) / 2;
    // Mirror horizontally to match natural selfie guide
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, sx, sy, crop, crop, 0, 0, size, size);
    recordSample(canvas, activeAngle);
  };

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onToast('Please upload a JPEG, PNG, or WebP photo.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const size = 320;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const crop = Math.min(img.width, img.height);
        const sx = (img.width - crop) / 2;
        const sy = (img.height - crop) / 2;
        ctx.drawImage(img, sx, sy, crop, crop, 0, 0, size, size);
        recordSample(canvas, activeAngle);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const capturedList = (['front', 'left', 'right'] as CaptureAngle[])
    .map((a) => samples[a])
    .filter((s): s is AngleSample => Boolean(s));

  const averagedAppearance = (() => {
    if (capturedList.length === 0) return null;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let hr = 0;
    let hg = 0;
    let hb = 0;
    for (const s of capturedList) {
      const [a, b, c] = hexToRgb(s.skinHex);
      sr += a;
      sg += b;
      sb += c;
      const [ha, hb2, hc] = hexToRgb(s.hairHex);
      hr += ha;
      hg += hb2;
      hb += hc;
    }
    const n = capturedList.length;
    return {
      skinHex: rgbToHex(sr / n, sg / n, sb / n),
      hairHex: rgbToHex(hr / n, hg / n, hb / n),
      undertone: detectUndertone(sr / n, sg / n, sb / n),
    };
  })();

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold flex items-center gap-1.5">
          <Camera className="w-3.5 h-3.5" /> 3-Angle Guided Selfie Capture
        </p>
        <p className="text-[11.5px] text-[#5C655F] mt-1 leading-relaxed">
          Follow the Avaturn-style 3-angle framing guide. Photos stay 100% in your browser (no upload, no API key) to match your avatar&apos;s skin tone, undertone, and hair shade automatically.
        </p>
      </div>

      {/* Angle selector steps */}
      <div className="grid grid-cols-3 gap-1.5">
        {(['front', 'left', 'right'] as CaptureAngle[]).map((angle) => {
          const done = Boolean(samples[angle]);
          const isCurrent = activeAngle === angle;
          return (
            <button
              key={angle}
              type="button"
              onClick={() => setActiveAngle(angle)}
              className={`border rounded-lg px-2 py-2 text-left transition-colors ${
                isCurrent
                  ? 'border-[#3A4B41] bg-[#F7F5EF]'
                  : done
                  ? 'border-[#3A4B41]/40 bg-white'
                  : 'border-[#DDD8CB] bg-white hover:bg-[#FAF7F0]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-[0.08em] text-[#5C655F] font-semibold">
                  {angle}
                </span>
                {done && <CheckCircle2 className="w-3.5 h-3.5 text-[#3A4B41]" />}
              </div>
              <p className="text-[10.5px] text-[#222B26] mt-0.5 truncate">
                {done ? 'Captured' : 'Pending'}
              </p>
            </button>
          );
        })}
      </div>

      {/* Guided framing preview box */}
      <div className="relative w-full aspect-square max-h-[240px] bg-[#222B26] rounded-xl overflow-hidden flex items-center justify-center">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`w-full h-full object-cover -scale-x-100 ${cameraOn ? 'block' : 'hidden'}`}
        />
        {!cameraOn && samples[activeAngle] && (
          <img
            src={samples[activeAngle]!.dataUrl}
            alt={ANGLE_META[activeAngle].label}
            className="w-full h-full object-cover"
          />
        )}
        {!cameraOn && !samples[activeAngle] && (
          <div className="text-center px-6 text-[#E6CFA7]/90">
            <Camera className="w-7 h-7 mx-auto mb-2 opacity-80" />
            <p className="text-xs font-medium">{ANGLE_META[activeAngle].label}</p>
            <p className="text-[11px] opacity-75 mt-1">{ANGLE_META[activeAngle].guide}</p>
          </div>
        )}

        {/* Avaturn-style oval face positioning guide overlay */}
        <svg
          viewBox="0 0 200 200"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <ellipse
            cx="100"
            cy="96"
            rx="54"
            ry="70"
            fill="none"
            stroke="#E6CFA7"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            opacity="0.82"
          />
          <line x1="100" y1="22" x2="100" y2="170" stroke="#E6CFA7" strokeWidth="0.6" opacity="0.35" />
          <line x1="42" y1="88" x2="158" y2="88" stroke="#E6CFA7" strokeWidth="0.6" opacity="0.35" />
        </svg>
      </div>

      {cameraError && (
        <p className="text-[11px] text-[#6F2929] bg-[#6F2929]/10 border border-[#6F2929]/25 rounded-lg px-3 py-2">
          {cameraError}
        </p>
      )}

      <input
        ref={uploadRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={handleUploadFile}
      />

      <div className="grid grid-cols-2 gap-2">
        {cameraOn ? (
          <>
            <button
              type="button"
              onClick={handleSnapVideo}
              className="bg-[#3A4B41] text-[#E6CFA7] py-2 rounded-lg text-xs font-medium hover:bg-[#2B3830] inline-flex items-center justify-center gap-1.5"
            >
              <Camera className="w-3.5 h-3.5" /> Snap {activeAngle}
            </button>
            <button
              type="button"
              onClick={stopCamera}
              className="border border-[#DDD8CB] text-[#5C655F] py-2 rounded-lg text-xs font-medium hover:bg-[#F7F5EF] inline-flex items-center justify-center gap-1.5"
            >
              <VideoOff className="w-3.5 h-3.5" /> Stop Camera
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void startCamera()}
              className="bg-[#3A4B41] text-[#E6CFA7] py-2 rounded-lg text-xs font-medium hover:bg-[#2B3830] inline-flex items-center justify-center gap-1.5"
            >
              <Video className="w-3.5 h-3.5" /> Open Camera
            </button>
            <button
              type="button"
              onClick={() => uploadRef.current?.click()}
              className="border border-[#3A4B41] text-[#3A4B41] py-2 rounded-lg text-xs font-medium hover:bg-[#F7F5EF] inline-flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" /> Upload Photo
            </button>
          </>
        )}
      </div>

      {/* Averaged local detection preview */}
      {averagedAppearance && (
        <div className="bg-[#F7F5EF] border border-[#DDD8CB] rounded-xl p-3 space-y-2.5">
          <p className="text-[10px] uppercase tracking-[0.12em] text-[#3A4B41] font-semibold">
            Detected Locally ({capturedList.length}/3 angles)
          </p>
          <div className="flex items-center gap-4 text-xs">
            <div className="flex items-center gap-2">
              <span
                className="w-6 h-6 rounded-full border border-[#C9B896]"
                style={{ backgroundColor: averagedAppearance.skinHex }}
              />
              <div>
                <p className="text-[10px] text-[#5C655F]">Skin</p>
                <p className="font-medium text-[#222B26] capitalize">{averagedAppearance.undertone}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                className="w-6 h-6 rounded-full border border-[#C9B896]"
                style={{ backgroundColor: averagedAppearance.hairHex }}
              />
              <div>
                <p className="text-[10px] text-[#5C655F]">Hair</p>
                <p className="font-medium text-[#222B26] tabular-nums">{averagedAppearance.hairHex}</p>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onApplyAppearance(averagedAppearance);
              onToast('Applied your matched skin tone, undertone, and hair color to the 3D avatar.', 'success');
            }}
            className="w-full bg-[#3A4B41] text-[#F7F5EF] py-2 rounded-lg text-xs font-medium hover:bg-[#2B3830] inline-flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#E6CFA7]" /> Apply to 3D Avatar
          </button>
        </div>
      )}

      <div className="bg-[#EFECE3] border border-[#DDD8CB] rounded-lg p-3 text-[11px] text-[#5C655F] leading-relaxed space-y-1">
        <p className="font-semibold text-[#3A4B41] inline-flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5" /> About Avaturn-Style Capture
        </p>
        <p>
          Avaturn builds rigged photorealistic face meshes on proprietary cloud photogrammetry servers. Without a cloud API key, KLADI matches your skin tone, undertone, and hair locally in-browser AND lets you drop any exported Avaturn / Ready Player Me / Blender <strong>.glb</strong> right onto the studio pedestal below.
        </p>
      </div>
    </div>
  );
}
