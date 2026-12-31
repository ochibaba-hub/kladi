import * as THREE from 'three';
import type { ClothingSize, GarmentFitEase } from '../../shared/types';

export type GarmentSlot = 'innerTop' | 'bottom' | 'dress' | 'midLayer' | 'outerwear' | 'shoes';

export const GARMENT_SLOT_PRIORITY: Record<GarmentSlot, number> = {
  innerTop: 10,
  bottom: 20,
  dress: 25,
  midLayer: 30,
  outerwear: 40,
  shoes: 50,
};

export const GARMENT_RENDER_ORDER: Record<GarmentSlot, number> = {
  innerTop: 2,
  bottom: 3,
  dress: 4,
  midLayer: 5,
  outerwear: 6,
  shoes: 7,
};

export const GARMENT_POLYGON_OFFSET: Record<GarmentSlot, { factor: number; units: number }> = {
  innerTop: { factor: -1, units: -1 },
  bottom: { factor: -2, units: -2 },
  dress: { factor: -2, units: -2 },
  midLayer: { factor: -3, units: -3 },
  outerwear: { factor: -4, units: -4 },
  shoes: { factor: -5, units: -5 },
};

export interface GarmentLayerMetrics {
  id: string;
  slot: GarmentSlot;
  priority: number;
  baseOffsetMeters: number;
  thicknessMeters: number;
  minInterLayerGapMeters: number;
  vertexCount: number;
  triangleCount: number;
  culledOccludedTriangles: number;
  rimVerticesAdded: number;
}

export interface GarmentViewCounts {
  front: number;
  side: number;
  rear: number;
}

export interface GarmentPairReport {
  inner: string;
  outer: string;
  initialIntersections: number;
  remainingIntersections: number;
  resolvedVertices: number;
  minSignedClearanceMeters: number;
  viewCounts: GarmentViewCounts;
}

export interface GarmentCollisionReport {
  approved: boolean;
  poseId?: string;
  totalPairsChecked: number;
  bodyIntersections: number;
  garmentIntersections: number;
  resolvedVertices: number;
  culledOccludedTriangles: number;
  spikeCount: number;
  viewCounts: GarmentViewCounts;
  pairReports: GarmentPairReport[];
  layers: GarmentLayerMetrics[];
  issues: string[];
  summary: string;
}

export const SIZE_EASE_MULTIPLIER: Record<ClothingSize, number> = {
  XS: 0.9,
  S: 0.95,
  M: 1.0,
  L: 1.1,
  XL: 1.22,
};

export const FIT_EASE_MULTIPLIER: Record<GarmentFitEase, number> = {
  slim: 0.9,
  regular: 1.0,
  oversized: 1.24,
};

/**
 * Natural physical fabric thickness in meters (used for hem/collar rim lips & inter-layer margins).
 */
export function getGarmentThicknessMeters(slot: GarmentSlot, garmentId: string): number {
  switch (garmentId) {
    case 'sport_top':
      return 0.0018;
    case 'tee':
      return 0.0021;
    case 'shirt':
      return 0.0025;
    case 'sweater':
      return 0.004;
    case 'sport_shorts':
    case 'shorts':
      return 0.0022;
    case 'jeans':
    case 'trousers':
      return 0.0028;
    case 'cargo':
    case 'joggers':
      return 0.0033;
    case 'skirt':
    case 'midi_dress':
      return 0.0026;
    case 'zip_track':
      return 0.0032;
    case 'hoodie':
      return 0.0044;
    case 'blazer':
      return 0.0038;
    case 'jacket':
      return 0.004;
    case 'varsity':
      return 0.0046;
    case 'puffer':
      return 0.0076;
    case 'sandals':
    case 'slides':
      return 0.003;
    case 'loafers':
    case 'sneakers':
      return 0.0042;
    case 'boots':
      return 0.0052;
    default:
      return slot === 'outerwear' ? 0.004 : slot === 'midLayer' ? 0.0036 : 0.0024;
  }
}

/**
 * Minimum body-to-garment clearance (when wearing single base layer) in meters.
 */
export function getBaseBodyMarginMeters(slot: GarmentSlot, garmentId: string): number {
  switch (garmentId) {
    case 'sport_top':
      return 0.0048;
    case 'tee':
      return 0.0062;
    case 'shirt':
      return 0.0074;
    case 'sweater':
      return 0.0092;
    case 'sport_shorts':
    case 'shorts':
      return 0.0064;
    case 'trousers':
    case 'jeans':
      return 0.0076;
    case 'cargo':
    case 'joggers':
      return 0.0096;
    case 'skirt':
      return 0.0112;
    case 'midi_dress':
      return 0.0108;
    case 'zip_track':
      return 0.0118;
    case 'hoodie':
      return 0.014;
    case 'blazer':
      return 0.0138;
    case 'jacket':
      return 0.0146;
    case 'varsity':
      return 0.0156;
    case 'puffer':
      return 0.021;
    case 'sandals':
    case 'slides':
      return 0.0056;
    case 'sneakers':
    case 'loafers':
      return 0.0086;
    case 'boots':
      return 0.012;
    default:
      return slot === 'outerwear' ? 0.0145 : slot === 'midLayer' ? 0.013 : 0.007;
  }
}

/**
 * Minimum required clearance between an outer garment layer and any overlapping lower layer.
 */
export function getInterLayerGapMeters(outerSlot: GarmentSlot, outerId: string): number {
  const thickness = getGarmentThicknessMeters(outerSlot, outerId);
  if (outerSlot === 'outerwear') {
    if (outerId === 'puffer') return Math.max(0.013, thickness + 0.0054);
    if (outerId === 'varsity') return Math.max(0.0095, thickness + 0.0049);
    if (outerId === 'jacket' || outerId === 'blazer' || outerId === 'hoodie') {
      return Math.max(0.0088, thickness + 0.0048);
    }
    return Math.max(0.008, thickness + 0.0046);
  }
  if (outerSlot === 'midLayer') {
    if (outerId === 'hoodie') return Math.max(0.0086, thickness + 0.0042);
    if (outerId === 'sweater') return Math.max(0.0078, thickness + 0.0038);
    if (outerId === 'zip_track') return Math.max(0.0072, thickness + 0.0038);
    return Math.max(0.0062, thickness + 0.0036);
  }
  if (outerSlot === 'shoes') {
    return outerId === 'boots' ? 0.0065 : 0.0048;
  }
  return Math.max(0.005, thickness + 0.0028);
}

/**
 * Computes a safe size/fit/body-shape margin scale that always prevents pinching.
 */
export function computeMarginScale(
  clothingSize?: ClothingSize,
  fitEase?: GarmentFitEase,
  bodyWidthRatio = 1.0
): number {
  const s = SIZE_EASE_MULTIPLIER[clothingSize || 'M'] ?? 1.0;
  const f = FIT_EASE_MULTIPLIER[fitEase || 'regular'] ?? 1.0;
  const b = THREE.MathUtils.clamp(bodyWidthRatio, 0.9, 1.28);
  return THREE.MathUtils.clamp(s * f * b, 0.85, 1.55);
}

/**
 * Builds vertex adjacency sets unified across UV seams (same spatial coordinate cell).
 */
export function buildWeldedAdjacency(
  positions: ArrayLike<number>,
  indices: ArrayLike<number> | null,
  vCount: number,
  cellSize: number
): { adjacency: number[][]; weldGroups: number[][]; weldOf: Int32Array } {
  const invCell = cellSize > 1e-7 ? 1 / cellSize : 1000;
  const keyMap = new Map<string, number>();
  const weldGroups: number[][] = [];
  const weldOf = new Int32Array(vCount);

  for (let i = 0; i < vCount; i++) {
    const i3 = i * 3;
    const kx = Math.round(positions[i3]! * invCell);
    const ky = Math.round(positions[i3 + 1]! * invCell);
    const kz = Math.round(positions[i3 + 2]! * invCell);
    const key = `${kx},${ky},${kz}`;
    let gid = keyMap.get(key);
    if (gid === undefined) {
      gid = weldGroups.length;
      keyMap.set(key, gid);
      weldGroups.push([]);
    }
    weldGroups[gid]!.push(i);
    weldOf[i] = gid;
  }

  const adjSets: Set<number>[] = Array.from({ length: weldGroups.length }, () => new Set<number>());
  const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(vCount / 3);
  for (let t = 0; t < triCount; t++) {
    const ia = indices ? indices[t * 3]! : t * 3;
    const ib = indices ? indices[t * 3 + 1]! : t * 3 + 1;
    const ic = indices ? indices[t * 3 + 2]! : t * 3 + 2;
    if (ia >= vCount || ib >= vCount || ic >= vCount) continue;
    const a = weldOf[ia]!;
    const b = weldOf[ib]!;
    const c = weldOf[ic]!;
    if (a !== b) { adjSets[a]!.add(b); adjSets[b]!.add(a); }
    if (b !== c) { adjSets[b]!.add(c); adjSets[c]!.add(b); }
    if (c !== a) { adjSets[c]!.add(a); adjSets[a]!.add(c); }
  }

  const adjacency = adjSets.map((s) => Array.from(s));
  return { adjacency, weldGroups, weldOf };
}

/**
 * Smooths per-vertex extrusion displacement vectors over the welded mesh graph while
 * enforcing non-penetration floors and clamping extreme normal spikes in concave zones.
 */
export function smoothExtrusionDeltas(
  deltas: Float32Array,
  weldGroups: number[][],
  adjacency: number[][],
  minMagPerVertex: Float32Array,
  maxMagPerVertex: Float32Array,
  iterations = 3
): void {
  const gCount = weldGroups.length;
  const gDelta = new Float32Array(gCount * 3);
  const gTemp = new Float32Array(gCount * 3);
  const gMin = new Float32Array(gCount);
  const gMax = new Float32Array(gCount);

  for (let g = 0; g < gCount; g++) {
    const members = weldGroups[g]!;
    let dx = 0;
    let dy = 0;
    let dz = 0;
    let mn = 0;
    let mx = Infinity;
    for (let m = 0; m < members.length; m++) {
      const vi = members[m]!;
      const v3 = vi * 3;
      dx += deltas[v3]!;
      dy += deltas[v3 + 1]!;
      dz += deltas[v3 + 2]!;
      if (minMagPerVertex[vi]! > mn) mn = minMagPerVertex[vi]!;
      if (maxMagPerVertex[vi]! < mx) mx = maxMagPerVertex[vi]!;
    }
    const inv = 1 / members.length;
    gDelta[g * 3] = dx * inv;
    gDelta[g * 3 + 1] = dy * inv;
    gDelta[g * 3 + 2] = dz * inv;
    gMin[g] = mn;
    gMax[g] = Number.isFinite(mx) ? mx : 0.05;
  }

  for (let iter = 0; iter < iterations; iter++) {
    for (let g = 0; g < gCount; g++) {
      const nbrs = adjacency[g]!;
      const g3 = g * 3;
      if (nbrs.length === 0) {
        gTemp[g3] = gDelta[g3]!;
        gTemp[g3 + 1] = gDelta[g3 + 1]!;
        gTemp[g3 + 2] = gDelta[g3 + 2]!;
        continue;
      }
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (let k = 0; k < nbrs.length; k++) {
        const n3 = nbrs[k]! * 3;
        ax += gDelta[n3]!;
        ay += gDelta[n3 + 1]!;
        az += gDelta[n3 + 2]!;
      }
      const inv = 1 / nbrs.length;
      let nx = gDelta[g3]! * 0.55 + ax * inv * 0.45;
      let ny = gDelta[g3 + 1]! * 0.55 + ay * inv * 0.45;
      let nz = gDelta[g3 + 2]! * 0.55 + az * inv * 0.45;

      // Preserve minimum outward clearance floor & clamp maximum spike length
      const curMag = Math.hypot(nx, ny, nz);
      const origMag = Math.hypot(gDelta[g3]!, gDelta[g3 + 1]!, gDelta[g3 + 2]!);
      if (curMag > 1e-7) {
        const targetMag = THREE.MathUtils.clamp(
          Math.max(curMag, gMin[g]!),
          gMin[g]!,
          Math.max(gMin[g]!, Math.min(gMax[g]!, origMag * 1.35 + 1e-4))
        );
        const s = targetMag / curMag;
        nx *= s;
        ny *= s;
        nz *= s;
      }
      gTemp[g3] = nx;
      gTemp[g3 + 1] = ny;
      gTemp[g3 + 2] = nz;
    }
    gDelta.set(gTemp);
  }

  // Write smoothed welded delta identically back to every vertex in each seam group
  for (let g = 0; g < gCount; g++) {
    const members = weldGroups[g]!;
    const g3 = g * 3;
    for (let m = 0; m < members.length; m++) {
      const v3 = members[m]! * 3;
      deltas[v3] = gDelta[g3]!;
      deltas[v3 + 1] = gDelta[g3 + 1]!;
      deltas[v3 + 2] = gDelta[g3 + 2]!;
    }
  }
}

/**
 * Computes which vertices of an upper garment are on its open boundary (collar, V-front, cuffs, hem)
 * and dilates that boundary inward so occluded-interior culling on lower garments NEVER leaves gaps.
 */
export function buildProtectedBoundaryMask(
  higherMatched: Uint8Array,
  sourceIndices: ArrayLike<number> | null,
  vCount: number,
  preserveRings = 2
): Uint8Array {
  const triCount = sourceIndices ? Math.floor(sourceIndices.length / 3) : Math.floor(vCount / 3);
  const higherTriCount = new Uint8Array(vCount);
  const allTriCount = new Uint8Array(vCount);
  const adj: number[][] = Array.from({ length: vCount }, () => []);

  for (let t = 0; t < triCount; t++) {
    const a = sourceIndices ? sourceIndices[t * 3]! : t * 3;
    const b = sourceIndices ? sourceIndices[t * 3 + 1]! : t * 3 + 1;
    const c = sourceIndices ? sourceIndices[t * 3 + 2]! : t * 3 + 2;
    const mA = higherMatched[a]!;
    const mB = higherMatched[b]!;
    const mC = higherMatched[c]!;
    const isHigherTri = mA + mB + mC >= 2;
    allTriCount[a] = Math.min(255, allTriCount[a]! + 1);
    allTriCount[b] = Math.min(255, allTriCount[b]! + 1);
    allTriCount[c] = Math.min(255, allTriCount[c]! + 1);
    if (isHigherTri) {
      higherTriCount[a] = Math.min(255, higherTriCount[a]! + 1);
      higherTriCount[b] = Math.min(255, higherTriCount[b]! + 1);
      higherTriCount[c] = Math.min(255, higherTriCount[c]! + 1);
    }
    adj[a]!.push(b, c);
    adj[b]!.push(a, c);
    adj[c]!.push(a, b);
  }

  // A vertex is on the boundary of `higherMatched` if some incident triangles are inside & some outside
  const protectedMask = new Uint8Array(vCount);
  let frontier: number[] = [];
  for (let i = 0; i < vCount; i++) {
    if (higherMatched[i] && higherTriCount[i]! < allTriCount[i]!) {
      protectedMask[i] = 1;
      frontier.push(i);
    }
  }

  // Dilate boundary inward across `preserveRings` rings so collars/cuffs/open V-fronts stay seamless
  for (let r = 1; r < preserveRings; r++) {
    const nextFrontier: number[] = [];
    for (let k = 0; k < frontier.length; k++) {
      const nbrs = adj[frontier[k]!]!;
      for (let j = 0; j < nbrs.length; j++) {
        const nb = nbrs[j]!;
        if (higherMatched[nb] && !protectedMask[nb]) {
          protectedMask[nb] = 1;
          nextFrontier.push(nb);
        }
      }
    }
    frontier = nextFrontier;
    if (frontier.length === 0) break;
  }

  // Returns mask of vertices that are DEEPLY covered (inside higher garment & NOT near its open boundary)
  const deeplyCovered = new Uint8Array(vCount);
  for (let i = 0; i < vCount; i++) {
    if (higherMatched[i] && !protectedMask[i]) {
      deeplyCovered[i] = 1;
    }
  }
  return deeplyCovered;
}

/**
 * Adds a thin turned-in fabric thickness rim along open garment boundaries (collar, lapels, cuffs, hem)
 * so close-up views show genuine solid cloth edges instead of paper-thin floating sheets.
 * Copies exact skin weights so rims deform cleanly with every pose.
 */
export function appendFabricThicknessRim(
  outPos: number[],
  outNorm: number[],
  outUv: number[],
  outSkinIdx: number[],
  outSkinW: number[],
  outIdx: number[],
  hasUv: boolean,
  isSkinned: boolean,
  rimThicknessLocal: number
): { addedCount: number; rimSourceMap: Int32Array } {
  if (rimThicknessLocal <= 1e-6) return { addedCount: 0, rimSourceMap: new Int32Array(0) };
  const shellVertCount = Math.floor(outPos.length / 3);
  const triCount = Math.floor(outIdx.length / 3);

  // Directed boundary edges: an edge (u, v) appearing only once across all triangles is on an open rim
  const edgeCounts = new Map<string, { u: number; v: number; count: number }>();
  const addEdge = (u: number, v: number) => {
    const lo = u < v ? u : v;
    const hi = u < v ? v : u;
    const key = `${lo}_${hi}`;
    const existing = edgeCounts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      edgeCounts.set(key, { u, v, count: 1 });
    }
  };

  for (let t = 0; t < triCount; t++) {
    const a = outIdx[t * 3]!;
    const b = outIdx[t * 3 + 1]!;
    const c = outIdx[t * 3 + 2]!;
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }

  const boundaryEdges: Array<{ u: number; v: number }> = [];
  edgeCounts.forEach((e) => {
    if (e.count === 1) boundaryEdges.push({ u: e.u, v: e.v });
  });
  if (boundaryEdges.length === 0 || boundaryEdges.length > 4500) {
    return { addedCount: 0, rimSourceMap: new Int32Array(0) };
  }

  const innerCopyMap = new Map<number, number>();
  const rimSources: number[] = [];
  const getOrCreateInnerVert = (vi: number): number => {
    const existing = innerCopyMap.get(vi);
    if (existing !== undefined) return existing;
    const v3 = vi * 3;
    let nx = outNorm[v3]!;
    let ny = outNorm[v3 + 1]!;
    let nz = outNorm[v3 + 2]!;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-6) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = 0; ny = 0; nz = 1;
    }
    const newIdx = Math.floor(outPos.length / 3);
    outPos.push(
      outPos[v3]! - nx * rimThicknessLocal,
      outPos[v3 + 1]! - ny * rimThicknessLocal,
      outPos[v3 + 2]! - nz * rimThicknessLocal
    );
    outNorm.push(-nx, -ny, -nz);
    if (hasUv) {
      outUv.push(outUv[vi * 2]!, outUv[vi * 2 + 1]!);
    }
    if (isSkinned) {
      const s4 = vi * 4;
      outSkinIdx.push(outSkinIdx[s4]!, outSkinIdx[s4 + 1]!, outSkinIdx[s4 + 2]!, outSkinIdx[s4 + 3]!);
      outSkinW.push(outSkinW[s4]!, outSkinW[s4 + 1]!, outSkinW[s4 + 2]!, outSkinW[s4 + 3]!);
    }
    innerCopyMap.set(vi, newIdx);
    rimSources.push(vi);
    return newIdx;
  };

  for (let i = 0; i < boundaryEdges.length; i++) {
    const { u, v } = boundaryEdges[i]!;
    const u3 = u * 3;
    const v3 = v * 3;
    const dx = outPos[v3]! - outPos[u3]!;
    const dy = outPos[v3 + 1]! - outPos[u3 + 1]!;
    const dz = outPos[v3 + 2]! - outPos[u3 + 2]!;
    if (dx * dx + dy * dy + dz * dz < 1e-10) continue;

    const uIn = getOrCreateInnerVert(u);
    const vIn = getOrCreateInnerVert(v);
    outIdx.push(u, vIn, v);
    outIdx.push(u, uIn, vIn);
  }

  return {
    addedCount: Math.floor(outPos.length / 3) - shellVertCount,
    rimSourceMap: Int32Array.from(rimSources),
  };
}

/**
 * Spatial hash grid accelerated lookup for nearest surface vertex with normal alignment.
 */
interface SpatialHash {
  cellSize: number;
  invCell: number;
  buckets: Map<string, number[]>;
  positions: Float32Array;
  normals: Float32Array;
}

function buildSpatialHash(positions: Float32Array, normals: Float32Array, cellSize: number): SpatialHash {
  const safeCell = Math.max(cellSize, 0.008);
  const invCell = 1 / safeCell;
  const buckets = new Map<string, number[]>();
  const count = Math.floor(positions.length / 3);
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const cx = Math.floor(positions[i3]! * invCell);
    const cy = Math.floor(positions[i3 + 1]! * invCell);
    const cz = Math.floor(positions[i3 + 2]! * invCell);
    const key = `${cx},${cy},${cz}`;
    let b = buckets.get(key);
    if (!b) {
      b = [];
      buckets.set(key, b);
    }
    b.push(i);
  }
  return { cellSize: safeCell, invCell, buckets, positions, normals };
}

function findNearestAlignedSurface(
  hash: SpatialHash,
  qx: number,
  qy: number,
  qz: number,
  qnx: number,
  qny: number,
  qnz: number,
  maxRadius: number,
  minNormalDot = 0.22
): { index: number; dist: number; signedDist: number; nx: number; ny: number; nz: number } | null {
  const { invCell, buckets, positions, normals } = hash;
  const cx = Math.floor(qx * invCell);
  const cy = Math.floor(qy * invCell);
  const cz = Math.floor(qz * invCell);
  const cellSpan = Math.max(1, Math.min(2, Math.ceil(maxRadius * invCell)));
  const maxR2 = maxRadius * maxRadius;

  let bestIdx = -1;
  let bestD2 = maxR2;
  let bestSigned = 0;
  let bestNx = 0;
  let bestNy = 0;
  let bestNz = 1;

  for (let dx = -cellSpan; dx <= cellSpan; dx++) {
    for (let dy = -cellSpan; dy <= cellSpan; dy++) {
      for (let dz = -cellSpan; dz <= cellSpan; dz++) {
        const list = buckets.get(`${cx + dx},${cy + dy},${cz + dz}`);
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const i = list[k]!;
          const i3 = i * 3;
          const rx = qx - positions[i3]!;
          const ry = qy - positions[i3 + 1]!;
          const rz = qz - positions[i3 + 2]!;
          const d2 = rx * rx + ry * ry + rz * rz;
          if (d2 >= bestD2) continue;
          const nx = normals[i3]!;
          const ny = normals[i3 + 1]!;
          const nz = normals[i3 + 2]!;
          const dotN = qnx * nx + qny * ny + qnz * nz;
          if (dotN < minNormalDot) continue;
          bestD2 = d2;
          bestIdx = i;
          bestSigned = rx * nx + ry * ny + rz * nz;
          bestNx = nx;
          bestNy = ny;
          bestNz = nz;
        }
      }
    }
  }

  if (bestIdx === -1) return null;
  return {
    index: bestIdx,
    dist: Math.sqrt(bestD2),
    signedDist: bestSigned,
    nx: bestNx,
    ny: bestNy,
    nz: bestNz,
  };
}

/**
 * Evaluates true posed WORLD-SPACE vertex positions & normals via CPU Linear Blend Skinning
 * so collision detection & repair work identically across every pose and animation (Node + WebGL).
 */
export function evaluateMeshWorldState(
  mesh: THREE.Mesh,
  maxVertices?: number
): { positions: Float32Array; normals: Float32Array; isSkinned: boolean } {
  const geo = mesh.geometry;
  const posAttr = geo.attributes.position;
  const normAttr = geo.attributes.normal;
  const totalCount = posAttr.count;
  const count = maxVertices !== undefined ? Math.min(totalCount, maxVertices) : totalCount;

  const outPos = new Float32Array(count * 3);
  const outNorm = new Float32Array(count * 3);

  const sm = mesh as THREE.SkinnedMesh;
  const isSkinned = Boolean(
    sm.isSkinnedMesh &&
      sm.skeleton?.bones?.length &&
      geo.attributes.skinIndex &&
      geo.attributes.skinWeight
  );

  if (isSkinned) {
    sm.skeleton.update();
    const boneMats = sm.skeleton.boneMatrices;
    const bindM = sm.bindMatrix.elements;
    const skinIdxAttr = geo.attributes.skinIndex!;
    const skinWAttr = geo.attributes.skinWeight!;

    for (let i = 0; i < count; i++) {
      const lx = posAttr.getX(i);
      const ly = posAttr.getY(i);
      const lz = posAttr.getZ(i);

      // Apply bindMatrix first: p_bind = bindMatrix * p_local
      const bx = bindM[0]! * lx + bindM[4]! * ly + bindM[8]! * lz + bindM[12]!;
      const by = bindM[1]! * lx + bindM[5]! * ly + bindM[9]! * lz + bindM[13]!;
      const bz = bindM[2]! * lx + bindM[6]! * ly + bindM[10]! * lz + bindM[14]!;

      const nLx = normAttr ? normAttr.getX(i) : 0;
      const nLy = normAttr ? normAttr.getY(i) : 0;
      const nLz = normAttr ? normAttr.getZ(i) : 1;
      const bnx = bindM[0]! * nLx + bindM[4]! * nLy + bindM[8]! * nLz;
      const bny = bindM[1]! * nLx + bindM[5]! * nLy + bindM[9]! * nLz;
      const bnz = bindM[2]! * nLx + bindM[6]! * nLy + bindM[10]! * nLz;

      const idxArr = [
        Math.round(skinIdxAttr.getX(i)),
        Math.round(skinIdxAttr.getY(i)),
        Math.round(skinIdxAttr.getZ(i)),
        Math.round(skinIdxAttr.getW(i)),
      ];
      const wArr = [
        skinWAttr.getX(i),
        skinWAttr.getY(i),
        skinWAttr.getZ(i),
        skinWAttr.getW(i),
      ];
      const wSum = wArr[0]! + wArr[1]! + wArr[2]! + wArr[3]!;

      let wx = 0;
      let wy = 0;
      let wz = 0;
      let wnx = 0;
      let wny = 0;
      let wnz = 0;

      if (wSum > 1e-6 && boneMats) {
        for (let k = 0; k < 4; k++) {
          const w = wArr[k]! / wSum;
          if (w <= 1e-6) continue;
          const bOff = idxArr[k]! * 16;
          if (bOff < 0 || bOff + 15 >= boneMats.length) continue;
          wx += w * (boneMats[bOff]! * bx + boneMats[bOff + 4]! * by + boneMats[bOff + 8]! * bz + boneMats[bOff + 12]!);
          wy += w * (boneMats[bOff + 1]! * bx + boneMats[bOff + 5]! * by + boneMats[bOff + 9]! * bz + boneMats[bOff + 13]!);
          wz += w * (boneMats[bOff + 2]! * bx + boneMats[bOff + 6]! * by + boneMats[bOff + 10]! * bz + boneMats[bOff + 14]!);

          wnx += w * (boneMats[bOff]! * bnx + boneMats[bOff + 4]! * bny + boneMats[bOff + 8]! * bnz);
          wny += w * (boneMats[bOff + 1]! * bnx + boneMats[bOff + 5]! * bny + boneMats[bOff + 9]! * bnz);
          wnz += w * (boneMats[bOff + 2]! * bnx + boneMats[bOff + 6]! * bny + boneMats[bOff + 10]! * bnz);
        }
      } else {
        wx = bx; wy = by; wz = bz;
        wnx = bnx; wny = bny; wnz = bnz;
      }

      const i3 = i * 3;
      outPos[i3] = wx;
      outPos[i3 + 1] = wy;
      outPos[i3 + 2] = wz;
      const nLen = Math.hypot(wnx, wny, wnz);
      if (nLen > 1e-6) {
        outNorm[i3] = wnx / nLen;
        outNorm[i3 + 1] = wny / nLen;
        outNorm[i3 + 2] = wnz / nLen;
      } else {
        outNorm[i3] = 0;
        outNorm[i3 + 1] = 0;
        outNorm[i3 + 2] = 1;
      }
    }
    return { positions: outPos, normals: outNorm, isSkinned: true };
  }

  // Static / unskinned mesh fallback
  const mw = mesh.matrixWorld;
  const nMat = new THREE.Matrix3().getNormalMatrix(mw);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(mw);
    const i3 = i * 3;
    outPos[i3] = v.x;
    outPos[i3 + 1] = v.y;
    outPos[i3 + 2] = v.z;
    if (normAttr) {
      n.fromBufferAttribute(normAttr, i).applyMatrix3(nMat).normalize();
    } else {
      n.set(0, 0, 1);
    }
    outNorm[i3] = n.x;
    outNorm[i3 + 1] = n.y;
    outNorm[i3 + 2] = n.z;
  }
  return { positions: outPos, normals: outNorm, isSkinned: false };
}

/**
 * Counts edge-length spikes relative to each garment's baseline rest positions.
 */
function countMeshSpikes(mesh: THREE.Mesh, shellVertCount: number): number {
  const basePos = mesh.userData.__kladiBasePositions as Float32Array | undefined;
  const posAttr = mesh.geometry.attributes.position;
  const idxAttr = mesh.geometry.index;
  if (!basePos || !idxAttr) return 0;

  let spikes = 0;
  const triCount = Math.floor(idxAttr.count / 3);
  const checkEdge = (a: number, b: number) => {
    if (a >= shellVertCount || b >= shellVertCount) return;
    const a3 = a * 3;
    const b3 = b * 3;
    const baseLen = Math.hypot(
      basePos[b3]! - basePos[a3]!,
      basePos[b3 + 1]! - basePos[a3 + 1]!,
      basePos[b3 + 2]! - basePos[a3 + 2]!
    );
    if (baseLen < 1e-4) return;
    const curLen = Math.hypot(
      posAttr.getX(b) - posAttr.getX(a),
      posAttr.getY(b) - posAttr.getY(a),
      posAttr.getZ(b) - posAttr.getZ(a)
    );
    if (curLen > baseLen * 2.6 && curLen - baseLen > 0.025) {
      spikes += 1;
    }
  };
  for (let t = 0; t < triCount; t++) {
    const a = idxAttr.getX(t * 3);
    const b = idxAttr.getX(t * 3 + 1);
    const c = idxAttr.getX(t * 3 + 2);
    checkEdge(a, b);
    checkEdge(b, c);
    checkEdge(c, a);
  }
  return spikes;
}

function classifyViewDirection(
  nx: number,
  ny: number,
  nz: number,
  charForward: THREE.Vector3
): keyof GarmentViewCounts {
  const dot = nx * charForward.x + ny * charForward.y + nz * charForward.z;
  if (dot > 0.35) return 'front';
  if (dot < -0.35) return 'rear';
  return 'side';
}

/**
 * Full posed-space multi-layer garment collision detection, resolution, and front/side/rear validation.
 * Resets extracted shells back to __kladiBasePositions before solving so repeated pose changes
 * NEVER accumulate drift, bunching, or progressive inflation.
 */
export function validateAndResolveGarmentCollisions(
  root: THREE.Object3D,
  options: {
    garmentTag: string;
    skipSourceMesh: (mesh: THREE.Mesh) => boolean;
    resolve?: boolean;
    resetToBaseline?: boolean;
    poseId?: string;
    charForward?: THREE.Vector3;
    layerMetrics?: GarmentLayerMetrics[];
  }
): GarmentCollisionReport {
  const resolve = options.resolve !== false;
  const resetToBaseline = options.resetToBaseline !== false;
  root.updateMatrixWorld(true);

  const bodyMeshes: THREE.Mesh[] = [];
  const garmentMeshes: THREE.Mesh[] = [];

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
    if (mesh.userData?.[options.garmentTag] === true) {
      garmentMeshes.push(mesh);
    } else if (!options.skipSourceMesh(mesh)) {
      bodyMeshes.push(mesh);
    }
  });

  if (garmentMeshes.length === 0) {
    return {
      approved: true,
      poseId: options.poseId,
      totalPairsChecked: 0,
      bodyIntersections: 0,
      garmentIntersections: 0,
      resolvedVertices: 0,
      culledOccludedTriangles: 0,
      spikeCount: 0,
      viewCounts: { front: 0, side: 0, rear: 0 },
      pairReports: [],
      layers: options.layerMetrics || [],
      issues: [],
      summary: 'No overlay garments currently worn.',
    };
  }

  // Restore clean baseline rest positions so switching poses never piles up cumulative offsets
  if (resetToBaseline) {
    for (const gm of garmentMeshes) {
      const basePos = gm.userData.__kladiBasePositions as Float32Array | undefined;
      if (basePos && gm.geometry.attributes.position.array.length === basePos.length) {
        (gm.geometry.attributes.position.array as Float32Array).set(basePos);
        gm.geometry.attributes.position.needsUpdate = true;
      }
    }
  } else {
    // Capture baseline if this mesh came from an uploaded external rigged .glb garment
    for (const gm of garmentMeshes) {
      if (!gm.userData.__kladiBasePositions) {
        gm.userData.__kladiBasePositions = new Float32Array(
          gm.geometry.attributes.position.array as Float32Array
        );
      }
    }
  }

  // Sort strictly by priority (innerTop < bottom < dress < midLayer < outerwear < shoes)
  garmentMeshes.sort((a, b) => {
    const pa = Number(a.userData.kladiLayerPriority ?? 35);
    const pb = Number(b.userData.kladiLayerPriority ?? 35);
    return pa - pb;
  });

  // Determine avatar scale & forward vector
  const bodyBox = new THREE.Box3();
  const tmpV = new THREE.Vector3();
  const bodyStates = bodyMeshes.map((m) => evaluateMeshWorldState(m));
  for (const st of bodyStates) {
    for (let i = 0; i < st.positions.length; i += 3) {
      tmpV.set(st.positions[i]!, st.positions[i + 1]!, st.positions[i + 2]!);
      bodyBox.expandByPoint(tmpV);
    }
  }
  const avatarHeight = Math.max(0.5, bodyBox.getSize(new THREE.Vector3()).y || 1.76);
  const scaleFactor = avatarHeight / 1.76;
  const charForward = (options.charForward || new THREE.Vector3(0, 0, 1)).clone().normalize();

  // Merge body world vertices into a single spatial hash for fast body-collision checks
  let totalBodyVerts = 0;
  for (const st of bodyStates) totalBodyVerts += Math.floor(st.positions.length / 3);
  const mergedBodyPos = new Float32Array(totalBodyVerts * 3);
  const mergedBodyNorm = new Float32Array(totalBodyVerts * 3);
  let bWrite = 0;
  for (const st of bodyStates) {
    mergedBodyPos.set(st.positions, bWrite);
    mergedBodyNorm.set(st.normals, bWrite);
    bWrite += st.positions.length;
  }
  const bodyHash =
    totalBodyVerts > 0
      ? buildSpatialHash(mergedBodyPos, mergedBodyNorm, 0.032 * scaleFactor)
      : null;

  // Prepare live world state for each garment (shell vertices only; rims track paired shell verts)
  const garmentStates = garmentMeshes.map((m) => {
    const shellCount = Number(m.userData.__kladiShellVertCount ?? m.geometry.attributes.position.count);
    const st = evaluateMeshWorldState(m, shellCount);
    return {
      mesh: m,
      layerId: String(m.userData.kladiGarmentLayer || m.name || 'garment'),
      slot: (m.userData.kladiLayerSlot as GarmentSlot) || 'outerwear',
      priority: Number(m.userData.kladiLayerPriority ?? 35),
      minBodyGap: Number(m.userData.kladiBodyMarginMeters ?? 0.0045) * scaleFactor,
      minLayerGap: Number(m.userData.kladiInterLayerGapMeters ?? 0.005) * scaleFactor,
      shellCount,
      positions: st.positions,
      normals: st.normals,
      hash: buildSpatialHash(st.positions, st.normals, 0.035 * scaleFactor),
    };
  });

  const viewCounts: GarmentViewCounts = { front: 0, side: 0, rear: 0 };
  const pairReports: GarmentPairReport[] = [];
  let totalResolvedVertices = 0;
  let bodyIntersections = 0;
  let garmentIntersections = 0;
  let totalPairsChecked = 0;
  const maxPushMeters = 0.055 * scaleFactor;
  const captureRadius = 0.060 * scaleFactor;

  const pushLayerOutward = (
    gState: (typeof garmentStates)[number],
    pushMagnitudes: Float32Array
  ): number => {
    const mesh = gState.mesh;
    const posAttr = mesh.geometry.attributes.position;
    const normAttr = mesh.geometry.attributes.normal;
    const idxAttr = mesh.geometry.index;
    const sCount = gState.shellCount;

    // Smooth scalar push magnitudes along mesh edges so fixes never create spikes or dimples
    const smoothed = new Float32Array(pushMagnitudes);
    const { adjacency, weldGroups } = buildWeldedAdjacency(
      posAttr.array as Float32Array,
      idxAttr ? (idxAttr.array as Uint16Array | Uint32Array) : null,
      sCount,
      Math.max(avatarHeight / 1200, 1e-4)
    );
    const gPush = new Float32Array(weldGroups.length);
    const gTemp = new Float32Array(weldGroups.length);
    for (let g = 0; g < weldGroups.length; g++) {
      let mx = 0;
      for (const vi of weldGroups[g]!) if (pushMagnitudes[vi]! > mx) mx = pushMagnitudes[vi]!;
      gPush[g] = mx;
    }
    for (let iter = 0; iter < 2; iter++) {
      for (let g = 0; g < weldGroups.length; g++) {
        const nbrs = adjacency[g]!;
        if (nbrs.length === 0) {
          gTemp[g] = gPush[g]!;
          continue;
        }
        let sum = 0;
        for (const nb of nbrs) sum += gPush[nb]!;
        // Keep floor so colliding vertex never slips back below its required clearance
        gTemp[g] = Math.min(maxPushMeters, Math.max(gPush[g]!, (sum / nbrs.length) * 0.85));
      }
      gPush.set(gTemp);
    }
    for (let g = 0; g < weldGroups.length; g++) {
      for (const vi of weldGroups[g]!) smoothed[vi] = gPush[g]!;
    }

    const mws = new THREE.Vector3();
    mesh.getWorldScale(mws);
    const invScale = 1 / Math.max(1e-5, (Math.abs(mws.x) + Math.abs(mws.y) + Math.abs(mws.z)) / 3);
    let movedCount = 0;

    for (let i = 0; i < sCount; i++) {
      const magWorld = smoothed[i]!;
      if (magWorld <= 1e-5) continue;
      const magLocal = magWorld * invScale;
      const nx = normAttr ? normAttr.getX(i) : 0;
      const ny = normAttr ? normAttr.getY(i) : 0;
      const nz = normAttr ? normAttr.getZ(i) : 1;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      posAttr.setXYZ(
        i,
        posAttr.getX(i) + (nx / nLen) * magLocal,
        posAttr.getY(i) + (ny / nLen) * magLocal,
        posAttr.getZ(i) + (nz / nLen) * magLocal
      );
      if (pushMagnitudes[i]! > 1e-5) movedCount += 1;
    }

    if (movedCount > 0) {
      // Shift paired inner thickness rim vertices by the same local offset so edges stay sealed
      const totalVerts = posAttr.count;
      const rimStart = sCount;
      const rimOrig = mesh.userData.__kladiRimSourceMap as Int32Array | undefined;
      if (rimOrig && totalVerts > rimStart) {
        for (let r = 0; r < rimOrig.length; r++) {
          const srcV = rimOrig[r]!;
          const dstV = rimStart + r;
          const magWorld = smoothed[srcV]!;
          if (magWorld <= 1e-5 || dstV >= totalVerts) continue;
          const magLocal = magWorld * invScale;
          const nx = normAttr ? normAttr.getX(srcV) : 0;
          const ny = normAttr ? normAttr.getY(srcV) : 0;
          const nz = normAttr ? normAttr.getZ(srcV) : 1;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          posAttr.setXYZ(
            dstV,
            posAttr.getX(dstV) + (nx / nLen) * magLocal,
            posAttr.getY(dstV) + (ny / nLen) * magLocal,
            posAttr.getZ(dstV) + (nz / nLen) * magLocal
          );
        }
      }
      posAttr.needsUpdate = true;
      mesh.geometry.computeBoundingSphere();

      // Re-evaluate live world positions & spatial hash for downstream higher layers
      const updated = evaluateMeshWorldState(mesh, sCount);
      gState.positions = updated.positions;
      gState.normals = updated.normals;
      gState.hash = buildSpatialHash(updated.positions, updated.normals, 0.035 * scaleFactor);
    }

    return movedCount;
  };

  // Pass 1: Resolve body → garment intersections & garment → garment intersections in priority order
  for (let outerIdx = 0; outerIdx < garmentStates.length; outerIdx++) {
    const outer = garmentStates[outerIdx]!;
    const layerPush = new Float32Array(outer.shellCount);

    // 1a. Check against avatar body
    if (bodyHash) {
      totalPairsChecked += 1;
      const bodyMinRequired = Math.max(0.002 * scaleFactor, outer.minBodyGap * 0.65);
      let initHits = 0;
      let remHits = 0;
      let minClear = Infinity;
      const pairViews: GarmentViewCounts = { front: 0, side: 0, rear: 0 };

      for (let i = 0; i < outer.shellCount; i++) {
        const i3 = i * 3;
        const hit = findNearestAlignedSurface(
          bodyHash,
          outer.positions[i3]!,
          outer.positions[i3 + 1]!,
          outer.positions[i3 + 2]!,
          outer.normals[i3]!,
          outer.normals[i3 + 1]!,
          outer.normals[i3 + 2]!,
          captureRadius
        );
        if (!hit) continue;
        if (hit.signedDist < minClear) minClear = hit.signedDist;
        if (hit.signedDist < bodyMinRequired) {
          initHits += 1;
          const needed = THREE.MathUtils.clamp(
            outer.minBodyGap - hit.signedDist,
            0,
            maxPushMeters
          );
          if (needed > layerPush[i]!) layerPush[i] = needed;
          if (!resolve) {
            pairViews[classifyViewDirection(hit.nx, hit.ny, hit.nz, charForward)] += 1;
          }
        }
      }

      if (resolve && initHits > 0) {
        for (let pass = 0; pass < 2; pass++) {
          const moved = pushLayerOutward(outer, layerPush);
          totalResolvedVertices += moved;
          layerPush.fill(0);
          remHits = 0;
          pairViews.front = 0;
          pairViews.side = 0;
          pairViews.rear = 0;
          minClear = Infinity;
          for (let i = 0; i < outer.shellCount; i++) {
            const i3 = i * 3;
            const hit = findNearestAlignedSurface(
              bodyHash,
              outer.positions[i3]!,
              outer.positions[i3 + 1]!,
              outer.positions[i3 + 2]!,
              outer.normals[i3]!,
              outer.normals[i3 + 1]!,
              outer.normals[i3 + 2]!,
              captureRadius
            );
            if (!hit) continue;
            if (hit.signedDist < minClear) minClear = hit.signedDist;
            if (hit.signedDist < 0.0008 * scaleFactor) {
              remHits += 1;
              if (pass === 0) {
                layerPush[i] = THREE.MathUtils.clamp(
                  outer.minBodyGap - hit.signedDist,
                  0,
                  maxPushMeters
                );
              }
              pairViews[classifyViewDirection(hit.nx, hit.ny, hit.nz, charForward)] += 1;
            }
          }
          if (remHits === 0) break;
        }
      } else if (!resolve) {
        remHits = initHits;
      }

      bodyIntersections += remHits;
      viewCounts.front += pairViews.front;
      viewCounts.side += pairViews.side;
      viewCounts.rear += pairViews.rear;
      pairReports.push({
        inner: 'body',
        outer: outer.layerId,
        initialIntersections: initHits,
        remainingIntersections: remHits,
        resolvedVertices: resolve ? Math.max(0, initHits - remHits) : 0,
        minSignedClearanceMeters: Number.isFinite(minClear) ? Number(minClear.toFixed(4)) : 0,
        viewCounts: pairViews,
      });
    }

    // 1b. Check against every strictly lower-priority garment layer
    for (let innerIdx = 0; innerIdx < outerIdx; innerIdx++) {
      const inner = garmentStates[innerIdx]!;
      if (inner.priority >= outer.priority) continue;

      totalPairsChecked += 1;
      // Waistband overlap between innerTop and bottom is resolved cleanly depending on tuck rule
      const isBottomVsInner = inner.slot === 'innerTop' && outer.slot === 'bottom';
      const isBootsVsBottom = inner.slot === 'bottom' && outer.slot === 'shoes';
      const requiredGap = isBootsVsBottom
        ? 0.004 * scaleFactor
        : isBottomVsInner
        ? 0.0032 * scaleFactor
        : Math.max(0.0038 * scaleFactor, outer.minLayerGap * 0.65);

      const pairPush = new Float32Array(outer.shellCount);
      let initHits = 0;
      let remHits = 0;
      let minClear = Infinity;
      const pairViews: GarmentViewCounts = { front: 0, side: 0, rear: 0 };

      for (let i = 0; i < outer.shellCount; i++) {
        const i3 = i * 3;
        const hit = findNearestAlignedSurface(
          inner.hash,
          outer.positions[i3]!,
          outer.positions[i3 + 1]!,
          outer.positions[i3 + 2]!,
          outer.normals[i3]!,
          outer.normals[i3 + 1]!,
          outer.normals[i3 + 2]!,
          captureRadius
        );
        if (!hit) continue;
        if (hit.signedDist < minClear) minClear = hit.signedDist;
        // Skip clearly distant unrelated regions
        if (hit.signedDist < requiredGap && hit.signedDist > -captureRadius) {
          initHits += 1;
          pairPush[i] = THREE.MathUtils.clamp(
            requiredGap + 0.0018 * scaleFactor - hit.signedDist,
            0,
            maxPushMeters
          );
          if (!resolve) {
            pairViews[classifyViewDirection(hit.nx, hit.ny, hit.nz, charForward)] += 1;
          }
        }
      }

      if (resolve && initHits > 0) {
        for (let pass = 0; pass < 2; pass++) {
          const moved = pushLayerOutward(outer, pairPush);
          totalResolvedVertices += moved;
          pairPush.fill(0);
          remHits = 0;
          pairViews.front = 0;
          pairViews.side = 0;
          pairViews.rear = 0;
          minClear = Infinity;
          for (let i = 0; i < outer.shellCount; i++) {
            const i3 = i * 3;
            const hit = findNearestAlignedSurface(
              inner.hash,
              outer.positions[i3]!,
              outer.positions[i3 + 1]!,
              outer.positions[i3 + 2]!,
              outer.normals[i3]!,
              outer.normals[i3 + 1]!,
              outer.normals[i3 + 2]!,
              captureRadius
            );
            if (!hit) continue;
            if (hit.signedDist < minClear) minClear = hit.signedDist;
            if (hit.signedDist < 0.0008 * scaleFactor && hit.signedDist > -captureRadius) {
              remHits += 1;
              if (pass === 0) {
                pairPush[i] = THREE.MathUtils.clamp(
                  requiredGap + 0.0018 * scaleFactor - hit.signedDist,
                  0,
                  maxPushMeters
                );
              }
              pairViews[classifyViewDirection(hit.nx, hit.ny, hit.nz, charForward)] += 1;
            }
          }
          if (remHits === 0) break;
        }
      } else if (!resolve) {
        remHits = initHits;
      }

      garmentIntersections += remHits;
      viewCounts.front += pairViews.front;
      viewCounts.side += pairViews.side;
      viewCounts.rear += pairViews.rear;
      pairReports.push({
        inner: inner.layerId,
        outer: outer.layerId,
        initialIntersections: initHits,
        remainingIntersections: remHits,
        resolvedVertices: resolve ? Math.max(0, initHits - remHits) : 0,
        minSignedClearanceMeters: Number.isFinite(minClear) ? Number(minClear.toFixed(4)) : 0,
        viewCounts: pairViews,
      });
    }
  }

  let spikeCount = 0;
  for (const gs of garmentStates) {
    spikeCount += countMeshSpikes(gs.mesh, gs.shellCount);
  }

  const culledTotal = (options.layerMetrics || []).reduce(
    (sum, m) => sum + m.culledOccludedTriangles,
    0
  );

  const issues: string[] = [];
  if (bodyIntersections > 0) {
    issues.push(`${bodyIntersections} vertex contact(s) remain close to avatar body.`);
  }
  if (garmentIntersections > 0) {
    issues.push(`${garmentIntersections} inter-garment overlap(s) remain.`);
  }
  if (spikeCount > 0) {
    issues.push(`${spikeCount} stretched edge(s) detected.`);
  }

  const approved = bodyIntersections === 0 && garmentIntersections === 0 && spikeCount === 0;
  const summary = approved
    ? `Layers verified clean (front/side/rear): ${garmentStates.length} garment mesh(es)${
        culledTotal > 0 ? `, ${culledTotal} covered triangles masked` : ''
      }${totalResolvedVertices > 0 ? `, ${totalResolvedVertices} vertices adjusted` : ''}.`
    : `Detected ${bodyIntersections} body / ${garmentIntersections} layer overlaps (${issues.join(' ')}).`;

  return {
    approved,
    poseId: options.poseId,
    totalPairsChecked,
    bodyIntersections,
    garmentIntersections,
    resolvedVertices: totalResolvedVertices,
    culledOccludedTriangles: culledTotal,
    spikeCount,
    viewCounts,
    pairReports,
    layers: options.layerMetrics || [],
    issues,
    summary,
  };
}
