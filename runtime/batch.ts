// Many components drawn into one canvas while the preview plays (docs/decisions/studio.md#batched-shapes): a run of
// consecutive component elements in a group's world gets one canvas in their place, so stacking order holds. While
// playing, each element of a run whose component can paint (`paint(g, t, props, ctx)`) is drawn into the canvas
// instead of its own node, and the canvas is drawn again only when the run's key changed: what any element of it shows
// (its props, rounded to 1/1000), which of them are on, the theme and the canvas's scale. A run with any element the
// canvas cannot draw this frame (a clip, a blur, depth, motion blur, a card, a followed element, `paint` answering false)
// is drawn as nodes, whole. Paused, scrubbed, rendered or checked, every element is its node, as before.
import type { CompiledLayer } from '../core/types.ts';

/** Fewer consecutive components than this stay nodes: a canvas would save nothing. */
export const RUN_MIN = 16;
/** The longest side a run's canvas may have, in device pixels. */
const MAX_SIDE = 8192;

export type Run = {
  canvas: HTMLCanvasElement;
  ids: Set<string>;
  /** the key the canvas was last drawn with; null when it shows nothing (the run is nodes, or was never drawn) */
  key: string | null;
  scale: number;
};

export function makeRun(ids: string[], width: number, height: number): Run {
  const canvas = document.createElement('canvas');
  canvas.className = 'batch';
  canvas.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;pointer-events:none;display:none`;
  return { canvas, ids: new Set(ids), key: null, scale: 0 };
}

/** The run shows nothing: its elements are nodes again. */
export function hideRun(r: Run) {
  if (r.key === null) return;
  r.key = null;
  r.canvas.style.display = 'none';
}

/** A number as the key counts it: two values that draw the same are the same. */
const round = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v);
export const keyOf = (id: string, p: Record<string, unknown>) => id + JSON.stringify(p, round);

/**
 * The canvas's context, sized for `scale` device pixels per composition pixel (the device's pixel ratio times the
 * camera's zoom, so it is as sharp as nodes were) and cleared; null when the canvas would be too large.
 */
export function begin(r: Run, width: number, height: number, scale: number): CanvasRenderingContext2D | null {
  const s = Math.min(scale, MAX_SIDE / Math.max(width, height));
  if (s !== r.scale) {
    r.canvas.width = Math.round(width * s);
    r.canvas.height = Math.round(height * s);
    r.scale = s;
  }
  const g = r.canvas.getContext('2d');
  if (!g) return null;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.clearRect(0, 0, r.canvas.width, r.canvas.height);
  return g;
}

/** Places g at the element's box with its local anchor at (x, y), as its node would be. */
export function place(g: CanvasRenderingContext2D, s: number, p: Record<string, any>, w: number, h: number) {
  g.setTransform(s, 0, 0, s, 0, 0);
  g.translate(p.x, p.y);
  if (p.rotate) g.rotate((p.rotate * Math.PI) / 180);
  const k = p.scale ?? 1;
  if (k !== 1) g.scale(k, k);
  g.translate(-(p.anchorX ?? w / 2), -(p.anchorY ?? h / 2));
}

/** Whether an element can be drawn into its run's canvas this frame, as far as its own props go. */
export function paintable(l: CompiledLayer, p: Record<string, any>): boolean {
  return (
    !!p.w &&
    !!p.h &&
    !p.clipW &&
    !(Number(p.blur) > 0) &&
    !Number(p.z) &&
    !Number(p.tiltX) &&
    !Number(p.tiltY) &&
    !l.motionBlur &&
    !l.card &&
    !l.idle &&
    Number.isFinite(Number(p.x)) &&
    Number.isFinite(Number(p.y))
  );
}

/** A component that can also draw into a canvas the stage hands it, placed at its box (docs/motion-spec.md). */
export type Painter = HTMLElement & {
  paint?: (g: CanvasRenderingContext2D, t: number, props: Record<string, unknown>, ctx: Record<string, unknown>) => boolean | void;
};
/** An element of a run on screen this frame: its props and its own time. */
export type Owed = { l: CompiledLayer; p: Record<string, any>; own: number };
/** What a run needs of the view that draws it. */
export type RunEnv = {
  width: number;
  height: number;
  /** a frame the canvas cannot draw whatever its elements (a lens, an aperture, a camera's motion blur) */
  nodesOnly: boolean;
  /** device pixels per composition pixel on screen */
  scale: number;
  theme: string;
  /** elements whose nodes the host reads (followed) */
  kept: Set<string>;
  /** left out by a solo or a hide */
  out: (id: string) => boolean;
  /** the element's component, built if it was not */
  component: (l: CompiledLayer) => Painter | undefined;
  /** draws the element as its node, put back in the page */
  asNode: (o: Owed) => void;
  /** takes the element's node out of the page */
  park: (l: CompiledLayer) => void;
  props: (p: Record<string, any>) => Record<string, unknown>;
  ctx: (l: CompiledLayer, p: Record<string, any>, lt: number) => Record<string, unknown>;
  error: (tag: string, err: unknown) => void;
};

/** The runs of one view: built with its worlds, drawn scene by scene. */
export class Runs {
  #byScene = new Map<string, Run[]>();
  #of = new Map<string, Run>();
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  /** Collects a world's runs as its elements are built, in order: `add` each element, `end` at anything else. */
  builder(scene: string, world: HTMLElement, shared: boolean) {
    let run: { id: string; at: Node }[] = [];
    const end = () => {
      if (!shared && run.length >= RUN_MIN) {
        const r = makeRun(
          run.map((x) => x.id),
          this.width,
          this.height,
        );
        world.insertBefore(r.canvas, run[0]!.at);
        this.#byScene.set(scene, [...(this.#byScene.get(scene) ?? []), r]);
        for (const x of run) this.#of.set(x.id, r);
      }
      run = [];
    };
    return {
      add(l: CompiledLayer, at: Node) {
        if (l.type === 'component' && !l.fixed) run.push({ id: l.id, at });
        else end();
      },
      end,
    };
  }

  /** A scene's frame begins: the elements each run owes, or null when its runs are nodes (each canvas hidden). */
  frame(scene: string, batching: boolean): Map<Run, Owed[]> | null {
    const rs = this.#byScene.get(scene);
    if (!rs) return null;
    if (!batching) {
      for (const r of rs) hideRun(r);
      return null;
    }
    return new Map(rs.map((r) => [r, []]));
  }
  runOf = (id: string) => this.#of.get(id);
}

/** A run's elements this frame: into its canvas when every one of them can be, as nodes otherwise. */
export function paintRun(r: Run, items: Owed[], env: RunEnv) {
  const asNodes = () => {
    hideRun(r);
    for (const o of items) env.asNode(o);
  };
  if (env.nodesOnly || [...r.ids].some((id) => env.kept.has(id))) return asNodes();
  const shown = items.filter(({ l }) => !env.out(l.id));
  for (const { l, p } of shown) if (!paintable(l, p) || !env.component(l)?.paint) return asNodes();
  const key = `${env.theme}|${env.scale}|` + shown.map(({ l, p }) => keyOf(l.id, p)).join('|');
  if (key !== r.key) {
    const g = begin(r, env.width, env.height, env.scale);
    if (!g) return asNodes();
    for (const { l, p, own } of shown) {
      place(g, r.scale, p, p.w, p.h);
      g.globalAlpha = Math.max(0, Math.min(1, Number(p.opacity)));
      let drew: boolean | void = false;
      try {
        drew = env.component(l)!.paint!(g, own, env.props(p), env.ctx(l, p, own));
      } catch (err) {
        env.error(String(p.tag), err);
      }
      if (drew === false) return asNodes();
    }
    r.key = key;
    r.canvas.style.display = '';
  }
  for (const { l } of items) env.park(l);
}
