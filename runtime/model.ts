// Model layers: a 3D model someone made elsewhere (glTF / GLB, OBJ, STL, FBX, PLY) under media/, drawn by three.js
// into the layer's box. The model is centred and scaled to fit the box whatever units it was made in; rotateX/Y/Z
// (degrees) turn it, spin (degrees a second) turns it around its upright axis, zoom moves the camera in, and a model
// that carries animations (glTF, FBX) plays one (clip) at layer time × rate. Everything is set from the layer's time,
// so any frame can be drawn in any order and a render is frame-exact.
//
// One WebGL renderer serves every model layer on the page (a browser keeps few WebGL contexts): each layer poses its
// model, renders it there and copies the picture into its own 2D canvas, which a screenshot (and the web version's
// DOM capture) sees like any other element.
//
// three.js is loaded only when a page has a model layer. The stage page maps "three" and "three/addons/" to
// node_modules (an import map in stage.html); the web version's build bundles them.

type THREE = typeof import('three');
type Lib = {
  THREE: THREE;
  GLTFLoader: typeof import('three/addons/loaders/GLTFLoader.js').GLTFLoader;
  OBJLoader: typeof import('three/addons/loaders/OBJLoader.js').OBJLoader;
  MTLLoader: typeof import('three/addons/loaders/MTLLoader.js').MTLLoader;
  STLLoader: typeof import('three/addons/loaders/STLLoader.js').STLLoader;
  FBXLoader: typeof import('three/addons/loaders/FBXLoader.js').FBXLoader;
  PLYLoader: typeof import('three/addons/loaders/PLYLoader.js').PLYLoader;
  RoomEnvironment: typeof import('three/addons/environments/RoomEnvironment.js').RoomEnvironment;
};
let lib: Promise<Lib> | null = null;
function three(): Promise<Lib> {
  lib ??= Promise.all([
    import('three'),
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/loaders/OBJLoader.js'),
    import('three/addons/loaders/MTLLoader.js'),
    import('three/addons/loaders/STLLoader.js'),
    import('three/addons/loaders/FBXLoader.js'),
    import('three/addons/loaders/PLYLoader.js'),
    import('three/addons/environments/RoomEnvironment.js'),
  ]).then(([THREE, g, o, m, s, f, p, r]) => ({
    THREE,
    GLTFLoader: g.GLTFLoader,
    OBJLoader: o.OBJLoader,
    MTLLoader: m.MTLLoader,
    STLLoader: s.STLLoader,
    FBXLoader: f.FBXLoader,
    PLYLoader: p.PLYLoader,
    RoomEnvironment: r.RoomEnvironment,
  }));
  return lib;
}

/** The model formats a layer draws, by file extension. */
export const MODEL_FORMATS = ['glb', 'gltf', 'obj', 'stl', 'fbx', 'ply'] as const;
export type ModelFormat = (typeof MODEL_FORMATS)[number];

/**
 * Which format a file is: by its extension, or, for bytes handed over without a name (the web version inlines media
 * as data: URLs), by what they start with.
 */
export function modelFormat(src: string, bytes?: ArrayBuffer): ModelFormat | null {
  const ext = src.startsWith('data:') ? '' : (/\.([a-z0-9]+)(?:[?#].*)?$/i.exec(src)?.[1]?.toLowerCase() ?? '');
  if ((MODEL_FORMATS as readonly string[]).includes(ext)) return ext as ModelFormat;
  if (!bytes) return null;
  const head = new TextDecoder().decode(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 256)));
  if (head.startsWith('glTF')) return 'glb';
  if (head.startsWith('Kaydara FBX Binary') || /^\s*;\s*FBX/.test(head)) return 'fbx';
  if (/^ply\r?\n/.test(head)) return 'ply';
  if (/^\s*\{/.test(head) && head.includes('"asset"')) return 'gltf';
  if (/^\s*solid\s/.test(head) && /facet|endsolid/.test(new TextDecoder().decode(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 4096))))) return 'stl';
  // binary STL: an 80-byte header, a triangle count, then 50 bytes a triangle
  if (bytes.byteLength >= 84 && 84 + new DataView(bytes).getUint32(80, true) * 50 === bytes.byteLength) return 'stl';
  if (/^\s*(#|v |o |g |mtllib|vn |vt )/m.test(head)) return 'obj';
  return null;
}

type Loaded = { root: import('three').Object3D; clips: import('three').AnimationClip[] };

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}`.trim());
  return r.arrayBuffer();
}

/** Where a file's relative resources (a .gltf's buffers and textures, an .mtl's pictures) are looked for. */
const folderOf = (url: string) => (url.startsWith('data:') ? '' : url.slice(0, url.lastIndexOf('/') + 1));

async function loadModel(L: Lib, url: string, mtl: string | undefined): Promise<Loaded> {
  const { THREE } = L;
  const bytes = await fetchBytes(url);
  const format = modelFormat(url, bytes);
  if (!format) throw new Error(`not a model MOGA reads (${MODEL_FORMATS.join(', ')})`);
  const dir = folderOf(url);
  const text = () => new TextDecoder().decode(bytes);
  if (format === 'glb' || format === 'gltf') {
    const g = await new L.GLTFLoader().parseAsync(format === 'glb' ? bytes : text(), dir);
    return { root: g.scene, clips: g.animations };
  }
  if (format === 'fbx') {
    const root = new L.FBXLoader().parse(bytes, dir);
    return { root, clips: root.animations ?? [] };
  }
  if (format === 'obj') {
    const loader = new L.OBJLoader();
    // its materials: the .mtl it names, beside it (or props.mtl); without one it takes the layer's colour
    const named = /^\s*mtllib\s+(.+?)\s*$/m.exec(text())?.[1];
    const mtlUrl = mtl || (named && dir ? dir + named : undefined);
    if (mtlUrl) {
      try {
        const m = new L.MTLLoader().parse(new TextDecoder().decode(await fetchBytes(mtlUrl)), folderOf(mtlUrl));
        m.preload();
        loader.setMaterials(m);
      } catch {
        // no .mtl: the layer's colour
      }
    }
    const root = loader.parse(text());
    return { root, clips: [] };
  }
  // STL and PLY are bare geometry: one mesh in the layer's colour (PLY keeps its vertex colours)
  const geo = format === 'stl' ? new L.STLLoader().parse(bytes) : new L.PLYLoader().parse(bytes);
  // STL's own facet normals are often left at zero by exporters: shade from the triangles themselves
  if (format === 'stl' || !geo.getAttribute('normal')) geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: !!geo.getAttribute('color'), roughness: 0.55, metalness: 0.1 });
  mat.userData.moga = 'plain';
  return { root: new THREE.Mesh(geo, mat), clips: [] };
}

/** What a model layer is drawn with this frame (its resolved props, its own time and its box in device pixels). */
export type ModelPose = {
  rotateX: number;
  rotateY: number;
  rotateZ: number;
  spin: number;
  zoom: number;
  fov: number;
  light: number;
  color: string;
  clip: string | number | null;
  rate: number;
  t: number;
  width: number;
  height: number;
  dpr: number;
};

/** The props of a model layer as a pose: defaults filled in, anything not a number ignored. */
export function modelPose(p: Record<string, unknown>, t: number, width: number, height: number, dpr: number): ModelPose {
  const n = (k: string, d: number) => (Number.isFinite(Number(p[k])) && p[k] !== '' && p[k] !== null && p[k] !== undefined ? Number(p[k]) : d);
  const clip =
    p.clip === false || p.clip === 'none' ? null : p.clip === undefined || p.clip === true ? 0 : typeof p.clip === 'number' ? p.clip : String(p.clip);
  return {
    rotateX: n('rotateX', 0),
    rotateY: n('rotateY', 0),
    rotateZ: n('rotateZ', 0),
    spin: n('spin', 0),
    zoom: Math.max(0.05, n('zoom', 1)),
    fov: Math.min(120, Math.max(5, n('fov', 30))),
    light: Math.max(0, n('light', 1)),
    color: typeof p.color === 'string' && p.color ? p.color : '#b8bcc4',
    clip,
    rate: n('rate', 1),
    t,
    width,
    height,
    dpr,
  };
}

const DEG = Math.PI / 180;

/** The page's one WebGL renderer, its studio-like light (a room environment) and a camera. */
type Shared = {
  renderer: import('three').WebGLRenderer;
  env: import('three').Texture;
  camera: import('three').PerspectiveCamera;
};
let shared: Shared | null = null;
function sharedRenderer(L: Lib): Shared {
  if (shared) return shared;
  const { THREE } = L;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Neutral keeps a material's own colour (a brand red stays that red) where ACES would wash it toward pastel
  renderer.toneMapping = THREE.NeutralToneMapping;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new L.RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  shared = { renderer, env, camera: new THREE.PerspectiveCamera(30, 1, 0.01, 100) };
  return shared;
}

/** One model layer on the stage: its canvas, the model it shows, posed and drawn for one time at a time. */
export class ModelView {
  canvas: HTMLCanvasElement;
  error = '';
  private key = '';
  private loading: Promise<void> | null = null;
  private model: {
    L: Lib;
    scene: import('three').Scene;
    pivot: import('three').Group;
    mixer: import('three').AnimationMixer | null;
    clips: import('three').AnimationClip[];
    action: import('three').AnimationAction | null;
    clip: string | number | null;
    plain: import('three').MeshStandardMaterial[];
    key: import('three').DirectionalLight;
  } | null = null;
  private want: ModelPose | null = null;

  constructor(host: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'width:100%;height:100%;display:block';
    host.appendChild(this.canvas);
  }

  /**
   * Shows `src` (a URL the page can fetch: ../media/x.glb, or a data: URL) posed as `pose`. Draws at once when the
   * model is loaded; otherwise resolves once it is loaded and drawn (or failed: then the box stays empty and `error` says why).
   */
  show(src: string, mtl: string | undefined, pose: ModelPose): Promise<void> | void {
    this.want = pose;
    const key = JSON.stringify([src, mtl ?? '']);
    if (key !== this.key) {
      this.key = key;
      this.model = null;
      this.error = '';
      const mine = key;
      this.loading = (async () => {
        try {
          const L = await three();
          const got = await loadModel(L, src, mtl);
          if (this.key !== mine) return;
          this.model = this.stage(L, got);
        } catch (e) {
          if (this.key !== mine) return;
          this.error = `model ${src.startsWith('data:') ? '(inlined)' : src}: ${(e as Error)?.message ?? e}`;
          console.error('[model layer]', this.error);
        }
        if (this.key === mine) {
          this.loading = null;
          this.draw();
        }
      })();
    }
    if (this.loading) return this.loading;
    this.draw();
  }

  // the model centred on the origin, at a size where it fits a unit sphere, inside a pivot that rotates it
  private stage(L: Lib, got: Loaded) {
    const { THREE } = L;
    const box = new THREE.Box3().setFromObject(got.root);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const k = sphere.radius > 0 ? 1 / sphere.radius : 1;
    got.root.position.sub(sphere.center);
    const fit = new THREE.Group();
    fit.scale.setScalar(k);
    fit.add(got.root);
    const pivot = new THREE.Group();
    pivot.add(fit);
    const scene = new THREE.Scene();
    scene.add(pivot);
    // a key light from above and in front, over the room's soft light
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(2, 3, 4);
    scene.add(key);
    // what has no material of its own (STL, PLY, an OBJ without its .mtl) takes the layer's colour
    const plain: import('three').MeshStandardMaterial[] = [];
    got.root.traverse((o) => {
      const mesh = o as import('three').Mesh;
      if (!mesh.isMesh) return;
      // a model saved without normals is shaded face by face, as its modeller showed it
      if (!mesh.geometry.getAttribute('normal')) {
        if (mesh.geometry.index) mesh.geometry = mesh.geometry.toNonIndexed();
        mesh.geometry.computeVertexNormals();
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const bare = mats.every(
        (m) => m?.userData?.moga === 'plain' || (m?.type === 'MeshPhongMaterial' && !(m as import('three').MeshPhongMaterial).map && m.name === ''),
      );
      if (bare && !mats.some((m) => (m as { vertexColors?: boolean }).vertexColors)) {
        const m = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.1 });
        mesh.material = m;
        plain.push(m);
      }
    });
    const mixer = got.clips.length ? new THREE.AnimationMixer(got.root) : null;
    return { L, scene, pivot, mixer, clips: got.clips, action: null, clip: null as string | number | null, plain, key };
  }

  private draw() {
    const m = this.model,
      p = this.want;
    if (!m || !p) return;
    const { THREE } = m.L;
    const w = Math.max(1, Math.round(p.width * p.dpr)),
      h = Math.max(1, Math.round(p.height * p.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    const { renderer, env, camera } = sharedRenderer(m.L);
    m.scene.environment = env;
    m.scene.environmentIntensity = 0.6 * p.light;
    m.key.intensity = 1.4 * p.light;
    for (const mat of m.plain) mat.color.set(p.color);
    // pose: the model's own turn, then its spin over time around its upright axis
    m.pivot.rotation.set(p.rotateX * DEG, (p.rotateY + p.spin * p.t) * DEG, p.rotateZ * DEG, 'YXZ');
    // animation: one clip, at layer time × rate, looping
    if (m.mixer) {
      if (p.clip !== m.clip) {
        m.mixer.stopAllAction();
        const c = p.clip === null ? undefined : typeof p.clip === 'number' ? m.clips[p.clip] : THREE.AnimationClip.findByName(m.clips, p.clip);
        m.action = c ? m.mixer.clipAction(c).play() : null;
        m.clip = p.clip;
      }
      m.mixer.setTime(m.action ? Math.max(0, p.t * p.rate) : 0);
    }
    // the camera sees the unit sphere whole along the box's narrower side; zoom moves it in
    camera.fov = p.fov;
    camera.aspect = w / h;
    const half = Math.min(p.fov / 2, (Math.atan(Math.tan((p.fov / 2) * DEG) * camera.aspect) * 180) / Math.PI) * DEG;
    const dist = 1.08 / Math.sin(half) / p.zoom;
    camera.position.set(0, 0, dist);
    camera.near = Math.max(0.01, dist - 4);
    camera.far = dist + 4;
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    renderer.render(m.scene, camera);
    const g = this.canvas.getContext('2d')!;
    g.clearRect(0, 0, w, h);
    g.drawImage(renderer.domElement, 0, 0, w, h);
  }
}
