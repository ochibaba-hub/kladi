import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { GarmentAssetMetadata, GarmentQualityCategory } from '../src/shared/types.ts';

const GARMENTS_DIR = path.resolve(process.cwd(), 'data', 'uploads', 'garments');
const MAX_GARMENT_BYTES = 25 * 1024 * 1024; // 25 MB limit for detailed real 3D garments

const CATEGORY_TO_SLOT: Record<
  GarmentQualityCategory,
  GarmentAssetMetadata['slot']
> = {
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

export function getGarmentAiAdapterStatus() {
  const apiKey = (process.env.GARMENT_AI_API_KEY || '').trim();
  const apiUrl = (process.env.GARMENT_AI_API_URL || '').trim();
  const configured = Boolean(apiKey && apiUrl && apiUrl.startsWith('https://'));
  return {
    configured,
    provider: 'garment_ai_adapter',
    mode: configured ? 'live' : 'unconfigured',
    missingEnvVars: [
      ...(apiKey ? [] : ['GARMENT_AI_API_KEY']),
      ...(apiUrl ? [] : ['GARMENT_AI_API_URL']),
    ],
    manualUploadSupported: true,
    note: configured
      ? 'External 3D garment reconstruction provider configured.'
      : 'Unconfigured. Set GARMENT_AI_API_KEY and GARMENT_AI_API_URL for automated reconstruction. Manual .glb/.gltf garment upload is fully active.',
  };
}

interface GltfJsonShape {
  asset?: { version?: string };
  meshes?: Array<{
    primitives?: Array<{
      indices?: number;
      attributes?: Record<string, number>;
      material?: number;
    }>;
  }>;
  accessors?: Array<{ count?: number }>;
  materials?: Array<{
    pbrMetallicRoughness?: Record<string, unknown>;
    normalTexture?: unknown;
  }>;
  textures?: Array<unknown>;
  skins?: Array<{ joints?: number[] }>;
}

/**
 * Inspects real .glb (binary magic 0x46546C67) or .gltf JSON structure server-side
 * without trusting client-claimed metadata.
 */
export function inspectGarmentBuffer(
  buffer: Buffer,
  format: 'glb' | 'gltf'
): {
  valid: boolean;
  meshCount: number;
  triangleCount: number;
  materialCount: number;
  textureCount: number;
  isRigged: boolean;
  hasPbrMaterials: boolean;
  validationIssues: string[];
  status: GarmentAssetMetadata['status'];
} {
  let gltf: GltfJsonShape | null = null;
  const issues: string[] = [];

  if (format === 'glb') {
    if (buffer.length < 20) {
      throw new Error('GLB file is too short to contain a valid header.');
    }
    const magic = buffer.readUInt32LE(0);
    if (magic !== 0x46546c67) {
      throw new Error('Invalid GLB binary header (expected glTF magic bytes).');
    }
    const version = buffer.readUInt32LE(4);
    if (version !== 2) {
      issues.push(`GLB version ${version} detected; version 2.0 is recommended.`);
    }
    const chunkLength = buffer.readUInt32LE(12);
    const chunkType = buffer.readUInt32LE(16);
    if (chunkType !== 0x4e4f534a || 20 + chunkLength > buffer.length) {
      throw new Error('GLB JSON chunk is missing or truncated.');
    }
    const jsonText = buffer.subarray(20, 20 + chunkLength).toString('utf8');
    gltf = JSON.parse(jsonText) as GltfJsonShape;
  } else {
    gltf = JSON.parse(buffer.toString('utf8')) as GltfJsonShape;
  }

  if (!gltf || !gltf.asset?.version) {
    throw new Error('Invalid glTF asset manifest (missing asset.version).');
  }

  const meshes = Array.isArray(gltf.meshes) ? gltf.meshes : [];
  const accessors = Array.isArray(gltf.accessors) ? gltf.accessors : [];
  const materials = Array.isArray(gltf.materials) ? gltf.materials : [];
  const textures = Array.isArray(gltf.textures) ? gltf.textures : [];
  const skins = Array.isArray(gltf.skins) ? gltf.skins : [];

  let triangleCount = 0;
  for (const m of meshes) {
    const prims = Array.isArray(m.primitives) ? m.primitives : [];
    for (const p of prims) {
      if (typeof p.indices === 'number' && accessors[p.indices]?.count) {
        triangleCount += Math.floor((accessors[p.indices]!.count || 0) / 3);
      } else if (
        typeof p.attributes?.POSITION === 'number' &&
        accessors[p.attributes.POSITION]?.count
      ) {
        triangleCount += Math.floor((accessors[p.attributes.POSITION]!.count || 0) / 3);
      }
    }
  }

  const hasPbrMaterials = materials.some((m) => Boolean(m.pbrMetallicRoughness));
  const isRigged = skins.some((s) => Array.isArray(s.joints) && s.joints.length > 0);

  if (meshes.length === 0 || triangleCount < 12) {
    issues.push('No valid 3D mesh geometry detected.');
  }
  if (!hasPbrMaterials) {
    issues.push('No PBR metallic-roughness materials detected.');
  }
  if (textures.length === 0) {
    issues.push('No embedded fabric textures detected.');
  }
  if (!isRigged) {
    issues.push('No skin/skeleton detected; garment will attach rigidly.');
  }
  if (triangleCount > 250000) {
    issues.push('Triangle count exceeds 250,000 real-time budget.');
  }

  let status: GarmentAssetMetadata['status'] = 'ready';
  if (meshes.length === 0 || triangleCount < 12) {
    status = 'unavailable';
  } else if (!hasPbrMaterials || triangleCount > 250000) {
    status = 'requires_adjustment';
  }

  return {
    valid: meshes.length > 0 && triangleCount >= 12,
    meshCount: meshes.length,
    triangleCount,
    materialCount: materials.length,
    textureCount: textures.length,
    isRigged,
    hasPbrMaterials,
    validationIssues: issues,
    status,
  };
}

export function saveValidatedGarmentAsset(input: {
  base64Data: string;
  fileName: string;
  category: GarmentQualityCategory;
  qualityNotes?: string;
  isTestAsset?: boolean;
}): GarmentAssetMetadata {
  const cleanName = (input.fileName || '').toLowerCase();
  const format: 'glb' | 'gltf' = cleanName.endsWith('.gltf') ? 'gltf' : 'glb';
  const rawBase64 = input.base64Data.includes(',')
    ? input.base64Data.split(',').pop() || ''
    : input.base64Data;
  const buffer = Buffer.from(rawBase64, 'base64');

  if (buffer.length < 20) {
    throw new Error('Uploaded garment file is empty.');
  }
  if (buffer.length > MAX_GARMENT_BYTES) {
    throw new Error('3D garment file exceeds the 25 MB limit.');
  }

  const inspection = inspectGarmentBuffer(buffer, format);
  if (!inspection.valid) {
    throw new Error(inspection.validationIssues[0] || 'Invalid 3D garment mesh.');
  }

  fs.mkdirSync(GARMENTS_DIR, { recursive: true });
  const storedName = `garment_${Date.now()}_${crypto.randomBytes(6).toString('hex')}.${format}`;
  const fullPath = path.resolve(GARMENTS_DIR, storedName);
  if (!fullPath.startsWith(GARMENTS_DIR + path.sep)) {
    throw new Error('Invalid destination path.');
  }
  fs.writeFileSync(fullPath, buffer);

  return {
    url: `/api/garments/assets/${storedName}`,
    format,
    category: input.category,
    slot: CATEGORY_TO_SLOT[input.category] || 'outerwear',
    status: inspection.status,
    fileSizeBytes: buffer.length,
    meshCount: inspection.meshCount,
    triangleCount: inspection.triangleCount,
    materialCount: inspection.materialCount,
    textureCount: inspection.textureCount,
    isRigged: inspection.isRigged,
    hasPbrMaterials: inspection.hasPbrMaterials,
    validationIssues: inspection.validationIssues,
    qualityNotes: input.qualityNotes?.slice(0, 300),
    isTestAsset: Boolean(input.isTestAsset),
    uploadedAt: new Date().toISOString(),
  };
}

export function resolveSafeGarmentAssetPath(filename: string): string | null {
  if (!/^garment_[a-zA-Z0-9_-]+\.(glb|gltf)$/.test(filename)) {
    return null;
  }
  const full = path.resolve(GARMENTS_DIR, filename);
  if (!full.startsWith(GARMENTS_DIR + path.sep)) return null;
  if (!fs.existsSync(full)) return null;
  return full;
}
