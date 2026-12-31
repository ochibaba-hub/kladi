import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type {
  FabricMaterialFinish,
  GarmentAssetStatus,
  GarmentQualityCategory,
} from '../../shared/types';
import type { AvatarTextureSet } from './proceduralTextures';
import {
  GARMENT_POLYGON_OFFSET,
  GARMENT_RENDER_ORDER,
  GARMENT_SLOT_PRIORITY,
  type GarmentSlot,
} from './garmentCollisionSolver';

export type ExtendedGarmentSlot =
  | GarmentSlot
  | 'headwear'
  | 'accessories';

export interface GarmentQualityCheckItem {
  check: string;
  passed: boolean;
  detail: string;
}

export interface GarmentQualityValidationResult {
  status: GarmentAssetStatus;
  meshCount: number;
  triangleCount: number;
  materialCount: number;
  textureCount: number;
  hasPbrMaterials: boolean;
  isRigged: boolean;
  boneMatchCount: number;
  totalRigBones: number;
  boundingSize: [number, number, number];
  issues: string[];
  checks: GarmentQualityCheckItem[];
  summary: string;
}

export interface MountedGarmentRecord {
  slot: ExtendedGarmentSlot;
  productId?: string;
  title: string;
  variantColor?: string;
  variantSize?: string;
  sourceUrl?: string;
  assetStatus: GarmentAssetStatus;
  isRigged: boolean;
  boneMatchCount: number;
  triangleCount: number;
  validation: GarmentQualityValidationResult;
}

export const KLADI_EXTERNAL_GARMENT_TAG = 'kladi-external-garment';

const CATEGORY_TO_SLOT: Record<GarmentQualityCategory, ExtendedGarmentSlot> = {
  tops: 'innerTop',
  shirts: 'innerTop',
  hoodies: 'midLayer',
  sweaters: 'midLayer',
  sweatshirts: 'midLayer',
  jackets: 'outerwear',
  blazers: 'outerwear',
  coats: 'outerwear',
  jeans: 'bottom',
  trousers: 'bottom',
  cargo: 'bottom',
  shorts: 'bottom',
  skirts: 'bottom',
  dresses: 'dress',
  jumpsuits: 'dress',
  sneakers: 'shoes',
  boots: 'shoes',
  formal_shoes: 'shoes',
  sandals: 'shoes',
  headwear: 'headwear',
  bags: 'accessories',
  belts: 'accessories',
  accessories: 'accessories',
};

export function resolveSlotForCategory(category?: GarmentQualityCategory | string | null): ExtendedGarmentSlot {
  if (!category) return 'outerwear';
  const key = category.toLowerCase() as GarmentQualityCategory;
  return CATEGORY_TO_SLOT[key] || 'outerwear';
}

/**
 * Physically based fabric material builder wired directly to KLADI's procedural weave,
 * bump, and roughness textures so cotton, denim, wool, leather, suede, linen, silk,
 * fleece, polyester, nylon, and satin each exhibit authentic surface response under light.
 */
export function buildFabricPbrMaterial(
  colorHex: string,
  finish: FabricMaterialFinish | string,
  slot: GarmentSlot,
  textures?: AvatarTextureSet | null,
  isShoe = false
): THREE.MeshPhysicalMaterial {
  const f = (finish || 'cotton').toLowerCase();
  const polyOffset = GARMENT_POLYGON_OFFSET[slot];
  const baseColor = new THREE.Color(colorHex || '#3A4B41');

  const common: THREE.MeshPhysicalMaterialParameters = {
    color: baseColor,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: polyOffset.factor,
    polygonOffsetUnits: polyOffset.units,
    metalness: 0.0,
    roughness: 0.86,
    envMapIntensity: 0.65,
    sheen: 0.32,
    sheenRoughness: 0.78,
    sheenColor: baseColor.clone().offsetHSL(0, -0.1, 0.14),
    clearcoat: 0.0,
    clearcoatRoughness: 0.5,
  };

  if (isShoe) {
    const isGlossy = f === 'leather';
    return new THREE.MeshPhysicalMaterial({
      ...common,
      roughness: isGlossy ? 0.34 : 0.62,
      metalness: 0.04,
      envMapIntensity: isGlossy ? 1.0 : 0.7,
      sheen: isGlossy ? 0.04 : 0.2,
      clearcoat: isGlossy ? 0.42 : 0.12,
      clearcoatRoughness: isGlossy ? 0.26 : 0.46,
      bumpMap: textures ? (isGlossy ? textures.leatherBump : textures.suedeBump) : null,
      bumpScale: isGlossy ? 0.004 : 0.003,
      roughnessMap: textures && isGlossy ? textures.leatherRough : null,
    });
  }

  switch (f) {
    case 'leather':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.38,
        metalness: 0.06,
        envMapIntensity: 1.05,
        sheen: 0.04,
        clearcoat: 0.44,
        clearcoatRoughness: 0.26,
        bumpMap: textures?.leatherBump || null,
        bumpScale: 0.0055,
        roughnessMap: textures?.leatherRough || null,
      });
    case 'suede':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.94,
        metalness: 0.0,
        envMapIntensity: 0.48,
        sheen: 0.78,
        sheenRoughness: 0.82,
        bumpMap: textures?.suedeBump || null,
        bumpScale: 0.0048,
      });
    case 'denim':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.88,
        metalness: 0.0,
        envMapIntensity: 0.52,
        sheen: 0.28,
        sheenRoughness: 0.84,
        map: textures?.denimAlbedo || null,
        bumpMap: textures?.denimBump || null,
        bumpScale: 0.006,
      });
    case 'wool':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.45,
        sheen: 0.62,
        sheenRoughness: 0.78,
        map: textures?.woolAlbedo || null,
        bumpMap: textures?.woolBump || null,
        bumpScale: 0.0065,
      });
    case 'fleece':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.4,
        sheen: 0.72,
        sheenRoughness: 0.88,
        bumpMap: textures?.fleeceBump || null,
        bumpScale: 0.0075,
      });
    case 'linen':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.91,
        metalness: 0.0,
        envMapIntensity: 0.48,
        sheen: 0.22,
        sheenRoughness: 0.88,
        map: textures?.linenAlbedo || null,
        bumpMap: textures?.linenBump || null,
        bumpScale: 0.0052,
      });
    case 'silk':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.34,
        metalness: 0.04,
        envMapIntensity: 0.92,
        sheen: 0.92,
        sheenRoughness: 0.32,
        bumpMap: textures?.silkBump || null,
        bumpScale: 0.0022,
      });
    case 'satin':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.28,
        metalness: 0.06,
        envMapIntensity: 0.95,
        sheen: 0.88,
        sheenRoughness: 0.28,
        bumpMap: textures?.satinBump || null,
        bumpScale: 0.0024,
      });
    case 'nylon':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.42,
        metalness: 0.04,
        envMapIntensity: 0.8,
        sheen: 0.14,
        clearcoat: 0.22,
        clearcoatRoughness: 0.38,
        bumpMap: textures?.nylonBump || null,
        bumpScale: 0.0036,
      });
    case 'polyester':
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.62,
        metalness: 0.02,
        envMapIntensity: 0.68,
        sheen: 0.26,
        sheenRoughness: 0.65,
        bumpMap: textures?.polyesterBump || null,
        bumpScale: 0.0032,
      });
    case 'cotton':
    default:
      return new THREE.MeshPhysicalMaterial({
        ...common,
        roughness: 0.9,
        metalness: 0.0,
        envMapIntensity: 0.46,
        sheen: 0.28,
        sheenRoughness: 0.86,
        bumpMap: textures?.cottonBump || null,
        bumpScale: 0.0046,
      });
  }
}

/**
 * 12-Point Automated Garment Quality Control Validator.
 * Evaluates geometry integrity, PBR materials, texture availability, orientation,
 * skeleton compatibility, skin weights, and polycount budget before approving try-on.
 */
export function validateGarmentSceneQuality(
  garmentScene: THREE.Object3D,
  avatarModel?: THREE.Object3D | null
): GarmentQualityValidationResult {
  const avatarBones = new Set<string>();
  if (avatarModel) {
    avatarModel.traverse((o) => {
      if ((o as THREE.Bone).isBone && o.name) {
        avatarBones.add(o.name.toLowerCase());
      }
    });
  }

  let meshCount = 0;
  let triangleCount = 0;
  const matSet = new Set<THREE.Material>();
  const texSet = new Set<THREE.Texture>();
  let hasPbrMaterials = false;
  let hasNormals = true;
  let hasValidSkinWeights = true;
  let isRigged = false;
  let totalRigBones = 0;
  let boneMatchCount = 0;
  const matchedBoneNames = new Set<string>();

  garmentScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
    meshCount += 1;
    const geo = mesh.geometry;
    triangleCount += geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3;
    if (!geo.attributes.normal) hasNormals = false;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      matSet.add(m);
      const sm = m as THREE.MeshStandardMaterial;
      if (sm.isMeshStandardMaterial || (sm as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
        hasPbrMaterials = true;
      }
      if (sm.map) texSet.add(sm.map);
      if (sm.normalMap) texSet.add(sm.normalMap);
      if (sm.roughnessMap) texSet.add(sm.roughnessMap);
      if (sm.metalnessMap) texSet.add(sm.metalnessMap);
      if (sm.aoMap) texSet.add(sm.aoMap);
      if (sm.bumpMap) texSet.add(sm.bumpMap);
    }

    const skin = obj as THREE.SkinnedMesh;
    if (skin.isSkinnedMesh && skin.skeleton?.bones?.length) {
      isRigged = true;
      totalRigBones = Math.max(totalRigBones, skin.skeleton.bones.length);
      for (const b of skin.skeleton.bones) {
        const key = (b.name || '').toLowerCase();
        if (avatarBones.has(key) && !matchedBoneNames.has(key)) {
          matchedBoneNames.add(key);
          boneMatchCount += 1;
        }
      }
      const sw = geo.attributes.skinWeight;
      if (sw) {
        let badCount = 0;
        const sampleStep = Math.max(1, Math.floor(sw.count / 64));
        for (let i = 0; i < sw.count; i += sampleStep) {
          const sum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
          if (!Number.isFinite(sum) || sum < 0.5 || sum > 1.5) badCount += 1;
        }
        if (badCount > 2) hasValidSkinWeights = false;
      }
    }
  });

  triangleCount = Math.round(triangleCount);
  garmentScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(garmentScene);
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z);
  const proportionsOk = maxDim > 0.05 && maxDim < 10.0 && Number.isFinite(maxDim);

  const checks: GarmentQualityCheckItem[] = [
    { check: 'Valid 3D geometry', passed: meshCount > 0 && triangleCount >= 12, detail: `${meshCount} mesh(es), ${triangleCount.toLocaleString()} tris` },
    { check: 'Surface normals', passed: hasNormals, detail: hasNormals ? 'Normals present' : 'Missing normals' },
    { check: 'Material assignments', passed: matSet.size > 0, detail: `${matSet.size} material(s)` },
    { check: 'PBR materials', passed: hasPbrMaterials, detail: hasPbrMaterials ? 'Standard/Physical PBR' : 'Non-PBR shader' },
    { check: 'Texture availability', passed: texSet.size > 0, detail: texSet.size > 0 ? `${texSet.size} texture map(s)` : 'Solid color / untextured' },
    { check: 'Garment proportions', passed: proportionsOk, detail: `${size.x.toFixed(2)}×${size.y.toFixed(2)}×${size.z.toFixed(2)}m` },
    { check: 'Performance budget', passed: triangleCount <= 250000, detail: triangleCount <= 250000 ? 'Within real-time budget' : 'High poly (>250k tris)' },
    { check: 'Skeleton rigging', passed: isRigged, detail: isRigged ? `${totalRigBones} bone(s)` : 'Static (rigid attachment)' },
    { check: 'Bone compatibility', passed: !avatarModel || !isRigged || boneMatchCount > 0, detail: avatarModel ? `${boneMatchCount} matching bone(s)` : 'Pending avatar check' },
    { check: 'Skin weight health', passed: !isRigged || hasValidSkinWeights, detail: hasValidSkinWeights ? 'Normalized' : 'Unnormalized weights' },
    { check: 'Orientation', passed: Number.isFinite(size.y) && size.y > 0.02, detail: 'Y-up glTF coordinate check' },
    { check: 'Attachment readiness', passed: meshCount > 0 && proportionsOk, detail: proportionsOk ? 'Ready to mount' : 'Scale requires adjustment' },
  ];

  const issues: string[] = [];
  if (meshCount === 0 || triangleCount < 12) issues.push('Missing or empty 3D garment geometry.');
  if (!hasPbrMaterials) issues.push('Garment uses non-PBR materials; fabric sheen may look flat.');
  if (texSet.size === 0) issues.push('No embedded fabric textures detected; PBR procedural weave fallback applies.');
  if (!proportionsOk) issues.push(`Unusual garment bounding scale (${maxDim.toFixed(2)}m).`);
  if (triangleCount > 250000) issues.push('Very high triangle count may impact mobile frame rate.');
  if (!isRigged) issues.push('Garment is static (no skeleton); it will follow root transform instead of flexing with poses.');
  if (isRigged && avatarModel && boneMatchCount === 0) issues.push('Skeleton bone names do not match the imported avatar rig.');
  if (!hasValidSkinWeights) issues.push('Some vertices have unnormalized skin weights.');

  let status: GarmentAssetStatus = 'ready';
  if (meshCount === 0 || triangleCount < 12) {
    status = 'unavailable';
  } else if (!proportionsOk || !hasPbrMaterials || (isRigged && avatarModel && boneMatchCount === 0) || !hasValidSkinWeights) {
    status = 'requires_adjustment';
  }

  const summary =
    status === 'ready'
      ? `Ready for 3D Try-On (${triangleCount.toLocaleString()} tris, ${matSet.size} mat, ${texSet.size} tex${isRigged ? `, ${boneMatchCount} bones matched` : ''}).`
      : status === 'requires_adjustment'
      ? `Requires Adjustment: ${issues.slice(0, 2).join(' ')}`
      : '3D Asset Unavailable.';

  return {
    status,
    meshCount,
    triangleCount,
    materialCount: matSet.size,
    textureCount: texSet.size,
    hasPbrMaterials,
    isRigged,
    boneMatchCount,
    totalRigBones,
    boundingSize: [Number(size.x.toFixed(3)), Number(size.y.toFixed(3)), Number(size.z.toFixed(3))],
    issues,
    checks,
    summary,
  };
}

// LRU Cache of lazily fetched GLB/GLTF ArrayBuffers (capped so memory stays bounded)
const garmentBufferCache = new Map<string, ArrayBuffer>();
const MAX_CACHED_GARMENTS = 12;

export async function fetchGarmentBufferCached(url: string): Promise<ArrayBuffer> {
  const existing = garmentBufferCache.get(url);
  if (existing) {
    // Move to most-recently-used position
    garmentBufferCache.delete(url);
    garmentBufferCache.set(url, existing);
    return existing.slice(0);
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Unable to fetch 3D garment asset (HTTP ${res.status}).`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 12) {
    throw new Error('Downloaded 3D garment asset is empty or corrupted.');
  }
  if (garmentBufferCache.size >= MAX_CACHED_GARMENTS) {
    const oldestKey = garmentBufferCache.keys().next().value;
    if (oldestKey) garmentBufferCache.delete(oldestKey);
  }
  garmentBufferCache.set(url, buf);
  return buf.slice(0);
}

export function clearGarmentBufferCache(): void {
  garmentBufferCache.clear();
}

/**
 * Removes and disposes any previously mounted external garment occupying the specified slot
 * without disturbing any other clothing slots.
 */
export function removeGarmentSlotFromAvatar(
  avatarModel: THREE.Object3D,
  slot: ExtendedGarmentSlot,
  disposeFn: (obj: THREE.Object3D) => void
): boolean {
  const toRemove: THREE.Object3D[] = [];
  avatarModel.traverse((obj) => {
    if (obj.userData?.[KLADI_EXTERNAL_GARMENT_TAG] === true && obj.userData.kladiLayerSlot === slot) {
      toRemove.push(obj);
    }
  });
  for (const obj of toRemove) {
    disposeFn(obj);
    obj.parent?.remove(obj);
  }
  return toRemove.length > 0;
}

/**
 * Parses and independently mounts a real GLB/GLTF garment asset into a specific clothing slot
 * without resetting any other worn garments. Binds matching bones onto the avatar skeleton and
 * validates 12-point quality control metrics.
 */
export async function mountExternalGarmentToSlot(
  avatarModel: THREE.Object3D,
  buffer: ArrayBuffer,
  meta: {
    slot: ExtendedGarmentSlot;
    title: string;
    productId?: string;
    variantColor?: string;
    variantSize?: string;
    sourceUrl?: string;
  },
  disposeFn: (obj: THREE.Object3D) => void
): Promise<MountedGarmentRecord> {
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (res) => resolve(res),
      (err) => reject(err instanceof Error ? err : new Error('Could not parse 3D garment file (.glb/.gltf).'))
    );
  });

  // Remove ONLY the old asset in THIS slot — preserve every other worn garment!
  removeGarmentSlotFromAvatar(avatarModel, meta.slot, disposeFn);

  const garmentScene = gltf.scene;
  const validation = validateGarmentSceneQuality(garmentScene, avatarModel);

  const avatarBones = new Map<string, THREE.Bone>();
  avatarModel.traverse((obj) => {
    if ((obj as THREE.Bone).isBone && obj.name) {
      avatarBones.set(obj.name.toLowerCase(), obj as THREE.Bone);
    }
  });

  const renderSlot =
    meta.slot === 'headwear' || meta.slot === 'accessories' ? 'outerwear' : meta.slot;
  const priority =
    meta.slot === 'headwear'
      ? 60
      : meta.slot === 'accessories'
      ? 65
      : GARMENT_SLOT_PRIORITY[meta.slot];

  let boneMatchCount = 0;
  let boundAnySkinned = false;

  garmentScene.name = `kladi-ext-garment-${meta.slot}`;
  garmentScene.userData[KLADI_EXTERNAL_GARMENT_TAG] = true;
  garmentScene.userData.kladiLayerSlot = meta.slot;
  garmentScene.userData.kladiProductId = meta.productId || null;

  garmentScene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.renderOrder = GARMENT_RENDER_ORDER[renderSlot];
      mesh.userData[KLADI_EXTERNAL_GARMENT_TAG] = true;
      mesh.userData.kladiGarmentLayer = meta.title;
      mesh.userData.kladiLayerSlot = meta.slot;
      mesh.userData.kladiLayerPriority = priority;
      mesh.userData.kladiProductId = meta.productId || null;
      // Optional tint override if caller requested a color variant on a neutral base material
      if (meta.variantColor && /^#[0-9a-fA-F]{6}$/.test(meta.variantColor)) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const sm = m as THREE.MeshStandardMaterial;
          if (sm && sm.color && !sm.map) {
            sm.color.set(meta.variantColor);
          }
        }
      }
    }
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = obj as THREE.SkinnedMesh;
      sm.frustumCulled = false;
      const oldBones = sm.skeleton?.bones || [];
      const newBones: THREE.Bone[] = [];
      for (const b of oldBones) {
        const match = avatarBones.get((b.name || '').toLowerCase());
        if (match) {
          newBones.push(match);
          boneMatchCount += 1;
        } else {
          newBones.push(b);
        }
      }
      if (
        newBones.length > 0 &&
        boneMatchCount > 0 &&
        sm.skeleton?.boneInverses?.length === newBones.length
      ) {
        sm.bind(new THREE.Skeleton(newBones, sm.skeleton.boneInverses));
        boundAnySkinned = true;
      }
    }
  });

  // Normalize scale if an unrigged garment was authored in cm or mm
  if (!boundAnySkinned) {
    garmentScene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(garmentScene);
    const size = box.getSize(new THREE.Vector3());
    if (size.y > 4.0) {
      const s = 0.7 / size.y;
      garmentScene.scale.multiplyScalar(s);
    }
  }

  avatarModel.add(garmentScene);

  return {
    slot: meta.slot,
    productId: meta.productId,
    title: meta.title,
    variantColor: meta.variantColor,
    variantSize: meta.variantSize,
    sourceUrl: meta.sourceUrl,
    assetStatus: validation.status,
    isRigged: validation.isRigged,
    boneMatchCount,
    triangleCount: validation.triangleCount,
    validation,
  };
}
