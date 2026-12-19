import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AvatarIdentity, OutfitConfig } from '../../shared/types';
import { createAvatarTextureSet, type AvatarTextureSet } from './proceduralTextures';
import { buildDigitalHuman } from './humanGeometry';

export type CameraPreset = 'full' | 'portrait' | 'footwear';

export interface LoadedGlbInfo {
  name: string;
  triangleCount: number;
  morphTargetNames: string[];
  animationNames: string[];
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
  private proceduralRoot = new THREE.Group();
  private customModelRoot = new THREE.Group();
  private customModelLoaded = false;
  private morphMap = new Map<string, Array<{ mesh: THREE.Mesh; index: number }>>();
  private isSoftwareGl: boolean;
  private maxAniso: number;
  private resizeObserver: ResizeObserver;
  private frameId = 0;
  private disposed = false;
  private renderBusy = false;
  private renderDirty = false;
  private transitioning = false;
  private lastTickTime = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 360);

    // Probe renderer capabilities safely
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

    // Procedural studio textures
    this.textures = createAvatarTextureSet(this.maxAniso);

    this.scene = new THREE.Scene();
    this.scene.background = this.textures.studioBg;
    this.scene.fog = new THREE.Fog('#DFCBA8', 6.5, 16);

    // Three-quarter fashion campaign camera framing (~7.6-head-tall 1.76m adult figure)
    _targetPos.set(0.72, 1.1, 3.05);
    _targetLook.set(0, 0.94, 0);
    this.camera = new THREE.PerspectiveCamera(33, width / height, 0.08, 40);
    this.camera.position.copy(_targetPos);

    // Studio environment reflections (PMREM RoomEnvironment)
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

    // Soft elongated studio softbox reflections for leather, eyes & hardware (GPU only)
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

    // Studio floor + matte white circular pedestal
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
    this.avatarRoot.add(this.proceduralRoot);
    this.avatarRoot.add(this.customModelRoot);
    this.scene.add(this.avatarRoot);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.68;
    this.controls.maxDistance = 4.6;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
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
    } else {
      _targetPos.set(0.72, 1.1, 3.05);
      _targetLook.set(0, 0.94, 0);
    }
    this.transitioning = true;
    this.lastTickTime = performance.now();
    this.requestRender();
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

      const orbitMoved = this.controls.update();
      this.renderer.render(this.scene, this.camera);

      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty || stillMoving || orbitMoved) {
          this.requestRender();
        }
      };
      if (this.isSoftwareGl) this.afterDraw(done);
      else done();
    });
  }

  private disposeGroupResources(group: THREE.Group, preserveSharedAlbedo = false) {
    while (group.children.length > 0) {
      const child = group.children[0]!;
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) {
          mesh.geometry.dispose();
        }
        const mat = mesh.material;
        const cleanMat = (m: THREE.Material) => {
          const sm = m as THREE.MeshStandardMaterial;
          if (sm.map && (!preserveSharedAlbedo || sm.map !== this.textures.woolAlbedo)) {
            sm.map.dispose();
          }
          if (sm.normalMap && sm.normalMap !== this.textures.skinBump) sm.normalMap.dispose();
          if (sm.roughnessMap && sm.roughnessMap !== this.textures.skinRough) sm.roughnessMap.dispose();
          if (sm.metalnessMap) sm.metalnessMap.dispose();
          if (sm.aoMap) sm.aoMap.dispose();
          m.dispose();
        };
        if (Array.isArray(mat)) mat.forEach(cleanMat);
        else if (mat) cleanMat(mat);
      });
      group.remove(child);
    }
  }

  private clearAvatar() {
    this.disposeGroupResources(this.proceduralRoot, true);
  }

  public clearCustomModel() {
    this.disposeGroupResources(this.customModelRoot, false);
    this.morphMap.clear();
    this.customModelLoaded = false;
    this.proceduralRoot.visible = true;
    this.requestRender();
  }

  public hasCustomModel(): boolean {
    return this.customModelLoaded;
  }

  public async loadGlbFromArrayBuffer(
    buffer: ArrayBuffer,
    fileName = 'custom-avatar.glb'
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
        // Collect blendshape / morph targets for live studio sliders
        if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
          for (const [morphName, idx] of Object.entries(mesh.morphTargetDictionary)) {
            const list = this.morphMap.get(morphName) ?? [];
            list.push({ mesh, index: idx });
            this.morphMap.set(morphName, list);
          }
        }
      }
    });

    // Normalize scale to realistic 1.76m human height & ground feet flush on pedestal (Y = 0 local)
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const targetHeight = 1.76;
    const scale = size.y > 0.001 ? targetHeight / size.y : 1;
    model.scale.multiplyScalar(scale);

    model.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(model);
    const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
    model.position.x += -scaledCenter.x;
    model.position.z += -scaledCenter.z;
    model.position.y += -scaledBox.min.y;
    void center;

    this.customModelRoot.add(model);
    this.customModelLoaded = true;
    this.proceduralRoot.visible = false;
    this.setCameraPreset('full');
    this.requestRender();

    return {
      name: fileName,
      triangleCount: Math.round(triangleCount),
      morphTargetNames: Array.from(this.morphMap.keys()).sort(),
      animationNames: gltf.animations.map((a) => a.name).filter(Boolean),
    };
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

  public updateAvatar(identity: AvatarIdentity, outfit: OutfitConfig) {
    if (this.disposed) return;
    this.clearAvatar();
    const human = buildDigitalHuman(identity, outfit, this.textures, this.maxAniso);
    this.proceduralRoot.add(human);
    this.proceduralRoot.visible = !this.customModelLoaded;
    this.requestRender();
  }

  public dispose() {
    this.disposed = true;
    window.cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.clearAvatar();
    this.disposeGroupResources(this.customModelRoot, false);
    this.morphMap.clear();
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
