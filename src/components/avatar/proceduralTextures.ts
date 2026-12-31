import * as THREE from 'three';

export interface AvatarTextureSet {
  studioBg: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  skinBump: THREE.CanvasTexture;
  skinRough: THREE.CanvasTexture;
  woolAlbedo: THREE.CanvasTexture;
  woolBump: THREE.CanvasTexture;
  leatherBump: THREE.CanvasTexture;
  leatherRough: THREE.CanvasTexture;
  twillBump: THREE.CanvasTexture;
  denimAlbedo: THREE.CanvasTexture;
  denimBump: THREE.CanvasTexture;
  linenAlbedo: THREE.CanvasTexture;
  linenBump: THREE.CanvasTexture;
  nylonBump: THREE.CanvasTexture;
  suedeBump: THREE.CanvasTexture;
  cottonBump: THREE.CanvasTexture;
  satinBump: THREE.CanvasTexture;
  ribKnitBump: THREE.CanvasTexture;
  fleeceBump: THREE.CanvasTexture;
  silkBump: THREE.CanvasTexture;
  polyesterBump: THREE.CanvasTexture;
  hairBump: THREE.CanvasTexture;
  sharedSet: Set<THREE.Texture>;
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
  // 2:1 equirectangular dimensions so the iris stays perfectly circular on SphereGeometry
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const cx = w / 2;
    const cy = h / 2;
    // Warm pinkish-ivory natural sclera inspired by anatomical eye diffuse references
    ctx.fillStyle = '#EAE2DB';
    ctx.fillRect(0, 0, w, h);

    // Subtle warm vascular shading toward inner/outer canthus corners
    const scleraShade = ctx.createRadialGradient(cx, cy, h * 0.16, cx, cy, w * 0.44);
    scleraShade.addColorStop(0, 'rgba(244, 239, 234, 0.0)');
    scleraShade.addColorStop(0.55, 'rgba(216, 188, 178, 0.22)');
    scleraShade.addColorStop(0.84, 'rgba(176, 122, 114, 0.48)');
    scleraShade.addColorStop(1, 'rgba(132, 74, 70, 0.72)');
    ctx.fillStyle = scleraShade;
    ctx.fillRect(0, 0, w, h);

    // Fine branching scleral capillaries approaching from lateral & medial corners
    const rand = seededRand(91);
    const drawVein = (
      x0: number,
      y0: number,
      ang: number,
      len: number,
      width: number,
      depth: number
    ) => {
      if (depth <= 0 || len < 10) return;
      const mx = x0 + Math.cos(ang + (rand() - 0.5) * 0.35) * (len * 0.52);
      const my = y0 + Math.sin(ang + (rand() - 0.5) * 0.35) * (len * 0.52);
      const x1 = x0 + Math.cos(ang + (rand() - 0.5) * 0.2) * len;
      const y1 = y0 + Math.sin(ang + (rand() - 0.5) * 0.2) * len;

      ctx.strokeStyle =
        depth >= 2 ? 'rgba(150, 56, 54, 0.24)' : 'rgba(156, 68, 66, 0.16)';
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(mx, my, x1, y1);
      ctx.stroke();

      if (rand() > 0.35) {
        drawVein(mx, my, ang + (rand() > 0.5 ? 0.38 : -0.38), len * 0.56, width * 0.65, depth - 1);
      }
      drawVein(x1, y1, ang + (rand() - 0.5) * 0.42, len * 0.68, width * 0.7, depth - 1);
    };

    for (let i = 0; i < 24; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const spreadY = (rand() - 0.5) * h * 0.62;
      const startX = cx + side * (w * 0.22 + rand() * w * 0.14);
      const startY = cy + spreadY;
      const angToIris = Math.atan2(cy - startY, cx - startX);
      drawVein(startX, startY, angToIris + (rand() - 0.5) * 0.28, 36 + rand() * 34, 1.4, 2);
    }

    // Spherical-ratio corrected iris radii (rx === ry on 2:1 map produces a true circular iris)
    const irisR = h * 0.195;

    // Soft feathered outer limbal halo into sclera (eliminates sticker-edge look)
    const limbalHalo = ctx.createRadialGradient(cx, cy, irisR * 0.88, cx, cy, irisR * 1.12);
    limbalHalo.addColorStop(0, 'rgba(22, 18, 16, 0.45)');
    limbalHalo.addColorStop(0.55, 'rgba(72, 62, 58, 0.18)');
    limbalHalo.addColorStop(1, 'rgba(234, 226, 219, 0.0)');
    ctx.fillStyle = limbalHalo;
    ctx.beginPath();
    ctx.arc(cx, cy, irisR * 1.12, 0, Math.PI * 2);
    ctx.fill();

    // Rich layered iris stroma base
    const baseColor = new THREE.Color(irisHex || '#3B281E');
    const innerRingColor = baseColor.clone().offsetHSL(0.02, 0.12, 0.14);
    const outerRimColor = baseColor.clone().offsetHSL(0, -0.05, -0.24);
    const amberHint = baseColor.clone().lerp(new THREE.Color('#B5894C'), 0.36);

    const irisGrad = ctx.createRadialGradient(cx, cy, irisR * 0.24, cx, cy, irisR);
    irisGrad.addColorStop(0, `#${amberHint.getHexString()}`);
    irisGrad.addColorStop(0.32, `#${innerRingColor.getHexString()}`);
    irisGrad.addColorStop(0.7, `#${baseColor.getHexString()}`);
    irisGrad.addColorStop(0.92, `#${outerRimColor.getHexString()}`);
    irisGrad.addColorStop(1, '#141110');

    ctx.fillStyle = irisGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
    ctx.fill();

    // Dense wavy radial collagen fiber striations (modeled after eyel_d/eyer_d/kz_eyes_d)
    for (let i = 0; i < 240; i++) {
      const a = (i / 240) * Math.PI * 2 + (rand() - 0.5) * 0.02;
      const rStart = irisR * (0.28 + rand() * 0.14);
      const rEnd = irisR * (0.76 + rand() * 0.2);
      const wobble = (rand() - 0.5) * 0.06;
      const isHighlight = rand() > 0.42;
      ctx.strokeStyle = isHighlight
        ? `rgba(240, 224, 198, ${0.08 + rand() * 0.18})`
        : `rgba(14, 10, 8, ${0.14 + rand() * 0.22})`;
      ctx.lineWidth = 0.8 + rand() * 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rStart, cy + Math.sin(a) * rStart);
      ctx.quadraticCurveTo(
        cx + Math.cos(a + wobble) * ((rStart + rEnd) * 0.5),
        cy + Math.sin(a + wobble) * ((rStart + rEnd) * 0.5),
        cx + Math.cos(a + wobble * 0.4) * rEnd,
        cy + Math.sin(a + wobble * 0.4) * rEnd
      );
      ctx.stroke();
    }

    // Subtle collarette ring & organic dark crypt pockets around pupil
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + (rand() - 0.5) * 0.18;
      const dr = irisR * (0.44 + rand() * 0.12);
      ctx.fillStyle = 'rgba(16, 12, 10, 0.22)';
      ctx.beginPath();
      ctx.ellipse(
        cx + Math.cos(a) * dr,
        cy + Math.sin(a) * dr,
        2.5 + rand() * 3.5,
        5 + rand() * 5,
        a,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    // Deep feathered pupil
    const pupilGrad = ctx.createRadialGradient(cx, cy, irisR * 0.26, cx, cy, irisR * 0.39);
    pupilGrad.addColorStop(0, '#050404');
    pupilGrad.addColorStop(0.82, '#070606');
    pupilGrad.addColorStop(1, 'rgba(16, 10, 8, 0.0)');
    ctx.fillStyle = pupilGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, irisR * 0.39, 0, Math.PI * 2);
    ctx.fill();

    // Soft studio window catchlight + subtle bottom bounce glint
    ctx.fillStyle = 'rgba(255, 252, 245, 0.86)';
    ctx.beginPath();
    ctx.ellipse(cx - irisR * 0.34, cy - irisR * 0.34, irisR * 0.15, irisR * 0.1, -0.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 250, 242, 0.38)';
    ctx.beginPath();
    ctx.arc(cx + irisR * 0.26, cy + irisR * 0.3, irisR * 0.055, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

export function createLeatherRoughTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = seededRand(257);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#6c6c6c';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 2000; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1.4 + rand() * 3.0;
      // Peaks of pebbles are shinier (darker roughness), creases are rougher (brighter)
      const v = Math.floor(68 + rand() * 75);
      const grad = ctx.createRadialGradient(x, y, 0.2, x, y, r);
      grad.addColorStop(0, `rgb(${v},${v},${v})`);
      grad.addColorStop(1, 'rgb(175,175,175)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 6, 6, false, maxAniso);
}

export function createDenimTextures(maxAniso: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const rand = seededRand(314);
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  if (aCtx && bCtx) {
    aCtx.fillStyle = '#cfd4dc';
    aCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#787878';
    bCtx.fillRect(0, 0, size, size);

    // Distinct diagonal denim twill ridges + white weft flecks
    for (let i = -size; i < size * 2; i += 6) {
      aCtx.strokeStyle = 'rgba(248, 250, 255, 0.42)';
      aCtx.lineWidth = 1.8;
      aCtx.beginPath();
      aCtx.moveTo(i, 0);
      aCtx.lineTo(i + size, size);
      aCtx.stroke();

      aCtx.strokeStyle = 'rgba(130, 140, 155, 0.42)';
      aCtx.lineWidth = 1.8;
      aCtx.beginPath();
      aCtx.moveTo(i + 3, 0);
      aCtx.lineTo(i + 3 + size, size);
      aCtx.stroke();

      bCtx.strokeStyle = 'rgba(225,225,225,0.7)';
      bCtx.lineWidth = 2.2;
      bCtx.beginPath();
      bCtx.moveTo(i, 0);
      bCtx.lineTo(i + size, size);
      bCtx.stroke();

      bCtx.strokeStyle = 'rgba(55,55,55,0.65)';
      bCtx.lineWidth = 2;
      bCtx.beginPath();
      bCtx.moveTo(i + 3, 0);
      bCtx.lineTo(i + 3 + size, size);
      bCtx.stroke();
    }

    // Natural ring-spun vertical slub variation
    for (let i = 0; i < 420; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const len = 10 + rand() * 34;
      const shade = rand() > 0.45 ? 'rgba(255,255,255,0.22)' : 'rgba(95,105,120,0.2)';
      aCtx.fillStyle = shade;
      aCtx.fillRect(x, y, 1.5, len);
      bCtx.fillStyle = rand() > 0.5 ? 'rgba(210,210,210,0.25)' : 'rgba(70,70,70,0.25)';
      bCtx.fillRect(x, y, 1.5, len);
    }
  }

  return {
    albedo: configureRepeat(new THREE.CanvasTexture(aCanvas), 10, 10, true, maxAniso),
    bump: configureRepeat(new THREE.CanvasTexture(bCanvas), 10, 10, false, maxAniso),
  };
}

export function createLinenTextures(maxAniso: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 256;
  const rand = seededRand(512);
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const aCtx = aCanvas.getContext('2d');

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d');

  if (aCtx && bCtx) {
    aCtx.fillStyle = '#e5e2db';
    aCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#7e7e7e';
    bCtx.fillRect(0, 0, size, size);

    // Loose organic cross-hatch warp & weft slubs
    for (let y = 0; y < size; y += 5) {
      const thick = 1 + rand() * 1.4;
      const v = Math.floor(205 + rand() * 40);
      aCtx.fillStyle = `rgba(${v},${v},${v},0.55)`;
      aCtx.fillRect(0, y, size, thick);
      const bv = Math.floor(110 + rand() * 90);
      bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.65)`;
      bCtx.fillRect(0, y, size, thick);
    }
    for (let x = 0; x < size; x += 5) {
      const thick = 1 + rand() * 1.4;
      const v = Math.floor(195 + rand() * 45);
      aCtx.fillStyle = `rgba(${v},${v},${v},0.48)`;
      aCtx.fillRect(x, 0, thick, size);
      const bv = Math.floor(95 + rand() * 95);
      bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.55)`;
      bCtx.fillRect(x, 0, thick, size);
    }
  }

  return {
    albedo: configureRepeat(new THREE.CanvasTexture(aCanvas), 12, 12, true, maxAniso),
    bump: configureRepeat(new THREE.CanvasTexture(bCanvas), 12, 12, false, maxAniso),
  };
}

export function createNylonRipstopBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#747474';
    ctx.fillRect(0, 0, size, size);
    // Crisp reinforcement ripstop grid
    const cell = 16;
    ctx.strokeStyle = '#d4d4d4';
    ctx.lineWidth = 2;
    for (let i = 0; i <= size; i += cell) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
    // Fine micro-weave inside grid cells
    ctx.strokeStyle = 'rgba(155,155,155,0.4)';
    ctx.lineWidth = 0.7;
    for (let i = 2; i < size; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 10, 10, false, maxAniso);
}

export function createSuedeBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = seededRand(619);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#787878';
    ctx.fillRect(0, 0, size, size);
    // Soft velvety brushed nap grain
    for (let i = 0; i < 8500; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const v = Math.floor(82 + rand() * 105);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2, 1.5);
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 8, 8, false, maxAniso);
}

export function createCottonBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const rand = seededRand(821);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
      for (let x = 0; x < size; x += 2) {
        const v = Math.floor(110 + ((x + y) % 4 === 0 ? 22 : -14) + (rand() - 0.5) * 16);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 16, 16, false, maxAniso);
}

export function createSatinBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = seededRand(933);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#828282';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      const wave = Math.sin((y / size) * Math.PI * 2 * 24) * 10 + (rand() - 0.5) * 8;
      const v = Math.max(95, Math.min(165, Math.floor(128 + wave)));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, size, 1);
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 8, 8, false, maxAniso);
}

export type DecalVariant = 'crest' | 'wordmark' | 'monogram';

/**
 * Generates a crisp embroidered/woven/debossed brand patch decal texture.
 * Note: Uses original KLADI / customizable monogram artwork (never copies trademarked logos).
 */
export function createBrandDecalTexture(
  label: string,
  variant: DecalVariant,
  accentHex: string,
  baseHex: string,
  maxAniso: number
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const cleanLabel = (label || 'KLADI')
    .replace(/[^a-zA-Z0-9 .&'-]/g, '')
    .trim()
    .toUpperCase()
    .slice(0, 12) || 'KLADI';

  if (ctx) {
    ctx.clearRect(0, 0, size, size);

    if (variant === 'crest') {
      // Shield / varsity chenille crest patch with stitched border
      ctx.fillStyle = baseHex || '#2B3830';
      ctx.beginPath();
      ctx.moveTo(128, 18);
      ctx.lineTo(222, 46);
      ctx.lineTo(206, 168);
      ctx.quadraticCurveTo(174, 218, 128, 240);
      ctx.quadraticCurveTo(82, 218, 50, 168);
      ctx.lineTo(34, 46);
      ctx.closePath();
      ctx.fill();

      // Double embroidered border
      ctx.strokeStyle = accentHex || '#E6CFA7';
      ctx.lineWidth = 10;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.32)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Bold varsity monogram letter
      const mono = cleanLabel.length <= 3 ? cleanLabel : cleanLabel.slice(0, 1);
      ctx.fillStyle = accentHex || '#E6CFA7';
      ctx.font = `700 ${mono.length === 1 ? 124 : mono.length === 2 ? 84 : 62}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(mono, 128, 114);

      // Sub wordmark inside crest
      if (cleanLabel.length > 3) {
        ctx.fillStyle = 'rgba(247,245,239,0.9)';
        ctx.font = '600 22px system-ui, sans-serif';
        ctx.fillText(cleanLabel.slice(0, 10), 128, 182);
      }
    } else if (variant === 'monogram') {
      // Circular embossed seal / leather badge
      ctx.fillStyle = baseHex || '#222B26';
      ctx.beginPath();
      ctx.arc(128, 128, 110, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = accentHex || '#E6CFA7';
      ctx.lineWidth = 9;
      ctx.stroke();

      ctx.strokeStyle = accentHex || '#E6CFA7';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(128, 128, 92, 0, Math.PI * 2);
      ctx.stroke();

      const mono = cleanLabel.slice(0, 3);
      ctx.fillStyle = accentHex || '#E6CFA7';
      ctx.font = `700 ${mono.length === 1 ? 112 : mono.length === 2 ? 82 : 60}px Georgia, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(mono, 128, 132);
    } else {
      // Crisp woven horizontal wordmark label
      ctx.fillStyle = baseHex || '#1C221F';
      ctx.fillRect(14, 72, 228, 112);

      ctx.strokeStyle = accentHex || '#E6CFA7';
      ctx.lineWidth = 5;
      ctx.strokeRect(20, 78, 216, 100);

      // Diamond emblem dots
      ctx.fillStyle = accentHex || '#E6CFA7';
      ctx.fillRect(36, 122, 8, 8);
      ctx.fillRect(212, 122, 8, 8);

      ctx.fillStyle = accentHex || '#E6CFA7';
      const fs = cleanLabel.length > 8 ? 28 : cleanLabel.length > 5 ? 36 : 44;
      ctx.font = `700 ${fs}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cleanLabel, 128, 129);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createFleeceBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const rand = seededRand(919);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#7e7e7e';
    ctx.fillRect(0, 0, size, size);
    // Soft plush looped fleece nap clusters
    for (let i = 0; i < 4800; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1.0 + rand() * 2.2;
      const v = Math.floor(92 + rand() * 112);
      ctx.fillStyle = `rgba(${v},${v},${v},0.42)`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 8, 8, false, maxAniso);
}

function createSilkBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    // Ultra-fine lustrous warp threads for natural directional silk sheen
    for (let y = 0; y < size; y += 2) {
      const v = y % 4 === 0 ? 136 : 120;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, size, 1);
    }
    for (let x = 0; x < size; x += 6) {
      ctx.fillStyle = 'rgba(146,146,146,0.22)';
      ctx.fillRect(x, 0, 1, size);
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 10, 10, false, maxAniso);
}

function createPolyesterBumpTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    // Tight crisp synthetic micro-grid cross-weave
    for (let y = 0; y < size; y += 4) {
      for (let x = 0; x < size; x += 4) {
        const checker = ((x + y) / 4) % 2 === 0;
        const v = checker ? 138 : 118;
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }
  return configureRepeat(new THREE.CanvasTexture(canvas), 14, 14, false, maxAniso);
}

export function createAvatarTextureSet(maxAniso: number): AvatarTextureSet {
  const studioBg = createStudioBackgroundTexture(maxAniso);
  const contactShadow = createContactShadowTexture();
  const skin = createSkinDetailMaps(maxAniso);
  const wool = createWoolTextures(maxAniso);
  const leatherBump = createLeatherBumpTexture(maxAniso);
  const leatherRough = createLeatherRoughTexture(maxAniso);
  const twillBump = createTwillBumpTexture(maxAniso);
  const denim = createDenimTextures(maxAniso);
  const linen = createLinenTextures(maxAniso);
  const nylonBump = createNylonRipstopBumpTexture(maxAniso);
  const suedeBump = createSuedeBumpTexture(maxAniso);
  const cottonBump = createCottonBumpTexture(maxAniso);
  const satinBump = createSatinBumpTexture(maxAniso);
  const ribKnitBump = createRibKnitBumpTexture(maxAniso);
  const fleeceBump = createFleeceBumpTexture(maxAniso);
  const silkBump = createSilkBumpTexture(maxAniso);
  const polyesterBump = createPolyesterBumpTexture(maxAniso);
  const hairBump = createHairStrandBumpTexture(maxAniso);

  const sharedSet = new Set<THREE.Texture>([
    studioBg,
    contactShadow,
    skin.bump,
    skin.rough,
    wool.albedo,
    wool.bump,
    leatherBump,
    leatherRough,
    twillBump,
    denim.albedo,
    denim.bump,
    linen.albedo,
    linen.bump,
    nylonBump,
    suedeBump,
    cottonBump,
    satinBump,
    ribKnitBump,
    fleeceBump,
    silkBump,
    polyesterBump,
    hairBump,
  ]);

  return {
    studioBg,
    contactShadow,
    skinBump: skin.bump,
    skinRough: skin.rough,
    woolAlbedo: wool.albedo,
    woolBump: wool.bump,
    leatherBump,
    leatherRough,
    twillBump,
    denimAlbedo: denim.albedo,
    denimBump: denim.bump,
    linenAlbedo: linen.albedo,
    linenBump: linen.bump,
    nylonBump,
    suedeBump,
    cottonBump,
    satinBump,
    ribKnitBump,
    fleeceBump,
    silkBump,
    polyesterBump,
    hairBump,
    sharedSet,
    dispose() {
      sharedSet.forEach((t) => t.dispose());
    },
  };
}
