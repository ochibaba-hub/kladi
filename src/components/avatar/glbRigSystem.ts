import * as THREE from 'three';
import type { AvatarIdentity, OutfitConfig } from '../../shared/types';
import {
  type GarmentSlot,
  type GarmentLayerMetrics,
  type GarmentCollisionReport,
  GARMENT_SLOT_PRIORITY,
  GARMENT_RENDER_ORDER,
  GARMENT_POLYGON_OFFSET,
  getGarmentThicknessMeters,
  getBaseBodyMarginMeters,
  getInterLayerGapMeters,
  computeMarginScale,
  buildWeldedAdjacency,
  smoothExtrusionDeltas,
  buildProtectedBoundaryMask,
  appendFabricThicknessRim,
  validateAndResolveGarmentCollisions,
} from './garmentCollisionSolver';
import { buildFabricPbrMaterial } from './garmentEngine';
import type { AvatarTextureSet } from './proceduralTextures';

export type { GarmentCollisionReport, GarmentLayerMetrics, GarmentSlot };

export const KLADI_GLB_ACCESSORY_TAG = 'kladi-glb-accessory';
export const KLADI_GLB_GARMENT_TAG = 'kladi-glb-garment';
export const KLADI_HAIR_ATTACHMENT_TAG = 'kladi-hair-attachment';

export type HumanoidBoneKey =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'neck'
  | 'head'
  | 'leftShoulder'
  | 'rightShoulder'
  | 'leftArm'
  | 'rightArm'
  | 'leftFore'
  | 'rightFore'
  | 'leftHand'
  | 'rightHand'
  | 'leftUpLeg'
  | 'rightUpLeg'
  | 'leftLeg'
  | 'rightLeg'
  | 'leftFoot'
  | 'rightFoot';

export type DetectedRigConvention =
  | 'kladi_rig'
  | 'mixamo'
  | 'avaturn_rpm'
  | 'metaperson'
  | 'vrm'
  | 'unreal'
  | 'character_creator'
  | 'biped'
  | 'humanoid_generic'
  | 'static_mesh';

export interface DetailedRigCompatibilityReport {
  compatible: boolean;
  rigType: DetectedRigConvention;
  boneCount: number;
  skinnedMeshCount: number;
  hasValidSkinWeights: boolean;
  hasValidHierarchy: boolean;
  hasBindPose: boolean;
  morphTargetCount: number;
  hasFacialMorphs: boolean;
  supportsPoses: boolean;
  supportsClothingAttachment: boolean;
  supportsBodyProportions: boolean;
  supportsAccessories: boolean;
  mappedBones: string[];
  missingBones: string[];
  warnings: string[];
  message: string;
}

export interface BoneMappingResult {
  bones: Partial<Record<HumanoidBoneKey, THREE.Object3D>>;
  boneCount: number;
  skinnedMeshCount: number;
  hasValidSkinWeights: boolean;
  hasValidHierarchy: boolean;
  hasBindPose: boolean;
  rigType: DetectedRigConvention;
}

function normalizeBoneName(raw: string): string {
  return raw
    .trim()
    .replace(/^mixamorig\d*:/i, 'mixamorig_')
    .replace(/^mixamorig(?=[A-Z])/i, 'mixamorig_')
    .replace(/^armature[:_|]/i, '')
    .replace(/^skeleton[:_|]/i, '')
    .replace(/^cc_base_/i, '')
    .replace(/^bip0*\d+[\s_:-]*/i, '')
    .replace(/^j_bip_[a-z]_/i, (m) => m.toLowerCase())
    .replace(/[:.\-\s]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase();
}

const BONE_ALIASES: Record<HumanoidBoneKey, RegExp[]> = {
  hips: [
    /^(mixamorig_)?hips?$/,
    /^pelvis$/,
    /^root_?hip$/,
    /^j_bip_c_hips$/,
    /^hip_?center$/,
    /^cog$/,
    /^waist$/,
  ],
  spine: [
    /^(mixamorig_)?spine$/,
    /^spine_?0?1$/,
    /^j_bip_c_spine$/,
    /^waist_?0?1$/,
    /^lower_?spine$/,
    /^abdomen$/,
    /^torso$/,
  ],
  chest: [
    /^(mixamorig_)?spine2$/,
    /^(mixamorig_)?spine1$/,
    /^spine_?0?[23]$/,
    /^chest$/,
    /^upper_?chest$/,
    /^j_bip_c_(upper)?chest$/,
    /^thorax$/,
    /^ribcage$/,
  ],
  neck: [/^(mixamorig_)?neck$/, /^neck_?0?1$/, /^j_bip_c_neck$/],
  head: [/^(mixamorig_)?head$/, /^head_?0?1$/, /^head_?bone$/, /^j_bip_c_head$/],
  leftShoulder: [
    /^(mixamorig_)?leftshoulder$/,
    /^shoulder_l$/,
    /^l_shoulder$/,
    /^left_?clavicle$/,
    /^clavicle_l$/,
    /^l_clavicle$/,
    /^j_bip_l_shoulder$/,
  ],
  rightShoulder: [
    /^(mixamorig_)?rightshoulder$/,
    /^shoulder_r$/,
    /^r_shoulder$/,
    /^right_?clavicle$/,
    /^clavicle_r$/,
    /^r_clavicle$/,
    /^j_bip_r_shoulder$/,
  ],
  leftArm: [
    /^(mixamorig_)?leftarm$/,
    /^(mixamorig_)?leftupperarm$/,
    /^upper_?arm_l$/,
    /^l_upper_?arm$/,
    /^left_?upper_?arm$/,
    /^arm_l$/,
    /^l_arm$/,
    /^j_bip_l_upperarm$/,
    /^upperarm_l$/,
  ],
  rightArm: [
    /^(mixamorig_)?rightarm$/,
    /^(mixamorig_)?rightupperarm$/,
    /^upper_?arm_r$/,
    /^r_upper_?arm$/,
    /^right_?upper_?arm$/,
    /^arm_r$/,
    /^r_arm$/,
    /^j_bip_r_upperarm$/,
    /^upperarm_r$/,
  ],
  leftFore: [
    /^(mixamorig_)?leftforearm$/,
    /^(mixamorig_)?leftlowerarm$/,
    /^lower_?arm_l$/,
    /^l_lower_?arm$/,
    /^left_?lower_?arm$/,
    /^fore_?arm_l$/,
    /^l_fore_?arm$/,
    /^left_?fore_?arm$/,
    /^elbow_l$/,
    /^j_bip_l_lowerarm$/,
    /^lowerarm_l$/,
  ],
  rightFore: [
    /^(mixamorig_)?rightforearm$/,
    /^(mixamorig_)?rightlowerarm$/,
    /^lower_?arm_r$/,
    /^r_lower_?arm$/,
    /^right_?lower_?arm$/,
    /^fore_?arm_r$/,
    /^r_fore_?arm$/,
    /^right_?fore_?arm$/,
    /^elbow_r$/,
    /^j_bip_r_lowerarm$/,
    /^lowerarm_r$/,
  ],
  leftHand: [
    /^(mixamorig_)?lefthand$/,
    /^hand_l$/,
    /^l_hand$/,
    /^left_?hand$/,
    /^wrist_l$/,
    /^j_bip_l_hand$/,
  ],
  rightHand: [
    /^(mixamorig_)?righthand$/,
    /^hand_r$/,
    /^r_hand$/,
    /^right_?hand$/,
    /^wrist_r$/,
    /^j_bip_r_hand$/,
  ],
  leftUpLeg: [
    /^(mixamorig_)?leftupleg$/,
    /^(mixamorig_)?leftupperleg$/,
    /^thigh_l$/,
    /^l_thigh$/,
    /^left_?thigh$/,
    /^up_?leg_l$/,
    /^upper_?leg_l$/,
    /^left_?upper_?leg$/,
    /^j_bip_l_upperleg$/,
  ],
  rightUpLeg: [
    /^(mixamorig_)?rightupleg$/,
    /^(mixamorig_)?rightupperleg$/,
    /^thigh_r$/,
    /^r_thigh$/,
    /^right_?thigh$/,
    /^up_?leg_r$/,
    /^upper_?leg_r$/,
    /^right_?upper_?leg$/,
    /^j_bip_r_upperleg$/,
  ],
  leftLeg: [
    /^(mixamorig_)?leftleg$/,
    /^(mixamorig_)?leftlowerleg$/,
    /^calf_l$/,
    /^l_calf$/,
    /^shin_l$/,
    /^lower_?leg_l$/,
    /^left_?lower_?leg$/,
    /^left_?shin$/,
    /^j_bip_l_lowerleg$/,
  ],
  rightLeg: [
    /^(mixamorig_)?rightleg$/,
    /^(mixamorig_)?rightlowerleg$/,
    /^calf_r$/,
    /^r_calf$/,
    /^shin_r$/,
    /^lower_?leg_r$/,
    /^right_?lower_?leg$/,
    /^right_?shin$/,
    /^j_bip_r_lowerleg$/,
  ],
  leftFoot: [
    /^(mixamorig_)?leftfoot$/,
    /^foot_l$/,
    /^l_foot$/,
    /^left_?foot$/,
    /^ankle_l$/,
    /^j_bip_l_foot$/,
  ],
  rightFoot: [
    /^(mixamorig_)?rightfoot$/,
    /^foot_r$/,
    /^r_foot$/,
    /^right_?foot$/,
    /^ankle_r$/,
    /^j_bip_r_foot$/,
  ],
};

const CORE_REQUIRED_BONES: HumanoidBoneKey[] = [
  'hips',
  'spine',
  'head',
  'leftArm',
  'rightArm',
  'leftFore',
  'rightFore',
  'leftUpLeg',
  'rightUpLeg',
  'leftLeg',
  'rightLeg',
];

function isDescendantOf(node: THREE.Object3D, possibleAncestor: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = node.parent;
  while (cur) {
    if (cur === possibleAncestor) return true;
    cur = cur.parent;
  }
  return false;
}

export function mapHumanoidBones(root: THREE.Object3D): BoneMappingResult {
  const bones: Partial<Record<HumanoidBoneKey, THREE.Object3D>> = {};
  let boneCount = 0;
  let skinnedMeshCount = 0;
  let hasValidSkinWeights = false;
  let hasBindPose = false;

  let sawMixamo = false;
  let sawVrm = false;
  let sawCC = false;
  let sawUnreal = false;
  let sawBiped = false;
  let sawMetaPerson = false;
  let sawAvaturnStyle = false;

  // Prefer actual Bone nodes over generic Group/Mesh nodes that happen to share names
  const boneCandidates: THREE.Object3D[] = [];
  const otherCandidates: THREE.Object3D[] = [];

  root.traverse((obj) => {
    if (obj.userData?.[KLADI_GLB_ACCESSORY_TAG] || obj.userData?.[KLADI_GLB_GARMENT_TAG] || obj.userData?.[KLADI_HAIR_ATTACHMENT_TAG]) {
      return;
    }
    const raw = obj.name || '';
    if (/metaperson|avatarsdk|avatar_head|avatarbody/i.test(raw)) sawMetaPerson = true;

    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      skinnedMeshCount += 1;
      const sm = obj as THREE.SkinnedMesh;
      const skinWeights = sm.geometry?.attributes?.skinWeight;
      const skinIndices = sm.geometry?.attributes?.skinIndex;
      if (skinWeights && skinIndices && skinWeights.count > 0) {
        // Sample first few vertices for non-zero weights
        let nonzero = 0;
        const limit = Math.min(skinWeights.count, 16);
        for (let i = 0; i < limit; i++) {
          const sum =
            Math.abs(skinWeights.getX(i)) +
            Math.abs(skinWeights.getY(i)) +
            Math.abs(skinWeights.getZ(i)) +
            Math.abs(skinWeights.getW(i));
          if (sum > 0.001) nonzero++;
        }
        if (nonzero > 0) hasValidSkinWeights = true;
      }
      if (sm.skeleton && sm.skeleton.boneInverses?.length > 0) {
        hasBindPose = true;
      }
    }

    if ((obj as THREE.Bone).isBone) {
      boneCount += 1;
      if (/^mixamorig/i.test(raw)) sawMixamo = true;
      if (/^j_bip_/i.test(raw)) sawVrm = true;
      if (/^cc_base_/i.test(raw)) sawCC = true;
      if (/^(pelvis|spine_01|upperarm_l|lowerarm_l|calf_l)$/i.test(raw)) sawUnreal = true;
      if (/^bip0*\d+/i.test(raw)) sawBiped = true;
      if (/^(hips|spine|leftarm|rightarm|leftupleg|rightupleg)$/i.test(raw)) sawAvaturnStyle = true;
      boneCandidates.push(obj);
    } else if (raw) {
      otherCandidates.push(obj);
    }
  });

  const assignList = (list: THREE.Object3D[]) => {
    for (const obj of list) {
      const norm = normalizeBoneName(obj.name || '');
      if (!norm) continue;
      for (const [key, regexes] of Object.entries(BONE_ALIASES) as Array<[HumanoidBoneKey, RegExp[]]>) {
        if (bones[key]) continue;
        if (regexes.some((re) => re.test(norm))) {
          bones[key] = obj;
        }
      }
    }
  };

  assignList(boneCandidates);
  // Secondary pass: allow non-Bone named transforms only if boneCandidates didn't fill key slot
  assignList(otherCandidates);

  // If spine2/chest wasn't found separately, fall back to spine for chest socket attachment
  if (!bones.chest && bones.spine) {
    bones.chest = bones.spine;
  }

  // Fallback heuristics for fuzzy bone names if strict alias missed
  if (boneCandidates.length >= 6) {
    for (const bone of boneCandidates) {
      const n = normalizeBoneName(bone.name);
      if (!bones.head && /\bhead\b/.test(n) && !/top|end|hair|eye|jaw/.test(n)) bones.head = bone;
      if (!bones.neck && /\bneck\b/.test(n)) bones.neck = bone;
      if (!bones.hips && /(hip|pelvis)/.test(n)) bones.hips = bone;
      if (!bones.leftHand && /hand/.test(n) && /(^l_|_l$|left)/.test(n)) bones.leftHand = bone;
      if (!bones.rightHand && /hand/.test(n) && /(^r_|_r$|right)/.test(n)) bones.rightHand = bone;
      if (!bones.leftArm && /(upperarm|arm)/.test(n) && !/fore|lower|hand|clav/.test(n) && /(^l_|_l$|left)/.test(n)) bones.leftArm = bone;
      if (!bones.rightArm && /(upperarm|arm)/.test(n) && !/fore|lower|hand|clav/.test(n) && /(^r_|_r$|right)/.test(n)) bones.rightArm = bone;
      if (!bones.leftFore && /(forearm|lowerarm|elbow)/.test(n) && /(^l_|_l$|left)/.test(n)) bones.leftFore = bone;
      if (!bones.rightFore && /(forearm|lowerarm|elbow)/.test(n) && /(^r_|_r$|right)/.test(n)) bones.rightFore = bone;
    }
  }

  const hasValidHierarchy = Boolean(
    bones.hips &&
      ((bones.spine && isDescendantOf(bones.spine, bones.hips)) ||
        (bones.head && isDescendantOf(bones.head, bones.hips)))
  );

  let rigType: DetectedRigConvention = 'humanoid_generic';
  if (boneCount === 0 && !bones.leftArm && !bones.head) {
    rigType = 'static_mesh';
  } else if (sawMixamo) {
    rigType = 'mixamo';
  } else if (sawVrm) {
    rigType = 'vrm';
  } else if (sawCC) {
    rigType = 'character_creator';
  } else if (sawUnreal) {
    rigType = 'unreal';
  } else if (sawBiped) {
    rigType = 'biped';
  } else if (sawMetaPerson) {
    rigType = 'metaperson';
  } else if (sawAvaturnStyle) {
    rigType = 'avaturn_rpm';
  }

  return {
    bones,
    boneCount,
    skinnedMeshCount,
    hasValidSkinWeights,
    hasValidHierarchy,
    hasBindPose,
    rigType,
  };
}

export function analyzeGlbCompatibility(root: THREE.Object3D): DetailedRigCompatibilityReport {
  const mapped = mapHumanoidBones(root);
  const mappedBones = Object.keys(mapped.bones);
  const missingBones = CORE_REQUIRED_BONES.filter((k) => !mapped.bones[k]);
  const warnings: string[] = [];

  let morphTargetCount = 0;
  const morphNames = new Set<string>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh && mesh.morphTargetDictionary) {
      for (const name of Object.keys(mesh.morphTargetDictionary)) {
        morphNames.add(name);
      }
    }
  });
  morphTargetCount = morphNames.size;
  const hasFacialMorphs = Array.from(morphNames).some((n) =>
    /jaw|mouth|smile|brow|eye|blink|cheek|nose|lip|viseme|arkit/i.test(n)
  );

  const hasArms = Boolean(mapped.bones.leftArm && mapped.bones.rightArm);
  const hasCore = Boolean(mapped.bones.hips || mapped.bones.spine || mapped.bones.head);

  if (mapped.boneCount === 0 && !hasArms && !mapped.bones.head) {
    return {
      compatible: false,
      rigType: 'static_mesh',
      boneCount: 0,
      skinnedMeshCount: mapped.skinnedMeshCount,
      hasValidSkinWeights: false,
      hasValidHierarchy: false,
      hasBindPose: false,
      morphTargetCount,
      hasFacialMorphs,
      supportsPoses: false,
      supportsClothingAttachment: false,
      supportsBodyProportions: false,
      supportsAccessories: false,
      mappedBones,
      missingBones,
      warnings: [
        'No humanoid skeleton found. Static meshes cannot bend for poses or animate garments.',
        'Export a rigged GLB from MetaPerson Creator, Mixamo, Avaturn, or Blender to enable full studio controls.',
      ],
      message:
        'Static mesh detected (no skeleton). You can still rotate, zoom, and preview hairstyles anchored to the crown.',
    };
  }

  if (mapped.skinnedMeshCount > 0 && !mapped.hasValidSkinWeights) {
    warnings.push('SkinnedMesh present but skin weights appear empty or zeroed.');
  }
  if (!mapped.hasValidHierarchy && mapped.boneCount > 0) {
    warnings.push('Bone hierarchy does not link Spine/Head beneath Hips; pose rotations may behave unexpectedly.');
  }
  if (missingBones.length > 0) {
    warnings.push(`Missing optional/standard joints: ${missingBones.join(', ')}.`);
  }
  if (!hasFacialMorphs) {
    warnings.push('No facial morph targets/blendshapes found in this GLB; Face sliders require a morph-enabled avatar.');
  }

  const supportsPoses = hasArms && hasCore;
  const supportsAccessories = Boolean(
    mapped.bones.head || mapped.bones.neck || mapped.bones.leftHand || mapped.bones.rightHand || mapped.bones.hips
  );
  const supportsClothingAttachment = Boolean(mapped.bones.spine || mapped.bones.hips);
  const supportsBodyProportions = Boolean(mapped.bones.hips || mapped.bones.spine || mapped.bones.leftArm);

  const labelMap: Record<DetectedRigConvention, string> = {
    kladi_rig: 'KLADI',
    mixamo: 'Mixamo',
    avaturn_rpm: 'Avaturn / RPM',
    metaperson: 'MetaPerson',
    vrm: 'VRM Humanoid',
    unreal: 'Unreal Engine',
    character_creator: 'Character Creator',
    biped: '3ds Max Biped',
    humanoid_generic: 'Humanoid',
    static_mesh: 'Static',
  };

  return {
    compatible: supportsPoses,
    rigType: mapped.rigType,
    boneCount: mapped.boneCount,
    skinnedMeshCount: mapped.skinnedMeshCount,
    hasValidSkinWeights: mapped.hasValidSkinWeights,
    hasValidHierarchy: mapped.hasValidHierarchy,
    hasBindPose: mapped.hasBindPose,
    morphTargetCount,
    hasFacialMorphs,
    supportsPoses,
    supportsClothingAttachment,
    supportsBodyProportions,
    supportsAccessories,
    mappedBones,
    missingBones,
    warnings,
    message: supportsPoses
      ? `Compatible ${labelMap[mapped.rigType]} skeleton (${mappedBones.length} joints mapped, ${mapped.skinnedMeshCount} skinned mesh${mapped.skinnedMeshCount === 1 ? '' : 'es'}${hasFacialMorphs ? `, ${morphTargetCount} morphs` : ''}).`
      : `Partial ${labelMap[mapped.rigType]} skeleton (${mappedBones.length} joints mapped). Missing ${missingBones.slice(0, 4).join(', ')}.`,
  };
}

/**
 * Cleanly remove and dispose ALL previous objects tagged with a specific userData marker
 * across the entire imported GLB hierarchy (prevents stacking/leaks).
 */
export function removeTaggedObjects(
  root: THREE.Object3D,
  tagKey: string,
  disposeFn: (obj: THREE.Object3D) => void
): number {
  const toRemove: THREE.Object3D[] = [];
  root.traverse((child) => {
    if (child.userData?.[tagKey] === true || child.name === tagKey) {
      toRemove.push(child);
    }
  });
  for (const node of toRemove) {
    disposeFn(node);
    node.parent?.remove(node);
  }
  return toRemove.length;
}

/**
 * Compute uniform inverse scale so child meshes attached directly inside scaled GLB bones
 * stay in natural world-space meters (1 unit = 1m).
 */
function compensateBoneScale(parent: THREE.Object3D, child: THREE.Object3D) {
  parent.updateMatrixWorld(true);
  const ws = new THREE.Vector3(1, 1, 1);
  parent.getWorldScale(ws);
  const invX = ws.x > 0.0001 ? 1 / ws.x : 1;
  const invY = ws.y > 0.0001 ? 1 / ws.y : 1;
  const invZ = ws.z > 0.0001 ? 1 / ws.z : 1;
  child.scale.set(invX, invY, invZ);
}

function attachInWorldOffset(
  parent: THREE.Object3D,
  child: THREE.Object3D,
  worldPos: THREE.Vector3,
  tag: string
) {
  child.userData[tag] = true;
  parent.updateMatrixWorld(true);
  const local = worldPos.clone();
  parent.worldToLocal(local);
  child.position.copy(local);
  compensateBoneScale(parent, child);
  parent.add(child);
}

function measureModelHeight(root: THREE.Object3D): { box: THREE.Box3; size: THREE.Vector3; center: THREE.Vector3 } {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y < 0.01) {
    size.set(0.55, 1.76, 0.3);
    center.set(0, 0.88, 0);
  }
  return { box, size, center };
}

/**
 * Real ARKit / Ready Player Me / MetaPerson / Blender facial morph target driver.
 * Only modifies morph targets that genuinely exist on the GLB.
 */
export interface FacialMorphMappingResult {
  appliedKeys: string[];
  supportedSliders: string[];
  totalMorphTargets: number;
}

const MORPH_SLIDER_RULES: Array<{
  slider: string;
  patterns: RegExp[];
  compute: (id: AvatarIdentity) => number;
}> = [
  {
    slider: 'cheekboneHeight',
    patterns: [/cheek.?puff/i, /cheek.?squint/i, /cheekbone/i],
    compute: (id) => Math.max(0, id.face.cheekboneHeight),
  },
  {
    slider: 'jawWidth',
    patterns: [/jaw.?open/i, /jaw.?wide/i, /jaw.?forward/i, /jaw.?width/i],
    compute: (id) => Math.max(0, id.face.jawWidth * 0.65),
  },
  {
    slider: 'chinLength',
    patterns: [/mouth.?shrug.?lower/i, /chin/i],
    compute: (id) => Math.max(0, id.face.chinLength * 0.8),
  },
  {
    slider: 'eyeSize',
    patterns: [/eye.?wide/i, /eye.?open/i],
    compute: (id) => Math.max(0, id.eyes.size),
  },
  {
    slider: 'browThickness',
    patterns: [/brow.?inner.?up/i, /brow.?outer.?up/i, /brow.?down/i],
    compute: (id) => Math.max(0, Math.abs(id.brows.thickness) * 0.7),
  },
  {
    slider: 'noseWidth',
    patterns: [/nose.?sneer/i, /nose.?wide/i],
    compute: (id) => Math.max(0, id.nose.width),
  },
  {
    slider: 'lipFullness',
    patterns: [/mouth.?pucker/i, /mouth.?funnel/i, /lip/i, /mouth.?smile/i],
    compute: (id) => Math.max(0, id.mouth.lipFullness * 0.75),
  },
];

export function applyFacialMorphsToGlb(
  morphMap: Map<string, Array<{ mesh: THREE.Mesh; index: number }>>,
  identity: AvatarIdentity
): FacialMorphMappingResult {
  const appliedKeys: string[] = [];
  const supportedSliders: string[] = [];
  const allNames = Array.from(morphMap.keys());

  for (const rule of MORPH_SLIDER_RULES) {
    const matches = allNames.filter((n) => rule.patterns.some((re) => re.test(n)));
    if (matches.length === 0) continue;
    supportedSliders.push(rule.slider);
    const val = Math.max(0, Math.min(1, rule.compute(identity)));
    for (const morphName of matches) {
      const entries = morphMap.get(morphName);
      if (!entries) continue;
      for (const { mesh, index } of entries) {
        if (mesh.morphTargetInfluences) {
          mesh.morphTargetInfluences[index] = val;
        }
      }
      appliedKeys.push(morphName);
    }
  }

  return {
    appliedKeys,
    supportedSliders,
    totalMorphTargets: allNames.length,
  };
}

/**
 * Apply body proportion sliders cleanly to mapped bones of an imported GLB
 * using snapshot rest scales so adjustments never compound or distort.
 */
export function applyBodyProportionsToGlb(root: THREE.Object3D, identity: AvatarIdentity): void {
  const { bones } = mapHumanoidBones(root);
  if (!root.userData.__kladiRestScales) {
    const restScales: Record<string, THREE.Vector3> = {};
    for (const [key, bone] of Object.entries(bones)) {
      if (bone) restScales[key] = bone.scale.clone();
    }
    restScales.__root = root.scale.clone();
    root.userData.__kladiRestScales = restScales;
  }
  const restScales = root.userData.__kladiRestScales as Record<string, THREE.Vector3>;

  const body = identity.body;
  const rootBase = restScales.__root;
  if (rootBase) {
    const heightMul = THREE.MathUtils.clamp(body.height, 0.85, 1.15);
    root.scale.set(
      rootBase.x * (1 + body.build * 0.08),
      rootBase.y * heightMul,
      rootBase.z * (1 + body.build * 0.07)
    );
  }

  const scaleBone = (key: HumanoidBoneKey, sx: number, sy: number, sz: number) => {
    const b = bones[key];
    const base = restScales[key];
    if (!b || !base) return;
    b.scale.set(base.x * sx, base.y * sy, base.z * sz);
  };

  scaleBone('hips', 1 + body.hips * 0.14, 1, 1 + body.hips * 0.11);
  scaleBone('spine', 1 + body.waist * 0.13, 1 + body.torsoLength * 0.07, 1 + body.waist * 0.11);
  if (bones.chest && bones.chest !== bones.spine) {
    scaleBone('chest', 1 + body.chest * 0.14, 1, 1 + body.chest * 0.12);
  }
  scaleBone('leftShoulder', 1 + body.shoulders * 0.15, 1, 1);
  scaleBone('rightShoulder', 1 + body.shoulders * 0.15, 1, 1);
  scaleBone('leftArm', 1 + body.muscle * 0.08, 1 + body.armLength * 0.08, 1 + body.muscle * 0.08);
  scaleBone('rightArm', 1 + body.muscle * 0.08, 1 + body.armLength * 0.08, 1 + body.muscle * 0.08);
  scaleBone('leftUpLeg', 1 + body.hips * 0.07 + body.muscle * 0.06, 1 + body.legLength * 0.07, 1 + body.hips * 0.06 + body.muscle * 0.06);
  scaleBone('rightUpLeg', 1 + body.hips * 0.07 + body.muscle * 0.06, 1 + body.legLength * 0.07, 1 + body.hips * 0.06 + body.muscle * 0.06);

  // Re-ground feet flush on pedestal after height/leg changes
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (Number.isFinite(box.min.y)) {
    const parentWorld = new THREE.Vector3();
    const groundY = root.parent ? root.parent.getWorldPosition(parentWorld).y : 0;
    root.position.y += groundY - box.min.y;
  }
}

/**
 * Multi-part PBR accessory builder anchored directly to real GLB skeleton bone sockets
 * so accessories track every pose, rotation, and animation cleanly.
 */
export function attachAccessoriesToGlb(
  root: THREE.Object3D,
  outfit: OutfitConfig,
  disposeFn: (obj: THREE.Object3D) => void
): number {
  // Always clear & dispose previous GLB accessories first
  removeTaggedObjects(root, KLADI_GLB_ACCESSORY_TAG, disposeFn);

  const { bones } = mapHumanoidBones(root);
  const { size } = measureModelHeight(root);
  const scaleMod = THREE.MathUtils.clamp(outfit.accessoryScale ?? 1, 0.6, 1.5);
  const offsetY = THREE.MathUtils.clamp(outfit.accessoryOffsetY ?? 0, -0.08, 0.08);
  const unit = (size.y / 1.76) * scaleMod;

  let attachedCount = 0;

  const goldMat = () =>
    new THREE.MeshStandardMaterial({ color: '#D4B06A', metalness: 0.9, roughness: 0.22 });
  const silverMat = () =>
    new THREE.MeshStandardMaterial({ color: '#CFD5D8', metalness: 0.92, roughness: 0.18 });
  const leatherMat = (hex: string) =>
    new THREE.MeshStandardMaterial({ color: hex, metalness: 0.05, roughness: 0.52 });
  const fabricMat = (hex: string) =>
    new THREE.MeshStandardMaterial({ color: hex, metalness: 0.02, roughness: 0.84 });

  // HEAD socket: Glasses / Sunglasses & Headwear
  if (bones.head) {
    const headPos = new THREE.Vector3();
    bones.head.getWorldPosition(headPos);

    if (outfit.glasses && outfit.glasses !== 'none') {
      const g = new THREE.Group();
      const frameMat = new THREE.MeshStandardMaterial({
        color: outfit.glassesColor || '#222B26',
        metalness: 0.45,
        roughness: 0.28,
      });
      const lensMat = new THREE.MeshPhysicalMaterial({
        color: outfit.glasses === 'sunglasses' ? '#171C19' : '#DDE6EA',
        transparent: true,
        opacity: outfit.glasses === 'sunglasses' ? 0.82 : 0.26,
        roughness: 0.06,
        metalness: 0.1,
        clearcoat: 1,
      });
      const isRound = outfit.glasses === 'round';
      const eyeOffset = 0.032 * unit;
      for (const side of [-1, 1]) {
        const rim = isRound
          ? new THREE.Mesh(new THREE.TorusGeometry(0.02 * unit, 0.0028 * unit, 10, 24), frameMat)
          : new THREE.Mesh(new THREE.BoxGeometry(0.044 * unit, 0.026 * unit, 0.004 * unit), frameMat);
        rim.position.set(side * eyeOffset, 0, 0);
        g.add(rim);

        const lens = isRound
          ? new THREE.Mesh(new THREE.CircleGeometry(0.019 * unit, 20), lensMat)
          : new THREE.Mesh(new THREE.PlaneGeometry(0.038 * unit, 0.02 * unit), lensMat);
        lens.position.set(side * eyeOffset, 0, 0.0022 * unit);
        g.add(lens);

        const temple = new THREE.Mesh(new THREE.BoxGeometry(0.003 * unit, 0.003 * unit, 0.105 * unit), frameMat);
        temple.position.set(side * (eyeOffset + 0.022 * unit), 0.004 * unit, -0.052 * unit);
        g.add(temple);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.02 * unit, 0.003 * unit, 0.003 * unit), frameMat);
      bridge.position.set(0, 0.004 * unit, 0.002 * unit);
      g.add(bridge);

      const target = headPos.clone().add(new THREE.Vector3(0, 0.065 * unit + offsetY, 0.095 * unit));
      attachInWorldOffset(bones.head, g, target, KLADI_GLB_ACCESSORY_TAG);
      attachedCount++;
    }

    if (outfit.headwear && outfit.headwear !== 'none') {
      const hat = new THREE.Group();
      const mat = fabricMat(outfit.headwearColor || '#3A4B41');
      if (outfit.headwear === 'cap') {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.098 * unit, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.56), mat);
        dome.scale.set(0.95, 0.92, 1.08);
        hat.add(dome);
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.092 * unit, 0.095 * unit, 0.008 * unit, 24, 1, false, -Math.PI * 0.35, Math.PI * 0.7), mat);
        brim.position.set(0, -0.004 * unit, 0.075 * unit);
        brim.rotation.x = 0.09;
        hat.add(brim);
      } else if (outfit.headwear === 'beanie') {
        const dome = new THREE.Mesh(new THREE.SphereGeometry(0.102 * unit, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.62), mat);
        dome.scale.set(0.96, 1.06, 1.06);
        hat.add(dome);
        const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.095 * unit, 0.018 * unit, 10, 30), mat);
        cuff.rotation.x = Math.PI / 2;
        cuff.position.y = 0.004 * unit;
        hat.add(cuff);
      } else if (outfit.headwear === 'bucket_hat') {
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.088 * unit, 0.098 * unit, 0.09 * unit, 28), mat);
        crown.position.y = 0.04 * unit;
        hat.add(crown);
        mat.side = THREE.DoubleSide;
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.102 * unit, 0.148 * unit, 0.012 * unit, 32, 1, true), mat);
        brim.position.y = -0.008 * unit;
        hat.add(brim);
      } else {
        // fedora
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.084 * unit, 0.098 * unit, 0.105 * unit, 28), mat);
        crown.position.y = 0.046 * unit;
        hat.add(crown);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.096 * unit, 0.099 * unit, 0.02 * unit, 28), leatherMat('#222B26'));
        band.position.y = 0.008 * unit;
        hat.add(band);
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.155 * unit, 0.16 * unit, 0.009 * unit, 36), mat);
        brim.position.y = -0.002 * unit;
        hat.add(brim);
      }
      const target = headPos.clone().add(new THREE.Vector3(0, 0.135 * unit + offsetY, -0.005 * unit));
      attachInWorldOffset(bones.head, hat, target, KLADI_GLB_ACCESSORY_TAG);
      attachedCount++;
    }

    if (outfit.earrings && outfit.earrings !== 'none') {
      const eMat = goldMat();
      for (const side of [-1, 1]) {
        const earGroup = new THREE.Group();
        const mesh =
          outfit.earrings === 'hoops'
            ? new THREE.Mesh(new THREE.TorusGeometry(0.014 * unit, 0.002 * unit, 8, 22), eMat)
            : new THREE.Mesh(new THREE.SphereGeometry(0.005 * unit, 12, 12), eMat);
        if (outfit.earrings === 'hoops') mesh.rotation.y = Math.PI / 2;
        earGroup.add(mesh);
        const target = headPos.clone().add(new THREE.Vector3(side * 0.088 * unit, 0.032 * unit + offsetY, 0.004 * unit));
        attachInWorldOffset(bones.head, earGroup, target, KLADI_GLB_ACCESSORY_TAG);
        attachedCount++;
      }
    }
  }

  // NECK socket: Necklace & Scarf
  const neckAnchor = bones.neck || bones.chest || bones.spine;
  if (neckAnchor) {
    const neckPos = new THREE.Vector3();
    neckAnchor.getWorldPosition(neckPos);

    if (outfit.necklace && outfit.necklace !== 'none') {
      const nGroup = new THREE.Group();
      const mat = outfit.necklace === 'pearls'
        ? new THREE.MeshPhysicalMaterial({ color: '#F3EEE3', roughness: 0.22, clearcoat: 0.9, metalness: 0.05 })
        : goldMat();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.072 * unit, 0.0038 * unit, 10, 32), mat);
      ring.rotation.x = Math.PI / 2 + 0.34;
      nGroup.add(ring);
      if (outfit.necklace === 'pendant') {
        const drop = new THREE.Mesh(new THREE.OctahedronGeometry(0.012 * unit, 1), goldMat());
        drop.position.set(0, -0.028 * unit, 0.072 * unit);
        nGroup.add(drop);
      }
      const target = neckPos.clone().add(new THREE.Vector3(0, -0.015 * unit + offsetY, 0.02 * unit));
      attachInWorldOffset(neckAnchor, nGroup, target, KLADI_GLB_ACCESSORY_TAG);
      attachedCount++;
    }

    if (outfit.scarf && outfit.scarf !== 'none') {
      const sGroup = new THREE.Group();
      const sMat = fabricMat(outfit.outerwearSecondaryColor || '#E6CFA7');
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.092 * unit, 0.024 * unit, 12, 32), sMat);
      wrap.rotation.x = Math.PI / 2 + 0.14;
      sGroup.add(wrap);
      if (outfit.scarf === 'draped') {
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.068 * unit, 0.32 * unit, 0.014 * unit), sMat);
        tail.position.set(0.045 * unit, -0.17 * unit, 0.088 * unit);
        tail.rotation.z = -0.08;
        sGroup.add(tail);
      }
      const target = neckPos.clone().add(new THREE.Vector3(0, -0.01 * unit + offsetY, 0.01 * unit));
      attachInWorldOffset(neckAnchor, sGroup, target, KLADI_GLB_ACCESSORY_TAG);
      attachedCount++;
    }
  }

  // WRIST / HAND sockets: Watch, Bracelet, Ring
  const wristBone = bones.leftHand || bones.leftFore;
  if (wristBone && outfit.watch && outfit.watch !== 'none') {
    const wp = new THREE.Vector3();
    wristBone.getWorldPosition(wp);
    const wGroup = new THREE.Group();
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.028 * unit, 0.0045 * unit, 8, 22),
      outfit.watch === 'metal' ? silverMat() : leatherMat('#3D2B22')
    );
    wGroup.add(strap);
    const dial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.017 * unit, 0.017 * unit, 0.008 * unit, 24),
      new THREE.MeshStandardMaterial({ color: outfit.watchColor || '#D5BA8A', metalness: 0.85, roughness: 0.2 })
    );
    dial.position.set(0, 0, 0.029 * unit);
    dial.rotation.x = Math.PI / 2;
    wGroup.add(dial);
    attachInWorldOffset(wristBone, wGroup, wp.clone().add(new THREE.Vector3(0, offsetY * 0.5, 0)), KLADI_GLB_ACCESSORY_TAG);
    attachedCount++;
  }

  const rightWrist = bones.rightHand || bones.rightFore;
  if (rightWrist && outfit.bracelet && outfit.bracelet !== 'none') {
    const bp = new THREE.Vector3();
    rightWrist.getWorldPosition(bp);
    const bGroup = new THREE.Group();
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.027 * unit, outfit.bracelet === 'cuff' ? 0.006 * unit : 0.0045 * unit, 10, 22),
      outfit.bracelet === 'cuff' ? goldMat() : leatherMat('#5C3D28')
    );
    bGroup.add(band);
    attachInWorldOffset(rightWrist, bGroup, bp, KLADI_GLB_ACCESSORY_TAG);
    attachedCount++;
  }

  if (rightWrist && outfit.ring && outfit.ring !== 'none') {
    const rp = new THREE.Vector3();
    rightWrist.getWorldPosition(rp);
    const rGroup = new THREE.Group();
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.009 * unit, 0.0022 * unit, 8, 18), goldMat());
    rGroup.add(band);
    if (outfit.ring === 'signet') {
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.011 * unit, 0.007 * unit, 0.005 * unit), silverMat());
      top.position.set(0, 0.009 * unit, 0);
      rGroup.add(top);
    }
    attachInWorldOffset(rightWrist, rGroup, rp.clone().add(new THREE.Vector3(0, -0.055 * unit, 0.01 * unit)), KLADI_GLB_ACCESSORY_TAG);
    attachedCount++;
  }

  // WAIST / HIPS socket: Belt & Bag
  if (bones.hips) {
    const hipPos = new THREE.Vector3();
    bones.hips.getWorldPosition(hipPos);

    if (outfit.belt && outfit.belt !== 'none') {
      const beltGroup = new THREE.Group();
      const strap = new THREE.Mesh(
        new THREE.TorusGeometry(0.145 * unit, 0.013 * unit, 10, 36),
        leatherMat(outfit.belt === 'braided' ? '#5B3F2D' : '#22201E')
      );
      strap.rotation.x = Math.PI / 2;
      strap.scale.set(1.16, 0.78, 1);
      beltGroup.add(strap);
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.042 * unit, 0.028 * unit, 0.009 * unit), goldMat());
      buckle.position.set(0, 0, 0.118 * unit);
      beltGroup.add(buckle);
      attachInWorldOffset(bones.hips, beltGroup, hipPos.clone().add(new THREE.Vector3(0, 0.075 * unit + offsetY, 0)), KLADI_GLB_ACCESSORY_TAG);
      attachedCount++;
    }

    if (outfit.bag && outfit.bag !== 'none') {
      const bagGroup = new THREE.Group();
      const bMat = leatherMat(outfit.bagColor || '#3D2B22');
      const bodyW = outfit.bag === 'tote' ? 0.28 * unit : 0.18 * unit;
      const bodyH = outfit.bag === 'tote' ? 0.24 * unit : 0.14 * unit;
      const bodyD = outfit.bag === 'tote' ? 0.095 * unit : 0.055 * unit;
      const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyD), bMat);
      body.castShadow = true;
      bagGroup.add(body);
      const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.028 * unit, 0.018 * unit, 0.01 * unit), goldMat());
      clasp.position.set(0, bodyH * 0.15, bodyD * 0.5 + 0.002 * unit);
      bagGroup.add(clasp);
      const strapCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, bodyH * 0.5, 0),
        new THREE.Vector3(-0.08 * unit, bodyH * 1.4, 0.08 * unit),
        new THREE.Vector3(-0.28 * unit, bodyH * 2.2, 0.02 * unit),
      ]);
      const strap = new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 18, 0.007 * unit, 8, false), bMat);
      bagGroup.add(strap);
      const target = hipPos.clone().add(new THREE.Vector3(0.22 * unit, 0.02 * unit + offsetY, 0.02 * unit));
      attachInWorldOffset(bones.hips, bagGroup, target, KLADI_GLB_ACCESSORY_TAG);
      attachedCount++;
    }
  }

  return attachedCount;
}

export type GlbPoseId =
  | 'natural'
  | 'both_relaxed'
  | 'contrapposto'
  | 'relaxed_lean'
  | 'seated'
  | 'catalogue'
  | 'three_quarter'
  | 'side_profile'
  | 'hands_hip'
  | 'hand_pocket'
  | 'lookbook'
  | 'runway'
  | 'streetwear'
  | 'arms_crossed'
  | 'confident_fold';

interface RestBoneSnapshot {
  localQuat: THREE.Quaternion;
  worldQuat: THREE.Quaternion;
  worldPos: THREE.Vector3;
  restDirWorld: THREE.Vector3 | null;
}

interface RestPoseSnapshot {
  bones: Partial<Record<HumanoidBoneKey, RestBoneSnapshot>>;
  charLeft: THREE.Vector3;
  charUp: THREE.Vector3;
  charForward: THREE.Vector3;
  hipsBaseLocalPos: THREE.Vector3 | null;
  rootBaseY: number;
}

interface WorldPoseTarget {
  /** Small anatomical rotations [pitchForward, yawLeft, tiltLeft] in radians */
  hipsEuler: [number, number, number];
  spineEuler: [number, number, number];
  chestEuler: [number, number, number];
  headEuler: [number, number, number];
  hipsDropY: number;
  /** Target limb vectors in character basis (left, up, forward) */
  leftArmDir: [number, number, number];
  rightArmDir: [number, number, number];
  leftForeDir: [number, number, number];
  rightForeDir: [number, number, number];
  leftUpLegDir: [number, number, number];
  rightUpLegDir: [number, number, number];
  leftLegDir: [number, number, number];
  rightLegDir: [number, number, number];
}

function getWorldPoseTarget(poseId: GlbPoseId): WorldPoseTarget {
  switch (poseId) {
    case 'contrapposto':
    case 'relaxed_lean':
      return {
        hipsEuler: [0, -0.1, -0.055],
        spineEuler: [0.02, 0.06, 0.06],
        chestEuler: [0.01, 0.04, 0.03],
        headEuler: [-0.02, 0.06, -0.025],
        hipsDropY: -0.01,
        leftArmDir: [0.22, -0.968, 0.12],
        rightArmDir: [-0.25, -0.964, 0.08],
        leftForeDir: [0.11, -0.935, 0.34],
        rightForeDir: [-0.14, -0.89, 0.43],
        leftUpLegDir: [0.05, -0.995, 0.03],
        rightUpLegDir: [-0.11, -0.975, 0.18],
        leftLegDir: [0.02, -0.998, -0.01],
        rightLegDir: [-0.04, -0.99, -0.09],
      };
    case 'runway':
      return {
        hipsEuler: [0.02, 0.13, 0.035],
        spineEuler: [0.025, -0.09, -0.025],
        chestEuler: [0.015, -0.06, -0.01],
        headEuler: [-0.035, 0.05, 0],
        hipsDropY: -0.018,
        leftArmDir: [0.24, -0.91, -0.34],
        rightArmDir: [-0.24, -0.91, 0.34],
        leftForeDir: [0.16, -0.97, -0.16],
        rightForeDir: [-0.14, -0.87, 0.47],
        leftUpLegDir: [0.04, -0.92, 0.39],
        rightUpLegDir: [-0.04, -0.94, -0.34],
        leftLegDir: [0.02, -0.992, 0.12],
        rightLegDir: [-0.02, -0.89, -0.46],
      };
    case 'hands_hip':
      return {
        hipsEuler: [0, -0.06, -0.04],
        spineEuler: [-0.02, 0.05, 0.04],
        chestEuler: [-0.02, 0.02, 0.01],
        headEuler: [-0.02, 0.05, -0.01],
        hipsDropY: -0.005,
        leftArmDir: [0.72, -0.68, -0.14],
        rightArmDir: [-0.72, -0.68, -0.14],
        leftForeDir: [-0.68, -0.66, 0.32],
        rightForeDir: [0.68, -0.66, 0.32],
        leftUpLegDir: [0.05, -0.998, 0.02],
        rightUpLegDir: [-0.12, -0.985, 0.12],
        leftLegDir: [0.02, -0.998, -0.01],
        rightLegDir: [-0.04, -0.995, -0.04],
      };
    case 'hand_pocket':
      return {
        hipsEuler: [0, -0.08, -0.03],
        spineEuler: [0, 0.04, 0.03],
        chestEuler: [0, 0.03, 0.01],
        headEuler: [-0.02, 0.06, 0],
        hipsDropY: -0.005,
        leftArmDir: [0.23, -0.97, 0.05],
        rightArmDir: [-0.34, -0.92, -0.14],
        leftForeDir: [0.12, -0.96, 0.24],
        rightForeDir: [0.22, -0.9, 0.38],
        leftUpLegDir: [0.04, -0.998, 0.02],
        rightUpLegDir: [-0.1, -0.985, 0.13],
        leftLegDir: [0.02, -0.998, 0],
        rightLegDir: [-0.04, -0.994, -0.07],
      };
    case 'arms_crossed':
    case 'confident_fold':
      return {
        hipsEuler: [0, 0.05, 0],
        spineEuler: [-0.03, 0.02, 0],
        chestEuler: [-0.02, 0.02, 0],
        headEuler: [-0.02, -0.05, 0],
        hipsDropY: 0,
        leftArmDir: [0.18, -0.88, 0.44],
        rightArmDir: [-0.18, -0.88, 0.44],
        leftForeDir: [-0.96, 0.14, -0.22],
        rightForeDir: [0.95, 0.02, -0.28],
        leftUpLegDir: [0.08, -0.996, 0.01],
        rightUpLegDir: [-0.08, -0.996, 0.01],
        leftLegDir: [0.03, -0.999, 0],
        rightLegDir: [-0.03, -0.999, 0],
      };
    case 'three_quarter':
    case 'lookbook':
      return {
        hipsEuler: [0, 0.36, -0.02],
        spineEuler: [0.01, 0.12, 0.02],
        chestEuler: [0, 0.06, 0.01],
        headEuler: [-0.02, -0.34, 0.01],
        hipsDropY: 0,
        leftArmDir: [0.22, -0.97, 0.1],
        rightArmDir: [-0.24, -0.966, 0.08],
        leftForeDir: [0.11, -0.94, 0.32],
        rightForeDir: [-0.13, -0.9, 0.41],
        leftUpLegDir: [0.04, -0.99, 0.12],
        rightUpLegDir: [-0.08, -0.992, -0.08],
        leftLegDir: [0.02, -0.994, -0.07],
        rightLegDir: [-0.03, -0.998, -0.02],
      };
    case 'side_profile':
      return {
        hipsEuler: [0, 1.22, 0],
        spineEuler: [0, 0.08, 0],
        chestEuler: [0, 0.04, 0],
        headEuler: [-0.02, 0.06, 0],
        hipsDropY: 0,
        leftArmDir: [0.22, -0.97, 0.09],
        rightArmDir: [-0.22, -0.97, -0.05],
        leftForeDir: [0.11, -0.95, 0.29],
        rightForeDir: [-0.11, -0.955, 0.27],
        leftUpLegDir: [0.02, -0.996, 0.08],
        rightUpLegDir: [-0.02, -0.996, -0.08],
        leftLegDir: [0.01, -0.998, -0.03],
        rightLegDir: [-0.01, -0.998, -0.04],
      };
    case 'seated':
      return {
        hipsEuler: [-0.08, 0.12, 0],
        spineEuler: [0.08, -0.06, 0],
        chestEuler: [0.04, -0.02, 0],
        headEuler: [-0.04, -0.04, 0],
        hipsDropY: -0.34,
        leftArmDir: [0.22, -0.88, 0.42],
        rightArmDir: [-0.22, -0.88, 0.42],
        leftForeDir: [-0.12, -0.58, 0.8],
        rightForeDir: [0.12, -0.58, 0.8],
        leftUpLegDir: [0.08, -0.08, 0.99],
        rightUpLegDir: [-0.08, -0.08, 0.99],
        leftLegDir: [0.02, -0.996, -0.08],
        rightLegDir: [-0.02, -0.996, -0.08],
      };
    case 'streetwear':
      return {
        hipsEuler: [0.02, -0.2, 0.02],
        spineEuler: [0.04, 0.14, -0.03],
        chestEuler: [0.03, 0.06, -0.02],
        headEuler: [-0.03, 0.12, 0.02],
        hipsDropY: -0.012,
        leftArmDir: [0.3, -0.9, 0.3],
        rightArmDir: [-0.28, -0.95, 0.14],
        leftForeDir: [-0.18, -0.78, 0.59],
        rightForeDir: [0.08, -0.92, 0.38],
        leftUpLegDir: [0.1, -0.975, 0.19],
        rightUpLegDir: [-0.12, -0.985, -0.11],
        leftLegDir: [0.04, -0.986, -0.16],
        rightLegDir: [-0.04, -0.995, -0.06],
      };
    case 'both_relaxed':
    case 'catalogue':
      return {
        hipsEuler: [0, 0, 0],
        spineEuler: [0, 0, 0],
        chestEuler: [0, 0, 0],
        headEuler: [0, 0, 0],
        hipsDropY: 0,
        leftArmDir: [0.24, -0.97, 0.04],
        rightArmDir: [-0.24, -0.97, 0.04],
        leftForeDir: [0.14, -0.972, 0.19],
        rightForeDir: [-0.14, -0.972, 0.19],
        leftUpLegDir: [0.05, -0.998, 0],
        rightUpLegDir: [-0.05, -0.998, 0],
        leftLegDir: [0.02, -0.999, -0.02],
        rightLegDir: [-0.02, -0.999, -0.02],
      };
    case 'natural':
    default:
      return {
        hipsEuler: [0, 0.02, 0],
        spineEuler: [-0.01, 0.01, 0],
        chestEuler: [-0.01, 0, 0],
        headEuler: [-0.01, 0.02, 0],
        hipsDropY: 0,
        leftArmDir: [0.24, -0.969, 0.06],
        rightArmDir: [-0.24, -0.969, 0.06],
        leftForeDir: [0.12, -0.958, 0.26],
        rightForeDir: [-0.12, -0.958, 0.26],
        leftUpLegDir: [0.045, -0.998, 0.02],
        rightUpLegDir: [-0.045, -0.998, 0.02],
        leftLegDir: [0.015, -0.999, -0.015],
        rightLegDir: [-0.015, -0.999, -0.015],
      };
  }
}

const CHILD_DIRECTION_PREFERENCES: Partial<Record<HumanoidBoneKey, HumanoidBoneKey[]>> = {
  hips: ['spine', 'chest', 'neck', 'head'],
  spine: ['chest', 'neck', 'head'],
  chest: ['neck', 'head'],
  neck: ['head'],
  leftArm: ['leftFore', 'leftHand'],
  rightArm: ['rightFore', 'rightHand'],
  leftFore: ['leftHand'],
  rightFore: ['rightHand'],
  leftUpLeg: ['leftLeg', 'leftFoot'],
  rightUpLeg: ['rightLeg', 'rightFoot'],
  leftLeg: ['leftFoot'],
  rightLeg: ['rightFoot'],
};

function findPrimaryChildPos(
  bone: THREE.Object3D,
  key: HumanoidBoneKey,
  bones: Partial<Record<HumanoidBoneKey, THREE.Object3D>>
): THREE.Vector3 | null {
  const origin = new THREE.Vector3();
  bone.getWorldPosition(origin);

  const preferred = CHILD_DIRECTION_PREFERENCES[key] || [];
  for (const childKey of preferred) {
    const childObj = bones[childKey];
    if (childObj && childObj !== bone) {
      const cp = new THREE.Vector3();
      childObj.getWorldPosition(cp);
      const diff = cp.sub(origin);
      if (diff.lengthSq() > 1e-6) {
        return diff.normalize();
      }
    }
  }

  // Fallback to first direct bone child with non-zero offset (e.g., hand -> middle finger)
  for (const c of bone.children) {
    if ((c as THREE.Bone).isBone) {
      const cp = new THREE.Vector3();
      c.getWorldPosition(cp);
      const diff = cp.sub(origin);
      if (diff.lengthSq() > 1e-6) {
        return diff.normalize();
      }
    }
  }
  return null;
}

function captureRestPoseSnapshot(
  root: THREE.Object3D,
  bones: Partial<Record<HumanoidBoneKey, THREE.Object3D>>
): RestPoseSnapshot {
  root.updateMatrixWorld(true);

  const worldUp = new THREE.Vector3(0, 1, 0);
  const posOf = (k: HumanoidBoneKey) => {
    const b = bones[k];
    if (!b) return null;
    const v = new THREE.Vector3();
    b.getWorldPosition(v);
    return v;
  };

  // Derive character anatomical Left axis from shoulder/hip pairs so both +Z and -Z GLBs retarget cleanly
  const lRef = posOf('leftArm') || posOf('leftUpLeg') || posOf('leftShoulder');
  const rRef = posOf('rightArm') || posOf('rightUpLeg') || posOf('rightShoulder');
  const charLeft = new THREE.Vector3(1, 0, 0);
  if (lRef && rRef) {
    const horiz = new THREE.Vector3(lRef.x - rRef.x, 0, lRef.z - rRef.z);
    if (horiz.lengthSq() > 1e-5) {
      charLeft.copy(horiz.normalize());
    }
  }
  const charUp = worldUp.clone();
  const charForward = new THREE.Vector3().crossVectors(charLeft, charUp).normalize();
  if (charForward.lengthSq() < 1e-5) {
    charForward.set(0, 0, 1);
  }

  const snapBones: Partial<Record<HumanoidBoneKey, RestBoneSnapshot>> = {};
  for (const [key, bone] of Object.entries(bones) as Array<[HumanoidBoneKey, THREE.Object3D | undefined]>) {
    if (!bone) continue;
    const worldQuat = new THREE.Quaternion();
    const worldPos = new THREE.Vector3();
    bone.getWorldQuaternion(worldQuat);
    bone.getWorldPosition(worldPos);
    const restDirWorld = findPrimaryChildPos(bone, key, bones);
    snapBones[key] = {
      localQuat: bone.quaternion.clone(),
      worldQuat,
      worldPos,
      restDirWorld,
    };
  }

  return {
    bones: snapBones,
    charLeft,
    charUp,
    charForward,
    hipsBaseLocalPos: bones.hips ? bones.hips.position.clone() : null,
    rootBaseY: root.position.y,
  };
}

/**
 * Universal world-space rest-pose-aware humanoid pose retargeter.
 * Handles T-pose, A-pose, +Z/-Z facing, and differing bone local axes across
 * Mixamo, MetaPerson, Avaturn/RPM, VRM, Unreal Engine, Character Creator & Blender rigs.
 */
export function applyHumanoidGlbPose(root: THREE.Object3D, poseId: GlbPoseId): void {
  const { bones } = mapHumanoidBones(root);
  if (!root.userData.__kladiRestPose) {
    root.userData.__kladiRestPose = captureRestPoseSnapshot(root, bones);
  }
  const snap = root.userData.__kladiRestPose as RestPoseSnapshot;
  const spec = getWorldPoseTarget(poseId);

  // 1. Always reset every mapped bone cleanly to its exact captured bind/rest pose first (zero twist drift!)
  const restored = new Set<THREE.Object3D>();
  for (const [key, bone] of Object.entries(bones) as Array<[HumanoidBoneKey, THREE.Object3D | undefined]>) {
    if (!bone || restored.has(bone)) continue;
    const bSnap = snap.bones[key];
    if (bSnap) {
      bone.quaternion.copy(bSnap.localQuat);
      restored.add(bone);
    }
  }
  if (bones.hips && snap.hipsBaseLocalPos) {
    bones.hips.position.copy(snap.hipsBaseLocalPos);
  }
  root.position.y = snap.rootBaseY;
  root.updateMatrixWorld(true);

  const { charLeft, charUp, charForward } = snap;
  const toWorldDir = (tuple: [number, number, number], rotateBy?: THREE.Quaternion): THREE.Vector3 => {
    const v = new THREE.Vector3()
      .addScaledVector(charLeft, tuple[0])
      .addScaledVector(charUp, tuple[1])
      .addScaledVector(charForward, tuple[2]);
    if (v.lengthSq() < 1e-6) v.set(0, -1, 0);
    else v.normalize();
    if (rotateBy) v.applyQuaternion(rotateBy).normalize();
    return v;
  };

  // Build anatomical world-space delta quaternion from [pitchForward, yawLeft, tiltLeft]
  const makeCharDelta = (euler: [number, number, number]): THREE.Quaternion => {
    const [pitch, yaw, tilt] = euler;
    const qYaw = new THREE.Quaternion().setFromAxisAngle(charUp, yaw);
    const qPitch = new THREE.Quaternion().setFromAxisAngle(charLeft, pitch);
    const qTilt = new THREE.Quaternion().setFromAxisAngle(charForward, tilt);
    return qYaw.multiply(qPitch).multiply(qTilt);
  };

  const applyWorldDelta = (key: HumanoidBoneKey, worldDelta: THREE.Quaternion, visited: Set<THREE.Object3D>) => {
    const bone = bones[key];
    const bSnap = snap.bones[key];
    if (!bone || !bSnap || visited.has(bone)) return;
    visited.add(bone);

    const parentWorldQ = new THREE.Quaternion();
    if (bone.parent) bone.parent.getWorldQuaternion(parentWorldQ);
    const desiredWorldQ = worldDelta.clone().multiply(bSnap.worldQuat).normalize();
    const localQ = parentWorldQ.clone().invert().multiply(desiredWorldQ).normalize();
    bone.quaternion.copy(localQ);
    bone.updateMatrixWorld(true);
  };

  const swingLimbToWorldDir = (
    key: HumanoidBoneKey,
    targetWorldDir: THREE.Vector3,
    fallbackRestDir: THREE.Vector3,
    visited: Set<THREE.Object3D>
  ) => {
    const bone = bones[key];
    const bSnap = snap.bones[key];
    if (!bone || !bSnap || visited.has(bone)) return;
    visited.add(bone);

    // Current world orientation of bone after parent rotations have already been applied
    bone.updateMatrixWorld(true);
    const curWorldQ = new THREE.Quaternion();
    bone.getWorldQuaternion(curWorldQ);

    // Rotate the bone's rest child vector by how much the bone has rotated with its parents
    const parentInducedDelta = curWorldQ.clone().multiply(bSnap.worldQuat.clone().invert());
    const restDir = bSnap.restDirWorld || fallbackRestDir;
    const curDirWorld = restDir.clone().applyQuaternion(parentInducedDelta).normalize();

    const swingQ = new THREE.Quaternion().setFromUnitVectors(curDirWorld, targetWorldDir.clone().normalize());
    const desiredWorldQ = swingQ.multiply(curWorldQ).normalize();

    const parentWorldQ = new THREE.Quaternion();
    if (bone.parent) bone.parent.getWorldQuaternion(parentWorldQ);
    bone.quaternion.copy(parentWorldQ.invert().multiply(desiredWorldQ).normalize());
    bone.updateMatrixWorld(true);
  };

  const visited = new Set<THREE.Object3D>();

  // 2. Apply top-down core spine/head rotations
  const hipsDelta = makeCharDelta(spec.hipsEuler);
  applyWorldDelta('hips', hipsDelta, visited);

  const spineDelta = makeCharDelta(spec.spineEuler).multiply(hipsDelta);
  applyWorldDelta('spine', spineDelta, visited);

  const chestDelta =
    bones.chest && bones.chest !== bones.spine
      ? makeCharDelta(spec.chestEuler).multiply(spineDelta)
      : spineDelta;
  if (bones.chest && bones.chest !== bones.spine) {
    applyWorldDelta('chest', chestDelta, visited);
  }

  const headDelta = makeCharDelta(spec.headEuler).multiply(chestDelta);
  applyWorldDelta('head', headDelta, visited);

  // Use hips yaw for legs & chest yaw for arms so limbs remain anatomically attached on turned poses
  const hipsYawOnly = new THREE.Quaternion().setFromAxisAngle(charUp, spec.hipsEuler[1]);
  const upperYawOnly = new THREE.Quaternion().setFromAxisAngle(
    charUp,
    spec.hipsEuler[1] + spec.spineEuler[1] + spec.chestEuler[1]
  );

  // 3. Swing upper arms & forearms to exact anatomical world-space directions
  // (Works identically whether the imported GLB was exported in T-pose, A-pose, or arms-down!)
  swingLimbToWorldDir('leftArm', toWorldDir(spec.leftArmDir, upperYawOnly), charLeft, visited);
  swingLimbToWorldDir('leftFore', toWorldDir(spec.leftForeDir, upperYawOnly), charLeft, visited);

  const negLeft = charLeft.clone().negate();
  swingLimbToWorldDir('rightArm', toWorldDir(spec.rightArmDir, upperYawOnly), negLeft, visited);
  swingLimbToWorldDir('rightFore', toWorldDir(spec.rightForeDir, upperYawOnly), negLeft, visited);

  // 4. Swing thighs & shins to exact anatomical world-space directions
  const worldDown = charUp.clone().negate();
  swingLimbToWorldDir('leftUpLeg', toWorldDir(spec.leftUpLegDir, hipsYawOnly), worldDown, visited);
  swingLimbToWorldDir('leftLeg', toWorldDir(spec.leftLegDir, hipsYawOnly), worldDown, visited);
  swingLimbToWorldDir('rightUpLeg', toWorldDir(spec.rightUpLegDir, hipsYawOnly), worldDown, visited);
  swingLimbToWorldDir('rightLeg', toWorldDir(spec.rightLegDir, hipsYawOnly), worldDown, visited);

  // 5. Re-ground model feet flush with pedestal
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (Number.isFinite(box.min.y)) {
    const parentWorldPos = new THREE.Vector3();
    const targetGroundY = root.parent ? root.parent.getWorldPosition(parentWorldPos).y : 0;
    root.position.y += targetGroundY - box.min.y;
  }
}

type GarmentRegion =
  | 'head'
  | 'hand'
  | 'foot'
  | 'foreArm'
  | 'upperArm'
  | 'upperLeg'
  | 'lowerLeg'
  | 'pelvis'
  | 'torso'
  | 'unknown';

interface GarmentLayerSpec {
  id: string;
  slot: GarmentSlot;
  priority: number;
  label: string;
  colorHex: string;
  finish: string;
  offsetMeters: number;
  thicknessMeters: number;
  minInterLayerGapMeters: number;
  flareBottom?: {
    yStart: number;
    ySpan: number;
    maxRadiusMeters: number;
  };
  openVFront?: boolean;
  isShoe?: boolean;
  isSkirt?: boolean;
  isDress?: boolean;
  matches: (v: {
    yNorm: number;
    relX: number;
    frontDot: number;
    region: GarmentRegion;
    meshHint: string;
  }) => boolean;
}

const SKIP_SOURCE_MESH_RE =
  /eye|lash|brow|teeth|tooth|tongue|caruncle|mouth_?inner|gums|cornea|sclera|iris|pupil|hair|wig|beard|mustache|glass|spectacle|hat|cap|helmet|bag|watch|jewelry|earring|necklace|ring|bracelet|accessory/i;

function shouldSkipGarmentSourceMesh(mesh: THREE.Mesh, root: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = mesh;
  while (cur && cur !== root) {
    if (
      cur.userData?.[KLADI_GLB_GARMENT_TAG] ||
      cur.userData?.[KLADI_GLB_ACCESSORY_TAG] ||
      cur.userData?.[KLADI_HAIR_ATTACHMENT_TAG]
    ) {
      return true;
    }
    if (cur.name && SKIP_SOURCE_MESH_RE.test(cur.name)) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

function classifyBoneRegion(rawName: string): GarmentRegion {
  if (!rawName) return 'unknown';
  const n = normalizeBoneName(rawName);
  if (/head|neck|jaw|face|eye|ear|brow|lip|chin|cheek|nose|tongue|teeth|skull|hair/.test(n)) {
    return 'head';
  }
  if (/hand|finger|thumb|index|middle|ring|pinky|palm|metacarp|wrist/.test(n)) {
    return 'hand';
  }
  if (/foot|toe|ball|heel|ankle/.test(n)) {
    return 'foot';
  }
  if (/fore_?arm|lower_?arm|elbow/.test(n)) {
    return 'foreArm';
  }
  if (/upper_?arm|shoulder|clavicle|(^|_)(l_|r_|left_?|right_?|mixamorig_?(left|right))?arm($|_)/.test(n)) {
    return 'upperArm';
  }
  if (/up_?leg|thigh|upper_?leg/.test(n)) {
    return 'upperLeg';
  }
  if (/calf|shin|lower_?leg|(^|_)(l_|r_|left_?|right_?|mixamorig_?(left|right))?leg($|_)/.test(n)) {
    return 'lowerLeg';
  }
  if (/hip|pelvis|butt|glute|cog|root_?hip/.test(n)) {
    return 'pelvis';
  }
  if (/spine|chest|rib|torso|abdomen|waist|back|breast|pector|thorax/.test(n)) {
    return 'torso';
  }
  return 'unknown';
}

function formatGarmentLabel(id: string): string {
  return id.replace(/_/g, ' ');
}

function resolveDefaultFinish(piece: string, explicit?: string): string {
  if (explicit && explicit !== 'auto') return explicit;
  if (piece === 'puffer' || piece === 'zip_track') return 'nylon';
  if (piece === 'blazer' || piece === 'sweater') return 'wool';
  if (piece === 'jacket' || piece === 'boots' || piece === 'loafers') return 'leather';
  if (piece === 'jeans') return 'denim';
  if (piece === 'midi_dress') return 'satin';
  return 'cotton';
}

function buildActiveGarmentLayers(
  outfit: OutfitConfig,
  bodyWidthRatio = 1.0
): GarmentLayerSpec[] {
  const layers: GarmentLayerSpec[] = [];
  const scale = computeMarginScale(outfit.clothingSize, outfit.fitEase, bodyWidthRatio);

  const hasDress = Boolean(outfit.dress && outfit.dress !== 'none');
  const hasInner = Boolean(outfit.innerTop && outfit.innerTop !== 'none' && !hasDress);
  const hasMid = Boolean(outfit.midLayer && outfit.midLayer !== 'none' && !hasDress);
  const hasOuter = Boolean(outfit.outerwear && outfit.outerwear !== 'none');

  // Determine tuck rule for waist overlap (bottom vs innerTop):
  // Tucked shirts/sport tops sit UNDER the waistband; untucked tees/sweaters sit OVER the waistband.
  const innerIsTucked =
    hasInner && (outfit.innerTop === 'shirt' || outfit.innerTop === 'sport_top');

  // Track cumulative radial offset on torso/arms so EVERY higher layer strictly clears lower ones
  let torsoCeiling = 0;
  let lowerLegCeiling = 0;

  // 1. Bottoms (trousers, jeans, cargo, joggers, shorts, sport_shorts, skirt)
  const bottomId = outfit.bottom;
  let bottomOffset = 0;
  if (!hasDress && bottomId) {
    const isShort = bottomId === 'shorts' || bottomId === 'sport_shorts';
    const isSkirt = bottomId === 'skirt';
    const rawBottomOffset = getBaseBodyMarginMeters('bottom', bottomId) * scale;
    bottomOffset = Math.max(0.006, rawBottomOffset);
    const bottomThick = getGarmentThicknessMeters('bottom', bottomId);
    const bottomPriority = innerIsTucked ? GARMENT_SLOT_PRIORITY.bottom : 15; // yield waist to untucked tee/sweater

    layers.push({
      id: bottomId,
      slot: 'bottom',
      priority: bottomPriority,
      label: formatGarmentLabel(bottomId),
      colorHex: outfit.bottomColor || '#2F3632',
      finish: resolveDefaultFinish(bottomId, outfit.bottomMaterial),
      offsetMeters: bottomOffset,
      thicknessMeters: bottomThick,
      minInterLayerGapMeters: getInterLayerGapMeters('bottom', bottomId),
      isSkirt,
      flareBottom: isSkirt ? { yStart: 0.54, ySpan: 0.26, maxRadiusMeters: 0.045 } : undefined,
      matches: ({ yNorm, relX, region, meshHint }) => {
        if (
          region === 'head' ||
          region === 'hand' ||
          region === 'foreArm' ||
          region === 'upperArm' ||
          region === 'foot'
        ) {
          return false;
        }
        if (/shoe|boot|foot|head|face/.test(meshHint)) return false;
        const minY = isShort ? 0.335 : isSkirt ? 0.28 : 0.055;
        if (yNorm < minY || yNorm > 0.565) return false;
        if (isShort) {
          return (
            region === 'pelvis' ||
            region === 'upperLeg' ||
            (region === 'unknown' && Math.abs(relX) < 0.2)
          );
        }
        if (region === 'pelvis' || region === 'upperLeg' || region === 'lowerLeg') return true;
        if (region === 'torso') return yNorm <= 0.545;
        return Math.abs(relX) < 0.2;
      },
    });
    if (!isShort && !isSkirt) {
      lowerLegCeiling = Math.max(lowerLegCeiling, bottomOffset);
    }
    if (!innerIsTucked && hasInner) {
      // Untucked innerTop must clear waistband cleanly (no 1mm overlap!)
      torsoCeiling = Math.max(torsoCeiling, bottomOffset);
    }
  }

  // 2. Inner Top (tee, shirt, sweater, sport_top)
  if (hasInner) {
    const innerId = outfit.innerTop;
    const isShortSleeve = innerId === 'tee' || innerId === 'sport_top';
    const isSport = innerId === 'sport_top';
    const baseOffset = getBaseBodyMarginMeters('innerTop', innerId) * scale;
    const innerOffset =
      !innerIsTucked && bottomOffset > 0
        ? Math.max(baseOffset, bottomOffset + 0.0046)
        : Math.max(0.0046, baseOffset);
    const innerThick = getGarmentThicknessMeters('innerTop', innerId);
    const innerPriority = innerIsTucked ? GARMENT_SLOT_PRIORITY.innerTop : 22; // sits cleanly over waistband when untucked

    layers.push({
      id: innerId,
      slot: 'innerTop',
      priority: innerPriority,
      label: formatGarmentLabel(innerId),
      colorHex: outfit.innerTopColor || '#F2EDE2',
      finish: resolveDefaultFinish(innerId, innerId === 'shirt' ? 'linen' : 'auto'),
      offsetMeters: innerOffset,
      thicknessMeters: innerThick,
      minInterLayerGapMeters: getInterLayerGapMeters('innerTop', innerId),
      matches: ({ yNorm, relX, region, meshHint }) => {
        if (
          region === 'head' ||
          region === 'hand' ||
          region === 'foot' ||
          region === 'upperLeg' ||
          region === 'lowerLeg'
        ) {
          return false;
        }
        if (/shoe|boot|foot|pant|trouser|jean|short|skirt|head|face/.test(meshHint)) return false;
        if (yNorm < (isSport ? 0.545 : 0.495) || yNorm > 0.838) return false;
        if (region === 'torso' || region === 'pelvis') {
          return region === 'torso' || yNorm >= 0.505;
        }
        if (region === 'upperArm') {
          return isShortSleeve ? Math.abs(relX) < 0.248 : true;
        }
        if (region === 'foreArm') {
          return !isShortSleeve;
        }
        return Math.abs(relX) < (isShortSleeve ? 0.23 : 0.44);
      },
    });
    torsoCeiling = Math.max(torsoCeiling, innerOffset);
  }

  // 3. Dress (replaces bottoms & wraps torso + flowing skirt hem)
  if (hasDress) {
    const dressOffset = Math.max(0.0095, getBaseBodyMarginMeters('dress', outfit.dress) * scale);
    const dressThick = getGarmentThicknessMeters('dress', outfit.dress);
    layers.push({
      id: outfit.dress,
      slot: 'dress',
      priority: GARMENT_SLOT_PRIORITY.dress,
      label: formatGarmentLabel(outfit.dress),
      colorHex: outfit.dressColor || '#3A4B41',
      finish: resolveDefaultFinish(outfit.dress, outfit.bottomMaterial),
      offsetMeters: dressOffset,
      thicknessMeters: dressThick,
      minInterLayerGapMeters: getInterLayerGapMeters('dress', outfit.dress),
      isDress: true,
      flareBottom: { yStart: 0.54, ySpan: 0.3, maxRadiusMeters: 0.048 },
      matches: ({ yNorm, relX, region, meshHint }) => {
        if (
          region === 'head' ||
          region === 'hand' ||
          region === 'foreArm' ||
          region === 'foot'
        ) {
          return false;
        }
        if (/shoe|boot|foot|head|face/.test(meshHint)) return false;
        if (yNorm < 0.23 || yNorm > 0.815) return false;
        if (region === 'upperArm') return Math.abs(relX) < 0.21;
        if (
          region === 'torso' ||
          region === 'pelvis' ||
          region === 'upperLeg' ||
          region === 'lowerLeg'
        ) {
          return true;
        }
        return Math.abs(relX) < 0.21;
      },
    });
    torsoCeiling = Math.max(torsoCeiling, dressOffset);
    lowerLegCeiling = Math.max(lowerLegCeiling, dressOffset);
  }

  // 4. Mid-Layer (hoodie, sweater, zip_track, shirt) — strictly clears innerTop & bottom!
  if (hasMid && outfit.midLayer) {
    const midId = outfit.midLayer;
    const midGap = getInterLayerGapMeters('midLayer', midId) * Math.max(0.92, scale);
    const baseMidOffset = getBaseBodyMarginMeters('midLayer', midId) * scale;
    const midOffset =
      torsoCeiling > 0
        ? Math.max(baseMidOffset, torsoCeiling + Math.max(0.006, midGap))
        : baseMidOffset;
    const midThick = getGarmentThicknessMeters('midLayer', midId);
    const showInnerCollar = hasInner;

    layers.push({
      id: midId,
      slot: 'midLayer',
      priority: GARMENT_SLOT_PRIORITY.midLayer,
      label: `${formatGarmentLabel(midId)} (mid)`,
      colorHex: outfit.midLayerColor || '#4A524D',
      finish: resolveDefaultFinish(midId, outfit.midLayerMaterial),
      offsetMeters: midOffset,
      thicknessMeters: midThick,
      minInterLayerGapMeters: Math.max(0.0058, midGap * 0.85),
      openVFront: showInnerCollar && midId === 'zip_track',
      matches: ({ yNorm, relX, frontDot, region, meshHint }) => {
        if (region === 'head' || region === 'hand' || region === 'foot' || region === 'lowerLeg') {
          return false;
        }
        if (/shoe|boot|foot|pant|trouser|jean|short|skirt|head|face/.test(meshHint)) return false;
        // Slightly lower hem than outer jacket and open collar scoop so tee neck peeks naturally
        if (yNorm < 0.488 || yNorm > 0.832) return false;
        if (showInnerCollar && frontDot > 0.35 && yNorm > 0.755 && yNorm < 0.832) {
          const neckVHalf = 0.02 + (yNorm - 0.755) * 0.55;
          if (Math.abs(relX) < neckVHalf) return false;
        }
        if (midId === 'zip_track' && showInnerCollar && frontDot > 0.25 && yNorm > 0.64) {
          const zipHalf = 0.01 + (yNorm - 0.64) * 0.14;
          if (Math.abs(relX) < zipHalf) return false;
        }
        if (region === 'torso' || region === 'upperArm' || region === 'foreArm') return true;
        if (region === 'pelvis') return yNorm >= 0.488;
        return Math.abs(relX) < 0.445;
      },
    });
    torsoCeiling = Math.max(torsoCeiling, midOffset);
  }

  // 5. Outerwear (blazer, jacket, varsity, hoodie, zip_track, puffer) — strictly clears midLayer & innerTop!
  if (hasOuter) {
    const outerId = outfit.outerwear;
    const isBlazer = outerId === 'blazer';
    const isOpenFront = outerId === 'blazer' || outerId === 'jacket' || outerId === 'varsity';
    const revealUnder = hasMid || hasInner || hasDress;
    const outerGap = getInterLayerGapMeters('outerwear', outerId) * Math.max(0.92, scale);
    const baseOuterOffset = getBaseBodyMarginMeters('outerwear', outerId) * scale;
    const outerOffset =
      torsoCeiling > 0
        ? Math.max(baseOuterOffset, torsoCeiling + Math.max(0.0075, outerGap))
        : baseOuterOffset;
    const outerThick = getGarmentThicknessMeters('outerwear', outerId);

    layers.push({
      id: outerId,
      slot: 'outerwear',
      priority: GARMENT_SLOT_PRIORITY.outerwear,
      label: formatGarmentLabel(outerId),
      colorHex: outfit.outerwearColor || '#3A4B41',
      finish: resolveDefaultFinish(outerId, outfit.outerwearMaterial),
      offsetMeters: outerOffset,
      thicknessMeters: outerThick,
      minInterLayerGapMeters: Math.max(0.0068, outerGap * 0.85),
      openVFront: isOpenFront && revealUnder,
      matches: ({ yNorm, relX, frontDot, region, meshHint }) => {
        if (region === 'head' || region === 'hand' || region === 'foot' || region === 'lowerLeg') {
          return false;
        }
        if (/shoe|boot|foot|pant|trouser|jean|short|skirt|head|face/.test(meshHint)) return false;
        if (yNorm < (isBlazer ? 0.44 : 0.482) || yNorm > 0.848) return false;
        // Open front lapels clearly showcase hoodie mid-layer AND inner tee collar underneath
        if (isOpenFront && revealUnder && frontDot > 0.2 && yNorm > 0.56 && yNorm < 0.848) {
          const vHalfWidth = 0.016 + (yNorm - 0.56) * 0.16;
          if (Math.abs(relX) < vHalfWidth) return false;
        }
        if (region === 'torso' || region === 'upperArm' || region === 'foreArm') return true;
        if (region === 'pelvis') return yNorm >= (isBlazer ? 0.44 : 0.482);
        return Math.abs(relX) < 0.455;
      },
    });
  }

  // 6. Footwear (boots clear trouser cuff cleanly)
  if (outfit.shoes) {
    const isBoots = outfit.shoes === 'boots';
    const rawShoeOffset = getBaseBodyMarginMeters('shoes', outfit.shoes) * Math.max(0.95, scale);
    const shoeOffset = isBoots
      ? Math.max(rawShoeOffset, lowerLegCeiling + 0.0055)
      : rawShoeOffset;
    layers.push({
      id: outfit.shoes,
      slot: 'shoes',
      priority: GARMENT_SLOT_PRIORITY.shoes,
      label: formatGarmentLabel(outfit.shoes),
      colorHex: outfit.shoeColor || '#232724',
      finish: resolveDefaultFinish(
        outfit.shoes,
        isBoots || outfit.shoes === 'loafers' ? 'leather' : 'auto'
      ),
      offsetMeters: shoeOffset,
      thicknessMeters: getGarmentThicknessMeters('shoes', outfit.shoes),
      minInterLayerGapMeters: getInterLayerGapMeters('shoes', outfit.shoes),
      isShoe: true,
      matches: ({ yNorm, region, meshHint }) => {
        if (
          region === 'head' ||
          region === 'hand' ||
          region === 'foreArm' ||
          region === 'upperArm' ||
          region === 'torso' ||
          region === 'pelvis'
        ) {
          return false;
        }
        if (/head|face|top|shirt|jacket/.test(meshHint)) return false;
        if (region === 'foot') return true;
        return yNorm <= (isBoots ? 0.145 : 0.072);
      },
    });
  }

  // Always return layers strictly sorted from innermost priority to outermost priority
  layers.sort((a, b) => a.priority - b.priority);
  return layers;
}

/**
 * Runs live posed-space garment collision detection, optional repair, and front/side/rear validation
 * on an imported avatar GLB root. Call after every pose change or body-proportion adjustment.
 */
export function revalidateGlbGarmentCollisions(
  root: THREE.Object3D,
  opts?: {
    poseId?: string;
    resolve?: boolean;
    resetToBaseline?: boolean;
    layerMetrics?: GarmentLayerMetrics[];
  }
): GarmentCollisionReport {
  root.updateMatrixWorld(true);
  const snapForward = (root.userData.__kladiRestPose as RestPoseSnapshot | undefined)?.charForward;
  const charForward = snapForward ? snapForward.clone().normalize() : new THREE.Vector3(0, 0, 1);

  return validateAndResolveGarmentCollisions(root, {
    garmentTag: KLADI_GLB_GARMENT_TAG,
    skipSourceMesh: (mesh) => shouldSkipGarmentSourceMesh(mesh, root),
    resolve: opts?.resolve ?? true,
    resetToBaseline: opts?.resetToBaseline ?? true,
    poseId: opts?.poseId,
    charForward,
    layerMetrics: opts?.layerMetrics,
  });
}

/**
 * Conformal Skinned Garment Shell Extraction + Multi-Layer Collision, Occlusion Masking & Thickness Solver:
 * Extracts smooth, seam-welded garment shells directly from the imported avatar's own real
 * SkinnedMesh geometry, masks deeply covered underlayer interiors (preventing poke-through in all poses),
 * applies smooth spike-free layered extrusion with real fabric thickness rims, binds every shell to the
 * exact same skeleton & bindMatrix, and validates front/side/rear intersections.
 */
export function attachGarmentsToGlb(
  root: THREE.Object3D,
  outfit: OutfitConfig,
  disposeFn: (obj: THREE.Object3D) => void,
  poseId?: string,
  textures?: AvatarTextureSet | null
): { attached: boolean; reason: string; report: GarmentCollisionReport } {
  removeTaggedObjects(root, KLADI_GLB_GARMENT_TAG, disposeFn);

  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

  // Gather eligible avatar body/clothing meshes (skip eyes, hair, teeth, accessories, prior overlays)
  const sourceMeshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
    if (shouldSkipGarmentSourceMesh(mesh, root)) return;
    sourceMeshes.push(mesh);
  });

  if (sourceMeshes.length === 0) {
    const emptyReport: GarmentCollisionReport = {
      approved: false,
      poseId,
      totalPairsChecked: 0,
      bodyIntersections: 0,
      garmentIntersections: 0,
      resolvedVertices: 0,
      culledOccludedTriangles: 0,
      spikeCount: 0,
      viewCounts: { front: 0, side: 0, rear: 0 },
      pairReports: [],
      layers: [],
      issues: ['No compatible avatar body mesh found.'],
      summary: 'No compatible avatar body mesh was found to wrap garments onto.',
    };
    return {
      attached: false,
      reason: emptyReport.summary,
      report: emptyReport,
    };
  }

  // Compute avatar bounds strictly in root frame using each mesh's non-posed transform
  const avatarBox = new THREE.Box3();
  const tmpV = new THREE.Vector3();
  const meshToRootMats = new Map<THREE.Mesh, THREE.Matrix4>();

  for (const mesh of sourceMeshes) {
    const toRoot = new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld);
    meshToRootMats.set(mesh, toRoot);
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      tmpV.fromBufferAttribute(pos, i).applyMatrix4(toRoot);
      avatarBox.expandByPoint(tmpV);
    }
  }

  const avatarSize = avatarBox.getSize(new THREE.Vector3());
  const avatarCenter = avatarBox.getCenter(new THREE.Vector3());
  const avatarHeight = Number.isFinite(avatarSize.y) && avatarSize.y > 0.01 ? avatarSize.y : 1.76;
  const minY = Number.isFinite(avatarBox.min.y) ? avatarBox.min.y : 0;

  // Adapt margins gracefully for broader/muscular or slender body shapes
  const torsoWidthRatio =
    avatarHeight > 0.05 ? THREE.MathUtils.clamp(avatarSize.x / (avatarHeight * 0.34), 0.9, 1.25) : 1.0;

  const layers = buildActiveGarmentLayers(outfit, torsoWidthRatio);
  if (layers.length === 0) {
    const emptyReport = revalidateGlbGarmentCollisions(root, { poseId, resolve: false });
    return {
      attached: false,
      reason: 'All outfit layers are set to None. Showing your avatar’s original clothing.',
      report: emptyReport,
    };
  }

  // Determine anatomical forward vector in root's local frame (supports +Z and -Z facing GLBs)
  const snapForward = (root.userData.__kladiRestPose as RestPoseSnapshot | undefined)?.charForward;
  const rootForwardLocal = snapForward
    ? snapForward.clone().transformDirection(rootInv).normalize()
    : new THREE.Vector3(0, 0, 1);

  const attachedLayerLabels = new Set<string>();
  const layerMetrics: GarmentLayerMetrics[] = [];
  let createdMeshCount = 0;

  // Prepare one shared PBR material per layer with distinct monotonic polygonOffset & renderOrder
  const layerMaterials = layers.map((layer) =>
    buildFabricPbrMaterial(layer.colorHex, layer.finish, layer.slot, textures, layer.isShoe)
  );
  const usedLayerFlags = new Array<boolean>(layers.length).fill(false);

  for (const sourceMesh of sourceMeshes) {
    const geo = sourceMesh.geometry;
    const posAttr = geo.attributes.position;
    const vCount = posAttr.count;
    if (vCount < 3) continue;

    const meshHint = (sourceMesh.name || '').toLowerCase();
    const toRoot = meshToRootMats.get(sourceMesh)!;
    const normalMat = new THREE.Matrix3().getNormalMatrix(toRoot);
    const invNormalMat = new THREE.Matrix3().copy(normalMat).invert();

    // Scale conversion so desired offsets (in real meters for a 1.76m figure) stay exact
    const rootScale = new THREE.Vector3();
    root.getWorldScale(rootScale);
    const avgMeshWorldScale = (() => {
      const mws = new THREE.Vector3();
      sourceMesh.getWorldScale(mws);
      const s = (Math.abs(mws.x) + Math.abs(mws.y) + Math.abs(mws.z)) / 3;
      return s > 1e-5 ? s : 1;
    })();
    const worldAvatarHeight = avatarHeight * (Math.abs(rootScale.y) || 1);
    const metersToMeshLocal = (meters: number) => {
      const scaledWorldMeters = meters * (worldAvatarHeight / 1.76);
      return scaledWorldMeters / avgMeshWorldScale;
    };

    const normAttr = geo.attributes.normal;
    const uvAttr = geo.attributes.uv;
    const sm = sourceMesh as THREE.SkinnedMesh;
    const isSkinned = Boolean(
      sm.isSkinnedMesh &&
        sm.skeleton?.bones?.length &&
        geo.attributes.skinIndex &&
        geo.attributes.skinWeight
    );
    const skinIndexAttr = isSkinned ? geo.attributes.skinIndex : null;
    const skinWeightAttr = isSkinned ? geo.attributes.skinWeight : null;
    const bones = isSkinned ? sm.skeleton.bones : [];

    // Precompute root-space positions, wider-tolerance seam-welded normals, and bone regions
    const rootPos = new Float32Array(vCount * 3);
    const rawNormals = new Float32Array(vCount * 3);
    const regions: GarmentRegion[] = new Array(vCount);
    const weldCell = Math.max(avatarHeight / 900, 2e-4);
    const normalAccum = new Map<string, [number, number, number]>();
    const vKeys: string[] = new Array(vCount);

    const nVec = new THREE.Vector3();
    for (let i = 0; i < vCount; i++) {
      tmpV.fromBufferAttribute(posAttr, i).applyMatrix4(toRoot);
      const i3 = i * 3;
      rootPos[i3] = tmpV.x;
      rootPos[i3 + 1] = tmpV.y;
      rootPos[i3 + 2] = tmpV.z;

      if (normAttr) {
        nVec.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat);
      } else {
        nVec.set(tmpV.x - avatarCenter.x, 0, tmpV.z - avatarCenter.z);
      }
      if (nVec.lengthSq() > 1e-8) nVec.normalize();
      else nVec.set(0, 0, 1);

      rawNormals[i3] = nVec.x;
      rawNormals[i3 + 1] = nVec.y;
      rawNormals[i3 + 2] = nVec.z;

      const key = `${Math.round(tmpV.x / weldCell)},${Math.round(tmpV.y / weldCell)},${Math.round(tmpV.z / weldCell)}`;
      vKeys[i] = key;
      const existing = normalAccum.get(key);
      if (existing) {
        existing[0] += nVec.x;
        existing[1] += nVec.y;
        existing[2] += nVec.z;
      } else {
        normalAccum.set(key, [nVec.x, nVec.y, nVec.z]);
      }

      if (isSkinned && skinIndexAttr && skinWeightAttr) {
        const w0 = skinWeightAttr.getX(i);
        const w1 = skinWeightAttr.getY(i);
        const w2 = skinWeightAttr.getZ(i);
        const w3 = skinWeightAttr.getW(i);
        let bestIdx = skinIndexAttr.getX(i);
        let bestW = w0;
        if (w1 > bestW) { bestW = w1; bestIdx = skinIndexAttr.getY(i); }
        if (w2 > bestW) { bestW = w2; bestIdx = skinIndexAttr.getZ(i); }
        if (w3 > bestW) { bestIdx = skinIndexAttr.getW(i); }
        const bone = bones[Math.round(bestIdx)];
        regions[i] = bone ? classifyBoneRegion(bone.name || '') : 'unknown';
      } else {
        regions[i] = 'unknown';
      }
    }

    // Normalize welded smooth normals per vertex
    const smoothNormalsRoot = new Float32Array(vCount * 3);
    for (let i = 0; i < vCount; i++) {
      const i3 = i * 3;
      const acc = normalAccum.get(vKeys[i]!);
      let nx = acc ? acc[0] : rawNormals[i3]!;
      let ny = acc ? acc[1] : rawNormals[i3 + 1]!;
      let nz = acc ? acc[2] : rawNormals[i3 + 2]!;
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-6) {
        nx /= len; ny /= len; nz /= len;
      } else {
        nx = 0; ny = 0; nz = 1;
      }
      smoothNormalsRoot[i3] = nx;
      smoothNormalsRoot[i3 + 1] = ny;
      smoothNormalsRoot[i3 + 2] = nz;
    }

    const indexAttr = geo.index;
    const rawIndices = indexAttr ? (indexAttr.array as Uint16Array | Uint32Array) : null;
    const triCount = rawIndices ? Math.floor(rawIndices.length / 3) : Math.floor(vCount / 3);
    const parentTarget = sourceMesh.parent || root;

    // Precompute vertex match masks for ALL layers on this source mesh so we can apply
    // real interior occlusion culling (masking deeply covered underlayer triangles cleanly).
    const layerMatches: Uint8Array[] = layers.map((layer) => {
      const vMatch = new Uint8Array(vCount);
      for (let i = 0; i < vCount; i++) {
        const i3 = i * 3;
        const px = rootPos[i3]!;
        const py = rootPos[i3 + 1]!;
        const pz = rootPos[i3 + 2]!;
        const yNorm = (py - minY) / avatarHeight;
        const relX = (px - avatarCenter.x) / avatarHeight;
        const frontDot =
          smoothNormalsRoot[i3]! * rootForwardLocal.x +
          smoothNormalsRoot[i3 + 1]! * rootForwardLocal.y +
          smoothNormalsRoot[i3 + 2]! * rootForwardLocal.z;
        if (layer.matches({ yNorm, relX, frontDot, region: regions[i]!, meshHint })) {
          vMatch[i] = 1;
        }
      }
      return vMatch;
    });

    // Compute protected-interior occlusion masks for every higher-priority covering layer
    const deepCoverMasks: Uint8Array[] = layerMatches.map((m, li) => {
      const layer = layers[li]!;
      // Shoes & skirts/dresses keep wider edge protection so openings never show gaps
      const preserveRings = layer.isShoe ? 3 : layer.isSkirt || layer.isDress ? 2 : 2;
      return buildProtectedBoundaryMask(m, rawIndices, vCount, preserveRings);
    });

    // Extract one smooth, spike-free, thickness-rimmed conformal shell mesh per active layer
    for (let li = 0; li < layers.length; li++) {
      const layer = layers[li]!;
      const vMatch = layerMatches[li]!;

      // Union of deeply covered masks from all strictly higher-priority garments that cover this one
      const selectedIndices: number[] = [];
      let culledOccludedTriangles = 0;

      for (let t = 0; t < triCount; t++) {
        const a = rawIndices ? rawIndices[t * 3]! : t * 3;
        const b = rawIndices ? rawIndices[t * 3 + 1]! : t * 3 + 1;
        const c = rawIndices ? rawIndices[t * 3 + 2]! : t * 3 + 2;
        // Never allow any triangle touching excluded head/hand vertices
        if (
          regions[a] === 'head' ||
          regions[b] === 'head' ||
          regions[c] === 'head' ||
          regions[a] === 'hand' ||
          regions[b] === 'hand' ||
          regions[c] === 'hand'
        ) {
          continue;
        }
        if (vMatch[a]! + vMatch[b]! + vMatch[c]! < 2) continue;

        // Occlusion culling: if ALL 3 vertices are deeply covered inside ANY strictly higher-priority
        // non-flared garment's solid interior, mask this triangle so it can NEVER poke through in any pose!
        let occluded = false;
        for (let hi = li + 1; hi < layers.length; hi++) {
          const higher = layers[hi]!;
          if (higher.priority <= layer.priority) continue;
          const dc = deepCoverMasks[hi]!;
          if (dc[a] && dc[b] && dc[c]) {
            occluded = true;
            break;
          }
        }
        if (occluded) {
          culledOccludedTriangles += 1;
          continue;
        }
        selectedIndices.push(a, b, c);
      }

      if (selectedIndices.length < 3) continue;

      // Compact vertex buffers while recording source local coords + desired smoothed displacement
      const remap = new Map<number, number>();
      const outPos: number[] = [];
      const outNorm: number[] = [];
      const outUv: number[] = [];
      const outSkinIdx: number[] = [];
      const outSkinW: number[] = [];
      const outIdx: number[] = [];
      const rawDeltas: number[] = [];
      const minMags: number[] = [];
      const maxMags: number[] = [];

      const localOffsetBase = metersToMeshLocal(layer.offsetMeters);
      const flareSpec = layer.flareBottom;
      const localNormal = new THREE.Vector3();
      const flareDir = new THREE.Vector3();

      for (let k = 0; k < selectedIndices.length; k++) {
        const orig = selectedIndices[k]!;
        let mappedIdx = remap.get(orig);
        if (mappedIdx === undefined) {
          mappedIdx = outPos.length / 3;
          remap.set(orig, mappedIdx);

          const o3 = orig * 3;
          localNormal
            .set(smoothNormalsRoot[o3]!, smoothNormalsRoot[o3 + 1]!, smoothNormalsRoot[o3 + 2]!)
            .applyMatrix3(invNormalMat);
          if (localNormal.lengthSq() > 1e-8) localNormal.normalize();
          else localNormal.set(0, 0, 1);

          let dx = localNormal.x * localOffsetBase;
          let dy = localNormal.y * localOffsetBase;
          let dz = localNormal.z * localOffsetBase;

          let extraFlareLocal = 0;
          if (flareSpec) {
            const yNorm = (rootPos[o3 + 1]! - minY) / avatarHeight;
            if (yNorm < flareSpec.yStart) {
              const t = THREE.MathUtils.clamp((flareSpec.yStart - yNorm) / flareSpec.ySpan, 0, 1);
              extraFlareLocal = metersToMeshLocal(flareSpec.maxRadiusMeters * t * t);
              flareDir.set(rootPos[o3]! - avatarCenter.x, 0, rootPos[o3 + 2]! - avatarCenter.z);
              if (flareDir.lengthSq() > 1e-6) {
                flareDir.normalize().applyMatrix3(invNormalMat);
                if (flareDir.lengthSq() > 1e-8) {
                  flareDir.normalize();
                  dx += flareDir.x * extraFlareLocal;
                  dz += flareDir.z * extraFlareLocal;
                }
              }
            }
          }

          outPos.push(posAttr.getX(orig), posAttr.getY(orig), posAttr.getZ(orig));
          rawDeltas.push(dx, dy, dz);
          minMags.push(localOffsetBase * 0.92);
          maxMags.push((localOffsetBase + extraFlareLocal) * 1.45);

          if (normAttr) {
            outNorm.push(normAttr.getX(orig), normAttr.getY(orig), normAttr.getZ(orig));
          } else {
            outNorm.push(localNormal.x, localNormal.y, localNormal.z);
          }
          if (uvAttr) {
            outUv.push(uvAttr.getX(orig), uvAttr.getY(orig));
          }
          if (isSkinned && skinIndexAttr && skinWeightAttr) {
            outSkinIdx.push(
              skinIndexAttr.getX(orig),
              skinIndexAttr.getY(orig),
              skinIndexAttr.getZ(orig),
              skinIndexAttr.getW(orig)
            );
            outSkinW.push(
              skinWeightAttr.getX(orig),
              skinWeightAttr.getY(orig),
              skinWeightAttr.getZ(orig),
              skinWeightAttr.getW(orig)
            );
          }
        }
        outIdx.push(mappedIdx);
      }

      const shellVertCount = Math.floor(outPos.length / 3);
      const deltasArr = Float32Array.from(rawDeltas);
      const { adjacency, weldGroups } = buildWeldedAdjacency(
        outPos,
        outIdx,
        shellVertCount,
        metersToMeshLocal(0.002)
      );
      smoothExtrusionDeltas(
        deltasArr,
        weldGroups,
        adjacency,
        Float32Array.from(minMags),
        Float32Array.from(maxMags),
        3
      );

      for (let i = 0; i < shellVertCount; i++) {
        const i3 = i * 3;
        outPos[i3] = outPos[i3]! + deltasArr[i3]!;
        outPos[i3 + 1] = outPos[i3 + 1]! + deltasArr[i3 + 1]!;
        outPos[i3 + 2] = outPos[i3 + 2]! + deltasArr[i3 + 2]!;
      }

      // Add turned-in natural fabric thickness rim around open collars, V-fronts, cuffs, and hems
      const rimThicknessLocal = metersToMeshLocal(Math.min(layer.thicknessMeters * 0.68, 0.0042));
      const rimResult = appendFabricThicknessRim(
        outPos,
        outNorm,
        outUv,
        outSkinIdx,
        outSkinW,
        outIdx,
        Boolean(uvAttr),
        isSkinned,
        rimThicknessLocal
      );

      const garmentGeo = new THREE.BufferGeometry();
      garmentGeo.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
      garmentGeo.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
      if (uvAttr) {
        garmentGeo.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
      }
      if (isSkinned) {
        garmentGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(outSkinIdx, 4));
        garmentGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(outSkinW, 4));
      }
      garmentGeo.setIndex(outIdx);
      if (layer.flareBottom) {
        garmentGeo.computeVertexNormals();
      }
      garmentGeo.computeBoundingSphere();

      const mat = usedLayerFlags[li] ? layerMaterials[li]!.clone() : layerMaterials[li]!;
      usedLayerFlags[li] = true;

      let garmentMesh: THREE.Mesh;
      if (isSkinned) {
        const skinnedGarment = new THREE.SkinnedMesh(garmentGeo, mat);
        skinnedGarment.position.copy(sourceMesh.position);
        skinnedGarment.quaternion.copy(sourceMesh.quaternion);
        skinnedGarment.scale.copy(sourceMesh.scale);
        skinnedGarment.bind(sm.skeleton, sm.bindMatrix);
        skinnedGarment.frustumCulled = false;
        garmentMesh = skinnedGarment;
      } else {
        garmentMesh = new THREE.Mesh(garmentGeo, mat);
        garmentMesh.position.copy(sourceMesh.position);
        garmentMesh.quaternion.copy(sourceMesh.quaternion);
        garmentMesh.scale.copy(sourceMesh.scale);
      }

      garmentMesh.name = `kladi-garment-${layer.id}`;
      garmentMesh.userData[KLADI_GLB_GARMENT_TAG] = true;
      garmentMesh.userData.kladiGarmentLayer = layer.id;
      garmentMesh.userData.kladiLayerSlot = layer.slot;
      garmentMesh.userData.kladiLayerPriority = layer.priority;
      garmentMesh.userData.kladiBodyMarginMeters = layer.offsetMeters;
      garmentMesh.userData.kladiInterLayerGapMeters = layer.minInterLayerGapMeters;
      garmentMesh.userData.__kladiShellVertCount = shellVertCount;
      garmentMesh.userData.__kladiRimSourceMap = rimResult.rimSourceMap;
      garmentMesh.userData.__kladiBasePositions = new Float32Array(
        garmentGeo.attributes.position.array as Float32Array
      );
      garmentMesh.castShadow = true;
      garmentMesh.receiveShadow = true;
      garmentMesh.renderOrder = GARMENT_RENDER_ORDER[layer.slot];

      parentTarget.add(garmentMesh);
      attachedLayerLabels.add(layer.label);
      layerMetrics.push({
        id: layer.id,
        slot: layer.slot,
        priority: layer.priority,
        baseOffsetMeters: Number(layer.offsetMeters.toFixed(4)),
        thicknessMeters: Number(layer.thicknessMeters.toFixed(4)),
        minInterLayerGapMeters: Number(layer.minInterLayerGapMeters.toFixed(4)),
        vertexCount: Math.floor(outPos.length / 3),
        triangleCount: Math.floor(outIdx.length / 3),
        culledOccludedTriangles,
        rimVerticesAdded: rimResult.addedCount,
      });
      createdMeshCount += 1;
    }
  }

  // Dispose any unused layer materials so nothing leaks
  for (let li = 0; li < layerMaterials.length; li++) {
    if (!usedLayerFlags[li]) {
      layerMaterials[li]!.dispose();
    }
  }

  if (createdMeshCount === 0) {
    const emptyReport: GarmentCollisionReport = {
      approved: false,
      poseId,
      totalPairsChecked: 0,
      bodyIntersections: 0,
      garmentIntersections: 0,
      resolvedVertices: 0,
      culledOccludedTriangles: 0,
      spikeCount: 0,
      viewCounts: { front: 0, side: 0, rear: 0 },
      pairReports: [],
      layers: [],
      issues: ['Could not match garment regions to this avatar mesh.'],
      summary:
        'Could not match garment regions to this avatar mesh. Try Photo Try-On (FASHN AI v1.6) or upload a rigged .glb garment.',
    };
    return {
      attached: false,
      reason: emptyReport.summary,
      report: emptyReport,
    };
  }

  // Run full posed-space multi-layer collision resolution & front/side/rear validation!
  const report = revalidateGlbGarmentCollisions(root, {
    poseId,
    resolve: true,
    resetToBaseline: false,
    layerMetrics,
  });

  const labelList = Array.from(attachedLayerLabels).join(', ');
  const maskNote =
    report.culledOccludedTriangles > 0
      ? ` · ${report.culledOccludedTriangles} covered tris masked`
      : '';
  const statusNote = report.approved
    ? `Layers verified clean (front/side/rear)${maskNote}.`
    : report.summary;

  return {
    attached: true,
    reason: `Fitted ${labelList} (${outfit.clothingSize || 'M'} / ${outfit.fitEase || 'regular'}). ${statusNote}`,
    report,
  };
}


