import * as THREE from 'three';
import type { AvatarIdentity, HairStyle } from '../../shared/types';

export const KLADI_HAIR_ROOT_NAME = 'kladi-hair-root';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function createSeededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function buildStrandTube(
  curve: THREE.CatmullRomCurve3,
  radiusAt: (t: number) => [number, number],
  tubularSegs = 12,
  radialSegs = 8
): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(tubularSegs, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const bin = new THREE.Vector3();
  const refA = new THREE.Vector3(0, 0, 1);
  const refB = new THREE.Vector3(1, 0, 0);

  for (let i = 0; i <= tubularSegs; i++) {
    const t = i / tubularSegs;
    curve.getPointAt(t, pt);
    const tang = frames.tangents[i]!;
    const ref = Math.abs(tang.z) < 0.9 ? refA : refB;
    bin.crossVectors(tang, ref).normalize();
    nrm.crossVectors(bin, tang).normalize();

    const [rx, rz] = radiusAt(t);
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      const sx = Math.sin(theta) * rx;
      const sz = Math.cos(theta) * rz;
      positions.push(
        pt.x + bin.x * sx + nrm.x * sz,
        pt.y + bin.y * sx + nrm.y * sz,
        pt.z + bin.z * sx + nrm.z * sz
      );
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

function createWaveRippleBumpTexture(maxAniso = 4): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#7c7c7c';
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x += 2) {
        const dx = x - size * 0.5;
        const dy = y - size * 0.35;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const ripple = Math.sin(dist * 0.42) * 0.5 + 0.5;
        const fine = Math.sin(x * 0.8 + y * 0.2) * 0.08;
        const val = clamp(Math.floor(72 + ripple * 135 + fine * 50), 30, 235);
        ctx.fillStyle = `rgb(${val},${val},${val})`;
        ctx.fillRect(x, y, 2, 1);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a realistic sculpted scalp fade shell with a smooth, rounded occiput/nape contour
 * (no harsh flat horizontal cut across the back of the head).
 */
function buildFadeScalpPad(
  hW: number,
  hH: number,
  hD: number,
  hairlineAdj: number,
  fadeHeight: number,
  profileStyle: 'taper' | 'clean' | 'full',
  mat: THREE.Material,
  coverage = 0.6
): THREE.Mesh {
  const safeCoverage = clamp(coverage, 0.48, 0.68);
  const geo = new THREE.SphereGeometry(0.996, 40, 28, 0, Math.PI * 2, 0, Math.PI * safeCoverage);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const frontCutY = clamp(0.46 + hairlineAdj * -0.12 + fadeHeight * 0.1, 0.28, 0.68);
  const sideLift = profileStyle === 'clean' ? 0.06 : profileStyle === 'taper' ? 0.02 : -0.04;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Smoothly lift forehead hairline on the front (+Z) while curving back down behind ears (-Z)
    const frontFactor = smoothstep(0.05, 0.68, z);
    const backFactor = smoothstep(0.05, -0.65, z);
    const minYForAngle =
      frontFactor * frontCutY +
      (1 - frontFactor - backFactor) * (0.18 + sideLift * 0.6) +
      backFactor * -0.18;

    if (y < minYForAngle) {
      y = minYForAngle + (y - minYForAngle) * 0.16;
      // Tuck lower rim gently inward so the hairline hugs the skull instead of flaring out
      x *= 0.94;
      z *= 0.95;
    }

    // Soften back crown roundness and keep temples snug
    if (Math.abs(x) > 0.78 && z > -0.15 && y < 0.42 + sideLift) {
      x *= 0.96;
    }

    pos.setXYZ(i, x * hW * 1.02, y * hH * 1.02, z * hD * 1.02);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Adds organic micro-coil clusters using InstancedMesh with subtle per-coil color & highlight variation.
 */
function addCoilCloud(
  group: THREE.Group,
  hW: number,
  hH: number,
  hD: number,
  opts: {
    count: number;
    coilRadius: number;
    heightScale: number;
    crownBoost: number;
    minY: number;
    frontClearY: number;
    sideClearY: number;
    parting: 'none' | 'middle' | 'left' | 'right';
    hairColor: string;
    highlightColor?: string;
    highlightsEnabled: boolean;
    curlPattern: number;
    mat: THREE.Material;
    seed?: number;
  }
) {
  const rand = createSeededRand(opts.seed ?? 31415);
  const coilGeo = new THREE.IcosahedronGeometry(opts.coilRadius, 1);
  const cPos = coilGeo.attributes.position as THREE.BufferAttribute;
  const jagged = 0.22 + opts.curlPattern * 0.22;
  for (let i = 0; i < cPos.count; i++) {
    cPos.setXYZ(
      i,
      cPos.getX(i) * (0.88 + jagged * Math.sin(i * 1.7)),
      cPos.getY(i) * (1.02 + jagged * Math.cos(i * 2.1)),
      cPos.getZ(i) * (0.9 + jagged * Math.sin(i * 1.3))
    );
  }
  coilGeo.computeVertexNormals();

  const inst = new THREE.InstancedMesh(coilGeo, opts.mat, opts.count);
  const dummy = new THREE.Object3D();
  const baseCol = new THREE.Color(opts.hairColor);
  const hiCol = new THREE.Color(opts.highlightColor || opts.hairColor);
  const tmpCol = new THREE.Color();

  let placed = 0;
  let attempts = 0;
  while (placed < opts.count && attempts < opts.count * 10) {
    attempts++;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(clamp(rand() * 1.04, 0.01, 1));
    const nx = Math.sin(phi) * Math.cos(theta);
    const ny = Math.cos(phi);
    const nz = Math.sin(phi) * Math.sin(theta);

    if (nz > 0.34 && ny < opts.frontClearY) continue;
    if (ny < opts.minY) continue;
    if (Math.abs(nx) > 0.82 && ny < opts.sideClearY) continue;

    // Optional parting line
    if (opts.parting === 'middle' && Math.abs(nx) < 0.065 && ny > 0.7 && nz > -0.1) continue;
    if (opts.parting === 'left' && Math.abs(nx - 0.26) < 0.06 && ny > 0.65 && nz > -0.1) continue;
    if (opts.parting === 'right' && Math.abs(nx + 0.26) < 0.06 && ny > 0.65 && nz > -0.1) continue;

    const crownLift = smoothstep(0.42, 0.96, ny) * opts.crownBoost;
    const radScale = 1.0 + (rand() * 0.13 - 0.02);
    const px = nx * hW * radScale;
    const py = ny * hH * opts.heightScale + crownLift + rand() * 0.009;
    const pz = nz * hD * radScale - 0.006;

    dummy.position.set(px, py, pz);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    const sc = 0.72 + rand() * 0.56;
    dummy.scale.set(sc, sc * (0.85 + rand() * 0.35), sc);
    dummy.updateMatrix();
    inst.setMatrixAt(placed, dummy.matrix);

    const isHighlight = opts.highlightsEnabled && rand() < 0.22;
    if (isHighlight) {
      tmpCol.copy(baseCol).lerp(hiCol, 0.55 + rand() * 0.35);
    } else {
      tmpCol.copy(baseCol).offsetHSL(0, 0, (rand() - 0.5) * 0.075);
    }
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
}

/**
 * Adds curved tapered braids, twists, or locs radiating from crown/parting.
 */
function addHangingStrands(
  group: THREE.Group,
  hW: number,
  hH: number,
  hD: number,
  opts: {
    count: number;
    dropBase: number;
    thickness: number;
    waveAmp: number;
    twistFreq: number;
    parting: 'none' | 'middle' | 'left' | 'right';
    mainMat: THREE.Material;
    highlightMat?: THREE.Material;
    highlightsEnabled: boolean;
    skipFrontArc: number; // cos(theta) threshold to keep face unobstructed
    backBias?: boolean;
    ringMode?: 'crown' | 'twotier' | 'cornrow_ends';
    seed?: number;
  }
) {
  const rand = createSeededRand(opts.seed ?? 99123);
  const useTwoTier = opts.ringMode !== 'cornrow_ends';
  const count = opts.count;

  for (let i = 0; i < count; i++) {
    const isOuter = useTwoTier && i >= Math.floor(count * 0.44);
    const groupIdx = isOuter ? i - Math.floor(count * 0.44) : i;
    const groupTotal = isOuter ? count - Math.floor(count * 0.44) : Math.floor(count * 0.44);
    const frac = groupTotal > 0 ? groupIdx / groupTotal : 0;

    let angle: number;
    if (opts.ringMode === 'cornrow_ends') {
      // Cluster tightly across the nape & back shoulders
      angle = Math.PI * 0.62 + frac * Math.PI * 0.76;
    } else {
      angle = frac * Math.PI * 2 + (isOuter ? 0.24 : 0.08);
    }

    const sinA = Math.sin(angle);
    const cosA = Math.cos(angle);

    // Keep eyes/nose clear
    if (cosA > opts.skipFrontArc) continue;
    if (opts.backBias && cosA > 0.1) continue;

    let partShiftX = 0;
    if (opts.parting === 'left') partShiftX = 0.016;
    else if (opts.parting === 'right') partShiftX = -0.016;

    const rootR = opts.ringMode === 'cornrow_ends' ? 0.86 : isOuter ? 0.84 : 0.46;
    const rx = sinA * hW * rootR + (isOuter ? 0 : partShiftX * 0.35);
    const ry = opts.ringMode === 'cornrow_ends' ? hH * 0.44 : hH * (isOuter ? 0.72 : 0.94);
    const rz = cosA * hD * rootR;

    const dropLen = opts.dropBase * (0.86 + rand() * 0.26);
    const skullClear = hW * 1.08;
    const shoulderPush = 0.028 + rand() * 0.022;
    const pts: THREE.Vector3[] = [];
    const segs = 7;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      // Curve smoothly over the rounded cranium first, then drape down naturally past shoulders
      const arch = Math.sin(Math.min(1, t * 2.2) * (Math.PI * 0.5));
      const drape = Math.pow(t, 1.35);
      const sway = Math.sin(t * Math.PI * opts.twistFreq + i * 0.95) * opts.waveAmp * t;
      const radialTargetX = sinA * (skullClear + shoulderPush * Math.max(0, t - 0.38));
      const radialTargetZ = cosA * (hD * 1.08 + shoulderPush * 0.75 * Math.max(0, t - 0.35)) - (cosA < 0 ? 0.028 * t : 0);

      const outX = THREE.MathUtils.lerp(rx, radialTargetX, arch * 0.92) + sway;
      const outY = ry - dropLen * drape;
      const outZ = THREE.MathUtils.lerp(rz, radialTargetZ, arch * 0.92) + (cosA > 0 ? 0.014 * Math.sin(t * Math.PI) : -0.014 * t);
      pts.push(new THREE.Vector3(outX, outY, outZ));
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = buildStrandTube(
      curve,
      (t) => {
        const pulse = opts.twistFreq > 1.8 ? 1 + Math.sin(t * 28) * 0.14 : 1;
        // Softly round and close the tip so strands never look like open-cut pipes
        const tipTaper = t > 0.86 ? Math.max(0.18, 1 - Math.pow((t - 0.86) / 0.14, 1.4) * 0.82) : 1;
        const r = opts.thickness * (1 - t * 0.18) * pulse * tipTaper;
        return [r, r * 0.94];
      },
      14,
      8
    );
    const useHi = opts.highlightsEnabled && opts.highlightMat && i % 4 === 1;
    const mesh = new THREE.Mesh(geo, useHi ? opts.highlightMat! : opts.mainMat);
    mesh.castShadow = true;
    group.add(mesh);
  }
}

/**
 * Adds crisp straight-back scalp cornrow braids showing natural scalp rows underneath.
 */
function addCornrowScalpRows(
  group: THREE.Group,
  hW: number,
  hH: number,
  hD: number,
  rowCount: number,
  hairMat: THREE.Material,
  highlightMat: THREE.Material | undefined,
  highlightsEnabled: boolean,
  withNapeTail: boolean,
  lengthScale: number
) {
  for (let i = 0; i < rowCount; i++) {
    const frac = rowCount > 1 ? i / (rowCount - 1) : 0.5;
    const lat = (frac - 0.5) * 1.48; // -0.74 to +0.74
    const maxLat = Math.sqrt(Math.max(0.08, 1 - lat * lat));
    const pts: THREE.Vector3[] = [];
    const steps = 8;

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const phi = t * Math.PI * (withNapeTail ? 0.88 : 0.78);
      const y = Math.cos(phi * 0.88 + 0.15) * hH * 1.03;
      const z = (Math.cos(t * Math.PI) * 0.78 - 0.08) * hD * maxLat * 1.08;
      const x = lat * hW * (0.94 + Math.sin(t * Math.PI) * 0.09);
      pts.push(new THREE.Vector3(x, Math.max(-hH * 0.18, y), z - 0.008));
    }
    if (withNapeTail) {
      const last = pts[pts.length - 1]!;
      const tailLen = 0.24 * lengthScale;
      pts.push(new THREE.Vector3(last.x * 1.02, last.y - tailLen * 0.5, last.z - 0.018));
      pts.push(new THREE.Vector3(last.x * 1.05, last.y - tailLen, last.z - 0.025));
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = buildStrandTube(
      curve,
      (t) => {
        const ridge = 1 + Math.sin(t * 42) * 0.16;
        const r = 0.0068 * ridge * (withNapeTail && t > 0.7 ? 0.88 : 1);
        return [r * 1.15, r * 0.82];
      },
      22,
      8
    );
    const mat = highlightsEnabled && highlightMat && i % 3 === 1 ? highlightMat : hairMat;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    group.add(mesh);
  }
}

/**
 * Adds smooth layered swept hair ribbons for bobs, straight hair, waves, layered, slick back, mullet, pixie.
 */
function addHairRibbons(
  group: THREE.Group,
  hW: number,
  hH: number,
  hD: number,
  opts: {
    ribbons: number;
    arcStart: number;
    arcSpan: number;
    dropBase: number;
    ribbonWidth: number;
    waveAmp: number;
    waveFreq: number;
    tuckEndsInward?: boolean;
    flareBottom?: number;
    parting: 'none' | 'middle' | 'left' | 'right';
    hairMat: THREE.Material;
    highlightMat?: THREE.Material;
    highlightsEnabled: boolean;
    backOnly?: boolean;
    seed?: number;
  }
) {
  const rand = createSeededRand(opts.seed ?? 55119);
  const { ribbons } = opts;

  for (let i = 0; i < ribbons; i++) {
    const frac = ribbons > 1 ? i / (ribbons - 1) : 0.5;
    const angle = opts.arcStart + frac * opts.arcSpan;
    const sx = Math.sin(angle);
    const cz = Math.cos(angle);
    if (opts.backOnly && cz > 0.15) continue;

    // Subtle lift separation at parting line
    const partBias =
      opts.parting === 'middle'
        ? 0.006 * (1 - Math.min(1, Math.abs(sx) * 2))
        : opts.parting === 'left'
        ? sx > 0.2 ? 0.004 : 0
        : opts.parting === 'right'
        ? sx < -0.2 ? 0.004 : 0
        : 0;

    const rx = sx * hW * 1.045;
    const rz = cz * hD * 1.045 - 0.008;
    const drop = opts.dropBase * (0.94 + rand() * 0.12);
    const pts: THREE.Vector3[] = [];
    const steps = 6;

    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const waveX = Math.sin(t * Math.PI * opts.waveFreq + i * 0.65) * opts.waveAmp * t;
      const waveZ = Math.cos(t * Math.PI * opts.waveFreq + i * 0.65) * opts.waveAmp * 0.55 * t;
      const flare = (opts.flareBottom ?? 0.022) * t;
      const tuck = opts.tuckEndsInward && t > 0.65 ? -Math.pow((t - 0.65) / 0.35, 1.8) * 0.028 : 0;

      pts.push(
        new THREE.Vector3(
          rx + sx * (flare + tuck) + waveX,
          hH * 0.78 + partBias - drop * t,
          rz + cz * (0.02 + tuck) - 0.012 * t + waveZ
        )
      );
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = buildStrandTube(
      curve,
      (t) => [
        opts.ribbonWidth * (1 - t * 0.24),
        opts.ribbonWidth * 0.52 * (1 - t * 0.18),
      ],
      14,
      8
    );
    const useHi = opts.highlightsEnabled && opts.highlightMat && i % 5 === 2;
    const mesh = new THREE.Mesh(geo, useHi ? opts.highlightMat! : opts.hairMat);
    mesh.castShadow = true;
    group.add(mesh);
  }
}

/**
 * Adds a smooth sculpted base volume cap matching the parting style and hairline.
 */
function addBaseHairCap(
  group: THREE.Group,
  hW: number,
  hH: number,
  hD: number,
  hairlineAdj: number,
  parting: 'none' | 'middle' | 'left' | 'right',
  volume: number,
  mat: THREE.Material,
  skinMat: THREE.Material,
  opts?: { liftTop?: number; sweepBack?: boolean }
) {
  const capGeo = new THREE.SphereGeometry(1.032, 40, 28, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const pos = capGeo.attributes.position as THREE.BufferAttribute;
  const frontY = clamp(0.5 + hairlineAdj * -0.14, 0.34, 0.68);
  const lift = opts?.liftTop ?? 0.04;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    if (z > 0.3 && y < frontY) {
      y = frontY + (y - frontY) * 0.12;
    }

    // Subtle organic part groove
    let groove = 0;
    if (parting === 'middle') {
      groove = Math.exp(-Math.pow(x / 0.075, 2)) * smoothstep(0.35, 0.9, y) * 0.045;
    } else if (parting === 'left') {
      groove = Math.exp(-Math.pow((x - 0.28) / 0.075, 2)) * smoothstep(0.3, 0.85, y) * 0.042;
    } else if (parting === 'right') {
      groove = Math.exp(-Math.pow((x + 0.28) / 0.075, 2)) * smoothstep(0.3, 0.85, y) * 0.042;
    }

    const sweep = opts?.sweepBack ? smoothstep(0.4, 1.0, y) * 0.05 : 0;
    const crownVol = 1 + (volume - 1) * 0.14;
    pos.setXYZ(
      i,
      x * hW * 1.035 * crownVol,
      (y + lift - groove + sweep * 0.4) * hH * 1.03,
      z * hD * 1.035 - 0.007 - sweep * 0.015
    );
  }
  capGeo.computeVertexNormals();
  const cap = new THREE.Mesh(capGeo, mat);
  cap.castShadow = true;
  cap.receiveShadow = true;
  group.add(cap);

  // Subtle natural scalp part line strip
  if (parting !== 'none') {
    const px = parting === 'middle' ? 0 : parting === 'left' ? hW * 0.28 : -hW * 0.28;
    const partCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px, hH * 0.72, hD * 0.76),
      new THREE.Vector3(px, hH * 0.99, hD * 0.26),
      new THREE.Vector3(px, hH * 0.96, -hD * 0.28),
    ]);
    const partLine = new THREE.Mesh(new THREE.TubeGeometry(partCurve, 14, 0.0022, 6, false), skinMat);
    group.add(partLine);
  }
}

/**
 * Full KLADI Hair Studio 3D builder rendering EVERY hairstyle in HairStyle directly onto the 3D head.
 * Root group is strictly named `kladi-hair-root` for instant hot-swapping without rebuilding the body.
 */
export function buildHairStudioMesh(
  identity: AvatarIdentity,
  hairMat: THREE.MeshPhysicalMaterial,
  skinMat: THREE.Material,
  maxAniso = 4
): THREE.Group {
  const group = new THREE.Group();
  group.name = KLADI_HAIR_ROOT_NAME;

  const { hair, face, skin } = identity;
  const style: HairStyle = hair.style;
  if (style === 'bald') return group;

  const hW = 0.088 * (1 + face.headWidth * 0.09);
  const hH = 0.121 * (1 + face.headHeight * 0.07 + face.faceLength * 0.05);
  const hD = 0.105 * (1 + face.foreheadSize * 0.04);

  const density = clamp(hair.density ?? 1.0, 0.35, 1.5);
  const curlPattern = clamp(hair.curlPattern ?? 0.65, 0, 1);
  const parting = hair.parting ?? 'none';
  const fadeHeight = clamp(hair.fadeHeight ?? 0.45, 0, 1);
  const profileStyle = hair.profileStyle ?? 'taper';
  const highlightsEnabled = Boolean(hair.highlightsEnabled);
  const highlightHex = hair.highlightColorHex || '#B9884B';
  const lenScale = clamp(hair.length, 0.45, 1.75);
  const volScale = clamp(hair.volume, 0.5, 1.6);

  // Use a natural dark hairline root shade derived from hair color (avoids mismatched brown skin slab on light/dark GLBs)
  const hairBaseCol = new THREE.Color(hair.colorHex);
  const fadeRootCol = hairBaseCol.clone().lerp(new THREE.Color('#2E2824'), 0.24);
  const fadeMat = new THREE.MeshStandardMaterial({
    color: fadeRootCol,
    roughness: 0.94,
    metalness: 0.0,
    bumpMap: hairMat.bumpMap,
    bumpScale: 0.0055,
  });

  const highlightMat = highlightsEnabled
    ? hairMat.clone()
    : undefined;
  if (highlightMat) {
    highlightMat.color = new THREE.Color(highlightHex);
    highlightMat.sheenColor = new THREE.Color(highlightHex).lerp(new THREE.Color('#FFF4DF'), 0.4);
  }

  // Keep short/coily/loc styles richly matte so they never look like shiny plastic helmets
  hairMat.roughness =
    hair.texture === 'coily'
      ? 0.92
      : hair.texture === 'curly'
      ? 0.84
      : hair.texture === 'wavy'
      ? 0.68
      : 0.54;
  hairMat.metalness = 0.02;
  hairMat.sheen = 0.24;

  // ---------------------------------------------------------------------------
  // 1) Fades, Buzz, Crew, Short/Full Afro, Curly Top
  // ---------------------------------------------------------------------------
  if (
    style === 'afro_full' ||
    style === 'afro_short' ||
    style === 'low_fade' ||
    style === 'mid_fade' ||
    style === 'high_fade' ||
    style === 'skin_fade' ||
    style === 'taper_fade' ||
    style === 'buzz_fade' ||
    style === 'crew_cut' ||
    style === 'curly_top'
  ) {
    const isFull = style === 'afro_full';
    const isBuzz = style === 'buzz_fade' || style === 'skin_fade';
    const isCrew = style === 'crew_cut';
    const isCurlyTop = style === 'curly_top';
    const isSkinFade = style === 'skin_fade';

    // Keep scalp pad subtle on skin fades, fuller on afros
    group.add(
      buildFadeScalpPad(
        hW,
        hH,
        hD,
        hair.hairline,
        isFull ? 0.05 : isSkinFade ? Math.max(0.75, fadeHeight) : fadeHeight,
        isFull ? 'full' : profileStyle,
        fadeMat,
        isFull ? 0.54 : isSkinFade ? 0.41 : 0.48
      )
    );

    const baseCount = isFull ? 680 : isBuzz ? 300 : isCrew ? 340 : isCurlyTop ? 460 : 470;
    const count = Math.round(clamp(baseCount * density, 140, 920));
    const minY = isFull ? 0.14 : isCurlyTop ? 0.52 : clamp(0.32 + fadeHeight * 0.3, 0.25, 0.64);
    const frontClearY = clamp(0.5 + hair.hairline * -0.14 + (isBuzz ? 0.08 : 0.02), 0.36, 0.68);

    addCoilCloud(group, hW, hH, hD, {
      count,
      coilRadius: isFull ? 0.017 : isBuzz ? 0.0072 : isCrew ? 0.0086 : isCurlyTop ? 0.014 : 0.0115,
      heightScale: (isFull ? 1.04 : 1.0) * (0.94 + volScale * 0.08),
      crownBoost: (isFull ? 0.036 : isBuzz ? 0.004 : isCrew ? 0.012 : isCurlyTop ? 0.03 : 0.022) * lenScale,
      minY,
      frontClearY,
      sideClearY: clamp(0.46 + fadeHeight * 0.24, 0.34, 0.72),
      parting,
      hairColor: hair.colorHex,
      highlightColor: highlightHex,
      highlightsEnabled,
      curlPattern,
      mat: hairMat,
      seed: 31415 + style.length * 17,
    });
    return group;
  }

  // ---------------------------------------------------------------------------
  // 2) 360 Waves (rippled directional wave texture cap)
  // ---------------------------------------------------------------------------
  if (style === 'waves_360') {
    const waveBump = createWaveRippleBumpTexture(maxAniso);
    const waveMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hair.colorHex),
      bumpMap: waveBump,
      bumpScale: 0.0065,
      roughness: 0.36,
      metalness: 0.08,
      sheen: 0.72,
      sheenColor: new THREE.Color(highlightsEnabled ? highlightHex : '#7E6B5A'),
      sheenRoughness: 0.42,
      clearcoat: 0.22,
      clearcoatRoughness: 0.38,
    });
    group.add(
      buildFadeScalpPad(hW * 1.008, hH * 1.008, hD * 1.008, hair.hairline, fadeHeight * 0.65, profileStyle, waveMat, 0.5)
    );
    return group;
  }

  // ---------------------------------------------------------------------------
  // 3) French Crop / Textured Crop / Textured Fringe
  // ---------------------------------------------------------------------------
  if (style === 'french_crop' || style === 'textured_crop' || style === 'textured_fringe') {
    group.add(buildFadeScalpPad(hW, hH, hD, hair.hairline, fadeHeight, profileStyle, fadeMat, 0.48));
    addBaseHairCap(group, hW * 0.96, hH * 0.98, hD * 0.96, hair.hairline, 'none', volScale * 0.95, hairMat, skinMat, {
      liftTop: 0.055,
    });
    const isBlunt = style === 'french_crop';
    const fringeCount = style === 'textured_fringe' ? 20 : 16;
    const rand = createSeededRand(7021);
    for (let i = 0; i < fringeCount; i++) {
      const frac = i / (fringeCount - 1);
      const lat = (frac - 0.5) * 1.38;
      const sx = Math.sin(lat * 0.85);
      const drop = (style === 'textured_fringe' ? 0.068 : 0.048) * lenScale * (isBlunt ? 1 : 0.8 + rand() * 0.35);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx * hW * 0.55, hH * 0.94, hD * 0.2),
        new THREE.Vector3(sx * hW * 0.82, hH * 0.84, hD * 0.88),
        new THREE.Vector3(sx * hW * 0.86 + (rand() - 0.5) * 0.008, hH * 0.82 - drop, hD * 1.03),
      ]);
      const mesh = new THREE.Mesh(
        buildStrandTube(curve, (t) => [0.0095 * (1 - t * 0.35), 0.0058], 10, 6),
        highlightsEnabled && highlightMat && i % 4 === 1 ? highlightMat : hairMat
      );
      mesh.castShadow = true;
      group.add(mesh);
    }
    return group;
  }

  // ---------------------------------------------------------------------------
  // 4) Cornrows (Men & Women)
  // ---------------------------------------------------------------------------
  if (style === 'cornrows' || style === 'cornrows_women') {
    const isWomen = style === 'cornrows_women';
    const scalpMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(skin.colorHex).lerp(new THREE.Color(hair.colorHex), 0.28),
      roughness: 0.88,
    });
    group.add(buildFadeScalpPad(hW * 0.995, hH * 0.995, hD * 0.995, hair.hairline, 0.05, 'full', scalpMat, 0.52));
    addCornrowScalpRows(
      group,
      hW,
      hH,
      hD,
      isWomen ? 9 : 7,
      hairMat,
      highlightMat,
      highlightsEnabled,
      isWomen,
      lenScale
    );
    return group;
  }

  // ---------------------------------------------------------------------------
  // 5) Locs, Twists, Two-Strand Twists, Box & Knotless Braids
  // ---------------------------------------------------------------------------
  if (
    style === 'taper_locs' ||
    style === 'starter_locs' ||
    style === 'short_dreadlocks' ||
    style === 'long_dreadlocks' ||
    style === 'locs_women' ||
    style === 'twists' ||
    style === 'two_strand_twists' ||
    style === 'box_braids' ||
    style === 'knotless_braids'
  ) {
    const isBraids = style === 'box_braids' || style === 'knotless_braids';
    const isLong = style === 'long_dreadlocks' || style === 'locs_women' || isBraids;
    const isShort = style === 'starter_locs' || style === 'twists';
    const hasFade = style === 'taper_locs' || style === 'starter_locs' || style === 'twists' || style === 'two_strand_twists';

    group.add(
      buildFadeScalpPad(
        hW,
        hH,
        hD,
        hair.hairline,
        hasFade ? fadeHeight : 0.04,
        hasFade ? profileStyle : 'full',
        fadeMat,
        0.52
      )
    );

    const rawCount = isBraids ? 38 : style === 'locs_women' ? 32 : style === 'long_dreadlocks' ? 30 : 24;
    addHangingStrands(group, hW, hH, hD, {
      count: Math.round(clamp(rawCount * density, 14, 52)),
      dropBase: (isLong ? 0.28 : isShort ? 0.1 : 0.165) * lenScale,
      thickness: isBraids ? 0.0068 : style === 'two_strand_twists' ? 0.0085 : 0.0082,
      waveAmp: isBraids ? 0.008 : 0.011,
      twistFreq: style === 'twists' || style === 'two_strand_twists' ? 3.2 : 1.6,
      parting,
      mainMat: hairMat,
      highlightMat,
      highlightsEnabled,
      skipFrontArc: isBraids ? 0.62 : 0.72,
      seed: 4411 + style.length * 29,
    });
    return group;
  }

  // ---------------------------------------------------------------------------
  // 6) Twist-Outs / Natural Curls / Curly Shag / Shoulder-Length Curls
  // ---------------------------------------------------------------------------
  if (style === 'twist_outs' || style === 'natural_curls' || style === 'curly_shag' || style === 'shoulder_length') {
    const isShag = style === 'curly_shag';
    const isShoulder = style === 'shoulder_length';
    group.add(buildFadeScalpPad(hW, hH, hD, hair.hairline, 0.04, 'full', fadeMat, 0.54));

    addCoilCloud(group, hW, hH, hD, {
      count: Math.round(clamp((isShag ? 340 : 420) * density, 160, 620)),
      coilRadius: isShag ? 0.014 : 0.0155,
      heightScale: 1.03 * (0.94 + volScale * 0.08),
      crownBoost: 0.024,
      minY: isShag ? 0.24 : 0.16,
      frontClearY: 0.5,
      sideClearY: 0.25,
      parting,
      hairColor: hair.colorHex,
      highlightColor: highlightHex,
      highlightsEnabled,
      curlPattern,
      mat: hairMat,
      seed: 6188 + style.length * 13,
    });

    addHairRibbons(group, hW, hH, hD, {
      ribbons: Math.round(clamp(26 * density, 14, 38)),
      arcStart: Math.PI * 0.24,
      arcSpan: Math.PI * 1.52,
      dropBase: (isShoulder ? 0.24 : isShag ? 0.18 : 0.25) * lenScale,
      ribbonWidth: 0.016 * (0.9 + volScale * 0.12),
      waveAmp: 0.018 + curlPattern * 0.01,
      waveFreq: 3.4,
      flareBottom: 0.042,
      parting,
      hairMat,
      highlightMat,
      highlightsEnabled,
      seed: 6190,
    });
    return group;
  }

  // ---------------------------------------------------------------------------
  // 7) High Ponytail / Sleek Bun / Protective Updo
  // ---------------------------------------------------------------------------
  if (style === 'ponytail_high' || style === 'sleek_bun' || style === 'protective_updo') {
    addBaseHairCap(group, hW, hH, hD, hair.hairline, parting, volScale * 0.92, hairMat, skinMat, {
      liftTop: 0.032,
      sweepBack: true,
    });

    const tieMat = new THREE.MeshStandardMaterial({ color: '#1B231F', roughness: 0.55, metalness: 0.25 });

    if (style === 'sleek_bun') {
      const bunTie = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0055, 8, 22), tieMat);
      bunTie.position.set(0, 0.056, -hD * 0.98);
      group.add(bunTie);

      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.052 * volScale, 24, 18), hairMat);
      bun.position.set(0, 0.058, -hD * 1.16);
      bun.scale.set(1.12, 0.94, 0.88);
      bun.castShadow = true;
      group.add(bun);
    } else if (style === 'protective_updo') {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.006, 8, 24), tieMat);
      band.position.set(0, hH * 0.86, -0.02);
      band.rotation.x = Math.PI / 2 - 0.3;
      group.add(band);

      addCoilCloud(group, hW * 0.72, hH * 0.58, hD * 0.72, {
        count: Math.round(clamp(220 * density, 100, 320)),
        coilRadius: 0.014,
        heightScale: 1.0,
        crownBoost: 0.04,
        minY: 0.3,
        frontClearY: 0.1,
        sideClearY: 0.1,
        parting: 'none',
        hairColor: hair.colorHex,
        highlightColor: highlightHex,
        highlightsEnabled,
        curlPattern,
        mat: hairMat,
        seed: 8821,
      });
      group.children[group.children.length - 1]!.position.set(0, hH * 0.78, -0.028);
    } else {
      // High Ponytail cascading smoothly behind head
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.006, 8, 20), tieMat);
      tie.position.set(0, hH * 0.68, -hD * 0.96);
      tie.rotation.x = 0.45;
      group.add(tie);

      const tailCount = 14;
      const rand = createSeededRand(7412);
      for (let i = 0; i < tailCount; i++) {
        const spread = (i / (tailCount - 1) - 0.5) * 0.065;
        const drop = (0.28 + rand() * 0.06) * lenScale;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(spread * 0.35, hH * 0.68, -hD * 0.98),
          new THREE.Vector3(spread * 0.85, hH * 0.58, -hD * 1.48),
          new THREE.Vector3(spread * 1.18, hH * 0.32 - drop * 0.45, -hD * 1.62),
          new THREE.Vector3(spread * 1.32, hH * 0.25 - drop, -hD * 1.5),
        ]);
        const strand = new THREE.Mesh(
          buildStrandTube(curve, (t) => [0.014 * (1 - t * 0.42), 0.011 * (1 - t * 0.35)], 14, 7),
          highlightsEnabled && highlightMat && i % 3 === 1 ? highlightMat : hairMat
        );
        strand.castShadow = true;
        group.add(strand);
      }
    }
    return group;
  }

  // ---------------------------------------------------------------------------
  // 8) Slick Back, Middle Part, Side Part, Mullet, Pixie Cut
  // ---------------------------------------------------------------------------
  if (style === 'slick_back' || style === 'middle_part' || style === 'side_part' || style === 'mullet' || style === 'pixie_cut') {
    const effPart =
      style === 'middle_part'
        ? 'middle'
        : style === 'side_part'
        ? parting === 'none'
          ? 'left'
          : parting
        : style === 'pixie_cut'
        ? 'left'
        : parting;

    const isMullet = style === 'mullet';
    const isPixie = style === 'pixie_cut';
    if (isMullet || style === 'slick_back' || isPixie) {
      group.add(buildFadeScalpPad(hW, hH, hD, hair.hairline, fadeHeight * 0.7, profileStyle, fadeMat, 0.48));
    }

    addBaseHairCap(group, hW, hH, hD, hair.hairline, effPart, volScale, hairMat, skinMat, {
      liftTop: style === 'slick_back' ? 0.052 : 0.04,
      sweepBack: style === 'slick_back',
    });

    if (style === 'slick_back') {
      // Distinct combed-back volume ribbons
      for (let i = 0; i < 14; i++) {
        const lat = (i / 13 - 0.5) * 1.25;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(lat * hW * 0.65, hH * 0.88, hD * 0.65),
          new THREE.Vector3(lat * hW * 0.72, hH * 1.07, 0),
          new THREE.Vector3(lat * hW * 0.78, hH * 0.72, -hD * 0.96),
          new THREE.Vector3(lat * hW * 0.74, hH * 0.25, -hD * 1.04),
        ]);
        group.add(
          new THREE.Mesh(
            buildStrandTube(curve, (t) => [0.0085, 0.0055 * (1 - t * 0.15)], 14, 6),
            highlightsEnabled && highlightMat && i % 4 === 1 ? highlightMat : hairMat
          )
        );
      }
    } else if (isMullet) {
      // Flowing back tail
      addHairRibbons(group, hW, hH, hD, {
        ribbons: 16,
        arcStart: Math.PI * 0.58,
        arcSpan: Math.PI * 0.84,
        dropBase: 0.21 * lenScale,
        ribbonWidth: 0.014,
        waveAmp: 0.016,
        waveFreq: 2.8,
        flareBottom: 0.036,
        parting: 'none',
        hairMat,
        highlightMat,
        highlightsEnabled,
        backOnly: true,
        seed: 5112,
      });
    } else if (style === 'middle_part') {
      // Curtain bangs framing both temples
      addHairRibbons(group, hW, hH, hD, {
        ribbons: 16,
        arcStart: Math.PI * 0.22,
        arcSpan: Math.PI * 1.56,
        dropBase: 0.14 * lenScale,
        ribbonWidth: 0.014,
        waveAmp: 0.008,
        waveFreq: 1.8,
        tuckEndsInward: true,
        parting: 'middle',
        hairMat,
        highlightMat,
        highlightsEnabled,
        seed: 5190,
      });
    } else if (isPixie) {
      addHairRibbons(group, hW, hH, hD, {
        ribbons: 14,
        arcStart: Math.PI * 0.28,
        arcSpan: Math.PI * 1.44,
        dropBase: 0.095 * lenScale,
        ribbonWidth: 0.013,
        waveAmp: 0.006,
        waveFreq: 1.6,
        tuckEndsInward: true,
        parting: effPart,
        hairMat,
        highlightMat,
        highlightsEnabled,
        seed: 5204,
      });
    }
    return group;
  }

  // ---------------------------------------------------------------------------
  // 9) Sleek Bob / Wavy Bob / Straight Hair / Long Waves / Layered Hair
  // ---------------------------------------------------------------------------
  const isBob = style === 'bob_sleek' || style === 'wavy_bob';
  const isStraight = style === 'long_straight' || style === 'bob_sleek';
  const isLayered = style === 'layered_hair';

  addBaseHairCap(group, hW, hH, hD, hair.hairline, parting === 'none' ? 'middle' : parting, volScale, hairMat, skinMat);
  addHairRibbons(group, hW, hH, hD, {
    ribbons: Math.round(clamp((isLayered ? 32 : 28) * density, 16, 40)),
    arcStart: Math.PI * 0.24,
    arcSpan: Math.PI * 1.52,
    dropBase: (isBob ? 0.185 : isLayered ? 0.295 : 0.325) * lenScale,
    ribbonWidth: 0.0165 * (0.9 + volScale * 0.1),
    waveAmp: isStraight ? 0.004 : isLayered ? 0.017 : 0.015,
    waveFreq: isStraight ? 1.2 : 2.6,
    tuckEndsInward: style === 'bob_sleek',
    flareBottom: isLayered ? 0.036 : 0.022,
    parting: parting === 'none' ? 'middle' : parting,
    hairMat,
    highlightMat,
    highlightsEnabled,
    seed: 9012 + style.length * 7,
  });

  return group;
}

/**
 * Anchors a KLADI Hair Studio mesh onto an imported MetaPerson/Avaturn/Mixamo/VRM/UE/Blender GLB character's
 * head bone (or crown fallback). Removes ALL previous KLADI hair nodes before attaching to prevent stacking.
 */
export function attachHairToGlbModel(modelRoot: THREE.Object3D, hairGroup: THREE.Group): THREE.Object3D | null {
  modelRoot.updateMatrixWorld(true);

  // Clean up any pre-existing KLADI hair nodes across the whole hierarchy
  const staleNodes: THREE.Object3D[] = [];
  modelRoot.traverse((obj) => {
    if (obj.name === KLADI_HAIR_ROOT_NAME || obj.userData?.['kladi-hair-attachment'] === true) {
      staleNodes.push(obj);
    }
  });
  for (const stale of staleNodes) {
    stale.parent?.remove(stale);
  }

  let headBone: THREE.Object3D | null = null;
  modelRoot.traverse((obj) => {
    if (headBone) return;
    if (obj.name === KLADI_HAIR_ROOT_NAME || obj.userData?.['kladi-hair-attachment'] === true) return;
    const raw = (obj.name || '').trim();
    const norm = raw
      .replace(/^mixamorig\d*:?/i, '')
      .replace(/^cc_base_/i, '')
      .replace(/^j_bip_c_/i, '')
      .replace(/^bip0*\d+[\s_:-]*/i, '')
      .toLowerCase();
    if (/^head(_?0?1|_?bone)?$/i.test(norm) || (/head/.test(norm) && !/top|end|hair|eye|jaw/.test(norm) && (obj as THREE.Bone).isBone)) {
      headBone = obj;
    }
  });

  const overallBox = new THREE.Box3().setFromObject(modelRoot);
  const overallSize = overallBox.getSize(new THREE.Vector3());
  const avatarHeight = overallSize.y > 0.1 ? overallSize.y : 1.76;
  const headCenter = new THREE.Vector3();
  let hairScale = avatarHeight / 1.76;

  // Measure actual head mesh bounds when present so wigs center cleanly front-to-back & side-to-side
  const headMeshBox = new THREE.Box3();
  modelRoot.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.userData?.['kladi-hair-attachment'] || mesh.name === KLADI_HAIR_ROOT_NAME) return;
    const mn = (mesh.name || '').toLowerCase();
    if (/head|cranium|skull|face/.test(mn) && !/hair|eye|brow|lash|teeth|tongue|glass|hat/.test(mn)) {
      headMeshBox.expandByObject(mesh);
    }
  });

  if (!headMeshBox.isEmpty()) {
    const hSize = headMeshBox.getSize(new THREE.Vector3());
    headMeshBox.getCenter(headCenter);
    // Align crown vertical anchor slightly above head midpoint (forehead/cranium)
    headCenter.y = headMeshBox.max.y - hSize.y * 0.44;
    hairScale = clamp(hSize.x / 0.178, 0.75, 1.45);
  } else if (headBone) {
    (headBone as THREE.Object3D).getWorldPosition(headCenter);
    // Center slightly forward & higher from neck/head pivot to hug the real cranium
    const modelCenter = overallBox.getCenter(new THREE.Vector3());
    headCenter.y += avatarHeight * 0.052;
    headCenter.z = THREE.MathUtils.lerp(headCenter.z, modelCenter.z, 0.35);
  } else {
    overallBox.getCenter(headCenter);
    headCenter.y = overallBox.max.y - avatarHeight * 0.068;
  }

  const parent = headBone || modelRoot;
  parent.updateMatrixWorld(true);
  const localPos = headCenter.clone();
  parent.worldToLocal(localPos);

  hairGroup.name = KLADI_HAIR_ROOT_NAME;
  hairGroup.userData['kladi-hair-attachment'] = true;
  hairGroup.position.copy(localPos);
  if (parent === modelRoot) {
    hairGroup.scale.setScalar(hairScale);
  } else {
    const worldScale = new THREE.Vector3();
    parent.getWorldScale(worldScale);
    const invX = worldScale.x > 0.001 ? hairScale / worldScale.x : hairScale;
    const invY = worldScale.y > 0.001 ? hairScale / worldScale.y : hairScale;
    const invZ = worldScale.z > 0.001 ? hairScale / worldScale.z : hairScale;
    hairGroup.scale.set(invX, invY, invZ);
  }

  parent.add(hairGroup);
  return parent;
}
