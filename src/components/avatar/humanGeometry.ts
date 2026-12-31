import * as THREE from 'three';
import {
  analyzeGlbCompatibility,
  applyHumanoidGlbPose,
  type DetailedRigCompatibilityReport,
} from './glbRigSystem';
import type { AvatarIdentity, AvatarPoseId, FabricMaterialFinish, OutfitConfig } from '../../shared/types';
import {
  createBrandDecalTexture,
  createRealisticEyeTexture,
  type AvatarTextureSet,
  type DecalVariant,
} from './proceduralTextures';
import { buildHairStudioMesh, KLADI_HAIR_ROOT_NAME } from './hairStudioGeometry';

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

  // Face shape presets softly bias skull proportions alongside fine sliders
  const fs = face.faceShape || 'oval';
  const shapeWidth = fs === 'round' ? 0.08 : fs === 'oblong' ? -0.06 : fs === 'diamond' ? 0.02 : 0;
  const shapeLen = fs === 'oblong' ? 0.09 : fs === 'round' ? -0.06 : fs === 'heart' ? 0.02 : 0;
  const shapeJaw = fs === 'square' ? 0.1 : fs === 'heart' ? -0.08 : fs === 'diamond' ? -0.06 : fs === 'round' ? 0.04 : 0;
  const shapeCheek = fs === 'diamond' ? 0.07 : fs === 'round' ? 0.04 : fs === 'heart' ? 0.03 : 0;
  const shapeForehead = fs === 'heart' ? 0.06 : fs === 'square' ? 0.04 : fs === 'diamond' ? -0.04 : 0;

  // Classic adult skull dimensions (head height ~0.23m => 7.6 heads tall for ~1.76m figure)
  const geo = new THREE.SphereGeometry(1, 64, 48);
  const pos = geo.attributes.position as THREE.BufferAttribute;

  const hW = 0.086 * (1 + (face.headWidth + shapeWidth) * 0.09);
  const hH = 0.118 * (1 + face.headHeight * 0.07 + (face.faceLength + shapeLen) * 0.05);
  const hD = 0.102 * (1 + face.foreheadSize * 0.04);

  const eyeSpacing = 0.36 + eyes.spacing * 0.045;
  const jawBroad = (isMasc ? 0.085 : isFem ? -0.055 : 0.015) + (face.jawWidth + shapeJaw) * 0.09;
  const cheekBoost = 0.075 + (face.cheekboneHeight + shapeCheek) * 0.04 + (isFem ? 0.02 : 0.0);
  const noseLen = 0.0 + nose.length * 0.03;
  const noseWide = 0.165 + nose.width * 0.045;
  const noseBridgeBoost = 0.055 + nose.bridge * 0.035;
  const foreheadSpread = (face.foreheadWidth + shapeForehead) * 0.045;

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
    sx += forehead * foreheadSpread;
    // Slight temporal hollows on sides of forehead
    sx -= gauss2(ax, y, 0.72, 0.34, 0.22, 0.24) * 0.075;

    // Lower face taper from cheekbones down to jaw/chin
    if (y < 0.05) {
      const drop = clamp((-y + 0.05) / 1.05, 0, 1);
      // Keep natural jaw angle (gonion) around y = -0.45 before tapering to chin
      const gonion = gauss(y, -0.46, 0.22) * frontMask * (0.065 + jawBroad + face.jawDefinition * 0.035);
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
function buildSculptedEar(side: number, skinMat: THREE.Material, earShape = 0): THREE.Group {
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

  ear.scale.set(1 + earShape * 0.22, 1 + earShape * 0.12, 1);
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
export interface FaceLikenessConfig {
  texture: THREE.Texture;
  blend: number; // 0..1
}

export function buildDigitalHuman(
  identity: AvatarIdentity,
  outfit: OutfitConfig,
  tex: AvatarTextureSet,
  maxAniso: number,
  faceLikeness?: FaceLikenessConfig | null
): THREE.Group {
  const root = new THREE.Group();
  const { face, eyes, brows, mouth, skin, hair, beard, body } = identity;

  const isMasc = body.presentation === 'masculine';
  const isFem = body.presentation === 'feminine';

  // ---------------------------------------------------------------------------
  // Physically Based Materials (varied roughness & metalness across adjacent parts)
  // ---------------------------------------------------------------------------
  const skinColor = new THREE.Color(skin.colorHex);
  const complexion = skin.complexion || 'natural';
  const baseSkinRough =
    complexion === 'matte'
      ? 0.64
      : complexion === 'dewy'
      ? 0.36
      : 0.5;
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: skinColor,
    roughness: clamp(baseSkinRough + skin.texture * 0.14, 0.28, 0.85),
    metalness: 0.0,
    bumpMap: tex.skinBump,
    bumpScale: 0.0012 + skin.texture * 0.0018,
    roughnessMap: tex.skinRough,
    sheen: complexion === 'dewy' ? 0.26 : 0.16,
    sheenColor: skinColor.clone().lerp(new THREE.Color('#D17A5A'), 0.45),
    sheenRoughness: complexion === 'matte' ? 0.84 : 0.68,
    clearcoat: complexion === 'dewy' ? 0.22 : complexion === 'matte' ? 0.02 : 0.09,
    clearcoatRoughness: complexion === 'dewy' ? 0.4 : 0.68,
  });

  const hairMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hair.colorHex),
    roughness: hair.texture === 'coily' ? 0.78 : hair.texture === 'curly' ? 0.62 : hair.texture === 'wavy' ? 0.48 : 0.38,
    metalness: 0.04,
    bumpMap: tex.hairBump,
    bumpScale: 0.003,
    sheen: 0.48,
    sheenColor: new THREE.Color(hair.highlightsEnabled ? hair.highlightColorHex || '#A8825B' : '#6F584A'),
    sheenRoughness: 0.52,
  });

  const makeWool = (hex: string, rough = 0.9) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      map: tex.woolAlbedo,
      bumpMap: tex.woolBump,
      bumpScale: 0.0028,
      roughness: rough,
      metalness: 0.0,
      sheen: 0.52,
      sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#FFFFFF'), 0.25),
      sheenRoughness: 0.82,
      side: THREE.DoubleSide,
    });

  const makeLeather = (hex: string, rough = 0.36) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: tex.leatherBump,
      bumpScale: 0.0032,
      roughnessMap: tex.leatherRough,
      roughness: rough,
      metalness: 0.06,
      clearcoat: 0.42,
      clearcoatRoughness: 0.28,
      side: THREE.DoubleSide,
    });

  const makeSuede = (hex: string) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: tex.suedeBump,
      bumpScale: 0.0024,
      roughness: 0.96,
      metalness: 0.0,
      sheen: 0.82,
      sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#F2E9D8'), 0.35),
      sheenRoughness: 0.88,
      side: THREE.DoubleSide,
    });

  const makeDenim = (hex: string) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      map: tex.denimAlbedo,
      bumpMap: tex.denimBump,
      bumpScale: 0.0038,
      roughness: 0.92,
      metalness: 0.0,
      sheen: 0.28,
      sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#D5DCE8'), 0.38),
      sheenRoughness: 0.84,
      side: THREE.DoubleSide,
    });

  const makeLinen = (hex: string) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      map: tex.linenAlbedo,
      bumpMap: tex.linenBump,
      bumpScale: 0.0028,
      roughness: 0.94,
      metalness: 0.0,
      sheen: 0.16,
      sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#F4EFE6'), 0.25),
      sheenRoughness: 0.9,
      side: THREE.DoubleSide,
    });

  const makeNylon = (hex: string) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: tex.nylonBump,
      bumpScale: 0.0022,
      roughness: 0.34,
      metalness: 0.12,
      clearcoat: 0.28,
      clearcoatRoughness: 0.32,
      side: THREE.DoubleSide,
    });

  const makeSatin = (hex: string) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: tex.satinBump,
      bumpScale: 0.0008,
      roughness: 0.24,
      metalness: 0.18,
      sheen: 0.72,
      sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#FFFFFF'), 0.5),
      sheenRoughness: 0.26,
      clearcoat: 0.2,
      clearcoatRoughness: 0.3,
      side: THREE.DoubleSide,
    });

  const makeCotton = (hex: string) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: tex.cottonBump,
      bumpScale: 0.0014,
      roughness: 0.9,
      metalness: 0.0,
      sheen: 0.24,
      sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#EFEBE3'), 0.2),
      sheenRoughness: 0.85,
      side: THREE.DoubleSide,
    });

  const makeTwill = (hex: string, rough = 0.82) =>
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hex),
      bumpMap: tex.twillBump,
      bumpScale: 0.0022,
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
      bumpScale: 0.0036,
      roughness: 0.94,
      metalness: 0.0,
    });

  const makeFabric = (
    finish: Exclude<FabricMaterialFinish, 'auto'>,
    hex: string
  ): THREE.Material => {
    switch (finish) {
      case 'wool':
        return makeWool(hex);
      case 'leather':
        return makeLeather(hex);
      case 'suede':
        return makeSuede(hex);
      case 'denim':
        return makeDenim(hex);
      case 'nylon':
        return makeNylon(hex);
      case 'linen':
        return makeLinen(hex);
      case 'satin':
        return makeSatin(hex);
      case 'cotton':
      default:
        return makeCotton(hex);
    }
  };

  // Resolve original brand decal badge config (zero copyrighted third-party logos)
  const badgeChoice = outfit.brandBadge || 'kladi';
  const badgeEnabled = badgeChoice !== 'none';
  const badgeTextMap: Record<string, string> = {
    kladi: 'KLADI',
    kld: 'KLD',
    nbi: 'NBI',
    savannah: 'SAVANNAH',
    atelier: 'ATELIER',
    custom: (outfit.brandText || 'KLADI').trim() || 'KLADI',
  };
  const badgeLabel = badgeTextMap[badgeChoice] || 'KLADI';
  const badgeAccent = outfit.outerwearSecondaryColor || '#E6CFA7';
  const badgeBase = outfit.outerwearColor && outfit.outerwearColor !== '#F5F3EE' ? '#1E2722' : '#2E3C34';

  const makeDecalMat = (variant: DecalVariant, accent = badgeAccent, base = badgeBase) =>
    new THREE.MeshStandardMaterial({
      map: createBrandDecalTexture(badgeLabel, variant, accent, base, maxAniso),
      transparent: true,
      alphaTest: 0.12,
      roughness: variant === 'monogram' ? 0.42 : 0.78,
      metalness: variant === 'monogram' ? 0.25 : 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide,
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
  // True Hierarchical Humanoid Skeleton (Pelvis -> Waist/Torso -> Shoulder -> Elbow -> Hand,
  // and Pelvis -> Hip -> Knee -> Shin/Foot) — eliminates shearing and zombie-stick poses!
  // ---------------------------------------------------------------------------
  const rigPelvis = new THREE.Group();
  rigPelvis.name = 'kladi-rig-pelvis';
  rigPelvis.position.set(0, hipY, 0);
  root.add(rigPelvis);

  const torOriginY = waistY; // Torso bends cleanly right at waist/belt line
  const rigTorso = new THREE.Group();
  rigTorso.name = 'kladi-rig-torso';
  rigTorso.position.set(0, torOriginY - hipY, 0);
  rigPelvis.add(rigTorso);

  const shoulderPivotWorldY = shoulderY - 0.022;
  const rigLeftShoulder = new THREE.Group();
  rigLeftShoulder.name = 'kladi-rig-left-shoulder';
  rigLeftShoulder.position.set(-(shoulderHalfW - 0.008), shoulderPivotWorldY - torOriginY, -0.006);
  rigTorso.add(rigLeftShoulder);

  const rigRightShoulder = new THREE.Group();
  rigRightShoulder.name = 'kladi-rig-right-shoulder';
  rigRightShoulder.position.set(shoulderHalfW - 0.008, shoulderPivotWorldY - torOriginY, -0.006);
  rigTorso.add(rigRightShoulder);

  const rigLeftElbow = new THREE.Group();
  rigLeftElbow.name = 'kladi-rig-left-elbow';
  const rigRightElbow = new THREE.Group();
  rigRightElbow.name = 'kladi-rig-right-elbow';

  const rigLeftHip = new THREE.Group();
  rigLeftHip.name = 'kladi-rig-left-hip';
  rigLeftHip.position.set(-legSpacingX, 0, 0);
  rigPelvis.add(rigLeftHip);

  const rigRightHip = new THREE.Group();
  rigRightHip.name = 'kladi-rig-right-hip';
  rigRightHip.position.set(legSpacingX, 0, 0);
  rigPelvis.add(rigRightHip);

  const rigLeftKnee = new THREE.Group();
  rigLeftKnee.name = 'kladi-rig-left-knee';
  const rigRightKnee = new THREE.Group();
  rigRightKnee.name = 'kladi-rig-right-knee';

  // ---------------------------------------------------------------------------
  // Footwear Materials (reused cleanly inside each knee->ankle chain)
  // ---------------------------------------------------------------------------
  const shoeMat =
    outfit.shoes === 'sandals' || outfit.shoes === 'slides'
      ? makeSuede(outfit.shoeColor)
      : makeLeather(outfit.shoeColor, outfit.shoes === 'sneakers' ? 0.38 : 0.26);
  const soleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(outfit.shoeAccentColor),
    roughness: 0.88,
    metalness: 0.0,
  });
  const shoeTrimMat =
    outfit.shoes === 'sneakers'
      ? makeSuede('#D8C39E')
      : makeLeather(outfit.shoeAccentColor, 0.34);

  // ---------------------------------------------------------------------------
  // 2-Segment Articulated Legs (Hip -> Thigh -> Knee -> Shin/Cuff -> Footwear)
  // ---------------------------------------------------------------------------
  const hasDress = outfit.dress === 'midi_dress';
  const isShort = outfit.bottom === 'shorts' || outfit.bottom === 'sport_shorts' || outfit.bottom === 'skirt';
  const autoBottomFinish: Exclude<FabricMaterialFinish, 'auto'> =
    outfit.bottom === 'jeans'
      ? 'denim'
      : outfit.bottom === 'trousers'
      ? 'wool'
      : outfit.bottom === 'sport_shorts'
      ? 'nylon'
      : outfit.bottom === 'shorts' || outfit.bottom === 'skirt'
      ? 'linen'
      : outfit.bottom === 'joggers'
      ? 'cotton'
      : 'cotton';
  const effectiveBottomFinish =
    outfit.bottomMaterial && outfit.bottomMaterial !== 'auto'
      ? outfit.bottomMaterial
      : autoBottomFinish;
  const bottomMat =
    effectiveBottomFinish === 'cotton' && outfit.bottom === 'cargo'
      ? makeTwill(outfit.bottomColor, 0.84)
      : makeFabric(effectiveBottomFinish, outfit.bottomColor);

  const kneeWorldY = footH + legLen * 0.54;
  const thighLen = hipY - kneeWorldY;
  const shinLen = kneeWorldY - footH;
  const legBulk = 1 + body.muscle * 0.06 + body.build * 0.08;

  for (const side of [-1, 1]) {
    const hipPivot = side < 0 ? rigLeftHip : rigRightHip;
    const kneePivot = side < 0 ? rigLeftKnee : rigRightKnee;
    const isCovered = !hasDress && !isShort;
    const isCargo = outfit.bottom === 'cargo' && isCovered;
    const isTrouser = (outfit.bottom === 'trousers' || outfit.bottom === 'joggers') && isCovered;
    const ease = isCovered ? (isCargo ? 0.013 : isTrouser ? 0.01 : 0.007) : 0;

    // Seamless hip joint socket cap bridging thigh smoothly into pelvis
    const hipCapMat = isCovered ? bottomMat : hasDress || outfit.bottom === 'skirt' ? skinMat : bottomMat;
    const hipCap = new THREE.Mesh(
      new THREE.SphereGeometry((0.082 + ease) * legBulk, 16, 12),
      hipCapMat
    );
    hipCap.scale.set(1.0, 0.92, 1.04);
    hipCap.position.set(side * -0.004, 0.01, 0);
    hipCap.castShadow = true;
    hipPivot.add(hipCap);

    // Upper Thigh segment (local y = 0 at hip socket down to y = -thighLen at knee)
    const thighCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -thighLen, 0.012),
      new THREE.Vector3(side * -0.003, -thighLen * 0.45, 0.008),
      new THREE.Vector3(side * -0.006, 0.032, 0.0),
    ]);
    const thighGeo = buildTaperedLimb(
      thighCurve,
      (t, theta) => {
        const quad = smoothstep(0.05, 0.85, t);
        const fold = isCovered ? Math.sin(t * 22) * 0.0022 : 0;
        let rx = 0.05 + quad * 0.034 + ease + fold;
        let rz = 0.054 + quad * 0.036 + ease + fold;
        if (outfit.bottom === 'trousers' && isCovered && Math.cos(theta) > 0.85) rz += 0.003;
        return [rx * legBulk, rz * legBulk];
      },
      18,
      20
    );
    const thighMat = isCovered ? bottomMat : skinMat;
    const thighMesh = new THREE.Mesh(thighGeo, thighMat);
    thighMesh.castShadow = true;
    thighMesh.receiveShadow = true;
    hipPivot.add(thighMesh);

    // 3D tailored Cargo flap pockets attached directly to thigh so they move naturally with pose
    if (isCargo) {
      const pocketGroup = new THREE.Group();
      pocketGroup.position.set(side * 0.088, -thighLen * 0.42, 0.006);
      pocketGroup.rotation.z = side * -0.04;
      pocketGroup.rotation.y = side * -0.06;

      const pocketBody = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.14, 0.105), bottomMat);
      pocketBody.castShadow = true;
      pocketGroup.add(pocketBody);

      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.032, 0.112), bottomMat);
      flap.position.set(side * 0.003, 0.058, 0);
      flap.castShadow = true;
      pocketGroup.add(flap);

      const snapMat = new THREE.MeshStandardMaterial({ color: '#1B1F1D', metalness: 0.72, roughness: 0.3 });
      const snap = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.006, 12), snapMat);
      snap.rotation.z = Math.PI / 2;
      snap.position.set(side * 0.019, 0.052, 0);
      pocketGroup.add(snap);

      hipPivot.add(pocketGroup);
    }

    // Shorts legs move cleanly with each thigh
    if ((outfit.bottom === 'shorts' || outfit.bottom === 'sport_shorts') && !hasDress) {
      const sCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -legLen * 0.25, 0.006),
        new THREE.Vector3(side * -0.006, 0.022, 0),
      ]);
      const sGeo = buildTaperedLimb(sCurve, (t) => [(0.092 + t * 0.005) * legBulk, (0.095 + t * 0.005) * legBulk], 10, 18);
      const sMesh = new THREE.Mesh(sGeo, bottomMat);
      sMesh.castShadow = true;
      hipPivot.add(sMesh);
    }

    // Knee Pivot (local child of hipPivot at bottom of thigh)
    kneePivot.position.set(0, -thighLen, 0.012);
    hipPivot.add(kneePivot);

    // Seamless knee joint cap
    const kneeCap = new THREE.Mesh(
      new THREE.SphereGeometry((0.051 + ease * 0.85) * legBulk, 16, 12),
      thighMat
    );
    kneeCap.scale.set(0.96, 1.04, 1.05);
    kneeCap.castShadow = true;
    kneePivot.add(kneeCap);

    // Lower Shin / Calf segment (local y = 0 at knee down to y = -shinLen at ankle)
    const shinCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.006, -shinLen - 0.008, -0.01), // ankle
      new THREE.Vector3(side * 0.004, -shinLen * 0.42, -0.022), // calf curve back
      new THREE.Vector3(0, 0.012, 0), // knee cap
    ]);
    const shinGeo = buildTaperedLimb(
      shinCurve,
      (t, theta) => {
        const ankle = smoothstep(0.14, 0.0, t);
        const calf = gauss(t, 0.56, 0.22);
        const fold = isCovered ? Math.sin(t * 24) * 0.0024 + (t < 0.18 ? 0.005 * (1 - t / 0.18) : 0) : 0;
        let rx = 0.036 + ankle * 0.003 + calf * 0.02 + ease + fold;
        let rz = 0.04 + calf * 0.023 + ease + fold;
        if (outfit.bottom === 'trousers' && isCovered && Math.cos(theta) > 0.85) rz += 0.003;
        return [rx * legBulk, rz * legBulk];
      },
      20,
      20
    );
    const shinMesh = new THREE.Mesh(shinGeo, thighMat);
    shinMesh.castShadow = true;
    shinMesh.receiveShadow = true;
    kneePivot.add(shinMesh);

    // Ankle cuff ring on joggers/cargo
    if ((outfit.bottom === 'cargo' || outfit.bottom === 'joggers') && isCovered) {
      const cuff = new THREE.Mesh(
        new THREE.TorusGeometry(0.048, 0.01, 10, 22),
        outfit.bottom === 'joggers' ? makeRibKnit(outfit.bottomColor) : bottomMat
      );
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(side * 0.006, -shinLen + 0.016, -0.01);
      kneePivot.add(cuff);
    }

    // Footwear attached directly to ankle inside kneePivot so stride poses keep shoes planted smoothly!
    const footGroup = buildSculptedFootwear(side, outfit, shoeMat, soleMat, shoeTrimMat, skinMat);
    if (badgeEnabled && outfit.shoes === 'sneakers') {
      const shoeBadge = new THREE.Mesh(
        new THREE.PlaneGeometry(0.032, 0.018),
        makeDecalMat('wordmark', '#E6CFA7', '#1B231F')
      );
      shoeBadge.position.set(side * 0.044, 0.044, -0.02);
      shoeBadge.rotation.y = side * (Math.PI / 2);
      footGroup.add(shoeBadge);
    }
    footGroup.position.set(side * 0.006, -(shinLen + footH), 0.003);
    footGroup.rotation.y = side * 0.09;
    kneePivot.add(footGroup);
  }

  // Sculpted Pelvis / Hip block bridging thighs to waist (offset relative to rigPelvis at hipY)
  const pelvisGeo = buildLoftedGeometry(
    [
      { y: -0.06, rx: hipRx * 0.94, rz: hipRz * 0.96 },
      {
        y: 0.02,
        rx: hipRx * (hasDress ? 1.04 : 1.02),
        rz: hipRz * 1.06,
        shape: (th) => [1, 1, Math.cos(th) < 0 ? -0.018 * Math.abs(Math.cos(th)) : 0.004],
      },
      { y: waistY - hipY - 0.04, rx: waistRx * (hasDress ? 1.04 : 1.06), rz: waistRz * 1.06 },
      { y: waistY - hipY + 0.035, rx: waistRx * 1.05, rz: waistRz * 1.05 },
    ],
    30,
    { capBottom: true, capTop: false }
  );
  const pelvisMat = hasDress ? makeTwill(outfit.dressColor, 0.72) : bottomMat;
  const pelvis = new THREE.Mesh(pelvisGeo, pelvisMat);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  rigPelvis.add(pelvis);

  // Subtle waist belt band on trousers/cargo/jeans
  if (!hasDress && outfit.bottom !== 'sport_shorts') {
    const beltMat = makeLeather('#1D1F1E', 0.48);
    const beltGeo = buildLoftedGeometry(
      [
        { y: waistY - hipY - 0.02, rx: waistRx * 1.078, rz: waistRz * 1.078 },
        { y: waistY - hipY + 0.016, rx: waistRx * 1.068, rz: waistRz * 1.068 },
      ],
      28
    );
    rigPelvis.add(new THREE.Mesh(beltGeo, beltMat));
  }

  // Skirt / Midi Dress extensions attached to pelvis
  if (outfit.bottom === 'skirt' && !hasDress) {
    const skirtGeo = buildLoftedGeometry(
      [
        { y: -legLen * 0.48, rx: hipRx * 1.38, rz: hipRz * 1.32, shape: (t) => [1 + Math.sin(t * 10) * 0.04, 1 + Math.sin(t * 10) * 0.04, 0] },
        { y: -legLen * 0.22, rx: hipRx * 1.18, rz: hipRz * 1.15 },
        { y: waistY - hipY, rx: waistRx * 1.06, rz: waistRz * 1.06 },
      ],
      34
    );
    const skirt = new THREE.Mesh(skirtGeo, bottomMat);
    skirt.castShadow = true;
    rigPelvis.add(skirt);
  } else if (hasDress) {
    const dressMat = makeTwill(outfit.dressColor, 0.72);
    const dressSkirt = new THREE.Mesh(
      buildLoftedGeometry(
        [
          { y: footH + legLen * 0.28 - hipY, rx: hipRx * 1.48, rz: hipRz * 1.38, shape: (t) => [1 + Math.sin(t * 12) * 0.045, 1 + Math.sin(t * 12) * 0.045, 0] },
          { y: -legLen * 0.14, rx: hipRx * 1.16, rz: hipRz * 1.14 },
          { y: waistY - hipY + 0.02, rx: waistRx * 1.06, rz: waistRz * 1.06 },
        ],
        36
      ),
      dressMat
    );
    dressSkirt.castShadow = true;
    rigPelvis.add(dressSkirt);
  }

  // ---------------------------------------------------------------------------
  // Sculpted Anatomical Torso & Inner Top
  // ---------------------------------------------------------------------------
  const innerMat = hasDress
    ? makeSatin(outfit.dressColor)
    : outfit.innerTop === 'none'
    ? skinMat
    : outfit.innerTop === 'sweater'
    ? makeWool(outfit.innerTopColor, 0.94)
    : outfit.innerTop === 'sport_top'
    ? makeNylon(outfit.innerTopColor)
    : outfit.innerTop === 'shirt'
    ? makeLinen(outfit.innerTopColor)
    : makeCotton(outfit.innerTopColor);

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
  torso.position.y = -torOriginY;
  rigTorso.add(torso);

  // Crewneck collar rib on white shirt / sweater
  if (outfit.innerTop !== 'none' && !hasDress) {
    const crewCollar = new THREE.Mesh(
      new THREE.TorusGeometry(0.066, 0.011, 10, 28),
      makeRibKnit(outfit.innerTopColor)
    );
    crewCollar.rotation.x = Math.PI / 2 + 0.16;
    crewCollar.position.set(0, neckBaseY - 0.008 - torOriginY, 0.008);
    rigTorso.add(crewCollar);
  }

  // ---------------------------------------------------------------------------
  // Tailored 3D Outerwear (Varsity Jacket, Blazer, Hoodie, Puffer, Jacket)
  // ---------------------------------------------------------------------------
  const hasOuter = outfit.outerwear !== 'none';
  const isVarsity = outfit.outerwear === 'varsity';
  const autoOuterFinish: Exclude<FabricMaterialFinish, 'auto'> =
    outfit.outerwear === 'puffer' || outfit.outerwear === 'zip_track'
      ? 'nylon'
      : outfit.outerwear === 'hoodie'
      ? 'cotton'
      : outfit.outerwear === 'jacket'
      ? 'leather'
      : 'wool';
  const effectiveOuterFinish =
    outfit.outerwearMaterial && outfit.outerwearMaterial !== 'auto'
      ? outfit.outerwearMaterial
      : autoOuterFinish;
  const outerBodyMat = makeFabric(effectiveOuterFinish, outfit.outerwearColor);
  const outerSleeveMat =
    isVarsity && (!outfit.outerwearMaterial || outfit.outerwearMaterial === 'auto')
      ? makeLeather(outfit.outerwearSecondaryColor, 0.34)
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
    jacketMesh.position.y = -torOriginY;
    rigTorso.add(jacketMesh);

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
      hemBand.position.set(0, -torOriginY, 0);
      rigTorso.add(hemBand);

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
      varCollar.position.set(0, -torOriginY, 0);
      rigTorso.add(varCollar);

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
        snaps.position.y = -torOriginY;
        rigTorso.add(snaps);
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
        welt.position.y = -torOriginY;
        rigTorso.add(welt);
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
        lapel.position.y = -torOriginY;
        rigTorso.add(lapel);
      }
    }

    // Crisp brand crest patch on left chest + woven label across upper back
    if (badgeEnabled) {
      const chRx = chestRx + puff + 0.018;
      const chRz = chestRz + puff + 0.024;
      const cTh = 0.48;
      const cx = Math.sin(cTh) * chRx;
      const cz = Math.cos(cTh) * chRz + 0.0025;
      const cRotY = Math.atan2(Math.sin(cTh) / chRx, Math.cos(cTh) / chRz);

      const chestPatch = new THREE.Mesh(
        new THREE.PlaneGeometry(0.056, 0.062),
        makeDecalMat(isVarsity ? 'crest' : 'monogram')
      );
      chestPatch.position.set(cx, chestY + 0.015 - torOriginY, cz);
      chestPatch.rotation.y = cRotY;
      chestPatch.rotation.x = -0.04;
      rigTorso.add(chestPatch);

      const backY = chestY + 0.045;
      const backFrac = clamp((backY - chestY) / Math.max(0.05, jacketTopY - chestY), 0, 1);
      const backRz = THREE.MathUtils.lerp(chRz, chestRz * 0.88 + puff * 0.5, backFrac);
      const backYokeBadge = new THREE.Mesh(
        new THREE.PlaneGeometry(0.112, 0.056),
        makeDecalMat('wordmark')
      );
      backYokeBadge.position.set(0, backY - torOriginY, -(backRz + 0.003));
      backYokeBadge.rotation.y = Math.PI;
      backYokeBadge.rotation.x = -0.06;
      rigTorso.add(backYokeBadge);
    }
  } else if (badgeEnabled && outfit.innerTop !== 'none' && !hasDress) {
    const sTh = 0.44;
    const sx = Math.sin(sTh) * chestRx;
    const sz = Math.cos(sTh) * chestRz + 0.0028;
    const sRotY = Math.atan2(Math.sin(sTh) / chestRx, Math.cos(sTh) / chestRz);
    const soloPatch = new THREE.Mesh(
      new THREE.PlaneGeometry(0.044, 0.044),
      makeDecalMat('monogram', '#3A4B41', '#F5EFE3')
    );
    soloPatch.position.set(sx, chestY + 0.02 - torOriginY, sz);
    soloPatch.rotation.y = sRotY;
    rigTorso.add(soloPatch);
  }

  // ---------------------------------------------------------------------------
  // 2-Segment Articulated Arms (Shoulder -> Upper Arm -> Elbow -> Forearm -> Hand)
  // ---------------------------------------------------------------------------
  const upperArmLen = armLen * 0.49;
  const forearmLen = armLen * 0.47;
  const sleeveCovered =
    hasOuter || outfit.innerTop === 'sweater' || outfit.innerTop === 'shirt';
  const armEase = hasOuter ? 0.014 : sleeveCovered ? 0.008 : 0;
  const muscleScale = 1 + body.muscle * 0.08;

  for (const side of [-1, 1]) {
    const shoulderPivot = side < 0 ? rigLeftShoulder : rigRightShoulder;
    const elbowPivot = side < 0 ? rigLeftElbow : rigRightElbow;
    const armMat = hasOuter
      ? outerSleeveMat
      : sleeveCovered
      ? innerMat
      : skinMat;

    // Seamless deltoid shoulder cap blending arm smoothly into torso seam
    const capGeo = new THREE.SphereGeometry(hasOuter ? 0.072 : 0.056, 20, 16);
    capGeo.scale(1.0, 0.94, 0.96);
    const cap = new THREE.Mesh(capGeo, armMat);
    cap.position.set(0, -0.004, 0.002);
    cap.castShadow = true;
    shoulderPivot.add(cap);

    // Upper arm segment (from shoulder origin straight down to elbow)
    const upperCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.006, 0),
      new THREE.Vector3(side * 0.016, -upperArmLen * 0.48, -0.006),
      new THREE.Vector3(side * 0.022, -upperArmLen, -0.012),
    ]);
    const upperGeo = buildTaperedLimb(
      upperCurve,
      (t) => {
        const delt = gauss(t, 0.06, 0.24) * 0.018;
        const bicep = gauss(t, 0.5, 0.28) * 0.011;
        const base = THREE.MathUtils.lerp(0.048, 0.039, t);
        const fold = sleeveCovered ? Math.sin(t * 16) * 0.0026 : 0;
        const rx = base + delt + bicep + armEase + fold;
        return [rx * muscleScale, rx * 0.94];
      },
      16,
      18
    );
    const upperMesh = new THREE.Mesh(upperGeo, armMat);
    upperMesh.castShadow = true;
    upperMesh.receiveShadow = true;
    shoulderPivot.add(upperMesh);

    // Sleeve crest patch flush on outer right bicep
    if (badgeEnabled && side === 1 && hasOuter && outfit.outerwear !== 'blazer') {
      const pt = upperCurve.getPointAt(0.45);
      const sleeveR = (0.054 + armEase) * muscleScale;
      const armPatch = new THREE.Mesh(
        new THREE.PlaneGeometry(0.046, 0.052),
        makeDecalMat('crest')
      );
      armPatch.position.set(pt.x + sleeveR + 0.002, pt.y, pt.z + 0.002);
      armPatch.rotation.y = Math.PI / 2;
      shoulderPivot.add(armPatch);
    }

    // Elbow Pivot (child of shoulderPivot at exact elbow center)
    elbowPivot.position.set(side * 0.022, -upperArmLen, -0.012);
    shoulderPivot.add(elbowPivot);

    // Seamless elbow joint sphere so sharp bends (Hands on Hip, Folded Arms) never gap!
    const elbowCap = new THREE.Mesh(
      new THREE.SphereGeometry((0.04 + armEase * 0.85) * muscleScale, 16, 12),
      armMat
    );
    elbowCap.castShadow = true;
    elbowPivot.add(elbowCap);

    // Forearm segment (from elbow origin straight down to wrist)
    const foreCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.006, 0),
      new THREE.Vector3(0, -forearmLen * 0.45, 0.004),
      new THREE.Vector3(0, -forearmLen, 0.008),
    ]);
    const foreGeo = buildTaperedLimb(
      foreCurve,
      (t) => {
        const swell = gauss(t, 0.28, 0.26) * 0.008;
        const base = THREE.MathUtils.lerp(0.039, 0.027, t);
        const fold = sleeveCovered ? Math.sin(t * 14) * 0.0022 : 0;
        const rx = base + swell + armEase + fold;
        return [rx * muscleScale, rx * 0.94];
      },
      16,
      18
    );
    const foreMesh = new THREE.Mesh(foreGeo, armMat);
    foreMesh.castShadow = true;
    foreMesh.receiveShadow = true;
    elbowPivot.add(foreMesh);

    // Forearm tattoo band on bare arm
    if (!sleeveCovered && outfit.tattoo !== 'none' && side === 1) {
      const tatPt = foreCurve.getPointAt(outfit.tattoo === 'forearm_band' ? 0.55 : 0.25);
      const tatMat = new THREE.MeshStandardMaterial({
        color: '#202A24',
        roughness: 0.72,
        transparent: true,
        opacity: 0.56,
      });
      const tatRing = new THREE.Mesh(
        new THREE.TorusGeometry(outfit.tattoo === 'forearm_band' ? 0.034 : 0.04, 0.0055, 8, 22),
        tatMat
      );
      tatRing.position.copy(tatPt);
      tatRing.rotation.x = Math.PI / 2;
      elbowPivot.add(tatRing);
    }

    // Rib-knit varsity sleeve cuff at wrist
    if (isVarsity || outfit.outerwear === 'hoodie' || outfit.outerwear === 'zip_track') {
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.033, 0.042, 18), trimMat);
      cuff.position.set(0, -forearmLen + 0.018, 0.007);
      elbowPivot.add(cuff);
    }

    // Watch flush on left wrist
    if (side === -1 && outfit.watch !== 'none') {
      const wMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(outfit.watchColor),
        metalness: outfit.watch === 'metal' ? 0.9 : 0.35,
        roughness: 0.22,
      });
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.0065, 10, 22), wMat);
      strap.position.set(0, -forearmLen + 0.01, 0.008);
      strap.rotation.x = Math.PI / 2;
      elbowPivot.add(strap);
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.006, 18), wMat);
      dial.position.set(-0.03, -forearmLen + 0.01, 0.016);
      dial.rotation.z = Math.PI / 2;
      elbowPivot.add(dial);
    }

    // Bracelet flush on right wrist
    if (side === 1 && outfit.bracelet !== 'none') {
      const bMat = new THREE.MeshStandardMaterial({
        color: outfit.bracelet === 'cuff' ? '#D5BA8A' : '#3A4B41',
        metalness: outfit.bracelet === 'cuff' ? 0.88 : 0.15,
        roughness: 0.28,
      });
      const br = new THREE.Mesh(new THREE.TorusGeometry(0.033, 0.0045, 10, 22), bMat);
      br.position.set(0, -forearmLen + 0.014, 0.008);
      br.rotation.x = Math.PI / 2;
      elbowPivot.add(br);
    }

    // Sculpted 5-finger hand anchored directly to wrist
    const hand = buildSculptedHand(side, skinMat);
    hand.position.set(0, -forearmLen, 0.008);
    hand.rotation.x = -0.06;
    hand.rotation.z = side * 0.04;
    elbowPivot.add(hand);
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
  neck.position.y = -torOriginY;
  rigTorso.add(neck);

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
        return new THREE.Vector3(Math.sin(th) * 0.068, neckBaseY - 0.002 - dropFront - torOriginY, Math.cos(th) * 0.068);
      }),
      true
    );
    const chain = new THREE.Mesh(
      new THREE.TubeGeometry(chainCurve, 32, outfit.necklace === 'pearls' ? 0.004 : 0.0026, 8, true),
      nMat
    );
    rigTorso.add(chain);
    if (outfit.necklace === 'pendant') {
      const pend = new THREE.Mesh(new THREE.OctahedronGeometry(0.011), nMat);
      pend.position.set(0, neckBaseY - 0.048 - torOriginY, 0.072);
      rigTorso.add(pend);
    }
  }

  // ---------------------------------------------------------------------------
  // Sculpted Human Head Group
  // ---------------------------------------------------------------------------
  const headGroup = new THREE.Group();
  headGroup.name = 'kladi-head-group';
  headGroup.position.set(0, headCenterY - torOriginY, 0.008);
  headGroup.rotation.y = 0.03;
  headGroup.rotation.x = -0.01;

  const headGeo = buildSculptedHeadGeometry(identity);
  const headMesh = new THREE.Mesh(headGeo, skinMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headGroup.add(headMesh);

  // Seamless UV-projected photo likeness overlay (zero API keys, blends onto sculpted 3D face)
  if (faceLikeness && faceLikeness.blend > 0.01) {
    const faceGeo = headGeo.clone();
    const fPos = faceGeo.attributes.position as THREE.BufferAttribute;
    const fNorm = faceGeo.attributes.normal as THREE.BufferAttribute;
    const fUv = faceGeo.attributes.uv as THREE.BufferAttribute;
    const mapW = 0.168 * (1 + face.headWidth * 0.09);
    const mapH = 0.215 * (1 + face.headHeight * 0.07 + face.faceLength * 0.05);
    for (let i = 0; i < fPos.count; i++) {
      const px = fPos.getX(i);
      const py = fPos.getY(i);
      const pz = fPos.getZ(i);
      // Offset slightly outward along normal so zero z-fighting
      fPos.setXYZ(
        i,
        px + fNorm.getX(i) * 0.0014,
        py + fNorm.getY(i) * 0.0014,
        pz + fNorm.getZ(i) * 0.0014
      );
      // Planar frontal UV mapping matching the feathered 512x512 photo canvas
      const u = clamp(px / mapW + 0.5, 0, 1);
      const v = clamp(py / mapH + 0.52, 0, 1);
      fUv.setXY(i, pz > 0.01 ? u : 0.01, pz > 0.01 ? v : 0.01);
    }
    fPos.needsUpdate = true;
    fUv.needsUpdate = true;
    const faceOverlayMat = new THREE.MeshPhysicalMaterial({
      map: faceLikeness.texture,
      transparent: true,
      opacity: clamp(faceLikeness.blend, 0, 1),
      depthWrite: false,
      roughness: 0.54,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const faceOverlay = new THREE.Mesh(faceGeo, faceOverlayMat);
    faceOverlay.name = 'kladi-face-likeness-overlay';
    headGroup.add(faceOverlay);
  }

  // Ears & Earrings
  const hW = 0.086 * (1 + face.headWidth * 0.09);
  for (const side of [-1, 1]) {
    const ear = buildSculptedEar(side, skinMat, face.earShape ?? 0);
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

    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.0138, 32, 24), eyeBallMat);
    // Rotate sphere texture so iris faces directly forward (+Z)
    ball.rotation.y = -Math.PI / 2;
    eg.add(ball);

    // Subtle lacrimal caruncle at inner eye corner (inspired by caruncle_d reference)
    const caruncleMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#7C474B').lerp(skinColor, 0.25),
      roughness: 0.28,
      clearcoat: 0.65,
      clearcoatRoughness: 0.15,
    });
    const caruncle = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 10, 8), caruncleMat);
    caruncle.scale.set(0.85, 0.78, 1.15);
    caruncle.position.set(side * -0.0124, -0.0016, 0.0072);
    eg.add(caruncle);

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
    eg.add(new THREE.Mesh(new THREE.TubeGeometry(lashCurve, 14, 0.00135, 6, false), lashMat));

    const lowerLidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.013, -0.003, 0.004),
      new THREE.Vector3(0, -0.0072, 0.0115),
      new THREE.Vector3(0.013, -0.003, 0.003),
    ]);
    eg.add(new THREE.Mesh(new THREE.TubeGeometry(lowerLidCurve, 12, 0.0023, 6, false), skinMat));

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

  // Optional Subtle Freckles across cheekbones & nose bridge
  if (skin.freckles > 0.08) {
    const freckleCount = Math.round(skin.freckles * 36);
    const freckleMat = new THREE.MeshStandardMaterial({
      color: skinColor.clone().lerp(new THREE.Color('#3C2214'), 0.6),
      roughness: 0.72,
      transparent: true,
      opacity: clamp(0.28 + skin.freckles * 0.42, 0.25, 0.7),
    });
    const freckleGeo = new THREE.SphereGeometry(0.0012, 5, 5);
    const inst = new THREE.InstancedMesh(freckleGeo, freckleMat, freckleCount);
    const d = new THREE.Object3D();
    for (let i = 0; i < freckleCount; i++) {
      const fx = ((i * 73) % 100 / 100 - 0.5) * 0.072;
      const fy = -0.012 + ((i * 31) % 100 / 100 - 0.5) * 0.018;
      const fz = 0.095 - Math.abs(fx) * 0.28;
      d.position.set(fx, fy, fz);
      d.scale.setScalar(0.8 + ((i * 19) % 10) * 0.06);
      d.updateMatrix();
      inst.setMatrixAt(i, d.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    headGroup.add(inst);
  }

  // Optional Facial Marks & Brow Scar
  if (skin.facialMark !== 'none') {
    const markMat = new THREE.MeshStandardMaterial({
      color: skin.facialMark === 'brow_scar'
        ? skinColor.clone().lerp(new THREE.Color('#D4A693'), 0.48)
        : new THREE.Color('#2B1A12'),
      roughness: skin.facialMark === 'brow_scar' ? 0.4 : 0.78,
    });
    if (skin.facialMark === 'brow_scar') {
      const scar = new THREE.Mesh(new THREE.BoxGeometry(0.0032, 0.022, 0.002), markMat);
      scar.position.set(eyeX + 0.005, eyeY + 0.028, eyeZ + 0.014);
      scar.rotation.z = -0.22;
      headGroup.add(scar);
    } else {
      const mark = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 8, 8), markMat);
      if (skin.facialMark === 'beauty_mark_left') mark.position.set(-0.036, -0.022, 0.082);
      else if (skin.facialMark === 'beauty_mark_right') mark.position.set(0.036, -0.022, 0.082);
      else mark.position.set(0.012, -0.072, 0.086);
      headGroup.add(mark);
    }
  }

  // KLADI Hair Studio Volumetric 3D Hair (hot-swappable via `kladi-hair-root`)
  headGroup.add(buildHairStudioMesh(identity, hairMat, skinMat, maxAniso));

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

      if (badgeEnabled) {
        const capPatch = new THREE.Mesh(
          new THREE.PlaneGeometry(0.05, 0.03),
          makeDecalMat('wordmark')
        );
        capPatch.position.set(0, 0.084, 0.098);
        capPatch.rotation.x = -0.32;
        headGroup.add(capPatch);
      }
    } else if (outfit.headwear === 'fedora' || outfit.headwear === 'bucket_hat') {
      const brim = new THREE.Mesh(
        new THREE.CylinderGeometry(outfit.headwear === 'fedora' ? 0.17 : 0.145, 0.175, 0.008, 28),
        hwMat
      );
      brim.position.set(0, 0.05, -0.006);
      headGroup.add(brim);
    }
  }

  rigTorso.add(headGroup);

  // ---------------------------------------------------------------------------
  // Properly Fitted Bag (tightly wrapping torso contour — NEVER floating in mid-air!)
  // ---------------------------------------------------------------------------
  if (outfit.bag !== 'none') {
    const bagMat = makeLeather(outfit.bagColor, 0.44);
    if (outfit.bag === 'crossbody') {
      const ez = chestRz + (hasOuter ? 0.044 : 0.016);
      const strapPts = [
        new THREE.Vector3(-0.095, shoulderY + 0.01 - torOriginY, -0.01),
        new THREE.Vector3(-0.065, chestY + 0.04 - torOriginY, ez + 0.008),
        new THREE.Vector3(0.045, waistY + 0.12 - torOriginY, ez - 0.002),
        new THREE.Vector3(waistRx + 0.042, waistY + 0.02 - torOriginY, 0.025),
        new THREE.Vector3(0.065, waistY + 0.14 - torOriginY, -(chestRz + 0.036)),
        new THREE.Vector3(-0.075, chestY + 0.05 - torOriginY, -(chestRz + 0.032)),
        new THREE.Vector3(-0.095, shoulderY + 0.01 - torOriginY, -0.01),
      ];
      const strapGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strapPts, true), 48, 0.01, 8, true);
      rigTorso.add(new THREE.Mesh(strapGeo, bagMat));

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
      pouch.position.set(waistRx + 0.046, waistY - 0.025 - torOriginY, 0.025);
      pouch.rotation.y = Math.PI / 2;
      pouch.castShadow = true;
      rigTorso.add(pouch);

      if (badgeEnabled) {
        const bagPatch = new THREE.Mesh(
          new THREE.PlaneGeometry(0.044, 0.044),
          makeDecalMat('monogram', '#E6CFA7', '#1C221F')
        );
        bagPatch.position.set(waistRx + 0.072, waistY - 0.025 - torOriginY, 0.025);
        bagPatch.rotation.y = Math.PI / 2;
        rigTorso.add(bagPatch);
      }
    } else {
      const tote = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.25, 0.24), bagMat);
      tote.position.set(shoulderHalfW + 0.09, hipY + 0.06 - torOriginY, 0.01);
      tote.castShadow = true;
      rigTorso.add(tote);

      if (badgeEnabled) {
        const totePatch = new THREE.Mesh(
          new THREE.PlaneGeometry(0.11, 0.056),
          makeDecalMat('wordmark')
        );
        totePatch.position.set(shoulderHalfW + 0.148, hipY + 0.07 - torOriginY, 0.01);
        totePatch.rotation.y = Math.PI / 2;
        rigTorso.add(totePatch);
      }
    }
  }

  // Expose full articulated rig references for realistic posing & grounding
  root.userData.rig = {
    pelvis: rigPelvis,
    pelvisBaseY: hipY,
    torso: rigTorso,
    head: headGroup,
    leftShoulder: rigLeftShoulder,
    rightShoulder: rigRightShoulder,
    leftElbow: rigLeftElbow,
    rightElbow: rigRightElbow,
    leftHip: rigLeftHip,
    rightHip: rigRightHip,
    leftKnee: rigLeftKnee,
    rightKnee: rigRightKnee,
  };
  root.userData.skinMat = skinMat;
  root.userData.hairRootName = KLADI_HAIR_ROOT_NAME;

  // Apply natural editorial stance by default (zero T-pose)
  applyRigPose(root, 'natural');

  // Overall height scale grounded cleanly at Y = 0
  root.scale.setScalar(body.height);
  return root;
}

export type RigCompatibilityReport = DetailedRigCompatibilityReport;

export function detectRigCompatibility(root: THREE.Object3D): RigCompatibilityReport {
  if (root.userData?.rig?.pelvis) {
    return {
      compatible: true,
      rigType: 'kladi_rig',
      boneCount: 12,
      skinnedMeshCount: 0,
      hasValidSkinWeights: true,
      hasValidHierarchy: true,
      hasBindPose: true,
      morphTargetCount: 0,
      hasFacialMorphs: true,
      supportsPoses: true,
      supportsClothingAttachment: true,
      supportsBodyProportions: true,
      supportsAccessories: true,
      mappedBones: ['pelvis', 'torso', 'head', 'arms', 'legs'],
      missingBones: [],
      warnings: [],
      message: 'Native KLADI articulated rig ready for poses, hair, garments, and accessories.',
    };
  }
  return analyzeGlbCompatibility(root);
}

function getNormalizedPoseSpec(poseId: AvatarPoseId): {
  pelvisOffsetY: number;
  pelvisRot: [number, number, number];
  torsoRot: [number, number, number];
  headRot: [number, number, number];
  leftHipRot: [number, number, number];
  rightHipRot: [number, number, number];
  leftKneeRot: number;
  rightKneeRot: number;
  leftShoulderRot: [number, number, number];
  rightShoulderRot: [number, number, number];
  leftElbowRot: [number, number, number];
  rightElbowRot: [number, number, number];
} {
  switch (poseId) {
    case 'contrapposto':
    case 'relaxed_lean':
      return {
        pelvisOffsetY: -0.008,
        pelvisRot: [0, -0.08, -0.045],
        torsoRot: [0.01, 0.05, 0.058],
        headRot: [-0.01, 0.06, -0.025],
        leftHipRot: [0.02, 0, 0.045],
        rightHipRot: [-0.14, 0.08, 0.09],
        leftKneeRot: 0,
        rightKneeRot: 0.24,
        leftShoulderRot: [0.03, 0, -0.1],
        rightShoulderRot: [-0.04, 0, 0.14],
        leftElbowRot: [-0.22, 0, 0.04],
        rightElbowRot: [-0.34, 0, -0.08],
      };
    case 'runway':
      return {
        pelvisOffsetY: -0.014,
        pelvisRot: [0.02, 0.09, 0.025],
        torsoRot: [0.03, -0.08, -0.02],
        headRot: [-0.04, 0.01, 0],
        leftHipRot: [-0.24, 0, 0.02],
        rightHipRot: [0.2, 0, -0.02],
        leftKneeRot: 0.06,
        rightKneeRot: 0.22,
        leftShoulderRot: [0.18, 0, -0.08],
        rightShoulderRot: [-0.2, 0, 0.08],
        leftElbowRot: [-0.22, 0, 0.04],
        rightElbowRot: [-0.32, 0, -0.04],
      };
    case 'hands_hip':
      return {
        pelvisOffsetY: -0.004,
        pelvisRot: [0, -0.05, -0.03],
        torsoRot: [-0.02, 0.04, 0.035],
        headRot: [-0.01, 0.05, -0.01],
        leftHipRot: [0, 0, 0.035],
        rightHipRot: [-0.08, 0.04, 0.09],
        leftKneeRot: 0,
        rightKneeRot: 0.12,
        leftShoulderRot: [-0.06, 0, -0.46],
        rightShoulderRot: [-0.06, 0, 0.46],
        leftElbowRot: [-0.46, 0, 1.02],
        rightElbowRot: [-0.46, 0, -1.02],
      };
    case 'hand_pocket':
      return {
        pelvisOffsetY: -0.005,
        pelvisRot: [0, -0.06, -0.025],
        torsoRot: [0, 0.04, 0.03],
        headRot: [-0.01, 0.05, 0],
        leftHipRot: [0.01, 0, 0.03],
        rightHipRot: [-0.09, 0.05, 0.06],
        leftKneeRot: 0,
        rightKneeRot: 0.14,
        leftShoulderRot: [0.02, 0, -0.1],
        rightShoulderRot: [-0.08, 0, 0.3],
        leftElbowRot: [-0.18, 0, 0.04],
        rightElbowRot: [-0.55, 0, -0.68],
      };
    case 'arms_crossed':
    case 'confident_fold':
      return {
        pelvisOffsetY: 0,
        pelvisRot: [0, 0.04, 0],
        torsoRot: [-0.02, 0.03, 0],
        headRot: [-0.02, -0.05, 0],
        leftHipRot: [0, 0, -0.03],
        rightHipRot: [0, 0, 0.03],
        leftKneeRot: 0,
        rightKneeRot: 0,
        leftShoulderRot: [-0.58, 0, -0.18],
        rightShoulderRot: [-0.48, 0, 0.18],
        leftElbowRot: [-1.32, -0.3, 1.32],
        rightElbowRot: [-1.26, 0.25, -1.3],
      };
    case 'three_quarter':
    case 'lookbook':
      return {
        pelvisOffsetY: 0,
        pelvisRot: [0, 0.32, -0.02],
        torsoRot: [0.01, 0.14, 0.02],
        headRot: [-0.02, -0.36, 0.01],
        leftHipRot: [-0.06, 0, 0.02],
        rightHipRot: [0.04, 0, 0.04],
        leftKneeRot: 0.1,
        rightKneeRot: 0,
        leftShoulderRot: [-0.04, 0, -0.1],
        rightShoulderRot: [0.04, 0, 0.14],
        leftElbowRot: [-0.24, 0, 0.06],
        rightElbowRot: [-0.3, 0, -0.06],
      };
    case 'side_profile':
      return {
        pelvisOffsetY: 0,
        pelvisRot: [0, 1.18, 0],
        torsoRot: [0, 0.08, 0],
        headRot: [-0.02, 0.08, 0],
        leftHipRot: [-0.04, 0, 0],
        rightHipRot: [0.04, 0, 0],
        leftKneeRot: 0.05,
        rightKneeRot: 0,
        leftShoulderRot: [0.04, 0, -0.08],
        rightShoulderRot: [-0.04, 0, 0.08],
        leftElbowRot: [-0.18, 0, 0.04],
        rightElbowRot: [-0.22, 0, -0.04],
      };
    case 'seated':
      return {
        pelvisOffsetY: -0.32,
        pelvisRot: [-0.06, 0.12, 0],
        torsoRot: [0.06, -0.06, 0],
        headRot: [-0.04, -0.04, 0],
        leftHipRot: [-1.42, 0.06, -0.04],
        rightHipRot: [-1.45, -0.06, 0.06],
        leftKneeRot: 1.44,
        rightKneeRot: 1.46,
        leftShoulderRot: [-0.25, 0, -0.12],
        rightShoulderRot: [-0.22, 0, 0.14],
        leftElbowRot: [-0.55, 0, 0.18],
        rightElbowRot: [-0.62, 0, -0.22],
      };
    case 'streetwear':
      return {
        pelvisOffsetY: -0.01,
        pelvisRot: [0.02, -0.18, 0.02],
        torsoRot: [0.04, 0.14, -0.03],
        headRot: [-0.03, 0.1, 0.02],
        leftHipRot: [-0.12, -0.08, -0.05],
        rightHipRot: [0.1, 0.06, 0.06],
        leftKneeRot: 0.14,
        rightKneeRot: 0.06,
        leftShoulderRot: [-0.14, 0, -0.18],
        rightShoulderRot: [0.06, 0, 0.16],
        leftElbowRot: [-0.45, 0, 0.25],
        rightElbowRot: [-0.32, 0, -0.12],
      };
    case 'both_relaxed':
    case 'catalogue':
      return {
        pelvisOffsetY: 0,
        pelvisRot: [0, 0, 0],
        torsoRot: [0, 0, 0],
        headRot: [0, 0, 0],
        leftHipRot: [0, 0, -0.03],
        rightHipRot: [0, 0, 0.03],
        leftKneeRot: 0,
        rightKneeRot: 0,
        leftShoulderRot: [0.02, 0, -0.11],
        rightShoulderRot: [0.02, 0, 0.11],
        leftElbowRot: [-0.14, 0, 0.03],
        rightElbowRot: [-0.14, 0, -0.03],
      };
    case 'natural':
    default:
      return {
        pelvisOffsetY: 0,
        pelvisRot: [0, 0.015, 0],
        torsoRot: [-0.01, 0.01, 0],
        headRot: [-0.01, 0.02, 0],
        leftHipRot: [0, 0, -0.025],
        rightHipRot: [0, 0, 0.025],
        leftKneeRot: 0,
        rightKneeRot: 0,
        leftShoulderRot: [0.02, 0, -0.1],
        rightShoulderRot: [0.02, 0, 0.1],
        leftElbowRot: [-0.18, 0, 0.05],
        rightElbowRot: [-0.18, 0, -0.05],
      };
  }
}

export function applyRigPose(root: THREE.Object3D, poseId: AvatarPoseId): void {
  const spec = getNormalizedPoseSpec(poseId);
  const rig = root.userData?.rig as
    | {
        pelvis?: THREE.Object3D;
        pelvisBaseY?: number;
        torso?: THREE.Object3D;
        head?: THREE.Object3D;
        leftShoulder?: THREE.Object3D;
        rightShoulder?: THREE.Object3D;
        leftElbow?: THREE.Object3D;
        rightElbow?: THREE.Object3D;
        leftHip?: THREE.Object3D;
        rightHip?: THREE.Object3D;
        leftKnee?: THREE.Object3D;
        rightKnee?: THREE.Object3D;
      }
    | undefined;

  if (
    rig?.pelvis &&
    rig.torso &&
    rig.head &&
    rig.leftShoulder &&
    rig.rightShoulder &&
    rig.leftElbow &&
    rig.rightElbow &&
    rig.leftHip &&
    rig.rightHip &&
    rig.leftKnee &&
    rig.rightKnee
  ) {
    const baseY = rig.pelvisBaseY ?? 0.913;
    rig.pelvis.position.set(0, baseY + spec.pelvisOffsetY, 0);
    rig.pelvis.rotation.set(...spec.pelvisRot);
    rig.torso.rotation.set(...spec.torsoRot);
    rig.head.rotation.set(...spec.headRot);
    rig.leftHip.rotation.set(...spec.leftHipRot);
    rig.rightHip.rotation.set(...spec.rightHipRot);
    rig.leftKnee.rotation.set(spec.leftKneeRot, 0, 0);
    rig.rightKnee.rotation.set(spec.rightKneeRot, 0, 0);
    rig.leftShoulder.rotation.set(...spec.leftShoulderRot);
    rig.rightShoulder.rotation.set(...spec.rightShoulderRot);
    rig.leftElbow.rotation.set(...spec.leftElbowRot);
    rig.rightElbow.rotation.set(...spec.rightElbowRot);

    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    if (Number.isFinite(box.min.y)) {
      const parentWorldPos = new THREE.Vector3();
      const targetGroundY = root.parent ? root.parent.getWorldPosition(parentWorldPos).y : 0;
      root.position.y += targetGroundY - box.min.y;
    }
    return;
  }

  // Universal world-space rest-pose-aware retargeting for imported humanoid GLB skeletons
  // (Supports T-pose & A-pose Mixamo, Avaturn, RPM, MetaPerson, VRM, Unreal, CC, Biped — zero twist drift!)
  applyHumanoidGlbPose(root, poseId);
}
