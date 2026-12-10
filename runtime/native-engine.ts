// The native engine in the stage (experimental): MOGA's display list (bench/native-render/moga/display-list.ts) drawn
// by the Rust painter compiled to wasm, with WebGPU, into a canvas over the stage, in place of the page painting its
// elements every frame. The host turns it on (a load with engine "native", runtime/host.ts); the runtime hands it each
// frame it plays, scrubs or holds (window.MOGA.setEngine), and paints its own elements only when something reads them.
// Clips decode in the page as the stage's own do (runtime/footage.ts) and every decoded frame goes GPU to GPU into the
// painter's ring of textures around the playhead; pictures and LUTs load as frames name them. The stage server serves
// the painter's wasm (bench/native-render/vello/web, built), the display list's modules and the fonts (moga/fonts.py).
import { Footage } from './footage.ts';
import type { CodeFrame } from './code.ts';
import type { Compiled } from '../core/types.ts';

type Op = { k: string; id?: string; src?: string; frame?: number; fps?: number; w?: number; h?: number; code?: Code };
/** what a code layer's page is asked for (display-list.ts): taken off the op before the painter gets it */
type Code = { layer: string; html: string; ms: number; seed: number; drive?: string; params: Record<string, unknown> };
type Painter = {
  draw(frame: string, matte: string): void;
  add_font_file(name: string, bytes: Uint8Array): void;
  load_fonts(manifest: string): void;
  add_picture(src: string, w: number, h: number, rgba: Uint8Array): void;
  add_lut(path: string, text: string): boolean;
  add_frame(src: string, n: number, f: VideoFrame): void;
  add_code(id: string, picture: ImageBitmap): void;
  has_frame(src: string, n: number): boolean;
  show_frame(src: string, n: number): boolean;
  hits(): string;
};
export type Box = { x: number; y: number; w: number; h: number };

const root = new URL('../', import.meta.url).href;
const at = (p: string) => new URL(p.replace(/^\/+/, ''), root).href;

export type NativeEngine = {
  /** Draws frame time t of c in `theme`, leaving out the elements `out` names. */
  paint(c: Compiled, t: number, theme: string, out?: (element: string) => boolean): void;
  /** Where each element was drawn on the last frame (composition pixels), by element id, back to front. */
  boxes(): Map<string, Box>;
  /** The canvas: shown while the engine draws. */
  canvas: HTMLCanvasElement;
  /** Heard after media or a clip's frame landed that the frame shown waited for. */
  onLate?: () => void;
};

let made: Promise<NativeEngine> | null = null;
/** The engine, made once a page: its canvas put into `stage` (the element the stage scales and places). */
export function nativeEngine(stage: HTMLElement): Promise<NativeEngine> {
  return (made ??= make(stage));
}

async function make(stage: HTMLElement): Promise<NativeEngine> {
  if (!navigator.gpu) throw new Error('native engine: no WebGPU here');
  const [wasm, dl, nw] = await Promise.all([
    import(at('bench/native-render/vello/web/page/pkg/mogaweb.js')),
    import(at('bench/native-render/moga/display-list.ts')),
    import(at('bench/native-render/moga/natives-web.ts')),
  ]);
  await wasm.default();
  dl.registerNatives(await nw.nativeSource(root));
  // a picture's or clip's src ("/media/x.webp") is a path from the server's root
  dl.setMediaRoot('');
  const canvas = document.createElement('canvas');
  canvas.className = 'native-engine';
  canvas.style.cssText = 'position:absolute;left:0;top:0;z-index:2147483647;pointer-events:none';
  stage.appendChild(canvas);
  // the page's own elements stay laid out (picking reads them) but unseen: a composition with clear parts shows what
  // is behind the stage there, as the page's does (the canvas is premultiplied)
  const style = document.createElement('style');
  style.textContent = '#stage.native > :not(canvas.native-engine) { opacity: 0 }';
  document.head.appendChild(style);
  const painter: Painter = await wasm.Stage.create(canvas);
  const manifest = await (await fetch(at('native/fonts/manifest.json'))).json();
  await Promise.all(
    manifest.map(async (f: { file: string }) => painter.add_font_file(f.file, new Uint8Array(await (await fetch(at('native/fonts/' + f.file))).arrayBuffer()))),
  );
  painter.load_fonts(JSON.stringify(manifest));

  const asked = new Set<string>();
  const clips = new Map<string, Footage>();
  /** whether the frame drawn last lacked something on its way (a picture, a LUT, a clip's frame); media in flight */
  let late = false,
    loading = 0,
    tries = 0,
    triedAt = -1,
    timer: ReturnType<typeof setTimeout> | undefined;
  const engine: NativeEngine = { canvas, paint, boxes };
  // a frame held (paused, scrubbed) that lacked something draws again soon, and again while it still does (12 s at
  // most); playing draws the next frame anyway
  const landed = () => {
    if (!late || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      engine.onLate?.();
    }, 60);
  };
  const ask = (key: string, job: () => Promise<unknown>) => {
    if (asked.has(key)) return;
    asked.add(key);
    loading++;
    job()
      .catch((e) => console.warn('native engine:', key, e))
      .finally(() => loading--)
      .then(landed);
  };
  /** A decoded frame into the ring (one closed meanwhile is skipped). */
  const keep = (src: string, p: number, f: VideoFrame) => {
    try {
      painter.add_frame(src, p, f);
    } catch {
      // closed by its decoder before it was copied
    }
  };
  const picture = async (src: string) => {
    const bmp = await createImageBitmap(await (await fetch(at(src))).blob());
    const cv = new OffscreenCanvas(bmp.width, bmp.height);
    const g = cv.getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    painter.add_picture(src, bmp.width, bmp.height, new Uint8Array(g.getImageData(0, 0, bmp.width, bmp.height).data.buffer));
  };
  const openClip = async (src: string, fps: number) => {
    // the first ask starts making the clip's proxy when it needs one (ops/proxy.ts): asked again until it is there
    for (let i = 0; i < 60; i++) {
      const fo = await Footage.open(src.replace(/^\/+/, ''), fps);
      if (fo) {
        fo.onFrame = () => {
          for (const [p, f] of fo.decoded()) keep(src, p, f);
          landed();
        };
        clips.set(src, fo);
        return;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  };
  // each clip on the frame: its frame from the ring, decoded now when it is not there yet (keeping the decoder ahead)
  const feed = (ops: Op[]) => {
    for (const o of ops) {
      if (o.k !== 'image' || o.frame === undefined || !o.src) continue;
      const fo = clips.get(o.src);
      if (!fo) {
        ask(o.src, () => openClip(o.src!, o.fps || 30));
        late = true;
        continue;
      }
      const p = fo.frameOf(o.frame);
      const ahead = [1, 2, 3, 4].every((k) => painter.has_frame(o.src!, fo.frameOf(o.frame! + k)));
      if (!painter.has_frame(o.src, p) || !ahead) {
        const r = fo.frame(o.frame);
        for (const [k, f] of fo.decoded()) keep(o.src, k, f);
        if (!painter.has_frame(o.src, p)) {
          late = true;
          if (r) painter.show_frame(o.src, fo.frameOf(r.n));
          continue;
        }
      }
      painter.show_frame(o.src, p);
    }
  };

  // each code layer on the frame: its page (in the layer's own frame on the stage, runtime/code.ts) asked for the time,
  // and the picture of its canvases it sent back copied GPU to GPU into the painter, which composites it in place
  const uploaded = new Map<string, ImageBitmap>();
  const upload = (id: string, cf: CodeFrame) => {
    const pic = cf.picture;
    if (!pic || uploaded.get(id) === pic) return;
    try {
      painter.add_code(id, pic);
      uploaded.set(id, pic);
    } catch {
      // closed: a newer picture replaced it
    }
  };
  const base = () => (/^https?:/.test(document.baseURI) ? new URL('..', document.baseURI).href : '');
  const code = (ops: Op[], c: Compiled, theme: string) => {
    let colors: Record<string, string> | null = null;
    for (const o of ops) {
      if (!o.code) continue;
      const { layer, html, ms, seed, drive, params } = o.code;
      delete o.code;
      const q = CSS.escape(layer);
      const el = stage.querySelector(`[data-layer="${q}"],[data-nested="${q}"]`) as (HTMLElement & { _code?: CodeFrame }) | null;
      const cf = el?._code;
      if (!cf) continue;
      const w = Math.round(o.w || 0),
        h = Math.round(o.h || 0);
      el!.style.width = w + 'px';
      el!.style.height = h + 'px';
      colors ??= Object.fromEntries(
        Object.entries(c.tokens)
          .filter(([, tok]) => tok.type === 'color')
          .map(([k, tok]) => [k, String(theme === 'dark' && tok.dark ? tok.dark : tok.value)]),
      );
      const how = ['seek', 'adapter', 'clock'].includes(String(drive)) ? (String(drive) as 'seek') : 'auto';
      const done = cf.show(html, { fps: c.meta.fps, width: w, height: h, seed, drive: how, theme: theme as 'light', colors }, base(), ms, params);
      upload(layer, cf);
      if (cf.current) continue;
      late = true;
      loading++;
      done
        .then(() => upload(layer, cf))
        .finally(() => loading--)
        .then(landed);
    }
  };

  function paint(c: Compiled, t: number, theme: string, out?: (element: string) => boolean) {
    const n = Math.max(0, Math.min(c.frames - 1, Math.round(t * c.meta.fps)));
    const fr = dl.frameAt(c, n, theme);
    if (canvas.width !== fr.width || canvas.height !== fr.height) {
      canvas.width = fr.width;
      canvas.height = fr.height;
      canvas.style.width = fr.width + 'px';
      canvas.style.height = fr.height + 'px';
    }
    // solo and hide: what they leave out is not drawn (an op of a group stays, so the frame keeps its layers)
    if (out) fr.ops = fr.ops.filter((o: Op) => o.k === 'push' || o.k === 'pop' || !o.id || !out(o.id.split(/[/#]/)[0]!));
    late = false;
    code(fr.ops, c, theme);
    const json = JSON.stringify(fr);
    for (const m of json.matchAll(/"src":"([^"]+\.(?:webp|png|jpe?g|gif|avif))"/gi)) ask(m[1]!, () => picture(m[1]!));
    for (const m of json.matchAll(/"lut":"([^"]+)"/g)) ask(m[1]!, async () => painter.add_lut(m[1]!, await (await fetch(at(m[1]!))).text()));
    feed(fr.ops);
    painter.draw(json, '#00000000');
    late ||= loading > 0;
    // tries count for the frame held: a new frame starts them again
    tries = late && n === triedAt ? tries + 1 : 0;
    triedAt = n;
    if (late && tries < 200) landed();
  }

  function boxes() {
    const m = new Map<string, Box>();
    for (const [id, x0, y0, x1, y1] of JSON.parse(painter.hits()) as [string, number, number, number, number][]) {
      const k = id.split(/[/#]/)[0]!;
      const b = m.get(k);
      m.delete(k); // drawn again: later is in front
      m.set(
        k,
        b
          ? { x: Math.min(b.x, x0), y: Math.min(b.y, y0), w: Math.max(b.x + b.w, x1) - Math.min(b.x, x0), h: Math.max(b.y + b.h, y1) - Math.min(b.y, y0) }
          : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
      );
    }
    return m;
  }
  return engine;
}

/** The stage's switch between its page and the engine (runtime/host.ts): `on` while the engine draws the frames. */
export const engineSwitch = {
  on: null as NativeEngine | null,
  /** the time the page's own elements were last painted at while the engine draws (NaN: not since it drew) */
  domAt: NaN,
  /** whether the page asked code layers for pictures before the engine did */
  pictures: undefined as boolean | undefined,
  /** The engine a load asks for ("native"), or the page; the page paints when the engine cannot (`failed` says why). */
  async use(engine: string | undefined, h: { out: () => ((id: string) => boolean) | undefined; idle: () => boolean; failed: (e: string) => void }) {
    if (engine === 'native') {
      try {
        const e = await nativeEngine(document.getElementById('stage')!);
        this.on = e;
        // code layers send a picture of their canvases with each frame, for the engine to composite
        const w = window as { mogaPictures?: boolean };
        this.pictures ??= !!w.mogaPictures;
        w.mogaPictures = true;
        e.canvas.style.display = '';
        document.getElementById('stage')!.classList.add('native');
        // what a held frame waited for landed (a picture, a clip's frame): drawn again
        e.onLate = () => this.on === e && h.idle() && window.MOGA.scrub(window.MOGA.time());
        window.MOGA.setEngine((at) => {
          this.domAt = NaN;
          e.paint(window.MOGA.compiled, at, window.MOGA.theme, h.out());
        });
        return;
      } catch (err) {
        h.failed(String((err as Error)?.message ?? err));
      }
    }
    if (!this.on) return;
    (window as { mogaPictures?: boolean }).mogaPictures = !!this.pictures;
    this.pictures = undefined;
    this.on.canvas.style.display = 'none';
    document.getElementById('stage')!.classList.remove('native');
    this.on = null;
    window.MOGA.setEngine(null);
  },
  /** The page's own elements painted at the time shown (picking, regions and boxes read them). */
  domNow(applySolo: () => void) {
    const shown = window.MOGA.time();
    if (this.domAt === shown) return;
    window.renderFrame(shown);
    applySolo();
    this.domAt = shown;
  },
  /** Where the engine drew the followed layers on the frame shown, back to front as it drew them. */
  followed(follow: { scene: string; layer: string }[], out: (id: string) => boolean) {
    const want = new Map(follow.map((p) => [p.layer, p]));
    return [...this.on!.boxes()].filter(([id]) => want.has(id) && !out(id)).map(([id, box]) => ({ scene: want.get(id)!.scene, layer: id, box }));
  },
};
