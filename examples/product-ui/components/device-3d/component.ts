// <device-3d>: a phone or a laptop in real 3D (three.js r170, MIT, bundled beside this file): modelled here from
// rounded shapes (no maker's model or artwork), metal lit by a soft studio, glass that catches the light, and a screen
// that shows a screenshot (`src`, scrolled by `scroll`). It turns (`turn`, a full flip shows the back), tilts, the
// laptop's lid opens (`open`), and it floats; all keyable, and it arrives on its own (`enter`). The camera frames the
// device whichever way it faces, so nothing is cut off. Every frame is drawn from t alone.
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

/** A rounded rectangle w × h with corner r, centred on the origin, as a three.js Shape (corners as true arcs). */
function rounded(w: number, h: number, r: number): Any {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, (3 * Math.PI) / 2, false);
  return s;
}

/** A flat rounded panel whose UVs run 0 → 1 across its width and height (so a screen texture fits it). */
function panel(w: number, h: number, r: number): Any {
  const g = new THREE.ShapeGeometry(rounded(w, h, r), 32);
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / w + 0.5;
    uv[i * 2 + 1] = pos.getY(i) / h + 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** A slab: a rounded rectangle extruded `d` deep (along z) with soft edges `bevel` round, centred on the origin. */
function slab(w: number, h: number, r: number, d: number, bevel: number, segments = 6): Any {
  const g = new THREE.ExtrudeGeometry(rounded(w - 2 * bevel, h - 2 * bevel, Math.max(0.001, r - bevel)), {
    depth: Math.max(0.0005, d - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: segments,
    curveSegments: 24,
  });
  g.translate(0, 0, -d / 2 + bevel);
  g.computeVertexNormals();
  return g;
}

/** A soft studio for reflections: a mid-grey room with broad softboxes (a key above, strips at the sides, a fill in
 * front), filtered into an environment map, so metal and glass have something to mirror. */
function studio(renderer: Any): Any {
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x4a4e57, side: THREE.BackSide })));
  const light = (w: number, hh: number, x: number, y: number, z: number, k: number, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0);
    room.add(m);
  };
  light(12, 5, 0, 9.5, 1, 7, Math.PI / 2);
  light(2.5, 14, -9.5, 2, 1, 5, 0, Math.PI / 2);
  light(2.5, 14, 9.5, 2, -1, 4, 0, -Math.PI / 2);
  light(14, 3, 0, 3, -9.5, 2.5);
  light(10, 3.2, 0, 2.5, 9.5, 2.6);
  light(6, 0.6, 0, -6, 6, 3, -0.6);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(room, 0.025).texture;
  pm.dispose();
  return env;
}

/** A grid of dots on a transparent canvas: a speaker grille. */
function grille(cols: number, rows: number): Any {
  const c = document.createElement('canvas');
  c.width = cols * 8;
  c.height = rows * 8;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) g.fillRect(i * 8 + 2.5, j * 8 + 2.5, 3, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Model = { model: Any; lid?: Any; screen: Any; aspect: number; reach: { r: number; top: number; bottom: number } };

/** The laptop: a thin unibody base with a key-by-key keyboard, a glass trackpad, speaker grilles and a hinge barrel;
 * a thin lid with an edge-to-edge black glass front and narrow bezels. Its front faces +z. */
function laptopModel(metal: Any, f: { mid: string }, screenMat: Any): Model {
  const model = new THREE.Group();
  const BW = 3.0;
  const BD = 2.08;
  const BT = 0.058;
  const base = new THREE.Mesh(slab(BW, BD, 0.13, BT, 0.016, 5), metal);
  base.rotation.x = -Math.PI / 2;
  model.add(base);
  const top = BT / 2 + 0.0006;
  // the keyboard: a dark well, and each key a small rounded cap
  const wellW = BW * 0.78;
  const wellD = BD * 0.42;
  const wellZ = -BD * 0.14;
  const well = new THREE.Mesh(
    panel(wellW, wellD, 0.035),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(f.mid).multiplyScalar(0.55), metalness: 0.6, roughness: 0.5 }),
  );
  well.rotation.x = -Math.PI / 2;
  well.position.set(0, top, wellZ);
  model.add(well);
  const keyMat = new THREE.MeshPhysicalMaterial({ color: 0x111215, roughness: 0.62, metalness: 0, clearcoat: 0.15 });
  const cols = 14;
  const rows = 6;
  const pitch = wellW / cols;
  const rowH = wellD / rows;
  const capGeo = slab(pitch * 0.84, rowH * 0.8, 0.012, 0.014, 0.004, 2);
  const caps: [number, number, number][] = [];
  for (let r = 0; r < rows; r++) {
    // the function row is half height; the bottom row has a long space bar
    const z = wellZ - wellD / 2 + rowH * (r + 0.5);
    if (r === rows - 1) {
      for (const c of [-7, -6, -5, -4, 3, 4, 5, 6]) caps.push([(c + 0.5) * pitch, z, 1]);
      caps.push([-0.5 * pitch, z, 6.6]);
      continue;
    }
    for (let c = 0; c < cols; c++) caps.push([(c - cols / 2 + 0.5) * pitch, z, r === 0 ? 0.5 : 1]);
  }
  for (const [x, z, s] of caps) {
    const key = new THREE.Mesh(capGeo, keyMat);
    key.rotation.x = -Math.PI / 2;
    if (s === 0.5) key.scale.set(1, 0.55, 1);
    else if (s > 1) key.scale.set(s, 1, 1);
    key.position.set(x, top + 0.006, z);
    model.add(key);
  }
  // speaker grilles either side of the keyboard
  const dots = new THREE.MeshBasicMaterial({ map: grille(10, 46), transparent: true, opacity: 0.55, depthWrite: false });
  for (const sx of [-1, 1]) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(BW * 0.06, wellD), dots);
    g.rotation.x = -Math.PI / 2;
    g.position.set(sx * (wellW / 2 + BW * 0.045), top + 0.0004, wellZ);
    model.add(g);
  }
  // the trackpad: a slightly darker, glassier panel with a thin edge
  const padW = BW * 0.4;
  const padD = BD * 0.3;
  const padZ = BD * 0.255;
  const edge = new THREE.Mesh(
    panel(padW + 0.012, padD + 0.012, 0.05),
    new THREE.MeshStandardMaterial({ color: new THREE.Color(f.mid).multiplyScalar(0.7), metalness: 1, roughness: 0.3 }),
  );
  edge.rotation.x = -Math.PI / 2;
  edge.position.set(0, top, padZ);
  const pad = new THREE.Mesh(
    panel(padW, padD, 0.045),
    new THREE.MeshPhysicalMaterial({ color: new THREE.Color(f.mid).multiplyScalar(0.95), metalness: 0.9, roughness: 0.18, clearcoat: 0.6 }),
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(0, top + 0.0003, padZ);
  model.add(edge, pad);
  // the hinge barrel at the back
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, BW * 0.8, 32),
    new THREE.MeshStandardMaterial({ color: 0x1b1c1f, metalness: 0.7, roughness: 0.35 }),
  );
  barrel.rotation.z = Math.PI / 2;
  barrel.position.set(0, top + 0.012, -BD / 2 + 0.035);
  model.add(barrel);
  // the lid, hinged at the barrel: a thin metal shell, black glass across its front, the screen inset
  const LW = BW * 0.99;
  const LH = LW * 0.655;
  const LT = 0.02;
  const lid = new THREE.Group();
  lid.position.set(0, top + 0.012, -BD / 2 + 0.035);
  const shell = new THREE.Mesh(slab(LW, LH, 0.12, LT, 0.007, 4), metal);
  shell.position.set(0, LH / 2, -LT / 2 + 0.002);
  const front = new THREE.Mesh(
    panel(LW - 0.014, LH - 0.014, 0.113),
    new THREE.MeshPhysicalMaterial({ color: 0x060607, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 }),
  );
  front.position.set(0, LH / 2, 0.0025);
  const side = 0.045;
  const SW = LW - 2 * side;
  const SH = LH - 0.055 - 0.11;
  const screen = new THREE.Mesh(panel(SW, SH, 0.018), screenMat);
  screen.position.set(0, 0.11 + SH / 2, 0.003);
  // the cover glass over the screen: a faint sheen that moves as the laptop turns
  const sheen = new THREE.Mesh(
    panel(SW, SH, 0.018),
    new THREE.MeshPhysicalMaterial({ color: 0x000000, transparent: true, opacity: 0.12, roughness: 0.04, clearcoat: 1 }),
  );
  sheen.position.set(0, 0.11 + SH / 2, 0.0034);
  const cam = new THREE.Mesh(new THREE.CircleGeometry(0.011, 24), new THREE.MeshBasicMaterial({ color: 0x1c2433 }));
  cam.position.set(0, LH - 0.028, 0.0031);
  lid.add(shell, front, screen, sheen, cam);
  model.add(lid);
  // centre it: the open laptop stands from the base (y 0) to the lid's top
  model.position.y = -0.62;
  return { model, lid, screen, aspect: SW / SH, reach: { r: Math.hypot(BW / 2, BD / 2), top: LH + 0.1 - 0.62, bottom: -0.62 - BT / 2 } };
}

/** The phone: flat polished sides with rounded corners, black glass edge to edge with a thin border, a camera island,
 * side buttons, and frosted back glass with a raised camera plateau and three lenses. Its screen faces +z. */
function phoneModel(metal: Any, f: { mid: string; hi: string }, screenMat: Any): Model {
  const model = new THREE.Group();
  const PW = 1.0;
  const PH = PW * (19.5 / 9);
  const D = 0.085;
  const R = 0.165;
  const body = new THREE.Mesh(slab(PW, PH, R, D, 0.012, 3), metal);
  model.add(body);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x040405, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02 });
  const front = new THREE.Mesh(panel(PW - 0.022, PH - 0.022, R - 0.011), glass);
  front.position.z = D / 2 + 0.0006;
  const B = 0.042;
  const SW = PW - 2 * B;
  const SH = PH - 2 * B;
  const screen = new THREE.Mesh(panel(SW, SH, R - B), screenMat);
  screen.position.z = D / 2 + 0.0012;
  const sheen = new THREE.Mesh(
    panel(SW, SH, R - B),
    new THREE.MeshPhysicalMaterial({ color: 0x000000, transparent: true, opacity: 0.1, roughness: 0.03, clearcoat: 1 }),
  );
  sheen.position.z = D / 2 + 0.0016;
  const island = new THREE.Mesh(panel(0.27, 0.08, 0.04), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  island.position.set(0, PH / 2 - B - 0.065, D / 2 + 0.0019);
  model.add(front, screen, sheen, island);
  // side buttons: an action button and two volume keys on the left, a long side key on the right
  const btn = (x: number, y: number, len: number) => {
    const b = new THREE.Mesh(slab(0.02, len, 0.009, 0.035, 0.006, 2), metal);
    b.rotation.y = Math.PI / 2;
    b.position.set(x, y, 0);
    model.add(b);
  };
  btn(-PW / 2 - 0.004, PH * 0.27, 0.08);
  btn(-PW / 2 - 0.004, PH * 0.16, 0.15);
  btn(-PW / 2 - 0.004, PH * 0.06, 0.15);
  btn(PW / 2 + 0.004, PH * 0.14, 0.24);
  // the back: frosted glass in the finish, a camera plateau with three lenses and a flash
  const back = new THREE.Mesh(
    panel(PW - 0.022, PH - 0.022, R - 0.011),
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(f.mid).lerp(new THREE.Color(f.hi), 0.2),
      roughness: 0.34,
      metalness: 0.35,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    }),
  );
  back.position.z = -D / 2 - 0.0006;
  back.rotation.y = Math.PI;
  // seen from behind, the camera sits top left: at +x in the phone's own frame
  const cx = PW / 2 - 0.27;
  const cy = PH / 2 - 0.27;
  const plateau = new THREE.Mesh(
    slab(0.42, 0.42, 0.12, 0.022, 0.008, 3),
    new THREE.MeshPhysicalMaterial({ color: new THREE.Color(f.mid).lerp(new THREE.Color(f.hi), 0.15), roughness: 0.2, metalness: 0.3, clearcoat: 1 }),
  );
  plateau.position.set(cx, cy, -D / 2 - 0.011);
  model.add(back, plateau);
  const ring = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(f.mid), metalness: 1, roughness: 0.25 });
  const lensGlass = new THREE.MeshPhysicalMaterial({ color: 0x07080c, roughness: 0.05, clearcoat: 1, metalness: 0.5 });
  const pupil = new THREE.MeshBasicMaterial({ color: 0x14203a });
  for (const [x, y] of [
    [0.09, 0.09],
    [0.09, -0.09],
    [-0.09, 0],
  ] as const) {
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.082, 0.03, 48), ring);
    outer.rotation.x = Math.PI / 2;
    outer.position.set(cx + x, cy + y, -D / 2 - 0.034);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.06, 48), lensGlass);
    lens.rotation.y = Math.PI;
    lens.position.set(cx + x, cy + y, -D / 2 - 0.0495);
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.022, 32), pupil);
    iris.rotation.y = Math.PI;
    iris.position.set(cx + x, cy + y, -D / 2 - 0.0497);
    model.add(outer, lens, iris);
  }
  const flash = new THREE.Mesh(new THREE.CircleGeometry(0.022, 24), new THREE.MeshStandardMaterial({ color: 0xf3ead8, roughness: 0.4 }));
  flash.rotation.y = Math.PI;
  flash.position.set(cx - 0.1, cy + 0.13, -D / 2 - 0.0225);
  model.add(flash);
  return { model, screen, aspect: SW / SH, reach: { r: Math.hypot(PW / 2, 0.08), top: PH / 2, bottom: -PH / 2 } };
}

export default class Device3D extends HTMLElement {
  private g?: {
    renderer: Any;
    scene: Any;
    under: Any;
    camera: Any;
    rig: Any;
    m: Model;
    tex: Any;
    canvas: HTMLCanvasElement;
    paint: HTMLCanvasElement;
    floor: Any;
    key: string;
  };
  private img?: HTMLImageElement;
  private last?: { t: number; p: Props; ctx: Ctx };
  private painted = '';

  /** Build the scene for a device and finish. */
  build(p: Props) {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    this.replaceChildren(h('style', '', 'device-3d { display: block; position: relative; pointer-events: none; }'), canvas);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.environment = studio(renderer);
    scene.environmentIntensity = 1.15;
    const camera = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(2, 5, 4);
    const rim = new THREE.DirectionalLight(0xffffff, 0.8);
    rim.position.set(-4, 2, -3);
    scene.add(key, rim, new THREE.AmbientLight(0xffffff, 0.2));
    const f = finishOf(p.finish || 'graphite');
    const metal = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(f.mid), metalness: 1, roughness: 0.28, clearcoat: 0.3, clearcoatRoughness: 0.25 });
    // the screen: a canvas painted with the screenshot, shown as it is (no light, no tone mapping)
    const paint = document.createElement('canvas');
    const tex = new THREE.CanvasTexture(paint);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const screenMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const m = p.device === 'laptop' ? laptopModel(metal, f, screenMat) : phoneModel(metal, f, screenMat);
    const rig = new THREE.Group();
    rig.add(m.model);
    scene.add(rig);
    // a soft contact shadow, drawn in its own pass first so a device leaning through the floor never cuts it
    const sh = document.createElement('canvas');
    sh.width = sh.height = 128;
    const c2 = sh.getContext('2d')!;
    const grad = c2.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.5)');
    grad.addColorStop(0.5, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    c2.fillStyle = grad;
    c2.fillRect(0, 0, 128, 128);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sh), transparent: true, depthWrite: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    const under = new THREE.Scene();
    under.add(floor);
    this.g = { renderer, scene, under, camera, rig, m, tex, canvas, paint, floor, key: `${p.device}|${p.finish}` };
    this.painted = '';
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
    const W = 1280;
    const H = Math.round(W / g.m.aspect);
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
    if (!this.g || this.g.key !== `${p.device}|${p.finish}`) this.build(p);
    const g = this.g!;
    const W = ctx.width || 800;
    const H = ctx.height || 800;
    const size = g.renderer.getSize(new THREE.Vector2());
    if (size.x !== W || size.y !== H) {
      g.renderer.setSize(W, H, false);
      g.camera.aspect = W / H;
    }
    this.paintScreen(p, ctx);
    const laptop = p.device === 'laptop';
    // entrance: turn in from the side while rising (turn), or just rise
    const k = p.enter === 'none' ? 1 : ctx.ease(ENTER, clamp(t / 1.2), 1);
    const spinIn = p.enter === 'turn' ? (1 - k) * (laptop ? -0.6 : -1.1) : 0;
    const rise = p.enter === 'none' ? 0 : (1 - k) * -0.35;
    // float: a slow bob and sway, the same every render
    const fl = clamp(p.float ?? 0.4, 0, 2);
    const bob = Math.sin(t * 1.3) * 0.03 * fl;
    const sway = Math.sin(t * 0.8 + 1) * 0.035 * fl;
    const tilt = ((p.tilt || 0) * Math.PI) / 180 + sway * 0.4;
    g.rig.position.y = rise + bob;
    g.rig.rotation.set(tilt, ((p.turn || 0) * Math.PI) / 180 + spinIn + sway, 0);
    // the laptop's lid: 0 shut, 1 open to 105°, and it opens on its own as it enters
    if (g.m.lid) {
      const o = clamp((p.open ?? 1) * (p.enter === 'none' ? 1 : ctx.ease(ENTER, clamp((t - 0.3) / 1.3), 1)));
      // shut, the lid lies face down on the base (+90°); open, it leans back 15° past upright
      g.m.lid.rotation.x = mix(Math.PI / 2 - 0.03, -0.26, o);
      g.m.screen.material.color.setScalar(mix(0.15, 1, clamp((o - 0.3) / 0.5)));
    }
    // framing: the device turns about its upright axis, so fit the cylinder it sweeps (radius r, from bottom to top)
    // into the view, from a camera a little above for the laptop; whichever way it faces, nothing is cut off
    const { r, top, bottom } = g.m.reach;
    const vfov = (g.camera.fov * Math.PI) / 180;
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * g.camera.aspect);
    const elev = laptop ? 0.32 : 0.04;
    const half = (top - bottom) / 2 + r * Math.sin(elev) + Math.abs(Math.sin(tilt)) * r + 0.06;
    const margin = 1.08;
    const dist = (Math.max(half / Math.tan(vfov / 2), r / Math.tan(hfov / 2)) * margin + r) / clamp(p.zoom ?? 1, 0.3, 4);
    const mid = (top + bottom) / 2;
    g.camera.position.set(0, mid + dist * Math.sin(elev), dist * Math.cos(elev));
    g.camera.lookAt(0, mid, 0);
    g.camera.updateProjectionMatrix();
    g.floor.visible = p.shadow !== false;
    g.floor.position.set(0, bottom - 0.04 + (laptop ? 0 : -0.06), 0);
    g.floor.scale.set(laptop ? 4.2 : 1.5, laptop ? 3 : 0.5, 1);
    g.floor.material.opacity = (ctx.theme === 'dark' ? 0.9 : 0.55) * (1 - clamp(-rise * 3));
    set(g.canvas, 'opacity', p.enter === 'none' ? '1' : clamp(k * 2).toFixed(3));
    g.renderer.autoClear = false;
    g.renderer.clear();
    g.renderer.render(g.under, g.camera);
    g.renderer.clearDepth();
    g.renderer.render(g.scene, g.camera);
  }
}
