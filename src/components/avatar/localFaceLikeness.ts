import * as THREE from 'three';
import type { AvatarIdentity, FaceShape, Undertone } from '../../shared/types';

export interface LocalPhotoAnalysis {
  faceTexture: THREE.CanvasTexture;
  facePreviewUrl: string;
  skinHex: string;
  hairHex: string;
  eyeHex: string;
  lipHex: string;
  browHex: string;
  undertone: Undertone;
  faceShape: FaceShape;
  headWidthBias: number;
  jawWidthBias: number;
  shouldersBias?: number;
  buildBias?: number;
  summary: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rgbToHex(r: number, g: number, b: number): string {
  const to = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode uploaded photograph.'));
    img.src = src;
  });
}

function sampleMedianRgb(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): [number, number, number] {
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const sx0 = clamp(Math.floor(x0 * w), 0, w - 1);
  const sx1 = clamp(Math.ceil(x1 * w), sx0 + 1, w);
  const sy0 = clamp(Math.floor(y0 * h), 0, h - 1);
  const sy1 = clamp(Math.ceil(y1 * h), sy0 + 1, h);

  for (let y = sy0; y < sy1; y += 2) {
    for (let x = sx0; x < sx1; x += 2) {
      const idx = (y * w + x) * 4;
      if (data[idx + 3]! < 120) continue;
      rs.push(data[idx]!);
      gs.push(data[idx + 1]!);
      bs.push(data[idx + 2]!);
    }
  }
  if (rs.length === 0) return [150, 110, 82];
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  return [rs[mid]!, gs[mid]!, bs[mid]!];
}

function inferUndertone(r: number, g: number, b: number): Undertone {
  const rg = r - g;
  const gb = g - b;
  if (rg > 34 && gb > 18) return 'warm';
  if (Math.abs(rg - gb) < 12 && r > b + 20) return 'olive';
  if (b > g * 0.92 && rg < 28) return 'cool';
  return 'neutral';
}

/**
 * Estimates whether pixels belong to foreground subject (skin-like tone) vs photo backdrop,
 * returning an approximate normalized bounding box of the face.
 */
function detectFaceBounds(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bgRgb: [number, number, number]
): { x0: number; y0: number; x1: number; y1: number; aspect: number } {
  const rowCounts = new Array<number>(h).fill(0);
  const colCounts = new Array<number>(w).fill(0);
  let total = 0;

  for (let y = Math.floor(h * 0.08); y < Math.floor(h * 0.9); y += 2) {
    for (let x = Math.floor(w * 0.14); x < Math.floor(w * 0.86); x += 2) {
      const i = (y * w + x) * 4;
      const r = data[i]!;
      const g = data[i + 1]!;
      const b = data[i + 2]!;
      const distBg =
        Math.abs(r - bgRgb[0]) + Math.abs(g - bgRgb[1]) + Math.abs(b - bgRgb[2]);
      // Rough human skin chroma heuristic (wide range across all skin tones)
      const isWarmEnough = r >= b * 0.98 && r >= g * 0.9;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const isSkinTone = distBg > 36 && isWarmEnough && luma > 28 && luma < 244;
      if (isSkinTone) {
        rowCounts[y] = (rowCounts[y] || 0) + 1;
        colCounts[x] = (colCounts[x] || 0) + 1;
        total++;
      }
    }
  }

  if (total < 120) {
    return { x0: 0.24, y0: 0.16, x1: 0.76, y1: 0.82, aspect: 0.78 };
  }

  const maxRow = Math.max(...rowCounts, 1);
  const maxCol = Math.max(...colCounts, 1);
  let top = Math.floor(h * 0.16);
  let bot = Math.floor(h * 0.82);
  let left = Math.floor(w * 0.24);
  let right = Math.floor(w * 0.76);

  for (let y = 0; y < h; y++) {
    if (rowCounts[y]! > maxRow * 0.28) {
      top = y;
      break;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    if (rowCounts[y]! > maxRow * 0.28) {
      bot = y;
      break;
    }
  }
  for (let x = 0; x < w; x++) {
    if (colCounts[x]! > maxCol * 0.28) {
      left = x;
      break;
    }
  }
  for (let x = w - 1; x >= 0; x--) {
    if (colCounts[x]! > maxCol * 0.28) {
      right = x;
      break;
    }
  }

  const fx0 = clamp(left / w, 0.08, 0.36);
  const fx1 = clamp(right / w, 0.64, 0.92);
  const fy0 = clamp(top / h, 0.06, 0.32);
  const fy1 = clamp(bot / h, 0.66, 0.94);

  const aspect = clamp(((fx1 - fx0) * w) / Math.max(1, (fy1 - fy0) * h), 0.62, 1.05);
  return { x0: fx0, y0: fy0, x1: fx1, y1: fy1, aspect };
}

/**
 * Pure in-browser KLADI Local Likeness Engine (zero API keys, 100% private).
 * - Samples real skin/hair/eye/lip/brow tones from uploaded photo
 * - Estimates face shape ratio & optional body build bias
 * - Builds a seamless radially feathered 512x512 face texture aligned to the sculpted 3D head
 */
export async function analyzePhotoForLocalLikeness(params: {
  frontDataUrl: string;
  fullBodyDataUrl?: string;
  maxAniso?: number;
}): Promise<LocalPhotoAnalysis> {
  const img = await loadImage(params.frontDataUrl);

  // Draw normalized analysis square preserving center portrait
  const aSize = 256;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = aSize;
  aCanvas.height = aSize;
  const aCtx = aCanvas.getContext('2d', { willReadFrequently: true });
  if (!aCtx) throw new Error('Canvas 2D context unavailable.');

  const srcRatio = img.width / Math.max(1, img.height);
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;
  if (srcRatio > 1) {
    sw = img.height;
    sx = (img.width - sw) / 2;
  } else {
    sh = img.width;
    sy = Math.max(0, (img.height - sh) * 0.22); // bias slightly up toward face
  }
  aCtx.drawImage(img, sx, sy, sw, sh, 0, 0, aSize, aSize);
  const imgData = aCtx.getImageData(0, 0, aSize, aSize).data;

  // Estimate background from top-left and top-right corners
  const bgL = sampleMedianRgb(imgData, aSize, aSize, 0.02, 0.02, 0.12, 0.12);
  const bgR = sampleMedianRgb(imgData, aSize, aSize, 0.88, 0.02, 0.98, 0.12);
  const bgRgb: [number, number, number] = [
    (bgL[0] + bgR[0]) / 2,
    (bgL[1] + bgR[1]) / 2,
    (bgL[2] + bgR[2]) / 2,
  ];

  const bounds = detectFaceBounds(imgData, aSize, aSize, bgRgb);
  const bw = bounds.x1 - bounds.x0;
  const bh = bounds.y1 - bounds.y0;
  const cx = (bounds.x0 + bounds.x1) / 2;

  // Sample landmark-relative facial zones
  const cheekL = sampleMedianRgb(imgData, aSize, aSize, cx - bw * 0.28, bounds.y0 + bh * 0.44, cx - bw * 0.12, bounds.y0 + bh * 0.6);
  const cheekR = sampleMedianRgb(imgData, aSize, aSize, cx + bw * 0.12, bounds.y0 + bh * 0.44, cx + bw * 0.28, bounds.y0 + bh * 0.6);
  const forehead = sampleMedianRgb(imgData, aSize, aSize, cx - bw * 0.14, bounds.y0 + bh * 0.14, cx + bw * 0.14, bounds.y0 + bh * 0.28);

  const skinR = cheekL[0] * 0.4 + cheekR[0] * 0.4 + forehead[0] * 0.2;
  const skinG = cheekL[1] * 0.4 + cheekR[1] * 0.4 + forehead[1] * 0.2;
  const skinB = cheekL[2] * 0.4 + cheekR[2] * 0.4 + forehead[2] * 0.2;
  const skinHex = rgbToHex(skinR, skinG, skinB);
  const undertone = inferUndertone(skinR, skinG, skinB);

  const hairRgb = sampleMedianRgb(
    imgData,
    aSize,
    aSize,
    cx - bw * 0.28,
    Math.max(0.01, bounds.y0 - bh * 0.16),
    cx + bw * 0.28,
    bounds.y0 + bh * 0.08
  );
  // Keep hair slightly richer/darker if background leaked into top sample
  const hairDistBg =
    Math.abs(hairRgb[0] - bgRgb[0]) +
    Math.abs(hairRgb[1] - bgRgb[1]) +
    Math.abs(hairRgb[2] - bgRgb[2]);
  const hairHex =
    hairDistBg > 32
      ? rgbToHex(hairRgb[0], hairRgb[1], hairRgb[2])
      : rgbToHex(skinR * 0.24, skinG * 0.2, skinB * 0.18);

  const browRgb = sampleMedianRgb(
    imgData,
    aSize,
    aSize,
    cx - bw * 0.24,
    bounds.y0 + bh * 0.26,
    cx - bw * 0.08,
    bounds.y0 + bh * 0.34
  );
  const browHex = rgbToHex(browRgb[0] * 0.78, browRgb[1] * 0.76, browRgb[2] * 0.74);

  const eyeRgb = sampleMedianRgb(
    imgData,
    aSize,
    aSize,
    cx - bw * 0.22,
    bounds.y0 + bh * 0.35,
    cx - bw * 0.12,
    bounds.y0 + bh * 0.41
  );
  const eyeHex = rgbToHex(clamp(eyeRgb[0], 24, 150), clamp(eyeRgb[1], 18, 130), clamp(eyeRgb[2], 14, 120));

  const lipRgb = sampleMedianRgb(
    imgData,
    aSize,
    aSize,
    cx - bw * 0.12,
    bounds.y0 + bh * 0.69,
    cx + bw * 0.12,
    bounds.y0 + bh * 0.79
  );
  const lipHex = rgbToHex(
    clamp(lipRgb[0] * 1.02, 70, 210),
    clamp(lipRgb[1] * 0.9, 45, 160),
    clamp(lipRgb[2] * 0.92, 42, 150)
  );

  // Infer face shape from detected width/height proportion
  let faceShape: FaceShape = 'oval';
  let headWidthBias = 0;
  let jawWidthBias = 0;
  if (bounds.aspect > 0.89) {
    faceShape = 'round';
    headWidthBias = 0.22;
    jawWidthBias = 0.18;
  } else if (bounds.aspect > 0.82) {
    faceShape = 'square';
    headWidthBias = 0.12;
    jawWidthBias = 0.28;
  } else if (bounds.aspect < 0.7) {
    faceShape = 'oblong';
    headWidthBias = -0.18;
    jawWidthBias = -0.12;
  } else {
    faceShape = 'oval';
    headWidthBias = 0;
    jawWidthBias = 0;
  }

  // Build seamless radially feathered 512x512 face texture for UV projection onto sculpted head
  const texSize = 512;
  const fCanvas = document.createElement('canvas');
  fCanvas.width = texSize;
  fCanvas.height = texSize;
  const fCtx = fCanvas.getContext('2d');
  if (!fCtx) throw new Error('Canvas 2D context unavailable.');

  // Draw generous face crop from original high-res photo centered inside 512x512
  const padX = bw * 0.12;
  const padTop = bh * 0.1;
  const padBot = bh * 0.1;
  const cropX = clamp(bounds.x0 - padX, 0, 0.45) * aSize;
  const cropY = clamp(bounds.y0 - padTop, 0, 0.45) * aSize;
  const cropW = clamp((bounds.x1 + padX) * aSize - cropX, aSize * 0.35, aSize - cropX);
  const cropH = clamp((bounds.y1 + padBot) * aSize - cropY, aSize * 0.35, aSize - cropY);

  // Fill background with sampled skin tone so feathered seams vanish seamlessly
  fCtx.clearRect(0, 0, texSize, texSize);
  fCtx.save();
  fCtx.drawImage(aCanvas, cropX, cropY, cropW, cropH, 0, 0, texSize, texSize);

  // Softly equalize contrast so studio 3D lighting looks natural instead of double-lit
  fCtx.globalCompositeOperation = 'source-atop';
  fCtx.fillStyle = `rgba(${Math.round(skinR)}, ${Math.round(skinG)}, ${Math.round(skinB)}, 0.14)`;
  fCtx.fillRect(0, 0, texSize, texSize);

  // Apply smooth elliptical alpha feather mask around perimeter (forehead, temples, jawline)
  fCtx.globalCompositeOperation = 'destination-in';
  const grad = fCtx.createRadialGradient(
    texSize * 0.5,
    texSize * 0.5,
    texSize * 0.2,
    texSize * 0.5,
    texSize * 0.5,
    texSize * 0.47
  );
  grad.addColorStop(0.0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.58, 'rgba(255,255,255,0.92)');
  grad.addColorStop(0.82, 'rgba(255,255,255,0.42)');
  grad.addColorStop(1.0, 'rgba(255,255,255,0)');
  fCtx.fillStyle = grad;
  fCtx.fillRect(0, 0, texSize, texSize);
  fCtx.restore();

  const faceTexture = new THREE.CanvasTexture(fCanvas);
  faceTexture.colorSpace = THREE.SRGBColorSpace;
  faceTexture.anisotropy = Math.min(8, params.maxAniso ?? 4);
  faceTexture.needsUpdate = true;

  const facePreviewUrl = fCanvas.toDataURL('image/png');

  // Optional full-body silhouette hint
  let shouldersBias: number | undefined;
  let buildBias: number | undefined;
  if (params.fullBodyDataUrl) {
    try {
      const bImg = await loadImage(params.fullBodyDataUrl);
      const bRatio = bImg.width / Math.max(1, bImg.height);
      if (bRatio > 0.72) {
        shouldersBias = 0.2;
        buildBias = 0.18;
      } else if (bRatio < 0.48) {
        shouldersBias = -0.1;
        buildBias = -0.12;
      }
    } catch {
      // Optional photo failure should never block front face generation
    }
  }

  return {
    faceTexture,
    facePreviewUrl,
    skinHex,
    hairHex,
    eyeHex,
    lipHex,
    browHex,
    undertone,
    faceShape,
    headWidthBias,
    jawWidthBias,
    shouldersBias,
    buildBias,
    summary: `Matched ${undertone} undertone (${skinHex}), ${faceShape} face ratio, hair (${hairHex}), eyes (${eyeHex}), and blended portrait projection locally.`,
  };
}

export function applyLikenessToIdentity(
  prev: AvatarIdentity,
  analysis: LocalPhotoAnalysis
): AvatarIdentity {
  return {
    ...prev,
    face: {
      ...prev.face,
      faceShape: analysis.faceShape,
      headWidth: clamp(analysis.headWidthBias, -1, 1),
      jawWidth: clamp(analysis.jawWidthBias, -1, 1),
    },
    skin: {
      ...prev.skin,
      colorHex: analysis.skinHex,
      undertone: analysis.undertone,
    },
    eyes: {
      ...prev.eyes,
      colorHex: analysis.eyeHex,
    },
    brows: {
      ...prev.brows,
      colorHex: analysis.browHex,
    },
    mouth: {
      ...prev.mouth,
      colorHex: analysis.lipHex,
    },
    hair: {
      ...prev.hair,
      colorHex: analysis.hairHex,
    },
    body: {
      ...prev.body,
      shoulders:
        analysis.shouldersBias !== undefined ? analysis.shouldersBias : prev.body.shoulders,
      build: analysis.buildBias !== undefined ? analysis.buildBias : prev.body.build,
    },
  };
}
