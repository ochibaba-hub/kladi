import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AvatarIdentity, AvatarPoseId, OutfitConfig } from '../../shared/types';
import { createAvatarTextureSet, type AvatarTextureSet } from './proceduralTextures';
import {
  applyRigPose,
  detectRigCompatibility,
  type RigCompatibilityReport,
} from './humanGeometry';
import {
  applyBodyProportionsToGlb,
  applyFacialMorphsToGlb,
  attachAccessoriesToGlb,
  attachGarmentsToGlb,
  KLADI_GLB_ACCESSORY_TAG,
  KLADI_GLB_GARMENT_TAG,
  KLADI_HAIR_ATTACHMENT_TAG,
  removeTaggedObjects,
  revalidateGlbGarmentCollisions,
  type FacialMorphMappingResult,
  type GarmentCollisionReport,
} from './glbRigSystem';
import {
  attachHairToGlbModel,
  buildHairStudioMesh,
  KLADI_HAIR_ROOT_NAME,
} from './hairStudioGeometry';
import {
  fetchGarmentBufferCached,
  mountExternalGarmentToSlot,
  removeGarmentSlotFromAvatar,
  resolveSlotForCategory,
  type ExtendedGarmentSlot,
  type MountedGarmentRecord,
} from './garmentEngine';

export type { ExtendedGarmentSlot, MountedGarmentRecord };

export type CameraPreset = 'full' | 'front' | 'side' | 'back' | 'portrait' | 'footwear';

export interface LoadedGlbInfo {
  name: string;
  triangleCount: number;
  morphTargetNames: string[];
  animationNames: string[];
  rigCompatibility?: RigCompatibilityReport;
  facialMorphSupport?: FacialMorphMappingResult;
  garmentStatus?: string;
}

const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /swiftshader|llvmpipe|softpipe|software|mesa offscreen|basic render/i.test(renderer);
  } catch {
    return false;
  }
}

export class KladiAvatarEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget;
  private textures: AvatarTextureSet;
  private avatarRoot = new THREE.Group();
  private customModelRoot = new THREE.Group();
  private customModelLoaded = false;
  private morphMap = new Map<string, Array<{ mesh: THREE.Mesh; index: number }>>();
  private glbAnimations: THREE.AnimationClip[] = [];
  private mixer: THREE.AnimationMixer | null = null;
  private activeClipName: string | null = null;
  private poseBlendActive = false;
  private poseStartQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  private poseTargetQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  private poseBlendProgress = 1;
  private isSoftwareGl: boolean;
  private maxAniso: number;
  private resizeObserver: ResizeObserver;
  private frameId = 0;
  private disposed = false;
  private renderBusy = false;
  private renderDirty = false;
  private transitioning = false;
  private autoRotateEnabled = false;
  private lastTickTime = 0;
  private currentPose: AvatarPoseId = 'natural';
  private lastGarmentMessage = '';
  private lastGarmentReport: GarmentCollisionReport | null = null;
  private garmentReportListener: ((report: GarmentCollisionReport | null) => void) | null = null;
  private mountedGarments = new Map<ExtendedGarmentSlot, MountedGarmentRecord>();
  private mountedGarmentsListener: ((items: MountedGarmentRecord[]) => void) | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 360);

    const probeCanvas = document.createElement('canvas');
    const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    this.isSoftwareGl = probeGl ? detectSoftwareGl(probeGl) : true;
    probeGl?.getExtension('WEBGL_lose_context')?.loseContext();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    container.appendChild(this.renderer.domElement);

    this.textures = createAvatarTextureSet(this.maxAniso);

    this.scene = new THREE.Scene();
    this.scene.background = this.textures.studioBg;
    this.scene.fog = new THREE.Fog('#DFCBA8', 6.5, 16);

    _targetPos.set(0.72, 1.1, 3.05);
    _targetLook.set(0, 0.94, 0);
    this.camera = new THREE.PerspectiveCamera(33, width / height, 0.08, 40);
    this.camera.position.copy(_targetPos);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.72;

    // 3-Point Studio Lighting Rig + Cool/Warm Contrast
    const hemi = new THREE.HemisphereLight('#FAF6ED', '#8E7A5F', 1.15);
    hemi.position.set(0, 12, 0);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#FFF4E4', 1.75);
    key.position.set(2.2, 3.4, 2.8);
    if (!this.isSoftwareGl) {
      key.castShadow = true;
      key.shadow.mapSize.set(2048, 2048);
      key.shadow.camera.near = 0.5;
      key.shadow.camera.far = 12;
      key.shadow.camera.left = -1.6;
      key.shadow.camera.right = 1.6;
      key.shadow.camera.top = 2.4;
      key.shadow.camera.bottom = -0.4;
      key.shadow.bias = -0.0004;
      key.shadow.normalBias = 0.02;
      key.shadow.radius = 3.5;
    }
    this.scene.add(key);

    const fill = new THREE.DirectionalLight('#E6ECF2', 0.65);
    fill.position.set(-2.6, 2.1, 1.8);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight('#F2DCBA', 0.95);
    rim.position.set(-1.8, 2.6, -2.8);
    this.scene.add(rim);

    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softLeft = new THREE.RectAreaLight('#FFF7EA', 2.4, 1.6, 2.6);
      softLeft.position.set(2.4, 1.6, 2.1);
      softLeft.lookAt(0, 1.2, 0);
      this.scene.add(softLeft);

      const softRight = new THREE.RectAreaLight('#E9EFF5', 1.5, 1.4, 2.4);
      softRight.position.set(-2.5, 1.5, 1.5);
      softRight.lookAt(0, 1.2, 0);
      this.scene.add(softRight);
    }

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(7, 48),
      new THREE.MeshStandardMaterial({ color: '#D8C39E', roughness: 0.94, metalness: 0.0 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const pedestalShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.85, 1.85),
      new THREE.MeshBasicMaterial({
        map: this.textures.contactShadow,
        transparent: true,
        depthWrite: false,
      })
    );
    pedestalShadow.rotation.x = -Math.PI / 2;
    pedestalShadow.position.y = 0.002;
    this.scene.add(pedestalShadow);

    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.72, 0.036, 64),
      new THREE.MeshStandardMaterial({ color: '#F5F3EE', roughness: 0.5, metalness: 0.02 })
    );
    plinth.position.y = 0.018;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    this.scene.add(plinth);

    const plinthLip = new THREE.Mesh(
      new THREE.TorusGeometry(0.681, 0.005, 12, 64),
      new THREE.MeshStandardMaterial({ color: '#E5DFD3', roughness: 0.54, metalness: 0.04 })
    );
    plinthLip.rotation.x = Math.PI / 2;
    plinthLip.position.y = 0.035;
    this.scene.add(plinthLip);

    const footContact = new THREE.Mesh(
      new THREE.PlaneGeometry(0.95, 0.95),
      new THREE.MeshBasicMaterial({
        map: this.textures.contactShadow,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      })
    );
    footContact.rotation.x = -Math.PI / 2;
    footContact.position.y = 0.038;
    this.scene.add(footContact);

    this.avatarRoot.position.y = 0.036;
    this.avatarRoot.add(this.customModelRoot);
    this.scene.add(this.avatarRoot);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.68;
    this.controls.maxDistance = 4.6;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.autoRotate = false;
    this.controls.autoRotateSpeed = 2.2;
    this.controls.target.copy(_targetLook);
    this.controls.addEventListener('change', () => this.requestRender());
    this.controls.addEventListener('start', () => {
      this.transitioning = false;
    });

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.requestRender();
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  private handleContextRestored = () => {
    this.requestRender();
  };

  private handleResize() {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 280);
    const height = Math.max(this.container.clientHeight, 320);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.requestRender();
  }

  public setCameraPreset(preset: CameraPreset) {
    if (preset === 'portrait') {
      _targetPos.set(0.24, 1.66, 0.92);
      _targetLook.set(0, 1.63, 0.01);
    } else if (preset === 'footwear') {
      _targetPos.set(0.55, 0.34, 1.15);
      _targetLook.set(0, 0.14, 0.02);
    } else if (preset === 'front') {
      _targetPos.set(0, 1.06, 3.05);
      _targetLook.set(0, 0.94, 0);
    } else if (preset === 'side') {
      _targetPos.set(3.05, 1.06, 0.02);
      _targetLook.set(0, 0.94, 0);
    } else if (preset === 'back') {
      _targetPos.set(0, 1.08, -3.05);
      _targetLook.set(0, 0.94, 0);
    } else {
      _targetPos.set(0.72, 1.1, 3.05);
      _targetLook.set(0, 0.94, 0);
    }
    this.transitioning = true;
    this.lastTickTime = performance.now();
    this.requestRender();
  }

  public setAutoRotate(enabled: boolean) {
    this.autoRotateEnabled = enabled;
    this.controls.autoRotate = enabled && !this.isSoftwareGl;
    this.lastTickTime = performance.now();
    if (enabled && !this.isSoftwareGl) {
      this.transitioning = false;
    }
    this.requestRender();
  }

  public isSoftwareRenderer(): boolean {
    return this.isSoftwareGl;
  }

  public getLastGarmentStatus(): string {
    return this.lastGarmentMessage;
  }

  public getLastGarmentReport(): GarmentCollisionReport | null {
    return this.lastGarmentReport;
  }

  public setGarmentReportListener(listener: ((report: GarmentCollisionReport | null) => void) | null) {
    this.garmentReportListener = listener;
  }

  public setMountedGarmentsListener(listener: ((items: MountedGarmentRecord[]) => void) | null) {
    this.mountedGarmentsListener = listener;
  }

  public getMountedGarments(): MountedGarmentRecord[] {
    return Array.from(this.mountedGarments.values());
  }

  private emitMountedGarments() {
    this.mountedGarmentsListener?.(this.getMountedGarments());
  }

  public revalidateGarmentCollisions(resolve = true): GarmentCollisionReport | null {
    const model = this.customModelRoot.children[0];
    if (!this.customModelLoaded || !model) return null;
    const prevMetrics = this.lastGarmentReport?.layers;
    const report = revalidateGlbGarmentCollisions(model, {
      poseId: this.currentPose,
      resolve,
      resetToBaseline: true,
      layerMetrics: prevMetrics,
    });
    if (report.totalPairsChecked > 0 || prevMetrics?.length) {
      this.lastGarmentReport = report;
      this.garmentReportListener?.(report);
    }
    this.requestRender();
    return report;
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 6);
  }

  public requestRender() {
    if (this.disposed) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }
    this.renderBusy = true;
    this.frameId = window.requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.008, (now - (this.lastTickTime || now)) / 1000));
      this.lastTickTime = now;

      let stillMoving = false;
      if (this.transitioning) {
        const lambda = this.isSoftwareGl ? 10 : 8;
        this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _targetPos.x, lambda, dt);
        this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _targetPos.y, lambda, dt);
        this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _targetPos.z, lambda, dt);
        this.controls.target.x = THREE.MathUtils.damp(this.controls.target.x, _targetLook.x, lambda, dt);
        this.controls.target.y = THREE.MathUtils.damp(this.controls.target.y, _targetLook.y, lambda, dt);
        this.controls.target.z = THREE.MathUtils.damp(this.controls.target.z, _targetLook.z, lambda, dt);
        if (
          this.camera.position.distanceTo(_targetPos) < 0.006 &&
          this.controls.target.distanceTo(_targetLook) < 0.006
        ) {
          this.transitioning = false;
        } else {
          stillMoving = true;
        }
      }

      // Smooth quaternion slerp pose transition
      if (this.poseBlendActive) {
        this.poseBlendProgress = Math.min(1, this.poseBlendProgress + dt * 4.5);
        const eased = 1 - Math.pow(1 - this.poseBlendProgress, 3);
        this.poseTargetQuats.forEach((targetQ, bone) => {
          const startQ = this.poseStartQuats.get(bone);
          if (startQ) {
            bone.quaternion.slerpQuaternions(startQ, targetQ, eased);
          } else {
            bone.quaternion.copy(targetQ);
          }
        });
        if (this.poseBlendProgress >= 1) {
          this.poseBlendActive = false;
          this.poseStartQuats.clear();
          this.poseTargetQuats.clear();
          this.regroundActiveAvatar();
          // Revalidate garment layering & clear any pose-induced elbow/torso/hip overlaps
          this.revalidateGarmentCollisions(true);
        } else {
          stillMoving = true;
        }
      }

      // Embedded GLB AnimationMixer update
      let mixerActive = false;
      if (this.mixer && this.activeClipName) {
        this.mixer.update(dt);
        mixerActive = true;
      }

      const orbitMoved = this.controls.update();
      this.renderer.render(this.scene, this.camera);

      const keepSpinning = this.autoRotateEnabled && !this.isSoftwareGl;
      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty || stillMoving || orbitMoved || keepSpinning || mixerActive) {
          this.requestRender();
        }
      };
      if (this.isSoftwareGl) this.afterDraw(done);
      else done();
    });
  }

  private regroundActiveAvatar() {
    if (!this.customModelLoaded) return;
    const target = this.customModelRoot.children[0];
    if (!target) return;
    target.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(target);
    if (Number.isFinite(box.min.y)) {
      const parentWorldPos = new THREE.Vector3();
      const targetGroundY = target.parent ? target.parent.getWorldPosition(parentWorldPos).y : 0;
      target.position.y += targetGroundY - box.min.y;
    }
  }

  private disposeObjectResources = (obj: THREE.Object3D, preserveSharedTextures = true) => {
    const shared = this.textures.sharedSet;
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) {
        mesh.geometry.dispose();
      }
      const mat = mesh.material;
      const cleanMat = (m: THREE.Material) => {
        const sm = m as THREE.MeshStandardMaterial;
        if (sm.map && (!preserveSharedTextures || !shared.has(sm.map))) {
          sm.map.dispose();
        }
        if (sm.bumpMap && (!preserveSharedTextures || !shared.has(sm.bumpMap))) {
          sm.bumpMap.dispose();
        }
        if (sm.normalMap && (!preserveSharedTextures || !shared.has(sm.normalMap))) {
          sm.normalMap.dispose();
        }
        if (sm.roughnessMap && (!preserveSharedTextures || !shared.has(sm.roughnessMap))) {
          sm.roughnessMap.dispose();
        }
        if (sm.metalnessMap && (!preserveSharedTextures || !shared.has(sm.metalnessMap))) {
          sm.metalnessMap.dispose();
        }
        if (sm.aoMap && (!preserveSharedTextures || !shared.has(sm.aoMap))) {
          sm.aoMap.dispose();
        }
        m.dispose();
      };
      if (Array.isArray(mat)) mat.forEach(cleanMat);
      else if (mat) cleanMat(mat);
    });
  };

  private disposeGroupResources(group: THREE.Group, preserveSharedTextures = false) {
    while (group.children.length > 0) {
      const child = group.children[0]!;
      this.disposeObjectResources(child, preserveSharedTextures);
      group.remove(child);
    }
  }

  private stopMixer() {
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.activeClipName = null;
  }

  public clearCustomModel() {
    this.stopMixer();
    this.glbAnimations = [];
    this.poseBlendActive = false;
    this.poseStartQuats.clear();
    this.poseTargetQuats.clear();
    this.disposeGroupResources(this.customModelRoot, false);
    this.morphMap.clear();
    this.customModelLoaded = false;
    this.lastGarmentMessage = '';
    this.lastGarmentReport = null;
    this.mountedGarments.clear();
    this.emitMountedGarments();
    this.garmentReportListener?.(null);
    this.requestRender();
  }

  public hasCustomModel(): boolean {
    return this.customModelLoaded;
  }

  public async loadGlbFromArrayBuffer(
    buffer: ArrayBuffer,
    fileName = 'custom-avatar.glb',
    identity?: AvatarIdentity,
    outfit?: OutfitConfig
  ): Promise<LoadedGlbInfo> {
    if (this.disposed) throw new Error('3D viewport disposed.');

    const loader = new GLTFLoader();
    const gltf = await new Promise<{
      scene: THREE.Group;
      animations: THREE.AnimationClip[];
    }>((resolve, reject) => {
      loader.parse(
        buffer,
        '',
        (result) => resolve(result),
        (err) => reject(err instanceof Error ? err : new Error('Failed to parse GLB/GLTF file.'))
      );
    });

    this.stopMixer();
    this.poseBlendActive = false;
    this.poseStartQuats.clear();
    this.poseTargetQuats.clear();
    this.disposeGroupResources(this.customModelRoot, false);
    this.morphMap.clear();

    const model = gltf.scene;
    let triangleCount = 0;

    model.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if ((child as THREE.SkinnedMesh).isSkinnedMesh) {
          mesh.frustumCulled = false;
        }
        const geo = mesh.geometry;
        if (geo) {
          triangleCount += geo.index ? geo.index.count / 3 : (geo.attributes.position?.count || 0) / 3;
        }
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const sm = m as THREE.MeshStandardMaterial;
          if (sm && 'envMapIntensity' in sm) {
            sm.envMapIntensity = 0.85;
          }
          if (sm?.map) sm.map.anisotropy = this.maxAniso;
          if (sm?.normalMap) sm.normalMap.anisotropy = this.maxAniso;
        }
        if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
          for (const [morphName, idx] of Object.entries(mesh.morphTargetDictionary)) {
            const list = this.morphMap.get(morphName) ?? [];
            list.push({ mesh, index: idx });
            this.morphMap.set(morphName, list);
          }
        }
      }
    });

    // Normalize scale to realistic 1.76m human height & ground feet flush on pedestal
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const targetHeight = 1.76;
    const scale = size.y > 0.001 ? targetHeight / size.y : 1;
    model.scale.multiplyScalar(scale);

    model.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(model);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    model.position.x += -scaledCenter.x;
    model.position.z += -scaledCenter.z;
    model.position.y += -scaledBox.min.y;

    const rigCompatibility = detectRigCompatibility(model);
    this.glbAnimations = gltf.animations || [];

    if (rigCompatibility.supportsPoses) {
      applyRigPose(model, this.currentPose);
    }

    let facialMorphSupport: FacialMorphMappingResult | undefined;
    if (identity) {
      facialMorphSupport = applyFacialMorphsToGlb(this.morphMap, identity);
      if (rigCompatibility.supportsBodyProportions) {
        applyBodyProportionsToGlb(model, identity);
      }
    }

    this.customModelRoot.add(model);
    this.customModelLoaded = true;

    if (outfit && rigCompatibility.supportsAccessories) {
      attachAccessoriesToGlb(model, outfit, (obj) => this.disposeObjectResources(obj, true));
    }

    this.setCameraPreset('full');
    this.requestRender();

    return {
      name: fileName,
      triangleCount: Math.round(triangleCount),
      morphTargetNames: Array.from(this.morphMap.keys()).sort(),
      animationNames: this.glbAnimations.map((a) => a.name).filter(Boolean),
      rigCompatibility,
      facialMorphSupport,
      garmentStatus: this.lastGarmentMessage,
    };
  }

  public playEmbeddedAnimation(clipName: string | null) {
    const model = this.customModelRoot.children[0];
    if (!this.customModelLoaded || !model) return;
    if (!clipName) {
      this.stopMixer();
      applyRigPose(model, this.currentPose);
      this.requestRender();
      return;
    }
    const clip = this.glbAnimations.find((c) => c.name === clipName);
    if (!clip) return;
    this.poseBlendActive = false;
    if (!this.mixer) {
      this.mixer = new THREE.AnimationMixer(model);
    }
    this.mixer.stopAllAction();
    const action = this.mixer.clipAction(clip);
    action.reset().fadeIn(0.25).play();
    this.activeClipName = clipName;
    this.lastTickTime = performance.now();
    this.requestRender();
  }

  public setMorphTargetValue(name: string, value: number) {
    const entries = this.morphMap.get(name);
    if (!entries) return;
    const clamped = Math.max(0, Math.min(1, value));
    for (const { mesh, index } of entries) {
      if (mesh.morphTargetInfluences) {
        mesh.morphTargetInfluences[index] = clamped;
      }
    }
    this.requestRender();
  }

  public async loadGlbFromUrl(
    url: string,
    label = 'Imported GLB',
    identity?: AvatarIdentity,
    outfit?: OutfitConfig
  ): Promise<LoadedGlbInfo> {
    if (!url.startsWith('https://')) {
      throw new Error('Only secure HTTPS avatar GLB URLs can be loaded.');
    }
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Unable to fetch avatar GLB (HTTP ${res.status}).`);
    }
    const buf = await res.arrayBuffer();
    return this.loadGlbFromArrayBuffer(buf, label, identity, outfit);
  }

  public setPose(pose: AvatarPoseId, smooth = true) {
    this.currentPose = pose;
    if (!this.customModelLoaded) return;
    const target = this.customModelRoot.children[0];
    if (!target) return;

    // Stop embedded clip when user selects a manual pose
    if (this.activeClipName) {
      this.stopMixer();
    }

    if (!smooth || this.isSoftwareGl) {
      this.poseBlendActive = false;
      applyRigPose(target, pose);
      this.revalidateGarmentCollisions(true);
      this.requestRender();
      return;
    }

    // Capture ONLY bone/joint quaternions (never mesh nodes), compute targets via world-space retargeter, then slerp
    const startMap = new Map<THREE.Object3D, THREE.Quaternion>();
    target.traverse((obj) => {
      if ((obj as THREE.Bone).isBone || obj.userData?.kladiJoint === true) {
        startMap.set(obj, obj.quaternion.clone());
      }
    });

    applyRigPose(target, pose);

    const endMap = new Map<THREE.Object3D, THREE.Quaternion>();
    let anyChanged = false;
    startMap.forEach((startQ, obj) => {
      if (startQ.angleTo(obj.quaternion) > 0.0005) {
        endMap.set(obj, obj.quaternion.clone());
        obj.quaternion.copy(startQ);
        anyChanged = true;
      }
    });

    if (anyChanged) {
      this.poseStartQuats = startMap;
      this.poseTargetQuats = endMap;
      this.poseBlendProgress = 0;
      this.poseBlendActive = true;
      this.lastTickTime = performance.now();
    }
    this.requestRender();
  }

  public resetPoseToNeutral() {
    this.setPose('natural', true);
  }

  private setOriginalGlbHairHidden(targetRoot: THREE.Object3D, hide: boolean) {
    const hairMeshRe = /hair|wig|fringe|bang|pony|braid|loc|dread|afro|bun|scalp_?hair/i;
    const skipRe = /eye|brow|lash|head|face|skin|body|glass|spectacle|teeth|tooth|tongue|ear|beard|mustache|coat|shirt|pant|shoe|boot|jacket|hoodie/i;
    targetRoot.traverse((obj) => {
      if (obj.userData?.[KLADI_HAIR_ATTACHMENT_TAG] || obj.name === KLADI_HAIR_ROOT_NAME) return;
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mn = (mesh.name || '').trim();
      if (!mn) return;
      if (hairMeshRe.test(mn) && !skipRe.test(mn)) {
        if (hide) {
          if (mesh.userData.__kladiOrigVisible === undefined) {
            mesh.userData.__kladiOrigVisible = mesh.visible;
          }
          mesh.visible = false;
        } else if (mesh.userData.__kladiOrigVisible !== undefined) {
          mesh.visible = Boolean(mesh.userData.__kladiOrigVisible);
        }
      }
    });
  }

  public restoreOriginalAvatarHair() {
    if (this.disposed || !this.customModelLoaded) return;
    const targetRoot = this.customModelRoot.children[0];
    if (!targetRoot) return;
    removeTaggedObjects(targetRoot, KLADI_HAIR_ATTACHMENT_TAG, (obj) =>
      this.disposeObjectResources(obj, true)
    );
    removeTaggedObjects(targetRoot, KLADI_HAIR_ROOT_NAME, (obj) =>
      this.disposeObjectResources(obj, true)
    );
    this.setOriginalGlbHairHidden(targetRoot, false);
    this.requestRender();
  }

  /**
   * Instant hot-swap of ONLY the 3D hairstyle mesh without rebuilding the body/outfit
   * or resetting pose or camera. Hides any built-in hair mesh on the GLB so styles never collide.
   */
  public updateHairOnly(identity: AvatarIdentity) {
    if (this.disposed || !this.customModelLoaded) return;

    const targetRoot = this.customModelRoot.children[0];
    if (!targetRoot) return;

    // Thoroughly remove & dispose EVERY prior KLADI hair node anywhere in the hierarchy
    removeTaggedObjects(targetRoot, KLADI_HAIR_ATTACHMENT_TAG, (obj) =>
      this.disposeObjectResources(obj, true)
    );
    removeTaggedObjects(targetRoot, KLADI_HAIR_ROOT_NAME, (obj) =>
      this.disposeObjectResources(obj, true)
    );

    if (identity.hair.style === 'bald') {
      this.setOriginalGlbHairHidden(targetRoot, true);
      this.requestRender();
      return;
    }

    // Hide the avatar's built-in hair mesh so it never intersects with the tried-on hairstyle
    this.setOriginalGlbHairHidden(targetRoot, true);

    const { hair, skin } = identity;
    const hairMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(hair.colorHex),
      roughness:
        hair.texture === 'coily'
          ? 0.92
          : hair.texture === 'curly'
          ? 0.84
          : hair.texture === 'wavy'
          ? 0.68
          : 0.54,
      metalness: 0.02,
      bumpMap: this.textures.hairBump,
      bumpScale: 0.0045,
      sheen: 0.24,
      sheenColor: new THREE.Color(hair.highlightsEnabled ? hair.highlightColorHex || '#A8825B' : '#6F584A'),
      sheenRoughness: 0.65,
    });

    const skinMat =
      (targetRoot.userData?.skinMat as THREE.Material | undefined) ||
      new THREE.MeshStandardMaterial({ color: new THREE.Color(skin.colorHex), roughness: 0.56 });

    const freshHair = buildHairStudioMesh(identity, hairMat, skinMat, this.maxAniso);
    freshHair.name = KLADI_HAIR_ROOT_NAME;
    freshHair.userData[KLADI_HAIR_ATTACHMENT_TAG] = true;

    attachHairToGlbModel(targetRoot, freshHair);
    this.requestRender();
  }

  public getMaxAnisotropy(): number {
    return this.maxAniso;
  }

  /**
   * Load and attach a user-supplied rigged .glb garment onto the active imported avatar.
   */
  public async attachRiggedGarmentGlb(buffer: ArrayBuffer, fileName: string): Promise<{ ok: boolean; message: string }> {
    if (!this.customModelLoaded || !this.customModelRoot.children[0]) {
      return { ok: false, message: 'Upload your .glb avatar first before attaching a 3D garment.' };
    }
    const avatarModel = this.customModelRoot.children[0];
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(
        buffer,
        '',
        (res) => resolve(res),
        (err) => reject(err instanceof Error ? err : new Error('Could not parse garment .glb file.'))
      );
    });

    removeTaggedObjects(avatarModel, KLADI_GLB_GARMENT_TAG, (obj) =>
      this.disposeObjectResources(obj, true)
    );

    const garmentScene = gltf.scene;
    garmentScene.name = `kladi-garment-${fileName}`;
    garmentScene.userData[KLADI_GLB_GARMENT_TAG] = true;

    // Bind matching SkinnedMesh bones onto the avatar skeleton when bone names match
    const avatarBones = new Map<string, THREE.Bone>();
    avatarModel.traverse((obj) => {
      if ((obj as THREE.Bone).isBone && obj.name) {
        avatarBones.set(obj.name.toLowerCase(), obj as THREE.Bone);
      }
    });

    let boundSkinnedMeshes = 0;
    let matchedBones = 0;
    garmentScene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = true;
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
            matchedBones++;
          } else {
            newBones.push(b);
          }
        }
        if (newBones.length > 0 && matchedBones > 0 && sm.skeleton?.boneInverses?.length === newBones.length) {
          sm.bind(new THREE.Skeleton(newBones, sm.skeleton.boneInverses));
          boundSkinnedMeshes++;
        }
      }
    });

    avatarModel.add(garmentScene);
    const report = revalidateGlbGarmentCollisions(avatarModel, {
      poseId: this.currentPose,
      resolve: true,
      resetToBaseline: false,
    });
    this.lastGarmentReport = report;
    this.garmentReportListener?.(report);
    const message =
      boundSkinnedMeshes > 0
        ? `Attached rigged garment "${fileName}" (${boundSkinnedMeshes} skinned mesh${boundSkinnedMeshes === 1 ? '' : 'es'}, ${matchedBones} bones bound). ${report.summary}`
        : `Placed garment "${fileName}" onto avatar. ${report.summary}`;
    this.lastGarmentMessage = message;
    this.requestRender();
    return { ok: true, message };
  }

  /**
   * Independently mounts a real GLB/GLTF garment asset into a specific clothing slot
   * without resetting or clearing garments in any other slot.
   */
  public async mountGarmentGlbToSlot(
    buffer: ArrayBuffer,
    meta: {
      slot?: ExtendedGarmentSlot;
      category?: string;
      title: string;
      productId?: string;
      variantColor?: string;
      variantSize?: string;
      sourceUrl?: string;
    }
  ): Promise<MountedGarmentRecord> {
    if (!this.customModelLoaded || !this.customModelRoot.children[0]) {
      throw new Error('Upload your .glb avatar first before trying on a 3D garment.');
    }
    const avatarModel = this.customModelRoot.children[0];
    const resolvedSlot = meta.slot || resolveSlotForCategory(meta.category);
    const record = await mountExternalGarmentToSlot(
      avatarModel,
      buffer,
      {
        slot: resolvedSlot,
        title: meta.title,
        productId: meta.productId,
        variantColor: meta.variantColor,
        variantSize: meta.variantSize,
        sourceUrl: meta.sourceUrl,
      },
      (obj) => this.disposeObjectResources(obj, true)
    );
    this.mountedGarments.set(resolvedSlot, record);
    this.emitMountedGarments();

    const report = revalidateGlbGarmentCollisions(avatarModel, {
      poseId: this.currentPose,
      resolve: true,
      resetToBaseline: false,
      layerMetrics: this.lastGarmentReport?.layers,
    });
    this.lastGarmentReport = report;
    this.lastGarmentMessage = `${meta.title}: ${record.validation.summary}`;
    this.garmentReportListener?.(report);
    this.requestRender();
    return record;
  }

  /**
   * Lazily fetches a marketplace product's GLB/GLTF garment asset (with LRU cache)
   * and mounts it into its canonical clothing slot.
   */
  public async loadProductGarmentAsset(
    url: string,
    meta: {
      slot?: ExtendedGarmentSlot;
      category?: string;
      title: string;
      productId?: string;
      variantColor?: string;
      variantSize?: string;
    }
  ): Promise<MountedGarmentRecord> {
    const buffer = await fetchGarmentBufferCached(url);
    return this.mountGarmentGlbToSlot(buffer, { ...meta, sourceUrl: url });
  }

  /**
   * Removes and disposes an external garment occupying the specified slot while
   * preserving all other worn clothing layers.
   */
  public removeGarmentSlot(slot: ExtendedGarmentSlot): boolean {
    const model = this.customModelRoot.children[0];
    let removed = false;
    if (model) {
      removed = removeGarmentSlotFromAvatar(model, slot, (obj) =>
        this.disposeObjectResources(obj, true)
      );
    }
    const hadRecord = this.mountedGarments.delete(slot);
    if (removed || hadRecord) {
      this.emitMountedGarments();
      if (model) {
        this.revalidateGarmentCollisions(true);
      }
      this.requestRender();
    }
    return removed || hadRecord;
  }

  /**
   * Updates the active imported GLB avatar in-place (never renders a procedural cylindrical character).
   */
  public updateAvatar(identity: AvatarIdentity, outfit: OutfitConfig, opts?: { applyGlbGarments?: boolean }) {
    if (this.disposed) return;

    if (!this.customModelLoaded || !this.customModelRoot.children[0]) {
      this.requestRender();
      return;
    }

    const glbModel = this.customModelRoot.children[0];
    const report = detectRigCompatibility(glbModel);

    // 1. Apply genuine facial morph targets when present on the GLB
    applyFacialMorphsToGlb(this.morphMap, identity);

    // 2. Apply real bone-scale body proportions without drift
    if (report.supportsBodyProportions) {
      applyBodyProportionsToGlb(glbModel, identity);
    }

    // 3. Preserve active pose unless an embedded clip is playing
    if (report.supportsPoses && !this.activeClipName) {
      applyRigPose(glbModel, this.currentPose);
    }

    // 4. Attach/replace real bone-socket accessories with clean disposal
    if (report.supportsAccessories) {
      attachAccessoriesToGlb(glbModel, outfit, (obj) => this.disposeObjectResources(obj, true));
    } else {
      removeTaggedObjects(glbModel, KLADI_GLB_ACCESSORY_TAG, (obj) =>
        this.disposeObjectResources(obj, true)
      );
    }

    // 5. Conformal skinned garment shells wrapped directly onto the imported avatar mesh
    if (opts?.applyGlbGarments) {
      const res = attachGarmentsToGlb(
        glbModel,
        outfit,
        (obj) => this.disposeObjectResources(obj, true),
        this.currentPose,
        this.textures
      );
      this.lastGarmentMessage = res.reason;
      this.lastGarmentReport = res.report;
      this.garmentReportListener?.(res.report);
    } else if (this.lastGarmentReport?.totalPairsChecked) {
      // Body proportions or pose changed while wearing garments -> revalidate clearances!
      const report = revalidateGlbGarmentCollisions(glbModel, {
        poseId: this.currentPose,
        resolve: true,
        resetToBaseline: true,
        layerMetrics: this.lastGarmentReport.layers,
      });
      this.lastGarmentReport = report;
      this.garmentReportListener?.(report);
    }

    this.requestRender();
  }

  public removeGlbGarmentOverlay() {
    const model = this.customModelRoot.children[0];
    if (!model) return;
    removeTaggedObjects(model, KLADI_GLB_GARMENT_TAG, (obj) =>
      this.disposeObjectResources(obj, true)
    );
    for (const slot of Array.from(this.mountedGarments.keys())) {
      removeGarmentSlotFromAvatar(model, slot, (obj) =>
        this.disposeObjectResources(obj, true)
      );
    }
    this.mountedGarments.clear();
    this.emitMountedGarments();
    this.lastGarmentMessage = '';
    this.lastGarmentReport = null;
    this.garmentReportListener?.(null);
    this.requestRender();
  }

  public dispose() {
    this.disposed = true;
    this.stopMixer();
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.disposeGroupResources(this.customModelRoot, false);
    this.morphMap.clear();
    this.poseStartQuats.clear();
    this.poseTargetQuats.clear();
    this.textures.dispose();
    this.envRT.dispose();
    this.pmrem.dispose();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
