import * as THREE from 'three';
import type { AvatarIdentity, OutfitConfig } from '../../shared/types';
import { createRealisticEyeTexture, type AvatarTextureSet } from './proceduralTextures';

export interface LoftRing {
  y: number;
  cx?: number;
  cz?: number;
  rx: number;
  rz: number;
  /** Optional harmonic shaping modifier per angle theta in [0, 2*PI). Returns multiplier [rX, rZ, dZ]. */
  shape?: (theta: number, x: number, z: number) => [number, number, number];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function gauss(x: number, mu: number, sigma: number): number {
  const d = (x - mu) / sigma;
  return Math.exp(-0.5 * d * d);
}

function gauss2(x: number, y: number, mx: number, my: number, sx: number, sy: number): number {
  const dx = (x - mx) / sx;
  const dy = (y - my) / sy;
  return Math.exp(-0.5 * (dx * dx + dy * dy));
}

/**
 * Watertight smooth multi-ring lofted BufferGeometry builder with clean cylindrical UVs
 * and recomputed smooth vertex normals.
 */
export function buildLoftedGeometry(
  rings: LoftRing[],
  radialSegs = 28,
  opts?: { open?: boolean; arcStart?: number; arcLen?: number; uvScaleY?: number; capTop?: boolean; capBottom?: boolean }
): THREE.BufferGeometry {
  const arcStart = opts?.arcStart ?? 0;
  const arcLen = opts?.arcLen ?? Math.PI * 2;
  const isClosed = !opts?.open && Math.abs(arcLen - Math.PI * 2) < 1e-4;
  const cols = isClosed ? radialSegs + 1 : radialSegs + 1;
  const rows = rings.length;
  const uvScaleY = opts?.uvScaleY ?? 1.8;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const yMin = rings[0]!.y;
  const yMax = rings[rows - 1]!.y;
  const ySpan = Math.max(0.001, yMax - yMin);

  for (let r = 0; r < rows; r++) {
    const ring = rings[r]!;
    const v = ((ring.y - yMin) / ySpan) * uvScaleY;
    for (let c = 0; c < cols; c++) {
      const uFrac = c / radialSegs;
      const theta = arcStart + uFrac * arcLen;
      let sx = Math.sin(theta);
      let sz = Math.cos(theta);
      let rx = ring.rx;
      let rz = ring.rz;
      let dz = 0;
      if (ring.shape) {
        const mod = ring.shape(theta, sx, sz);
        rx *= mod[0];
        rz *= mod[1];
        dz = mod[2];
      }
      const x = (ring.cx ?? 0) + sx * rx;
      const z = (ring.cz ?? 0) + sz * rz + dz;
      positions.push(x, ring.y, z);
      uvs.push(uFrac, v);
    }
  }

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < radialSegs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  if (opts?.capBottom && isClosed) {
    const centerIdx = positions.length / 3;
    const bot = rings[0]!;
    positions.push(bot.cx ?? 0, bot.y, bot.cz ?? 0);
    uvs.push(0.5, 0);
    for (let c = 0; c < radialSegs; c++) {
      indices.push(centerIdx, c + 1, c);
    }
  }

  if (opts?.capTop && isClosed) {
    const centerIdx = positions.length / 3;
    const top = rings[rows - 1]!;
    const base = (rows - 1) * cols;
    positions.push(top.cx ?? 0, top.y, top.cz ?? 0);
    uvs.push(0.5, uvScaleY);
    for (let c = 0; c < radialSegs; c++) {
      indices.push(centerIdx, base + c, base + c + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Smooth loft along a 3D Catmull-Rom curve (for sleeves, legs, locs, braids, straps).
 */
export function buildTaperedLimb(
  curve: THREE.CatmullRomCurve3,
  radiusAt: (t: number, theta: number) => [number, number],
  tubularSegs = 22,
  radialSegs = 18
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const bin = new THREE.Vector3();

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    // Stabilize orientation against twisting by deriving right vector from world +X/+Z
    const tang = frames.tangents[i]!;
    const ref = Math.abs(tang.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    bin.crossVectors(tang, ref).normalize(); // roughly +X/-X lateral
    nrm.crossVectors(bin, tang).normalize(); // roughly +Z front

    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const [rx, rz] = radiusAt(t, theta);
      const sx = Math.sin(theta) * rx;
      const sz = Math.cos(theta) * rz;
      const vx = pt.x + bin.x * sx + nrm.x * sz;
      const vy = pt.y + bin.y * sx + nrm.y * sz;
      const vz = pt.z + bin.z * sx + nrm.z * sz;
      positions.push(vx, vy, vz);
      uvs.push(u, t * 2.2);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < tubularSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const d = (i + 1) * stride + j;
      const e = d + 1;
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * High-density sculpted anatomical human head (64x48 topology) with integrated cranium,
 * temples, brow ridge, orbital sockets, zygomatic cheekbones, mandibular jawline, chin,
 * integrated nose bridge/alae/tip, philtrum, mouth contours, and subtle natural asymmetry.
 */
export function buildSculptedHeadGeometry(identity: AvatarIdentity): THREE.BufferGeometry {
  const { face, nose, mouth, eyes } = identity;
  const isMasc = identity.body.presentation === 'masculine';
  const isFem = identity.body.presentation === 'feminine';

  // Classic adult skull dimensions (head height ~0.23m => 7.6 heads tall for ~1.76m figure)
  const geo = new THREE.SphereGeometry(1, 64, 48);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  const hW = 0.086 * (1 + face.headWidth * 0.09);
  const hH = 0.118 * (1 + face.headHeight * 0.07 + face.faceLength * 0.05);
  const hD = 0.102 * (1 + face.foreheadSize * 0.04);

  const eyeSpacing = 0.36 + eyes.spacing * 0.045;
  const jawBroad = (isMasc ? 0.085 : isFem ? -0.055 : 0.015) + face.jawWidth * 0.09;
  const cheekBoost = 0.075 + face.cheekboneHeight * 0.04 + (isFem ? 0.02 : 0.0);
  const noseLen = 0.0 + nose.length * 0.03;
  const noseWide = 0.165 + nose.width * 0.045;
  const noseBridgeBoost = 0.055 + nose.bridge * 0.035;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i); // [-1..1]
    let y = pos.getY(i); // [-1..1]
    let z = pos.getZ(i); // [-1..1] (+Z is face front)

    const ax = Math.abs(x);
    const frontMask = smoothstep(-0.15, 0.45, z);
    const backMask = smoothstep(0.05, -0.6, z);

    // Base human egg-cranium silhouette (wider parietal back, narrower lower face/jaw)
    let sx = 1.0;
    let sy = 1.0;
    let sz = 1.0;

    // Slight cranial fullness at back upper skull (occiput)
    sz += backMask * gauss(y, 0.16, 0.45) * 0.16;
    // Slight occipital inward taper at nape of skull
    sz -= backMask * smoothstep(-0.15, -0.72, y) * 0.24;

    // Forehead plane flattening + slight brow bossing
    const forehead = frontMask * smoothstep(0.2, 0.65, y) * smoothstep(0.95, 0.45, y);
    sz += forehead * 0.03;
    // Slight temporal hollows on sides of forehead
    sx -= gauss2(ax, y, 0.72, 0.34, 0.22, 0.24) * 0.075;

    // Lower face taper from cheekbones down to jaw/chin
    if (y < 0.05) {
      const drop = clamp((-y + 0.05) / 1.05, 0, 1);
      // Keep natural jaw angle (gonion) around y = -0.45 before tapering to chin
      const gonion = gauss(y, -0.46, 0.22) * frontMask * (0.065 + jawBroad);
      sx *= 1.0 - Math.pow(drop, 1.55) * (0.34 - jawBroad * 0.45);
      sx += gonion;

      // Submental tuck under chin so jawline separates cleanly from neck
      const underChin = smoothstep(-0.58, -0.96, y) * smoothstep(-0.15, 0.7, z);
      sy -= underChin * 0.04;
      sz -= smoothstep(-0.62, -1.0, y) * 0.12;
    }

    // Cheekbones (zygomatic arch)
    const cheek = gauss2(ax, y, 0.49, -0.02 + face.cheekboneHeight * 0.04, 0.23, 0.16) * frontMask;
    sx += cheek * (0.065 + cheekBoost * 0.3);
    sz += cheek * (0.08 + cheekBoost * 0.45);

    // Subtle buccal hollow below cheekbones (gives mature sculpted model look, not baby cheeks)
    const hollow = gauss2(ax, y, 0.46, -0.34, 0.2, 0.16) * frontMask;
    sx -= hollow * (0.045 - face.cheekFullness * 0.035);
    sz -= hollow * (0.035 - face.cheekFullness * 0.025);

    // Brow ridge (supraorbital prominence)
    const browRidge = gauss(y, 0.27, 0.085) * smoothstep(0.65, 0.1, ax) * frontMask;
    sz += browRidge * (isMasc ? 0.075 : 0.042);

    // Deep recessed orbital eye sockets
    const eyeSocket = gauss2(ax, y, eyeSpacing, 0.11, 0.165, 0.11) * frontMask;
    sz -= eyeSocket * (0.115 + eyes.depth * 0.02);

    // Sculpted integrated nose (bridge, dorsum, tip, nostril alae — NOT a separate cone!)
    const noseBridge =
      gauss(x, 0, 0.095) *
      smoothstep(0.24, 0.05, y) *
      smoothstep(-0.22 - noseLen, -0.04 - noseLen, y) *
      frontMask;
    const noseTip =
      gauss2(x, y, 0, -0.14 - noseLen, 0.125, 0.095) * frontMask;
    const nostrilWings =
      gauss2(ax, y, noseWide, -0.175 - noseLen, 0.075, 0.06) * frontMask;
    const noseUnder =
      gauss2(x, y, 0, -0.245 - noseLen, 0.16, 0.04) * frontMask;
    // Slight nostril dimple indentation
    const nostrilHole =
      gauss2(ax, y, noseWide * 0.56, -0.205 - noseLen, 0.038, 0.024) * frontMask;

    sz += noseBridge * (0.13 + noseBridgeBoost);
    sz += noseTip * (0.21 + nose.tip * 0.04);
    sz += nostrilWings * 0.085;
    sx += nostrilWings * (x >= 0 ? 0.032 : -0.032);
    sz -= noseUnder * 0.06;
    sz -= nostrilHole * 0.045;

    // Philtrum & upper muzzle fullness
    const muzzle = gauss2(x, y, 0, -0.36, 0.28, 0.17) * frontMask;
    sz += muzzle * 0.055;
    const philtrum = gauss2(x, y, 0, -0.285, 0.045, 0.045) * frontMask;
    sz -= philtrum * 0.022;

    // Subtle mouth recess where sculpted lips seat cleanly
    const mouthCleft = gauss2(x, y, 0, -0.43 + mouth.position * 0.03, 0.22, 0.03) * frontMask;
    sz -= mouthCleft * 0.04;

    // Subtle chin projection & labiomental groove
    const labioGroove = gauss2(x, y, 0, -0.57, 0.18, 0.05) * frontMask;
    sz -= labioGroove * 0.04;
    const chinProj = gauss2(x, y, 0, -0.72, 0.19 + face.chinWidth * 0.03, 0.11) * frontMask;
    sz += chinProj * (isMasc ? 0.115 : 0.082);
    sy -= chinProj * (0.04 + face.chinLength * 0.04);

    // Subtle natural human asymmetry
    const asym = (x > 0 ? 1 : -1) * 0.008 * frontMask * gauss(y, 0.05, 0.35);

    const fx = (x * sx + asym) * hW;
    const fy = y * sy * hH;
    const fz = z * sz * hD;
    pos.setXYZ(i, fx, fy, fz);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Anatomically shaped multi-part outer ear (auricle helix + antihelix + concha + lobe).
 */
function buildSculptedEar(side: number, skinMat: THREE.Material): THREE.Group {
  const ear = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.024);
  shape.bezierCurveTo(0.014, -0.024, 0.019, -0.01, 0.018, 0.008);
  shape.bezierCurveTo(0.017, 0.028, 0.004, 0.033, -0.005, 0.024);
  shape.bezierCurveTo(-0.011, 0.015, -0.008, -0.006, -0.006, -0.018);
  shape.bezierCurveTo(-0.005, -0.023, -0.002, -0.025, 0, -0.024);

  const outerGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.007,
    bevelEnabled: true,
    bevelThickness: 0.0035,
    bevelSize: 0.0025,
    bevelSegments: 3,
    curveSegments: 16,
  });
  outerGeo.center();
  const outer = new THREE.Mesh(outerGeo, skinMat);
  outer.rotation.y = side * -0.45;
  outer.rotation.z = side * 0.1;
  ear.add(outer);

  // Subtle dark inner concha fold shadow
  const innerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#3B241A'),
    roughness: 0.82,
    transparent: true,
    opacity: 0.42,
  });
  const concha = new THREE.Mesh(new THREE.SphereGeometry(0.0065, 10, 10), innerMat);
  concha.scale.set(0.65, 1.35, 0.35);
  concha.position.set(side * -0.001, -0.002, 0.004);
  ear.add(concha);

  // Soft helix rim tube
  const rimCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.017, 0.004),
    new THREE.Vector3(side * 0.008, -0.006, 0.001),
    new THREE.Vector3(side * 0.011, 0.014, 0.0),
    new THREE.Vector3(side * 0.004, 0.027, 0.002),
    new THREE.Vector3(side * -0.004, 0.018, 0.004),
  ]);
  const rim = new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 14, 0.0028, 8, false), skinMat);
  ear.add(rim);

  return ear;
}

/**
 * Anatomically sculpted hand with tapered palm + 5 individually jointed tapered fingers in a natural relaxed curl.
 */
function buildSculptedHand(side: number, skinMat: THREE.Material): THREE.Group {
  const hand = new THREE.Group();

  // Tapered palm loft
  const palmGeo = buildLoftedGeometry(
    [
      { y: 0, rx: 0.026, rz: 0.014 },
      { y: -0.025, rx: 0.036, rz: 0.015 },
      { y: -0.058, rx: 0.039, rz: 0.0135 },
      { y: -0.082, rx: 0.035, rz: 0.012 },
    ],
    18,
    { capTop: true, capBottom: true }
  );
  const palm = new THREE.Mesh(palmGeo, skinMat);
  palm.rotation.y = Math.PI / 2; // Palm faces slightly inward toward thigh
  palm.castShadow = true;
  hand.add(palm);

  // 4 fingers (index, middle, ring, pinky) in gentle natural curl
  const fingerSpecs = [
    { z: 0.024, len: 0.072, r: 0.0076, curl: 0.24 },
    { z: 0.008, len: 0.079, r: 0.0078, curl: 0.29 },
    { z: -0.009, len: 0.073, r: 0.0073, curl: 0.34 },
    { z: -0.025, len: 0.058, r: 0.0064, curl: 0.41 },
  ];
  for (const f of fingerSpecs) {
    const fCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.078, f.z),
      new THREE.Vector3(side * -0.006, -0.078 - f.len * 0.45, f.z),
      new THREE.Vector3(side * -(0.008 + f.curl * 0.048), -0.078 - f.len * 0.92, f.z * 0.96),
    ]);
    const fGeo = buildTaperedLimb(
      fCurve,
      (t) => {
        const rad = f.r * (1.0 - t * 0.32);
        return [rad, rad * 0.92];
      },
      10,
      10
    );
    const fMesh = new THREE.Mesh(fGeo, skinMat);
    fMesh.castShadow = true;
    hand.add(fMesh);
  }

  // Opposable thumb on front edge
  const thumbCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.026, 0.028),
    new THREE.Vector3(side * -0.012, -0.052, 0.046),
    new THREE.Vector3(side * -0.018, -0.074, 0.052),
  ]);
  const thumbGeo = buildTaperedLimb(
    thumbCurve,
    (t) => {
      const r = 0.0092 * (1 - t * 0.28);
      return [r, r * 0.9];
    },
    8,
    10
  );
  const thumb = new THREE.Mesh(thumbGeo, skinMat);
  thumb.castShadow = true;
  hand.add(thumb);

  return hand;
}

/**
 * Groomed volumetric curly / braided / locs / swept hair built from layered instanced
 * organic strand clusters — NO solid helmet cap!
 */
function buildGroomedHair(
  identity: AvatarIdentity,
  hairMat: THREE.MeshPhysicalMaterial,
  skinMat: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  const { hair } = identity;
  if (hair.style === 'bald') return group;

  const hW = 0.088 * (1 + identity.face.headWidth * 0.09);
  const hH = 0.121 * (1 + identity.face.headHeight * 0.07);
  const hD = 0.105 * (1 + identity.face.foreheadSize * 0.04);

  // Taper fade undercut base (tightly hugging scalp texture — never a thick helmet rim)
  const fadeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(hair.colorHex).lerp(new THREE.Color(identity.skin.colorHex), 0.36),
    roughness: 0.92,
    metalness: 0.0,
    bumpMap: hairMat.bumpMap,
    bumpScale: 0.004,
  });

  let seed = 31415;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  if (hair.style === 'afro_short' || hair.style === 'afro_full' || hair.style === 'buzz_fade') {
    // Realistic shaped taper scalp pad underneath curls
    const scalpGeo = new THREE.SphereGeometry(0.99, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.49);
    const sPos = scalpGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sPos.count; i++) {
      let x = sPos.getX(i);
      let y = sPos.getY(i);
      let z = sPos.getZ(i);
      // Natural rectangular-temple male hairline shape
      if (z > 0.35 && y < 0.65) {
        y = Math.max(y, 0.56);
      }
      sPos.setXYZ(i, x * hW * 1.01, y * hH * 1.01, z * hD * 1.01 - 0.004);
    }
    scalpGeo.computeVertexNormals();
    const scalp = new THREE.Mesh(scalpGeo, fadeMat);
    group.add(scalp);

    // Hundreds of organic textured micro-coils forming a crisp modern fade + curly crown
    const isFull = hair.style === 'afro_full';
    const isBuzz = hair.style === 'buzz_fade';
    const count = isFull ? 640 : isBuzz ? 320 : 480;
    const coilGeo = new THREE.IcosahedronGeometry(isFull ? 0.016 : isBuzz ? 0.007 : 0.0125, 1);
    // Slightly flatten and stretch coils so they read like soft natural curl locks, not perfect balls
    const cPos = coilGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cPos.count; i++) {
      cPos.setXYZ(
        i,
        cPos.getX(i) * (0.85 + 0.3 * Math.sin(i * 1.7)),
        cPos.getY(i) * (1.05 + 0.25 * Math.cos(i * 2.1)),
        cPos.getZ(i) * (0.9 + 0.2 * Math.sin(i * 1.3))
      );
    }
    coilGeo.computeVertexNormals();

    const inst = new THREE.InstancedMesh(coilGeo, hairMat, count);
    const dummy = new THREE.Object3D();
    const baseCol = new THREE.Color(hair.colorHex);
    const tmpCol = new THREE.Color();

    let placed = 0;
    let attempts = 0;
    const maxHeight = (isFull ? 1.24 : isBuzz ? 1.03 : 1.15) * hair.volume;
    while (placed < count && attempts < count * 8) {
      attempts++;
      const u = rand();
      const v = rand();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(clamp(v * 1.05, 0.01, 1)); // upper hemisphere
      const nx = Math.sin(phi) * Math.cos(theta);
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);

      // Keep face, temples, and ears crisp & clear with a shaped hairline
      if (nz > 0.34 && ny < 0.6) continue;
      if (ny < (isFull ? 0.14 : 0.5)) continue;
      if (Math.abs(nx) > 0.85 && ny < 0.58) continue;

      // Taper volume naturally taller on top crown, closer at temples/sides
      const crownBoost = smoothstep(0.45, 0.96, ny) * (isFull ? 0.032 : isBuzz ? 0.004 : 0.022);
      const radScale = 1.0 + (rand() * 0.12 - 0.02);
      const px = nx * hW * radScale;
      const py = ny * hH * (maxHeight > 1.1 ? 1.02 : 1.0) + crownBoost + (rand() * 0.012);
      const pz = nz * hD * radScale - 0.006;

      dummy.position.set(px, py, pz);
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      const sc = (0.72 + rand() * 0.55) * (isBuzz ? 0.9 : 1.0);
      dummy.scale.set(sc, sc * (0.85 + rand() * 0.4), sc);
      dummy.updateMatrix();
      inst.setMatrixAt(placed, dummy.matrix);

      // Subtle per-curl shading variation for rich volumetric depth
      const shade = (rand() - 0.5) * 0.08;
      tmpCol.copy(baseCol).offsetHSL(0, 0, shade);
      inst.setColorAt(placed, tmpCol);
      placed++;
    }
    inst.count = placed;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    group.add(inst);
  } else if (hair.style === 'taper_locs' || hair.style === 'box_braids') {
    const isBraids = hair.style === 'box_braids';
    const scalpGeo = new THREE.SphereGeometry(0.99, 28, 22, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const sPos = scalpGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sPos.count; i++) {
      sPos.setXYZ(i, sPos.getX(i) * hW, sPos.getY(i) * hH, sPos.getZ(i) * hD - 0.005);
    }
    scalpGeo.computeVertexNormals();
    group.add(new THREE.Mesh(scalpGeo, fadeMat));

    const strandCount = isBraids ? 34 : 26;
    const lenFactor = hair.length;
    for (let i = 0; i < strandCount; i++) {
      const ring = i < strandCount * 0.45 ? 0 : 1;
      const frac = ring === 0 ? i / (strandCount * 0.45) : (i - strandCount * 0.45) / (strandCount * 0.55);
      const angle = frac * Math.PI * 2 + (ring * 0.25);
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      // Avoid hanging strands directly across front eyes
      if (cosA > 0.62 && isBraids) continue;

      const rootR = ring === 0 ? 0.56 : 0.88;
      const rx = sinA * hW * rootR;
      const ry = hH * (ring === 0 ? 0.94 : 0.72);
      const rz = cosA * hD * rootR - 0.008;
      const dropLen = (isBraids ? 0.25 : 0.145) * lenFactor * (0.85 + rand() * 0.28);
      const flare = 0.02 + rand() * 0.02;

      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(rx, ry, rz),
        new THREE.Vector3(rx + sinA * flare * 1.1, ry - dropLen * 0.35, rz + cosA * flare * 0.9),
        new THREE.Vector3(rx + sinA * flare * 1.5, ry - dropLen * 0.72, rz + cosA * flare * 0.7 - 0.01),
        new THREE.Vector3(rx + sinA * flare * 1.3, ry - dropLen, rz + cosA * flare * 0.5 - 0.018),
      ]);
      const geo = buildTaperedLimb(curve, (t) => {
        const r = (isBraids ? 0.0072 : 0.0088) * (1.0 - t * 0.22);
        return [r, r * 0.95];
      }, 12, 8);
      const m = new THREE.Mesh(geo, hairMat);
      m.castShadow = true;
      group.add(m);
    }
  } else {
    // Sleek bun / wavy bob / long straight / long wavy / side part / curly shag — multi-ribbon groomed hair
    const isBob = hair.style === 'wavy_bob';
    const isLong = hair.style === 'long_straight' || hair.style === 'long_wavy';
    const isBun = hair.style === 'sleek_bun';
    const isSidePart = hair.style === 'side_part';

    // Sculpted base hair volume
    const capGeo = new THREE.SphereGeometry(1.03, 36, 26, 0, Math.PI * 2, 0, Math.PI * 0.54);
    const cPos = capGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cPos.count; i++) {
      let x = cPos.getX(i);
      let y = cPos.getY(i);
      let z = cPos.getZ(i);
      if (z > 0.32 && y < 0.62) y = Math.max(y, 0.54);
      const wave = isSidePart ? Math.sin(x * 4) * 0.03 : 0;
      cPos.setXYZ(i, x * hW * 1.03, (y + 0.04 + wave) * hH * 1.03, z * hD * 1.03 - 0.006);
    }
    capGeo.computeVertexNormals();
    const cap = new THREE.Mesh(capGeo, hairMat);
    cap.castShadow = true;
    group.add(cap);

    if (isBun) {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.052 * hair.volume, 22, 18), hairMat);
      bun.position.set(0, 0.058, -hD * 1.08);
      bun.scale.set(1.08, 0.94, 0.88);
      bun.castShadow = true;
      group.add(bun);
    } else if (isBob || isLong || hair.style === 'curly_shag') {
      const ribbons = 28;
      const drop = (isBob ? 0.19 : isLong ? 0.31 : 0.21) * hair.length;
      const waveAmp = hair.style === 'long_straight' ? 0.004 : 0.014;
      for (let i = 0; i < ribbons; i++) {
        const frac = i / (ribbons - 1);
        const angle = Math.PI * 0.26 + frac * Math.PI * 1.48; // sweeps from left temple around back to right temple
        const sx = Math.sin(angle);
        const cz = Math.cos(angle);
        const rx = sx * hW * 1.04;
        const rz = cz * hD * 1.04 - 0.008;
        const pts: THREE.Vector3[] = [];
        for (let s = 0; s <= 5; s++) {
          const t = s / 5;
          const wv = Math.sin(t * Math.PI * 2.4 + i * 0.7) * waveAmp * t;
          pts.push(
            new THREE.Vector3(
              rx + sx * (0.018 * t + wv),
              hH * 0.78 - drop * t,
              rz + cz * 0.025 * t - 0.01 * t
            )
          );
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const geo = buildTaperedLimb(
          curve,
          (t) => [0.016 * (1 - t * 0.25), 0.009 * (1 - t * 0.2)],
          14,
          8
        );
        const m = new THREE.Mesh(geo, hairMat);
        m.castShadow = true;
        group.add(m);
      }
    }
  }

  void skinMat;
  return group;
}

/**
 * Tailored sculpted sneaker/boot/loafer last built from beveled anatomical sole + upper + tongue + laces.
 */
function buildSculptedFootwear(
  side: number,
  outfit: OutfitConfig,
  shoeMat: THREE.MeshPhysicalMaterial,
  soleMat: THREE.MeshStandardMaterial,
  accentMat: THREE.MeshStandardMaterial,
  skinMat: THREE.Material
): THREE.Group {
  const g = new THREE.Group();
  const isBoot = outfit.shoes === 'boots';
  const isLoafer = outfit.shoes === 'loafers';
  const isSandal = outfit.shoes === 'sandals' || outfit.shoes === 'slides';

  // Anatomical curved shoe footprint shape
  const footShape = new THREE.Shape();
  footShape.moveTo(-0.035, -0.095); // heel back left
  footShape.quadraticCurveTo(0, -0.106, 0.035, -0.095); // rounded heel
  footShape.bezierCurveTo(0.042, -0.04, 0.052, 0.03, 0.044, 0.095); // outer lateral edge
  footShape.quadraticCurveTo(0.032, 0.132, 0.0, 0.138); // sculpted toe box
  footShape.quadraticCurveTo(-0.038, 0.132, -0.042, 0.09); // inner toe curve
  footShape.bezierCurveTo(-0.034, 0.02, -0.04, -0.04, -0.035, -0.095); // arch waist

  const soleGeo = new THREE.ExtrudeGeometry(footShape, {
    depth: isSandal ? 0.016 : 0.024,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 16,
  });
  soleGeo.rotateX(Math.PI / 2);
  soleGeo.translate(0, isSandal ? 0.021 : 0.029, 0.022);
  const sole = new THREE.Mesh(soleGeo, soleMat);
  sole.castShadow = true;
  sole.receiveShadow = true;
  g.add(sole);

  if (isSandal) {
    // Foot skin resting on footbed
    const footBody = new THREE.Mesh(
      buildLoftedGeometry(
        [
          { y: 0.022, cz: 0.025, rx: 0.036, rz: 0.092 },
          { y: 0.052, cz: 0.022, rx: 0.034, rz: 0.088 },
          { y: 0.072, cz: -0.012, rx: 0.036, rz: 0.05 },
        ],
        16,
        { capTop: true, capBottom: true }
      ),
      skinMat
    );
    g.add(footBody);

    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.041, 0.008, 10, 22, Math.PI), shoeMat);
    strap.position.set(0, 0.032, 0.048);
    strap.scale.set(1.0, 0.88, 2.2);
    g.add(strap);
    return g;
  }

  // Sculpted shoe upper loft
  const upperH = isBoot ? 0.16 : isLoafer ? 0.068 : 0.088;
  const upperGeo = buildLoftedGeometry(
    [
      { y: 0.024, cz: 0.022, rx: 0.043, rz: 0.118 },
      { y: 0.046, cz: 0.018, rx: 0.042, rz: 0.112 },
      { y: 0.068, cz: -0.006, rx: 0.038, rz: 0.082 },
      { y: upperH, cz: -0.026, rx: isBoot ? 0.042 : 0.037, rz: isBoot ? 0.054 : 0.052 },
    ],
    22,
    { capTop: true, capBottom: false }
  );
  const upper = new THREE.Mesh(upperGeo, shoeMat);
  upper.castShadow = true;
  upper.receiveShadow = true;
  g.add(upper);

  if (!isBoot && !isLoafer) {
    // Wheat/accent side panel & heel stabilizer counter
    const heelCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.041, 0.045, 0.038, 18, 1, true, Math.PI * 0.55, Math.PI * 0.9),
      accentMat
    );
    heelCup.position.set(0, 0.046, -0.046);
    g.add(heelCup);

    // Padded collar rim
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.009, 10, 22), accentMat);
    collar.rotation.x = Math.PI / 2 - 0.16;
    collar.scale.set(0.95, 1.32, 0.85);
    collar.position.set(0, 0.086, -0.022);
    g.add(collar);

    // Criss-cross shoelace tubes
    const laceMat = new THREE.MeshStandardMaterial({ color: '#1A1C1B', roughness: 0.9 });
    for (let i = 0; i < 4; i++) {
      const lz = 0.058 - i * 0.017;
      const ly = 0.064 + i * 0.0065;
      const lc = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.022, ly, lz),
        new THREE.Vector3(0, ly + 0.005, lz - 0.004),
        new THREE.Vector3(0.022, ly, lz),
      ]);
      const lace = new THREE.Mesh(new THREE.TubeGeometry(lc, 8, 0.0028, 6, false), laceMat);
      g.add(lace);
    }
  } else if (isLoafer) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.008, 0.022), accentMat);
    strap.position.set(0, 0.068, 0.042);
    strap.rotation.x = 0.25;
    g.add(strap);
  }

  return g;
}

/**
 * Full anatomically sculpted 7.5-head-tall digital human assembly with groomed hair,
 * detailed corneal eyes, integrated nose/jaw/cheekbones, 5-finger hands, and tailored
 * 3D clothing meshes.
 */
export function buildDigitalHuman(
  identity: AvatarIdentity,
  outfit: OutfitConfig,
  tex: AvatarTextureSet,
  maxAniso: number
): THREE.Group {
  const root = new THREE.Group();
  const { face, eyes, brows, mouth, skin, hair, beard, body } = identity;

  const isMasc = body.presentation === 'masculine';
  const isFem = body.presentation === 'feminine';

  // ---------------------------------------------------------------------------
  // Physically Based Materials (varied roughness & metalness across adjacent parts)
  // ---------------------------------------------------------------------------
  const skinColor = new THREE.Color(skin.colorHex);
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: skinColor,
    roughness: 0.52 + skin.texture * 0.12,
    metalness: 0.0,
    bumpMap: tex.skinBump,
    bumpScale: 0.0014,
    roughnessMap: tex.skinRough,
    sheen: 0.18,
    sheenColor: skinColor.clone().lerp(new THREE.Color('#D17A5A'), 0.45),
    sheenRoughness: 0.72,
    clearcoat: 0.08,
    clearcoatRoughness: 0.65,
  });

  const hairMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hair.colorHex),
    roughness: hair.texture === 'coily' ? 0.78 : 0.46,
    metalness: 0.04,
    bumpMap: tex.hairBump,
    bumpScale: 0.003,
    sheen: 0.45,
    sheenColor: new THREE.Color('#6F584A'),
    sheenRoughness: 0.55,
  });

  const makeWool = (hex: string, rough = 0.88) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      map: tex.woolAlbedo,
      bumpMap: tex.woolBump,
      bumpScale: 0.0022,
      roughness: rough,
      metalness: 0.0,
      sheen: 0.42,
      sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#FFFFFF'), 0.28),
      sheenRoughness: 0.72,
      side: THREE.DoubleSide,
    });

  const makeLeather = (hex: string, rough = 0.44) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: tex.leatherBump,
      bumpScale: 0.0026,
      roughness: rough,
      metalness: 0.04,
      clearcoat: 0.24,
      clearcoatRoughness: 0.42,
      side: THREE.DoubleSide,
    });

  const makeTwill = (hex: string, rough = 0.82) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: tex.twillBump,
      bumpScale: 0.0018,
      roughness: rough,
      metalness: 0.02,
      sheen: 0.22,
      sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#DCD8CE'), 0.25),
      sheenRoughness: 0.78,
      side: THREE.DoubleSide,
    });

  const makeRibKnit = (hex: string) =>
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(hex),
      bumpMap: tex.ribKnitBump,
      bumpScale: 0.0032,
      roughness: 0.92,
      metalness: 0.0,
    });

  // ---------------------------------------------------------------------------
  // Realistic 7.6-Head-Tall Adult Body Ratios (~1.76m total height)
  // ---------------------------------------------------------------------------
  const legScale = 1 + body.legLength * 0.09;
  const torsoScale = 1 + body.torsoLength * 0.08;
  const broad = (isMasc ? 0.016 : isFem ? -0.018 : 0.0) + body.shoulders * 0.032 + body.muscle * 0.01;

  const footH = 0.078;
  const legLen = 0.835 * legScale;
  const hipY = footH + legLen; // ~0.913m
  const waistY = hipY + 0.19 * torsoScale; // ~1.10m
  const chestY = waistY + 0.22 * torsoScale; // ~1.32m
  const shoulderY = chestY + 0.125 * torsoScale; // ~1.445m
  const neckBaseY = shoulderY + 0.025; // ~1.47m
  const headCenterY = neckBaseY + 0.168; // ~1.638m -> crown ~1.76m!

  const shoulderHalfW = 0.205 + broad;
  const chestRx = 0.168 + body.chest * 0.025 + body.build * 0.025 + (isMasc ? 0.012 : 0);
  const chestRz = 0.112 + body.chest * 0.016 + body.build * 0.018;
  const waistRx = 0.132 + body.waist * 0.025 + body.build * 0.024 - (isFem ? 0.014 : 0);
  const waistRz = 0.094 + body.waist * 0.016 + body.build * 0.016;
  const hipRx = 0.156 + body.hips * 0.026 + body.build * 0.02 + (isFem ? 0.02 : 0);
  const hipRz = 0.106 + body.hips * 0.018 + body.build * 0.016;
  const armLen = 0.56 + body.armLength * 0.05;
  const legSpacingX = 0.094 + (isFem ? 0.008 : 0);

  // ---------------------------------------------------------------------------
  // Feet & Sculpted Footwear
  // ---------------------------------------------------------------------------
  const shoeMat = makeLeather(outfit.shoeColor, outfit.shoes === 'sneakers' ? 0.42 : 0.36);
  const soleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(outfit.shoeAccentColor),
    roughness: 0.78,
    metalness: 0.02,
  });
  const shoeTrimMat = makeLeather(
    outfit.shoes === 'sneakers' ? '#E6CFA7' : outfit.shoeAccentColor,
    0.48
  );

  for (const side of [-1, 1]) {
    const footGroup = buildSculptedFootwear(side, outfit, shoeMat, soleMat, shoeTrimMat, skinMat);
    footGroup.position.set(side * (legSpacingX + 0.008), 0, 0.015);
    footGroup.rotation.y = side * 0.1; // subtle natural outward stance
    root.add(footGroup);
  }

  // ---------------------------------------------------------------------------
  // Sculpted Legs & Tailored Bottoms / Midi Dress
  // ---------------------------------------------------------------------------
  const hasDress = outfit.dress === 'midi_dress';
  const isShort = outfit.bottom === 'shorts' || outfit.bottom === 'sport_shorts' || outfit.bottom === 'skirt';
  const bottomIsLeather = outfit.bottom === 'cargo';
  const bottomMat = bottomIsLeather
    ? makeTwill(outfit.bottomColor, 0.78)
    : makeTwill(outfit.bottomColor, outfit.bottom === 'jeans' ? 0.88 : 0.74);

  const legCurveForSide = (side: number) =>
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (legSpacingX + 0.006), footH - 0.01, 0.002), // ankle
      new THREE.Vector3(side * (legSpacingX + 0.004), footH + legLen * 0.32, -0.012), // calf curve back
      new THREE.Vector3(side * (legSpacingX - 0.002), footH + legLen * 0.54, 0.012), // knee cap forward
      new THREE.Vector3(side * (legSpacingX - 0.004), footH + legLen * 0.82, 0.006), // mid thigh
      new THREE.Vector3(side * (legSpacingX - 0.008), hipY + 0.035, 0.0), // hip socket
    ]);

  for (const side of [-1, 1]) {
    const legCurve = legCurveForSide(side);
    const isCovered = !hasDress && !isShort;
    const isCargo = outfit.bottom === 'cargo' && isCovered;
    const isTrouser = (outfit.bottom === 'trousers' || outfit.bottom === 'joggers') && isCovered;

    const legGeo = buildTaperedLimb(
      legCurve,
      (t, theta) => {
        // Real anatomical calf swell, knee taper, thigh quad fullness
        const ankle = smoothstep(0.08, 0.0, t);
        const calf = gauss(t, 0.32, 0.12);
        const knee = gauss(t, 0.54, 0.07);
        const thigh = smoothstep(0.55, 0.94, t);
        const fold = isCovered ? Math.sin(t * 42) * 0.0026 + (t < 0.14 ? 0.005 * (1 - t / 0.14) : 0) : 0;

        let rx = 0.036 + ankle * 0.002 + calf * 0.02 + knee * 0.006 + thigh * 0.044;
        let rz = 0.04 + calf * 0.023 + knee * 0.008 + thigh * 0.048;

        if (isCovered) {
          const ease = isCargo ? 0.013 : isTrouser ? 0.01 : 0.007;
          rx += ease + fold;
          rz += ease + fold;
          // Front trouser crease subtle ridge
          if (outfit.bottom === 'trousers' && Math.cos(theta) > 0.85) {
            rz += 0.003;
          }
        }
        return [rx * (1 + body.muscle * 0.06 + body.build * 0.08), rz * (1 + body.muscle * 0.06 + body.build * 0.08)];
      },
      28,
      20
    );
    const legMesh = new THREE.Mesh(legGeo, isCovered ? bottomMat : skinMat);
    legMesh.castShadow = true;
    legMesh.receiveShadow = true;
    root.add(legMesh);

    // 3D tailored Cargo flap pockets on outer thighs
    if (isCargo) {
      const pocketGroup = new THREE.Group();
      pocketGroup.position.set(side * (legSpacingX + 0.082), footH + legLen * 0.67, 0.005);
      pocketGroup.rotation.z = side * -0.05;
      pocketGroup.rotation.y = side * -0.08;

      const bodyGeo = new THREE.BoxGeometry(0.024, 0.14, 0.105);
      const pocketBody = new THREE.Mesh(bodyGeo, bottomMat);
      pocketBody.castShadow = true;
      pocketGroup.add(pocketBody);

      const flapGeo = new THREE.BoxGeometry(0.03, 0.032, 0.112);
      const flap = new THREE.Mesh(flapGeo, bottomMat);
      flap.position.set(side * 0.003, 0.058, 0);
      flap.castShadow = true;
      pocketGroup.add(flap);

      const snapMat = new THREE.MeshStandardMaterial({ color: '#1B1F1D', metalness: 0.72, roughness: 0.3 });
      const snap = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.006, 12), snapMat);
      snap.rotation.z = Math.PI / 2;
      snap.position.set(side * 0.019, 0.052, 0);
      pocketGroup.add(snap);

      root.add(pocketGroup);
    }

    // Subtle ankle stacking cuff ring on joggers/cargo
    if ((outfit.bottom === 'cargo' || outfit.bottom === 'joggers') && isCovered) {
      const cuff = new THREE.Mesh(
        new THREE.TorusGeometry(0.048, 0.01, 10, 22),
        outfit.bottom === 'joggers' ? makeRibKnit(outfit.bottomColor) : bottomMat
      );
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(side * (legSpacingX + 0.006), footH + 0.016, 0.002);
      root.add(cuff);
    }
  }

  // Sculpted Pelvis / Hip block seamlessly bridging thighs to waist
  const pelvisGeo = buildLoftedGeometry(
    [
      { y: hipY - 0.06, rx: hipRx * 0.94, rz: hipRz * 0.96 },
      {
        y: hipY + 0.02,
        rx: hipRx * (hasDress ? 1.04 : 1.02),
        rz: hipRz * 1.06,
        shape: (th) => [1, 1, Math.cos(th) < 0 ? -0.018 * Math.abs(Math.cos(th)) : 0.004], // gluteal contour back
      },
      { y: waistY - 0.04, rx: waistRx * (hasDress ? 1.04 : 1.06), rz: waistRz * 1.06 },
      { y: waistY + 0.02, rx: waistRx * 1.05, rz: waistRz * 1.05 },
    ],
    30,
    { capBottom: true, capTop: false }
  );
  const pelvisMat = hasDress ? makeTwill(outfit.dressColor, 0.72) : bottomMat;
  const pelvis = new THREE.Mesh(pelvisGeo, pelvisMat);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  root.add(pelvis);

  // Subtle waist belt band on trousers/cargo/jeans
  if (!hasDress && outfit.bottom !== 'sport_shorts') {
    const beltMat = makeLeather('#1D1F1E', 0.48);
    const beltGeo = buildLoftedGeometry(
      [
        { y: waistY - 0.022, rx: waistRx * 1.075, rz: waistRz * 1.075 },
        { y: waistY + 0.014, rx: waistRx * 1.065, rz: waistRz * 1.065 },
      ],
      28
    );
    root.add(new THREE.Mesh(beltGeo, beltMat));
  }

  // Shorts / Skirt / Midi Dress extensions
  if (outfit.bottom === 'skirt' && !hasDress) {
    const skirtGeo = buildLoftedGeometry(
      [
        { y: hipY - legLen * 0.48, rx: hipRx * 1.38, rz: hipRz * 1.32, shape: (t) => [1 + Math.sin(t * 10) * 0.04, 1 + Math.sin(t * 10) * 0.04, 0] },
        { y: hipY - legLen * 0.22, rx: hipRx * 1.18, rz: hipRz * 1.15 },
        { y: waistY, rx: waistRx * 1.06, rz: waistRz * 1.06 },
      ],
      34
    );
    const skirt = new THREE.Mesh(skirtGeo, bottomMat);
    skirt.castShadow = true;
    root.add(skirt);
  } else if ((outfit.bottom === 'shorts' || outfit.bottom === 'sport_shorts') && !hasDress) {
    for (const side of [-1, 1]) {
      const sCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * legSpacingX, hipY - legLen * 0.24, 0.004),
        new THREE.Vector3(side * (legSpacingX - 0.006), hipY + 0.02, 0),
      ]);
      const sGeo = buildTaperedLimb(sCurve, (t) => [0.092 + t * 0.004, 0.094 + t * 0.004], 10, 18);
      const sMesh = new THREE.Mesh(sGeo, bottomMat);
      sMesh.castShadow = true;
      root.add(sMesh);
    }
  } else if (hasDress) {
    const dressMat = makeTwill(outfit.dressColor, 0.72);
    const dressSkirt = new THREE.Mesh(
      buildLoftedGeometry(
        [
          { y: footH + legLen * 0.28, rx: hipRx * 1.48, rz: hipRz * 1.38, shape: (t) => [1 + Math.sin(t * 12) * 0.045, 1 + Math.sin(t * 12) * 0.045, 0] },
          { y: hipY - legLen * 0.14, rx: hipRx * 1.16, rz: hipRz * 1.14 },
          { y: waistY + 0.02, rx: waistRx * 1.06, rz: waistRz * 1.06 },
        ],
        36
      ),
      dressMat
    );
    dressSkirt.castShadow = true;
    root.add(dressSkirt);
  }

  // ---------------------------------------------------------------------------
  // Sculpted Anatomical Torso & Inner Top
  // ---------------------------------------------------------------------------
  const innerMat = hasDress
    ? makeTwill(outfit.dressColor, 0.72)
    : outfit.innerTop === 'none'
    ? skinMat
    : outfit.innerTop === 'sweater'
    ? makeWool(outfit.innerTopColor, 0.92)
    : makeTwill(outfit.innerTopColor, 0.85);

  const torsoGeo = buildLoftedGeometry(
    [
      { y: waistY - 0.02, rx: waistRx * 1.02, rz: waistRz * 1.02 },
      { y: waistY + 0.09, rx: waistRx * 1.1, rz: waistRz * 1.08 },
      {
        y: chestY,
        rx: chestRx,
        rz: chestRz,
        shape: (th) => {
          const front = Math.max(0, Math.cos(th));
          const pec = gauss(Math.abs(Math.sin(th)), 0.42, 0.28) * front * (isFem ? 0.28 : 0.1);
          const back = Math.max(0, -Math.cos(th));
          return [1, 1 + pec, back * -0.012];
        },
      },
      { y: shoulderY - 0.02, rx: shoulderHalfW * 0.92, rz: chestRz * 0.86 },
      { y: neckBaseY, rx: 0.072, rz: 0.068 },
    ],
    34,
    { capTop: false, capBottom: true }
  );
  const torso = new THREE.Mesh(torsoGeo, innerMat);
  torso.castShadow = true;
  torso.receiveShadow = true;
  root.add(torso);

  // Crewneck collar rib on white shirt / sweater
  if (outfit.innerTop !== 'none' && !hasDress) {
    const crewCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.066, 0.011, 10, 28),
      makeRibKnit(outfit.innerTopColor)
    );
    crewCollar.rotation.x = Math.PI / 2 + 0.16;
    crewCollar.position.set(0, neckBaseY - 0.008, 0.008);
    root.add(crewCollar);
  }

  // ---------------------------------------------------------------------------
  // Tailored 3D Outerwear (Varsity Jacket, Blazer, Hoodie, Puffer, Jacket)
  // ---------------------------------------------------------------------------
  const hasOuter = outfit.outerwear !== 'none';
  const isVarsity = outfit.outerwear === 'varsity';
  const outerBodyMat = makeWool(outfit.outerwearColor, outfit.outerwear === 'puffer' ? 0.45 : 0.88);
  const outerSleeveMat = isVarsity
    ? makeLeather(outfit.outerwearSecondaryColor, 0.46)
    : outerBodyMat;
  const trimMat = makeRibKnit(outfit.outerwearSecondaryColor);

  if (hasOuter) {
    const puff = outfit.outerwear === 'puffer' ? 0.032 : 0.014;
    const jacketBottomY = outfit.outerwear === 'blazer' ? hipY + 0.03 : waistY - 0.035;
    const jacketTopY = shoulderY + 0.006;

    // Two smoothly contoured curved open-front panels wrapping chest, waist, shoulders & back
    const jacketGeo = buildLoftedGeometry(
      [
        {
          y: jacketBottomY,
          rx: waistRx + puff + 0.018,
          rz: waistRz + puff + 0.022,
          shape: (th) => [1, 1, Math.sin(th * 6) * 0.0022],
        },
        {
          y: waistY + 0.09,
          rx: waistRx * 1.11 + puff + 0.016,
          rz: waistRz * 1.09 + puff + 0.02,
          shape: (th) => [1, 1, Math.sin(th * 5) * 0.0024],
        },
        {
          y: chestY,
          rx: chestRx + puff + 0.018,
          rz: chestRz + puff + 0.024,
        },
        {
          y: jacketTopY,
          rx: shoulderHalfW * 0.96 + puff * 0.5,
          rz: chestRz * 0.88 + puff * 0.5,
        },
      ],
      32,
      {
        open: true,
        arcStart: Math.PI * 0.14, // opens cleanly at front center showing crisp white shirt!
        arcLen: Math.PI * 1.72,
        uvScaleY: 1.4,
      }
    );
    const jacketMesh = new THREE.Mesh(jacketGeo, outerBodyMat);
    jacketMesh.castShadow = true;
    jacketMesh.receiveShadow = true;
    root.add(jacketMesh);

    // Rib-knit waistband hem on varsity / bomber / hoodie
    if (isVarsity || outfit.outerwear === 'hoodie' || outfit.outerwear === 'zip_track') {
      const hemCurve = new THREE.CatmullRomCurve3(
        Array.from({ length: 19 }, (_, idx) => {
          const frac = idx / 18;
          const th = Math.PI * 0.14 + frac * Math.PI * 1.72;
          return new THREE.Vector3(
            Math.sin(th) * (waistRx + puff + 0.016),
            jacketBottomY + 0.012,
            Math.cos(th) * (waistRz + puff + 0.02)
          );
        })
      );
      const hemBand = new THREE.Mesh(
        new THREE.TubeGeometry(hemCurve, 32, 0.022, 10, false),
        trimMat
      );
      hemBand.scale.y = 1.2;
      hemBand.castShadow = true;
      root.add(hemBand);

      // Stand-up rib-knit varsity collar wrapping neatly behind neck
      const collarCurve = new THREE.CatmullRomCurve3(
        Array.from({ length: 17 }, (_, idx) => {
          const frac = idx / 16;
          const th = Math.PI * 0.18 + frac * Math.PI * 1.64;
          return new THREE.Vector3(
            Math.sin(th) * 0.088,
            neckBaseY - 0.008,
            Math.cos(th) * 0.082
          );
        })
      );
      const varCollar = new THREE.Mesh(
        new THREE.TubeGeometry(collarCurve, 28, 0.016, 10, false),
        trimMat
      );
      varCollar.scale.y = 1.45;
      varCollar.castShadow = true;
      root.add(varCollar);

      // Matte metallic snap buttons along both front plackets (InstancedMesh)
      if (isVarsity || outfit.outerwear === 'jacket') {
        const snapGeo = new THREE.CylinderGeometry(0.0052, 0.0052, 0.004, 12);
        snapGeo.rotateX(Math.PI / 2);
        const snapMat = new THREE.MeshStandardMaterial({
          color: '#323A36',
          metalness: 0.85,
          roughness: 0.25,
        });
        const snaps = new THREE.InstancedMesh(snapGeo, snapMat, 12);
        const d = new THREE.Object3D();
        let idx = 0;
        for (const side of [-1, 1]) {
          for (let row = 0; row < 6; row++) {
            const fy = jacketBottomY + 0.06 + row * 0.064;
            const t = (fy - jacketBottomY) / (jacketTopY - jacketBottomY);
            const rx = THREE.MathUtils.lerp(waistRx + puff + 0.018, chestRx + puff + 0.018, smoothstep(0, 0.65, t));
            const rz = THREE.MathUtils.lerp(waistRz + puff + 0.022, chestRz + puff + 0.024, smoothstep(0, 0.65, t));
            const th = side > 0 ? Math.PI * 0.16 : Math.PI * 1.84;
            d.position.set(Math.sin(th) * rx, fy, Math.cos(th) * rz + 0.004);
            d.rotation.set(0, side * 0.3, 0);
            d.updateMatrix();
            snaps.setMatrixAt(idx++, d.matrix);
          }
        }
        snaps.instanceMatrix.needsUpdate = true;
        snaps.computeBoundingSphere();
        root.add(snaps);
      }

      // Slanted leather welt pockets on front torso
      for (const side of [-1, 1]) {
        const pCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.095, waistY + 0.03, waistRz + puff + 0.018),
          new THREE.Vector3(side * 0.128, waistY + 0.125, waistRz + puff + 0.004),
        ]);
        const welt = new THREE.Mesh(
          new THREE.TubeGeometry(pCurve, 8, 0.009, 8, false),
          isVarsity ? outerSleeveMat : trimMat
        );
        root.add(welt);
      }
    } else {
      // Curved tailored blazer/jacket lapels following real neckline arc
      for (const side of [-1, 1]) {
        const lapelCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * 0.048, waistY + 0.09, waistRz + puff + 0.025),
          new THREE.Vector3(side * 0.088, chestY + 0.03, chestRz + puff + 0.02),
          new THREE.Vector3(side * 0.072, neckBaseY - 0.015, 0.056),
          new THREE.Vector3(0, neckBaseY - 0.012, -0.076),
        ]);
        const lapel = new THREE.Mesh(
          buildTaperedLimb(lapelCurve, (t) => [0.024 * (1 - t * 0.35), 0.008], 18, 8),
          makeWool(outfit.outerwearSecondaryColor, 0.8)
        );
        lapel.castShadow = true;
        root.add(lapel);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Sculpted Arms, Elbows, Forearms, Hands with 5 Fingers & Sleeves
  // ---------------------------------------------------------------------------
  for (const side of [-1, 1]) {
    const shX = side * (shoulderHalfW - 0.008);
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(shX, shoulderY - 0.02, -0.008), // deltoid socket
      new THREE.Vector3(shX + side * 0.042, shoulderY - armLen * 0.25, -0.012), // bicep
      new THREE.Vector3(shX + side * 0.068, shoulderY - armLen * 0.48, -0.022), // elbow slightly back
      new THREE.Vector3(shX + side * 0.072, shoulderY - armLen * 0.76, 0.016), // forearm angled slightly forward
      new THREE.Vector3(shX + side * 0.068, shoulderY - armLen * 0.96, 0.038), // wrist
    ]);

    const sleeveCovered =
      hasOuter || outfit.innerTop === 'sweater' || outfit.innerTop === 'shirt';
    const armMat = hasOuter
      ? outerSleeveMat
      : sleeveCovered
      ? innerMat
      : skinMat;

    const armGeo = buildTaperedLimb(
      armCurve,
      (t) => {
        const delt = gauss(t, 0.04, 0.14) * 0.018;
        const bicep = gauss(t, 0.24, 0.14) * 0.012;
        const elbow = gauss(t, 0.48, 0.09) * 0.004;
        const forearm = gauss(t, 0.68, 0.14) * 0.008;
        const base = THREE.MathUtils.lerp(0.048, 0.027, t);
        const fold = sleeveCovered ? Math.sin(t * 28) * 0.003 : 0;
        const ease = hasOuter ? 0.014 : sleeveCovered ? 0.008 : 0;
        const rx = base + delt + bicep + elbow + forearm + ease + fold;
        return [rx * (1 + body.muscle * 0.08), rx * 0.94];
      },
      24,
      18
    );
    const armMesh = new THREE.Mesh(armGeo, armMat);
    armMesh.castShadow = true;
    armMesh.receiveShadow = true;
    root.add(armMesh);

    // Deltoid shoulder cap blending arm smoothly into torso shoulder seam
    const capGeo = new THREE.SphereGeometry(hasOuter ? 0.072 : 0.056, 20, 16);
    capGeo.scale(1.0, 0.92, 0.96);
    const cap = new THREE.Mesh(capGeo, armMat);
    cap.position.set(shX, shoulderY - 0.026, -0.006);
    cap.castShadow = true;
    root.add(cap);

    // Rib-knit varsity sleeve cuff at wrist
    if (isVarsity || outfit.outerwear === 'hoodie' || outfit.outerwear === 'zip_track') {
      const wristPt = armCurve.getPointAt(0.95);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.034, 0.042, 18), trimMat);
      cuff.position.copy(wristPt);
      cuff.rotation.x = 0.14;
      cuff.rotation.z = side * -0.04;
      root.add(cuff);
    }

    // Watch flush on left wrist
    if (side === -1 && outfit.watch !== 'none') {
      const wristPt = armCurve.getPointAt(0.96);
      const wMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(outfit.watchColor),
        metalness: outfit.watch === 'metal' ? 0.9 : 0.35,
        roughness: 0.22,
      });
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0065, 10, 22), wMat);
      strap.position.copy(wristPt);
      strap.rotation.x = Math.PI / 2 + 0.12;
      root.add(strap);
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.006, 18), wMat);
      dial.position.set(wristPt.x + 0.03, wristPt.y, wristPt.z + 0.012);
      dial.rotation.z = Math.PI / 2;
      root.add(dial);
    }

    // Bracelet flush on right wrist
    if (side === 1 && outfit.bracelet !== 'none') {
      const wristPt = armCurve.getPointAt(0.95);
      const bMat = new THREE.MeshStandardMaterial({
        color: outfit.bracelet === 'cuff' ? '#D5BA8A' : '#3A4B41',
        metalness: outfit.bracelet === 'cuff' ? 0.88 : 0.15,
        roughness: 0.28,
      });
      const br = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.0045, 10, 22), bMat);
      br.position.copy(wristPt);
      br.rotation.x = Math.PI / 2 + 0.12;
      root.add(br);
    }

    // Anatomically sculpted hand with 5 articulated fingers
    const handAnchor = armCurve.getPointAt(1.0);
    const hand = buildSculptedHand(side, skinMat);
    hand.position.copy(handAnchor);
    hand.rotation.x = -0.14;
    hand.rotation.z = side * 0.08;
    root.add(hand);
  }

  // ---------------------------------------------------------------------------
  // Anatomical Neck flaring smoothly into Trapezius & Clavicles
  // ---------------------------------------------------------------------------
  const neckGeo = buildLoftedGeometry(
    [
      { y: shoulderY + 0.008, rx: 0.084, rz: 0.078 },
      { y: neckBaseY + 0.035, rx: 0.056, rz: 0.056 },
      { y: neckBaseY + 0.095, rx: 0.052, rz: 0.053 },
      { y: headCenterY - 0.04, rx: 0.054, rz: 0.056 },
    ],
    24
  );
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.castShadow = true;
  neck.receiveShadow = true;
  root.add(neck);

  // Fitted Necklace resting directly along collarbone contour
  if (outfit.necklace !== 'none') {
    const nMat = new THREE.MeshStandardMaterial({
      color: outfit.necklace === 'pearls' ? '#F5F0E6' : '#D5BA8A',
      roughness: outfit.necklace === 'pearls' ? 0.22 : 0.2,
      metalness: outfit.necklace === 'pearls' ? 0.12 : 0.92,
    });
    const chainCurve = new THREE.CatmullRomCurve3(
      Array.from({ length: 19 }, (_, idx) => {
        const th = (idx / 18) * Math.PI * 2;
        const dropFront = Math.max(0, Math.cos(th)) * 0.038;
        return new THREE.Vector3(Math.sin(th) * 0.068, neckBaseY - 0.002 - dropFront, Math.cos(th) * 0.068);
      }),
      true
    );
    const chain = new THREE.Mesh(
      new THREE.TubeGeometry(chainCurve, 32, outfit.necklace === 'pearls' ? 0.004 : 0.0026, 8, true),
      nMat
    );
    root.add(chain);
    if (outfit.necklace === 'pendant') {
      const pend = new THREE.Mesh(new THREE.OctahedronGeometry(0.011), nMat);
      pend.position.set(0, neckBaseY - 0.048, 0.072);
      root.add(pend);
    }
  }

  // ---------------------------------------------------------------------------
  // Sculpted Human Head Group
  // ---------------------------------------------------------------------------
  const headGroup = new THREE.Group();
  headGroup.position.set(0, headCenterY, 0.008);
  // Subtle confident natural tilt
  headGroup.rotation.y = 0.04;
  headGroup.rotation.x = -0.015;

  const headGeo = buildSculptedHeadGeometry(identity);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headGroup.add(headMesh);

  // Ears & Earrings
  const hW = 0.086 * (1 + face.headWidth * 0.09);
  for (const side of [-1, 1]) {
    const ear = buildSculptedEar(side, skinMat);
    ear.position.set(side * (hW * 0.99), -0.005, -0.006);
    headGroup.add(ear);
    if (outfit.earrings !== 'none') {
      const eMat = new THREE.MeshStandardMaterial({ color: '#D5BA8A', metalness: 0.9, roughness: 0.22 });
      const err =
        outfit.earrings === 'hoops'
          ? new THREE.Mesh(new THREE.TorusGeometry(0.01, 0.002, 8, 18), eMat)
          : new THREE.Mesh(new THREE.SphereGeometry(0.0042, 10, 10), eMat);
      err.position.set(side * (hW * 1.03), -0.032, -0.002);
      headGroup.add(err);
    }
  }

  // Detailed Corneal Eyes + Eyelids + Lashes + Curved Eyebrows
  const eyeTex = createRealisticEyeTexture(eyes.colorHex, maxAniso);
  const eyeBallMat = new THREE.MeshPhysicalMaterial({
    map: eyeTex,
    roughness: 0.14,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });
  const browMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(brows.colorHex),
    roughness: 0.85,
  });
  const lashMat = new THREE.MeshStandardMaterial({ color: '#14110F', roughness: 0.72 });

  const eyeX = 0.031 + eyes.spacing * 0.004;
  const eyeY = 0.013;
  const eyeZ = 0.082 - eyes.depth * 0.005;

  for (const side of [-1, 1]) {
    const eg = new THREE.Group();
    eg.position.set(side * eyeX, eyeY, eyeZ);

    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0138, 22, 18), eyeBallMat);
    // Rotate sphere texture so iris faces directly forward (+Z)
    ball.rotation.y = -Math.PI / 2;
    eg.add(ball);

    // Sculpted upper eyelid wrapping naturally over top of eyeball
    const lidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.015, -0.002, 0.004),
      new THREE.Vector3(0, 0.0095 + eyes.size * 0.001, 0.013),
      new THREE.Vector3(0.015, -0.001, 0.003),
    ]);
    const upperLid = new THREE.Mesh(new THREE.TubeGeometry(lidCurve, 14, 0.0032, 8, false), skinMat);
    eg.add(upperLid);

    const lashCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.014, -0.001, 0.006),
      new THREE.Vector3(0, 0.0085 + eyes.size * 0.001, 0.0145),
      new THREE.Vector3(0.014, 0.0, 0.005),
    ]);
    eg.add(new THREE.Mesh(new THREE.TubeGeometry(lashCurve, 12, 0.0014, 6, false), lashMat));

    const lowerLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.013, -0.003, 0.004),
      new THREE.Vector3(0, -0.0072, 0.0115),
      new THREE.Vector3(0.013, -0.003, 0.003),
    ]);
    eg.add(new THREE.Mesh(new THREE.TubeGeometry(lowerLidCurve, 12, 0.0024, 6, false), skinMat));

    // Curved anatomical eyebrow built along brow ridge (NO rectangular boxes!)
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * -0.018, 0.023 + brows.position * 0.005, 0.014),
      new THREE.Vector3(side * 0.003, 0.028 + brows.shape * 0.004 + brows.position * 0.005, 0.012),
      new THREE.Vector3(side * 0.022, 0.021 + brows.position * 0.004, 0.0),
    ]);
    const browGeo = buildTaperedLimb(
      browCurve,
      (t) => {
        const thick = (0.0046 + brows.thickness * 0.0016) * (1.0 - t * 0.45);
        return [thick, thick * 0.55];
      },
      12,
      8
    );
    headGroup.add(new THREE.Mesh(browGeo, browMat));

    headGroup.add(eg);
  }

  // Sculpted Upper & Lower Lips seated cleanly in oral contour
  const lipColor = new THREE.Color(mouth.colorHex).lerp(
    skinColor,
    0.58 * (1 - skin.lipstickIntensity)
  );
  const lipMat = new THREE.MeshPhysicalMaterial({
    color: lipColor,
    roughness: 0.44 - skin.lipstickIntensity * 0.16,
    metalness: 0.0,
    clearcoat: 0.14 + skin.lipstickIntensity * 0.25,
    clearcoatRoughness: 0.45,
  });
  const mouthW = 0.027 + mouth.width * 0.004;
  const mouthY = -0.049 + mouth.position * 0.004;
  const lipZ = 0.095;

  const upperLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-mouthW, mouthY - 0.002, lipZ - 0.012),
    new THREE.Vector3(-mouthW * 0.35, mouthY + 0.005, lipZ),
    new THREE.Vector3(0, mouthY + 0.003, lipZ + 0.003), // Cupid's bow dip
    new THREE.Vector3(mouthW * 0.35, mouthY + 0.005, lipZ),
    new THREE.Vector3(mouthW, mouthY - 0.002, lipZ - 0.012),
  ]);
  headGroup.add(
    new THREE.Mesh(
      buildTaperedLimb(upperLipCurve, (t) => [0.0048 * (Math.sin(t * Math.PI) * 0.7 + 0.35), 0.0052], 16, 8),
      lipMat
    )
  );

  const lowerLipCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-mouthW * 0.9, mouthY - 0.003, lipZ - 0.011),
    new THREE.Vector3(0, mouthY - 0.009 - mouth.lipFullness * 0.0025, lipZ + 0.003),
    new THREE.Vector3(mouthW * 0.9, mouthY - 0.003, lipZ - 0.011),
  ]);
  headGroup.add(
    new THREE.Mesh(
      buildTaperedLimb(lowerLipCurve, (t) => [0.0068 * (Math.sin(t * Math.PI) * 0.65 + 0.35), 0.0062], 14, 8),
      lipMat
    )
  );

  // Groomed Volumetric Hair (zero solid helmet cap!)
  headGroup.add(buildGroomedHair(identity, hairMat, skinMat));

  // Optional Subtle Facial Hair (stubble / goatee / beard / mustache)
  if (beard.beardStyle !== 'none' || beard.mustacheStyle !== 'none') {
    const bMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(beard.colorHex),
      roughness: 0.9,
      bumpMap: tex.hairBump,
      bumpScale: 0.004,
      transparent: beard.beardStyle === 'stubble',
      opacity: beard.beardStyle === 'stubble' ? 0.42 : 0.94,
    });
    if (beard.beardStyle !== 'none') {
      const bCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.068, -0.02, 0.032),
        new THREE.Vector3(-0.042, -0.088, 0.068),
        new THREE.Vector3(0, -0.106, 0.082),
        new THREE.Vector3(0.042, -0.088, 0.068),
        new THREE.Vector3(0.068, -0.02, 0.032),
      ]);
      const bThickness = beard.beardStyle === 'full_beard' ? 0.018 : beard.beardStyle === 'short_beard' ? 0.012 : 0.007;
      headGroup.add(
        new THREE.Mesh(
          buildTaperedLimb(bCurve, () => [bThickness, bThickness * 0.8], 18, 10),
          bMat
        )
      );
    }
    if (beard.mustacheStyle !== 'none') {
      const mCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.024, mouthY + 0.01, lipZ - 0.005),
        new THREE.Vector3(0, mouthY + 0.014, lipZ + 0.004),
        new THREE.Vector3(0.024, mouthY + 0.01, lipZ - 0.005),
      ]);
      headGroup.add(new THREE.Mesh(buildTaperedLimb(mCurve, () => [0.0048, 0.004], 12, 6), bMat));
    }
  }

  // Properly Fitted Glasses sitting accurately on the nose bridge & temples
  if (outfit.glasses !== 'none') {
    const gMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(outfit.glassesColor),
      metalness: 0.78,
      roughness: 0.22,
    });
    const lensMat = new THREE.MeshPhysicalMaterial({
      color: outfit.glasses === 'sunglasses' ? '#171C19' : '#DAE5E1',
      roughness: 0.05,
      metalness: 0.1,
      transparent: true,
      opacity: outfit.glasses === 'sunglasses' ? 0.86 : 0.24,
      clearcoat: 1.0,
    });
    for (const side of [-1, 1]) {
      const fr =
        outfit.glasses === 'round'
          ? new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0022, 10, 24), gMat)
          : new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0022, 4, 4), gMat);
      if (outfit.glasses !== 'round') {
        fr.rotation.z = Math.PI / 4;
        fr.scale.set(1.2, 0.85, 1);
      }
      fr.position.set(side * eyeX, eyeY, eyeZ + 0.026);
      headGroup.add(fr);

      const lens = new THREE.Mesh(
        outfit.glasses === 'round' ? new THREE.CircleGeometry(0.018, 22) : new THREE.PlaneGeometry(0.036, 0.022),
        lensMat
      );
      lens.position.set(side * eyeX, eyeY, eyeZ + 0.0265);
      headGroup.add(lens);

      const temple = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([
            new THREE.Vector3(side * (eyeX + 0.02), eyeY + 0.004, eyeZ + 0.025),
            new THREE.Vector3(side * (hW * 0.98), eyeY + 0.002, -0.008),
          ]),
          8,
          0.0018,
          6,
          false
        ),
        gMat
      );
      headGroup.add(temple);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(eyeX * 0.72, 0.0028, 0.0028), gMat);
    bridge.position.set(0, eyeY + 0.004, eyeZ + 0.026);
    headGroup.add(bridge);
  }

  // Headwear (fitted beanie / cap / fedora / bucket hat)
  if (outfit.headwear !== 'none') {
    const hwMat = makeWool(outfit.headwearColor, 0.86);
    const domeGeo = new THREE.SphereGeometry(0.1, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.5);
    domeGeo.scale(0.95, 0.86, 1.09);
    const dome = new THREE.Mesh(domeGeo, hwMat);
    dome.position.set(0, 0.048, -0.006);
    headGroup.add(dome);
    if (outfit.headwear === 'cap') {
      const brim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.095, 0.095, 0.006, 22, 1, false, -0.95, 1.9),
        hwMat
      );
      brim.position.set(0, 0.056, 0.068);
      brim.rotation.x = 0.08;
      headGroup.add(brim);
    } else if (outfit.headwear === 'fedora' || outfit.headwear === 'bucket_hat') {
      const brim = new THREE.Mesh(
        new THREE.CylinderGeometry(outfit.headwear === 'fedora' ? 0.17 : 0.145, 0.175, 0.008, 28),
        hwMat
      );
      brim.position.set(0, 0.05, -0.006);
      headGroup.add(brim);
    }
  }

  root.add(headGroup);

  // ---------------------------------------------------------------------------
  // Properly Fitted Bag (tightly wrapping torso contour — NEVER floating in mid-air!)
  // ---------------------------------------------------------------------------
  if (outfit.bag !== 'none') {
    const bagMat = makeLeather(outfit.bagColor, 0.44);
    if (outfit.bag === 'crossbody') {
      const ez = chestRz + (hasOuter ? 0.044 : 0.016);
      const strapPts = [
        new THREE.Vector3(-0.095, shoulderY + 0.01, -0.01),
        new THREE.Vector3(-0.065, chestY + 0.04, ez + 0.008),
        new THREE.Vector3(0.045, waistY + 0.12, ez - 0.002),
        new THREE.Vector3(waistRx + 0.042, waistY + 0.02, 0.025),
        new THREE.Vector3(0.065, waistY + 0.14, -(chestRz + 0.036)),
        new THREE.Vector3(-0.075, chestY + 0.05, -(chestRz + 0.032)),
        new THREE.Vector3(-0.095, shoulderY + 0.01, -0.01),
      ];
      const strapGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strapPts, true), 48, 0.01, 8, true);
      root.add(new THREE.Mesh(strapGeo, bagMat));

      const pouchShape = new THREE.Shape();
      pouchShape.moveTo(-0.065, -0.05);
      pouchShape.lineTo(0.065, -0.05);
      pouchShape.lineTo(0.065, 0.045);
      pouchShape.lineTo(-0.065, 0.045);
      const pouchGeo = new THREE.ExtrudeGeometry(pouchShape, {
        depth: 0.036,
        bevelEnabled: true,
        bevelThickness: 0.006,
        bevelSize: 0.006,
        bevelSegments: 2,
      });
      pouchGeo.center();
      const pouch = new THREE.Mesh(pouchGeo, bagMat);
      pouch.position.set(waistRx + 0.046, waistY - 0.025, 0.025);
      pouch.rotation.y = Math.PI / 2;
      pouch.castShadow = true;
      root.add(pouch);
    } else {
      const tote = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.25, 0.24), bagMat);
      tote.position.set(shoulderHalfW + 0.09, hipY + 0.06, 0.01);
      tote.castShadow = true;
      root.add(tote);
    }
  }

  // Overall height scale grounded cleanly at Y = 0
  root.scale.setScalar(body.height);
  return root;
}
