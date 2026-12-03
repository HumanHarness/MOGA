// <device-3d>: a phone or a laptop in real 3D (three.js r170, MIT, bundled beside this file): modelled here from
// rounded shapes (no maker's model or artwork), metal lit by a soft studio, glass that catches the light, and a screen
// that shows a screenshot (`src`, scrolled by `scroll`). It turns (`turn`, `tilt`), the laptop's lid opens (`open`),
// and it floats; all keyable, and it arrives on its own (`enter`). Every frame is drawn from t alone.
import * as THREE from './three.module.min.js';
import { ENTER, clamp, finishOf, h, mix, set, type Ctx } from './ui.ts';

type Props = {
  device: 'phone' | 'laptop';
  src: string;
  scroll: number;
  screen: string;
  finish: string;
  turn: number;
  tilt: number;
  open: number;
  float: number;
  zoom: number;
  shadow: boolean;
  enter: 'turn' | 'rise' | 'none';
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** A rounded rectangle w × h with corner r, centred on the origin, as a three.js Shape. */
function rounded(w: number, h: number, r: number): Any {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** A flat rounded panel whose UVs run 0 → 1 across its width and height (so a screen texture fits it). */
function panel(w: number, h: number, r: number): Any {
  const g = new THREE.ShapeGeometry(rounded(w, h, r), 24);
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / w + 0.5;
    uv[i * 2 + 1] = pos.getY(i) / h + 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** A slab: a rounded rectangle extruded `d` deep with soft bevelled edges, centred on the origin. */
function slab(w: number, h: number, r: number, d: number, bevel: number): Any {
  const g = new THREE.ExtrudeGeometry(rounded(w - 2 * bevel, h - 2 * bevel, Math.max(0.001, r - bevel)), {
    depth: Math.max(0.001, d - 2 * bevel),
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 8,
    curveSegments: 28,
  });
  g.translate(0, 0, -d / 2 + bevel);
  return g;
}

/** A soft studio for reflections: a dark room with broad light panels (a key above, strips at the sides), filtered
 * into an environment map, so metal and glass have something to mirror. */
function studio(renderer: Any): Any {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x5c616b, side: THREE.BackSide })));
  const light = (w: number, hh: number, x: number, y: number, z: number, k: number, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    room.add(m);
  };
  light(10, 4, 0, 9.5, 0, 6, Math.PI / 2);
  light(2, 12, -9.5, 1, 0, 4, 0, Math.PI / 2);
  light(2, 12, 9.5, 1, 0, 3, 0, -Math.PI / 2);
  light(12, 3, 0, 2, -9.5, 2);
  light(8, 2, 0, -2, 9.5, 1.2);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(room, 0.03).texture;
  pm.dispose();
  return env;
}

export default class Device3D extends HTMLElement {
  private g?: {
    renderer: Any;
    scene: Any;
    camera: Any;
    rig: Any;
    model: Any;
    lid?: Any;
    screen: Any;
    tex: Any;
    canvas: HTMLCanvasElement;
    paint: HTMLCanvasElement;
    floor: Any;
    under: Any;
    key: string;
    aspect: number;
    metal: Any[];
  };
  private img?: HTMLImageElement;
  private last?: { t: number; p: Props; ctx: Ctx };
  private painted = '';

  /** Build the scene for a device and finish. */
  build(p: Props, ctx: Ctx) {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    this.replaceChildren(h('style', '', 'device-3d { display: block; position: relative; pointer-events: none; }'), canvas);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.environment = studio(renderer);
    scene.environmentIntensity = 1.25;
    const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 100);
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(2, 4, 5);
    scene.add(key, new THREE.AmbientLight(0xffffff, 0.25));
    const f = finishOf(p.finish || 'graphite');
    const metal = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(f.mid), metalness: 1, roughness: 0.32, clearcoat: 0.4, clearcoatRoughness: 0.2 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x050506, metalness: 0, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, reflectivity: 0.6 });
    // the screen: a canvas painted with the screenshot, shown as it is (no light, no tone mapping)
    const paint = document.createElement('canvas');
    const tex = new THREE.CanvasTexture(paint);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const screenMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const rig = new THREE.Group();
    const model = new THREE.Group();
    rig.add(model);
    scene.add(rig);
    let lid: Any;
    let screen: Any;
    let aspect: number;
    if (p.device === 'laptop') {
      // base: a thin slab lying flat; keyboard well and trackpad as darker inset panels
      const BW = 3.0;
      const BD = 2.05;
      const base = new THREE.Mesh(slab(BW, BD, 0.12, 0.07, 0.02), metal);
      base.rotation.x = -Math.PI / 2;
      model.add(base);
      const well = new THREE.Mesh(panel(BW * 0.84, BD * 0.4, 0.04), new THREE.MeshPhysicalMaterial({ color: 0x0b0c0e, roughness: 0.6 }));
      well.rotation.x = -Math.PI / 2;
      well.position.set(0, 0.0355, -BD * 0.17);
      const pad = new THREE.Mesh(
        panel(BW * 0.4, BD * 0.3, 0.04),
        new THREE.MeshPhysicalMaterial({ color: new THREE.Color(f.mid).multiplyScalar(0.92), metalness: 1, roughness: 0.22 }),
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(0, 0.0355, BD * 0.24);
      model.add(well, pad);
      // lid: hinged at the back edge of the base; its front is black glass with the screen inset
      const LW = BW * 0.985;
      const LH = LW * 0.655;
      lid = new THREE.Group();
      lid.position.set(0, 0.035, -BD / 2 + 0.03);
      const shell = new THREE.Mesh(slab(LW, LH, 0.1, 0.04, 0.012), metal);
      shell.position.set(0, LH / 2, 0);
      const front = new THREE.Mesh(panel(LW - 0.02, LH - 0.02, 0.09), glass);
      front.position.set(0, LH / 2, 0.0205);
      const SW = LW - 0.11;
      const SH = LH - 0.17;
      screen = new THREE.Mesh(panel(SW, SH, 0.02), screenMat);
      screen.position.set(0, LH / 2 - 0.02, 0.021);
      const cam = new THREE.Mesh(new THREE.CircleGeometry(0.012, 24), new THREE.MeshBasicMaterial({ color: 0x1a2238 }));
      cam.position.set(0, LH - 0.045, 0.021);
      lid.add(shell, front, screen, cam);
      model.add(lid);
      model.position.y = -0.85;
      aspect = SW / SH;
    } else {
      // phone: 9 : 19.5 slab with a metal band, black glass front, a camera island, and a camera bump on the back
      const PW = 1.0;
      const PH = PW * (19.5 / 9);
      const D = 0.1;
      const body = new THREE.Mesh(slab(PW, PH, 0.16, D, 0.035), metal);
      model.add(body);
      const front = new THREE.Mesh(panel(PW - 0.035, PH - 0.035, 0.145), glass);
      front.position.z = D / 2 + 0.0005;
      const SW = PW - 0.085;
      const SH = PH - 0.085;
      screen = new THREE.Mesh(panel(SW, SH, 0.12), screenMat);
      screen.position.z = D / 2 + 0.001;
      const island = new THREE.Mesh(panel(0.29, 0.088, 0.044), new THREE.MeshBasicMaterial({ color: 0x000000 }));
      island.position.set(0, PH / 2 - 0.042 - 0.07, D / 2 + 0.0015);
      // the back: frosted glass and a camera bump with three lenses
      const back = new THREE.Mesh(
        panel(PW - 0.035, PH - 0.035, 0.145),
        new THREE.MeshPhysicalMaterial({ color: new THREE.Color(f.mid), roughness: 0.55, metalness: 0.2, clearcoat: 0.6 }),
      );
      back.position.z = -D / 2 - 0.0005;
      back.rotation.y = Math.PI;
      const bump = new THREE.Mesh(slab(0.42, 0.42, 0.11, 0.03, 0.01), glass);
      bump.position.set(PW / 2 - 0.28, PH / 2 - 0.28, -D / 2 - 0.012);
      const lens = new THREE.MeshPhysicalMaterial({ color: 0x0a0d18, roughness: 0.05, clearcoat: 1, metalness: 0.3 });
      for (const [x, y] of [
        [-0.1, 0.1],
        [-0.1, -0.1],
        [0.1, 0],
      ] as const) {
        const l = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 0.04, 40), lens);
        l.rotation.x = Math.PI / 2;
        l.position.set(PW / 2 - 0.28 + x, PH / 2 - 0.28 + y, -D / 2 - 0.03);
        model.add(l);
      }
      model.add(front, screen, island, back, bump);
      aspect = SW / SH;
    }
    // a soft contact shadow on the floor
    const sh = document.createElement('canvas');
    sh.width = sh.height = 128;
    const c2 = sh.getContext('2d')!;
    const grad = c2.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    c2.fillStyle = grad;
    c2.fillRect(0, 0, 128, 128);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    // the shadow is drawn in its own pass first, so a device leaning through the floor never cuts it
    const under = new THREE.Scene();
    under.add(floor);
    this.g = { renderer, scene, camera, rig, model, lid, screen, tex, canvas, paint, floor, under, key: `${p.device}|${p.finish}`, aspect, metal: [metal] };
    this.painted = '';
    void ctx;
  }

  /** Paint the screen's canvas: the screenshot from `scroll` down (fills the width), or a plain colour. */
  private paintScreen(p: Props, ctx: Ctx) {
    const g = this.g!;
    const src = p.src ? (ctx.src ? ctx.src(p.src) : p.src) : '';
    if (src && this.img?.dataset.src !== src) {
      const img = new Image();
      img.dataset.src = src;
      img.src = src;
      this.img = img;
      // the frame waits for the picture, and is drawn again with it once it has decoded
      ctx.wait?.(
        img.decode().then(() => {
          this.painted = '';
          if (this.last) this.draw(this.last.t, this.last.p, this.last.ctx);
        }),
      );
    }
    const img = src && this.img?.complete && this.img.naturalWidth ? this.img : null;
    const W = 1024;
    const H = Math.round(W / g.aspect);
    const scroll = Math.max(0, p.scroll || 0);
    const key = `${src}|${img ? 1 : 0}|${scroll.toFixed(1)}|${p.screen}|${ctx.theme}`;
    if (key === this.painted) return;
    this.painted = key;
    if (g.paint.width !== W || g.paint.height !== H) [g.paint.width, g.paint.height] = [W, H];
    const c = g.paint.getContext('2d')!;
    c.fillStyle = p.screen && p.screen !== 'transparent' ? p.screen : getComputedStyle(this).getPropertyValue('--md-sys-color-surface') || '#f6f7fb';
    c.fillRect(0, 0, W, H);
    if (img) {
      const k = W / img.naturalWidth;
      const end = Math.max(0, img.naturalHeight - H / k);
      c.drawImage(img, 0, -clamp(scroll, 0, end) * k, W, img.naturalHeight * k);
    }
    g.tex.needsUpdate = true;
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    this.last = { t, p, ctx };
    this.draw(t, p, ctx);
  }

  private draw(t: number, p: Props, ctx: Ctx) {
    if (!this.g || this.g.key !== `${p.device}|${p.finish}`) this.build(p, ctx);
    const g = this.g!;
    const W = ctx.width || 800;
    const H = ctx.height || 800;
    const size = g.renderer.getSize(new THREE.Vector2());
    if (size.x !== W || size.y !== H) {
      g.renderer.setSize(W, H, false);
      g.camera.aspect = W / H;
    }
    this.paintScreen(p, ctx);
    // framing: the camera backs off so the device fills about 80 % of the box's shorter side
    const laptop = p.device === 'laptop';
    const fit = laptop ? Math.max(3.6 / (W / H), 2.9) : 2.65;
    const fov = (g.camera.fov * Math.PI) / 180;
    const dist = (fit / 2 / Math.tan(fov / 2)) * (1 / clamp(p.zoom ?? 1, 0.3, 4));
    g.camera.position.set(0, laptop ? dist * 0.32 : 0, dist);
    g.camera.lookAt(0, laptop ? 0.12 : 0, 0);
    g.camera.updateProjectionMatrix();
    // entrance: turn in from the side while rising (turn), or just rise
    const k = p.enter === 'none' ? 1 : ctx.ease(ENTER, clamp(t / 1.2), 1);
    const spinIn = p.enter === 'turn' ? (1 - k) * (laptop ? -0.6 : -1.1) : 0;
    const rise = p.enter === 'none' ? 0 : (1 - k) * -0.5;
    // float: a slow bob and sway, the same every render
    const fl = clamp(p.float ?? 0.4, 0, 2);
    const bob = Math.sin(t * 1.3) * 0.035 * fl;
    const sway = Math.sin(t * 0.8 + 1) * 0.04 * fl;
    g.rig.position.y = rise + bob;
    g.rig.rotation.set(((p.tilt || 0) * Math.PI) / 180 + sway * 0.4, ((p.turn || 0) * Math.PI) / 180 + spinIn + sway, 0);
    // the laptop's lid: 0 shut, 1 open to 105°, and it opens on its own as it enters
    if (g.lid) {
      const o = clamp((p.open ?? 1) * (p.enter === 'none' ? 1 : ctx.ease(ENTER, clamp((t - 0.3) / 1.3), 1)));
      // shut, the lid lies face down on the base (+90°); open, it leans back 15° past upright
      g.lid.rotation.x = mix(Math.PI / 2 - 0.02, -0.26, o);
      g.screen.material.color.setScalar(mix(0.15, 1, clamp((o - 0.3) / 0.5)));
    }
    g.floor.visible = p.shadow !== false;
    g.floor.position.set(0, laptop ? -0.9 : -1.35, 0);
    g.floor.scale.set(laptop ? 3.8 : 1.6, laptop ? 2.6 : 0.6, 1);
    g.floor.material.opacity = (ctx.theme === 'dark' ? 0.9 : 0.6) * (1 - clamp(-rise * 2));
    set(g.canvas, 'opacity', p.enter === 'none' ? '1' : clamp(k * 2).toFixed(3));
    g.renderer.autoClear = false;
    g.renderer.clear();
    g.renderer.render(g.under, g.camera);
    g.renderer.clearDepth();
    g.renderer.render(g.scene, g.camera);
  }
}
