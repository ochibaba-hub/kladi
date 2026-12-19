import * as THREE from 'three';

export interface AvatarTextureSet {
  studioBg: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  skinBump: THREE.CanvasTexture;
  skinRough: THREE.CanvasTexture;
  woolAlbedo: THREE.CanvasTexture;
  woolBump: THREE.CanvasTexture;
  leatherBump: THREE.CanvasTexture;
  twillBump: THREE.CanvasTexture;
  ribKnitBump: THREE.CanvasTexture;
  hairBump: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function configureRepeat(
  tex: THREE.CanvasTexture,
  rx: number,
  ry: number,
  isColor: boolean,
  maxAniso: number
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function createStudioBackgroundTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, '#EBE0CB');
    grad.addColorStop(0.45, '#E4D2B4');
    grad.addColorStop(0.8, '#D0B78D');
    grad.addColorStop(1, '#BC9E70');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const glow = ctx.createRadialGradient(
      size * 0.45,
      size * 0.42,
      size * 0.04,
      size * 0.48,
      size * 0.48,
      size * 0.72
    );
    glow.addColorStop(0, 'rgba(255, 250, 238, 0.42)');
    glow.addColorStop(0.55, 'rgba(230, 207, 167, 0.08)');
    glow.addColorStop(1, 'rgba(116, 92, 58, 0.24)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(28, 34, 30, 0.34)');
    grad.addColorStop(0.38, 'rgba(28, 34, 30, 0.16)');
    grad.addColorStop(0.72, 'rgba(28, 34, 30, 0.04)');
    grad.addColorStop(1, 'rgba(28, 34, 30, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createSkinDetailMaps(maxAniso: number): {
  bump: THREE.CanvasTexture;
  rough: THREE.CanvasTexture;
} {
  const size = 512;
  const rand = seededRand(42);

  // Micro-pore bump map
  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  // Subtle natural oil/pore roughness map (matte cheeks, slightly smoother T-zone feel)
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d');

  if (bCtx && rCtx) {
    bCtx.fillStyle = '#848484';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#9c9c9c';
    rCtx.fillRect(0, 0, size, size);

    // Fine organic skin cells & pores
    for (let i = 0; i < 6500; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rad = 0.6 + rand() * 1.4;
      const dark = Math.floor(96 + rand() * 52);
      bCtx.fillStyle = `rgb(${dark},${dark},${dark})`;
      bCtx.beginPath();
      bCtx.arc(x, y, rad, 0, Math.PI * 2);
      bCtx.fill();

      const rVal = Math.floor(132 + rand() * 50);
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.beginPath();
      rCtx.arc(x, y, rad * 1.6, 0, Math.PI * 2);
      rCtx.fill();
    }

    // Subtle micro-crease striations
    bCtx.strokeStyle = 'rgba(110,110,110,0.18)';
    bCtx.lineWidth = 0.7;
    for (let i = 0; i < 420; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const len = 6 + rand() * 16;
      const ang = (rand() - 0.5) * 0.45;
      bCtx.beginPath();
      bCtx.moveTo(x, y);
      bCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      bCtx.stroke();
    }
  }

  return {
    bump: configureRepeat(new THREE.CanvasTexture(bCanvas), 6, 6, false, maxAniso),
    rough: configureRepeat(new THREE.CanvasTexture(rCanvas), 4, 4, false, maxAniso),
  };
}

export function createWoolTextures(maxAniso: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const rand = seededRand(108);
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  if (aCtx && bCtx) {
    aCtx.fillStyle = '#dcdcdc';
    aCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#7c7c7c';
    bCtx.fillRect(0, 0, size, size);

    const step = 4;
    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const twill = ((x + y) / step) % 3 === 0 ? 14 : -10;
        const n = Math.floor((rand() - 0.5) * 20);
        const av = Math.max(175, Math.min(242, 214 + twill + n));
        aCtx.fillStyle = `rgb(${av},${av},${av})`;
        aCtx.fillRect(x, y, step, step);

        const bv = Math.max(40, Math.min(220, 128 + twill * 3 + n * 2));
        bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
        bCtx.fillRect(x, y, step, step);
      }
    }
    // Fine wool melange fuzz
    for (let i = 0; i < 1200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const c = rand() > 0.5 ? 236 : 186;
      aCtx.fillStyle = `rgba(${c},${c},${c},0.28)`;
      aCtx.fillRect(x, y, 2, 1);
    }
  }

  return {
    albedo: configureRepeat(new THREE.CanvasTexture(aCanvas), 8, 8, true, maxAniso),
    bump: configureRepeat(new THREE.CanvasTexture(bCanvas), 8, 8, false, maxAniso),
  };
}

export function createLeatherBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = seededRand(256);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#707070';
    ctx.fillRect(0, 0, size, size);
    // Pebbled grained leather cells
    for (let i = 0; i < 2400; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1.4 + rand() * 2.8;
      const v = Math.floor(118 + rand() * 75);
      const grad = ctx.createRadialGradient(x, y, 0.2, x, y, r);
      grad.addColorStop(0, `rgb(${v},${v},${v})`);
      grad.addColorStop(1, 'rgb(65,65,65)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 6, 6, false, maxAniso);
}

export function createTwillBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = -size; i < size * 2; i += 6) {
      ctx.strokeStyle = 'rgba(205,205,205,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(72,72,72,0.45)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(i + 2, 0);
      ctx.lineTo(i + 2 + size, size);
      ctx.stroke();
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 14, 14, false, maxAniso);
}

export function createRibKnitBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    for (let x = 0; x < size; x++) {
      const wave = Math.sin((x / size) * Math.PI * 2 * 16);
      const val = Math.floor(128 + wave * 78);
      ctx.fillStyle = `rgb(${val},${val},${val})`;
      ctx.fillRect(x, 0, 1, size);
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 6, 2, false, maxAniso);
}

export function createHairStrandBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = seededRand(777);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#404040';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 900; i++) {
      const x = rand() * size;
      const v = Math.floor(80 + rand() * 145);
      ctx.strokeStyle = `rgba(${v},${v},${v},0.65)`;
      ctx.lineWidth = 0.8 + rand() * 1.1;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(
        x + (rand() - 0.5) * 14,
        size * 0.35,
        x + (rand() - 0.5) * 14,
        size * 0.7,
        x + (rand() - 0.5) * 6,
        size
      );
      ctx.stroke();
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 3, 2, false, maxAniso);
}

export function createRealisticEyeTexture(irisHex: string, maxAniso: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    // Warm natural sclera (not blinding pure white)
    ctx.fillStyle = '#EFECE4';
    ctx.fillRect(0, 0, size, size);

    // Subtle scleral ambient shading around edge
    const scleraShade = ctx.createRadialGradient(cx, cy, size * 0.18, cx, cy, size * 0.5);
    scleraShade.addColorStop(0, 'rgba(240, 236, 226, 0.0)');
    scleraShade.addColorStop(0.75, 'rgba(205, 188, 178, 0.25)');
    scleraShade.addColorStop(1, 'rgba(148, 108, 98, 0.55)');
    ctx.fillStyle = scleraShade;
    ctx.fillRect(0, 0, size, size);

    // Fine scleral capillaries
    const rand = seededRand(91);
    for (let i = 0; i < 18; i++) {
      const ang = rand() * Math.PI * 2;
      ctx.strokeStyle = 'rgba(165, 82, 78, 0.18)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * size * 0.45, cy + Math.sin(ang) * size * 0.45);
      ctx.quadraticCurveTo(
        cx + Math.cos(ang + 0.12) * size * 0.34,
        cy + Math.sin(ang + 0.12) * size * 0.34,
        cx + Math.cos(ang - 0.05) * size * 0.25,
        cy + Math.sin(ang - 0.05) * size * 0.25
      );
      ctx.stroke();
    }

    // Iris base with outer dark limbal ring
    const irisR = size * 0.21;
    const limbal = ctx.createRadialGradient(cx, cy, irisR * 0.72, cx, cy, irisR);
    const baseColor = new THREE.Color(irisHex || '#3B281E');
    const lighter = baseColor.clone().offsetHSL(0, 0.05, 0.16);
    const darker = baseColor.clone().offsetHSL(0, 0, -0.22);

    limbal.addColorStop(0, `#${lighter.getHexString()}`);
    limbal.addColorStop(0.68, `#${baseColor.getHexString()}`);
    limbal.addColorStop(0.92, `#${darker.getHexString()}`);
    limbal.addColorStop(1, '#120E0B');

    ctx.fillStyle = limbal;
    ctx.beginPath();
    ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
    ctx.fill();

    // Radial iris fibers
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const len = irisR * (0.45 + rand() * 0.48);
      ctx.strokeStyle =
        i % 2 === 0 ? 'rgba(255, 224, 180, 0.22)' : 'rgba(18, 12, 8, 0.28)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * irisR * 0.28, cy + Math.sin(a) * irisR * 0.28);
      ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
      ctx.stroke();
    }

    // Crisp pupil
    ctx.fillStyle = '#070606';
    ctx.beginPath();
    ctx.arc(cx, cy, irisR * 0.36, 0, Math.PI * 2);
    ctx.fill();

    // Soft specular studio catchlight
    ctx.fillStyle = 'rgba(255, 252, 245, 0.85)';
    ctx.beginPath();
    ctx.ellipse(cx - irisR * 0.32, cy - irisR * 0.34, irisR * 0.14, irisR * 0.1, -0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 252, 245, 0.4)';
    ctx.beginPath();
    ctx.arc(cx + irisR * 0.26, cy + irisR * 0.28, irisR * 0.06, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function createAvatarTextureSet(maxAniso: number): AvatarTextureSet {
  const studioBg = createStudioBackgroundTexture(maxAniso);
  const contactShadow = createContactShadowTexture();
  const skin = createSkinDetailMaps(maxAniso);
  const wool = createWoolTextures(maxAniso);
  const leatherBump = createLeatherBumpTexture(maxAniso);
  const twillBump = createTwillBumpTexture(maxAniso);
  const ribKnitBump = createRibKnitBumpTexture(maxAniso);
  const hairBump = createHairStrandBumpTexture(maxAniso);

  return {
    studioBg,
    contactShadow,
    skinBump: skin.bump,
    skinRough: skin.rough,
    woolAlbedo: wool.albedo,
    woolBump: wool.bump,
    leatherBump,
    twillBump,
    ribKnitBump,
    hairBump,
    dispose() {
      studioBg.dispose();
      contactShadow.dispose();
      skin.bump.dispose();
      skin.rough.dispose();
      wool.albedo.dispose();
      wool.bump.dispose();
      leatherBump.dispose();
      twillBump.dispose();
      ribKnitBump.dispose();
      hairBump.dispose();
    },
  };
}
