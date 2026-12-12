// Converts a MOGA 0.x project (JSON compositions) into the engine's source format (TSX), built only from the engine's
// basic elements: <Rect>, <Path>, <Text>, <Image>, <Video>, <Audio>, <Group> (time, clip, mask), <Camera>, <Morph> and
// components. A nested composition becomes a file of its own, imported where it is placed; an <m3e-shape> becomes a
// <Morph> between the M3 shapes of engine/library/m3e.
//
// Time is read through core (compile, layerProps), so presets, springs and tokens come out exactly as the stage draws
// them: each value that moves is sampled on every frame and written as linear keys, as few as keep it within a
// small tolerance of every frame. (Recovering the authored eases instead of frames comes with the engine's own key
// model, engine/src/eval.) What the engine does not draw yet is listed, element by element, in convert.json.
//
//   node engine/convert.ts <project> <composition> [--out dir] [--theme light]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { duration, layerProps, nestedTime, resolve, typeTimes, TYPE_FADE_FRAMES } from '../core/core.ts';
import { cameraProps } from '../core/depth.ts';
import { drawsPath, pathOf } from '../core/shapes.ts';
import type { Compiled, CompiledGroup, CompiledLayer } from '../core/types.ts';
import { Project } from '../ops/project.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string' }, theme: { type: 'string' } },
});
const [dir, composition] = positionals;
if (!dir || !composition) throw new Error('usage: node engine/convert.ts <project> <composition> [--out dir]');
const project = new Project(dir);
const top = project.compiled({ composition });
const theme = values.theme ?? top.meta.theme ?? 'light';
const out = path.resolve(values.out ?? path.join('engine/fixture/projects', path.basename(path.resolve(dir))));
fs.mkdirSync(out, { recursive: true });
const library = path.relative(out, path.resolve(import.meta.dirname, 'library/m3e'));
const known: Record<string, { path?: string }> = (() => {
  const f = path.join(dir, 'library/media.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
})();
/** a file the project names (by its path, or "media:<id>" from its library), from where the converted files are */
const media = (src: string) => {
  const id = /^media:(.+)$/.exec(src)?.[1];
  const file = id ? (known[id]?.path ?? src) : src;
  return path.relative(out, path.resolve(dir, file.replace(/^\.?\//, '')));
};

/** how far a written value may stray from the frame it stands for */
const TOLERANCE: Record<string, number> = {
  opacity: 0.002,
  scale: 0.0005,
  progress: 0.002,
  trimStart: 0.001,
  trimEnd: 0.001,
  volume: 0.002,
  time: 0.0005,
  typed: 0.005,
  caret: 0.01,
};
const tolerance = (prop: string) => TOLERANCE[prop] ?? 0.05;
const num = (v: number) => String(+v.toFixed(Math.abs(v) < 10 ? 4 : 2));
const str = (s: string) => JSON.stringify(s);
const tagOf = (name: string) => name.replace(/(^|[-_ ])(\w)/g, (_, _d, c: string) => c.toUpperCase()).replace(/\W/g, '');

type Track = (n: number) => number;
/** the attributes that are there (an attribute at its default is left out) */
const some = (xs: (string | null | undefined | false)[]): string[] => xs.filter((x): x is string => !!x);
type Missing = { id: string; why: string };

/** The fewest linear keys (time, value) within `tol` of every sample: Douglas–Peucker on the samples. */
function simplify(ts: number[], vs: number[], tol: number): [number, number][] {
  const keep = new Uint8Array(vs.length);
  keep[0] = keep[vs.length - 1] = 1;
  const stack: [number, number][] = [[0, vs.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1,
      err = tol;
    for (let i = a + 1; i < b; i++) {
      const u = (ts[i]! - ts[a]!) / (ts[b]! - ts[a]!);
      const e = Math.abs(vs[a]! + (vs[b]! - vs[a]!) * u - vs[i]!);
      if (e > err) {
        err = e;
        worst = i;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  const out: [number, number][] = [];
  for (let i = 0; i < vs.length; i++) if (keep[i]) out.push([ts[i]!, vs[i]!]);
  // a step (a value that jumps between frames) keeps its frame before the jump
  return out;
}

/** A number attribute over frames n0..n1 (inclusive) of a composition at fps, read at local times. */
function attr(name: string, f: Track, n0: number, n1: number, fps: number, t0: number, fallback?: number): string | null {
  const ts: number[] = [],
    vs: number[] = [];
  for (let n = n0; n <= n1; n++) {
    ts.push(n / fps - t0);
    vs.push(f(n));
  }
  const first = vs[0]!;
  if (vs.every((v) => Math.abs(v - first) <= tolerance(name) / 4)) {
    if (fallback !== undefined && Math.abs(first - fallback) < 1e-9) return null;
    return `${name}={${num(first)}}`;
  }
  const keys = simplify(ts, vs, tolerance(name));
  return `${name}={[${keys.map(([t, v]) => `{ at: ${num(Math.max(0, t))}, value: ${num(v)} }`).join(', ')}]}`;
}

/** A CSS colour as [r, g, b, a] (0–255, alpha 0–1); null for one this cannot read. */
function rgba(c: string): [number, number, number, number] | null {
  const hex = /^#([0-9a-f]{3,8})$/i.exec(c.trim())?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((x) => x + x).join('') : hex;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
    return [r, g, b, full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1];
  }
  const m = /^rgba?\(([^)]*)\)$/i.exec(c.trim())?.[1];
  if (m) {
    const [r, g, b, a = '1'] = m.split(/[\s,/]+/).filter(Boolean);
    return [Number(r), Number(g), Number(b), a.endsWith('%') ? parseFloat(a) / 100 : Number(a)];
  }
  if (c === 'transparent' || c === 'none') return [0, 0, 0, 0];
  return null;
}

/** A colour attribute over frames: one value, or colour keys where it changes (null when it never shows). */
function colorAttr(name: string, f: (n: number) => string | undefined, n0: number, n1: number, fps: number, t0: number): string | null {
  const vs: (string | undefined)[] = [];
  for (let n = n0; n <= n1; n++) vs.push(f(n));
  const first = vs[0];
  if (vs.every((v) => v === first)) return first && first !== 'none' && first !== 'transparent' ? `${name}=${JSON.stringify(first)}` : null;
  const cs = vs.map((v) => rgba(v ?? 'transparent'));
  if (cs.some((c) => !c)) return first ? `${name}=${JSON.stringify(first)}` : null;
  const ts = vs.map((_, i) => (n0 + i) / fps - t0);
  // keys where any channel needs one
  const keep = new Set<number>([0, vs.length - 1]);
  for (let ch = 0; ch < 4; ch++)
    for (const [t] of simplify(
      ts,
      cs.map((c) => c![ch]! / (ch === 3 ? 1 / 255 : 1)),
      1,
    ))
      keep.add(ts.indexOf(t));
  const keys = [...keep]
    .sort((a, b) => a - b)
    .map((i) => {
      const [r, g, b, a] = cs[i]!;
      return `{ at: ${num(Math.max(0, ts[i]!))}, value: "rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${+a.toFixed(3)})" }`;
    });
  return `${name}={[${keys.join(', ')}]}`;
}

class Writer {
  lines: string[] = [];
  imports = new Map<string, string>();
  missing: Missing[] = [];
  c: Compiled;
  constructor(c: Compiled) {
    this.c = c;
  }
  line(depth: number, s: string) {
    this.lines.push('  '.repeat(depth) + s);
  }
  import(tag: string, file: string) {
    this.imports.set(tag, file);
    return tag;
  }
}

const written = new Map<string, string>();

/** One composition as a file; its nested compositions first. Answers the component name it is imported by. */
function convert(name: string, c: Compiled): string {
  const file = `${name}.tsx`;
  if (written.has(name)) return written.get(name)!;
  written.set(name, tagOf(name));
  const w = new Writer(c);
  const g0 = c.groups.find((g) => g.parent === null)!;
  const bg = resolve(c.meta.background, c.tokens, theme);
  const fps = c.meta.fps;
  w.line(
    1,
    `<Composition id=${str(name)} width={${c.meta.width}} height={${c.meta.height}} fps={${fps}} duration={${num(c.frames / fps)}}${typeof bg === 'string' ? ` background=${str(bg)}` : ''}>`,
  );
  group(w, g0, 2);
  w.line(1, '</Composition>');
  const head = [
    `// Converted by engine/convert.ts from ${path.relative(process.cwd(), path.resolve(dir))}, composition "${name}". Do not edit; edit the source and convert again.`,
    ...[...w.imports].map(([tag, f]) => `import ${tag} from ${str(f)};`),
    '',
    'export default (',
    ...w.lines,
    ');',
    '',
  ];
  fs.writeFileSync(path.join(out, file), head.join('\n'));
  report.push(...w.missing.map((m) => ({ composition: name, ...m })));
  return tagOf(name);
}

/** A group's camera and elements, painted in order. */
function group(w: Writer, g: CompiledGroup, depth: number) {
  const c = w.c,
    fps = c.meta.fps;
  const n0 = g.startFrame,
    n1 = Math.max(n0, g.endFrame - 1);
  if (g.camera) {
    const cam = g.camera;
    const p = (n: number) => cameraProps(cam, n / fps - g.start, n / fps, c, theme);
    const a = [
      attr('x', (n) => Number(p(n).x) || 0, n0, n1, fps, g.start, 0),
      attr('y', (n) => Number(p(n).y) || 0, n0, n1, fps, g.start, 0),
      attr('z', (n) => Number(p(n).z) || 0, n0, n1, fps, g.start, 0),
      attr('lens', (n) => Number(p(n).lens) || 0, n0, n1, fps, g.start, 0),
      attr('zoom', (n) => (p(n).zoom === undefined ? 1 : Number(p(n).zoom)), n0, n1, fps, g.start, 1),
      attr('roll', (n) => Number(p(n).roll) || 0, n0, n1, fps, g.start, 0),
      attr('aperture', (n) => Number(p(n).aperture) || 0, n0, n1, fps, g.start, 0),
      attr('focus', (n) => Number(p(n).focus) || 0, n0, n1, fps, g.start, 0),
    ].filter(Boolean);
    const shutter = Number(p(n0).motionBlur) || 0;
    if (shutter) a.push(`shutter={${num(shutter)}}`);
    w.line(depth, `<Camera id="camera" ${a.join(' ')} />`);
  }
  const layers = new Map(g.layers.map((l) => [l.id, l]));
  const groups = new Map(c.groups.map((x) => [x.id, x]));
  for (const ch of g.children) {
    if (ch.group) {
      const sub = groups.get(ch.group)!;
      // a group's start is in its container's time, which a group starts at its own start
      w.line(depth, `<Group id=${str(sub.id)} start={${num(sub.start - g.start)}} duration={${num(sub.end - sub.start)}}>`);
      if (sub.transform) w.missing.push({ id: sub.id, why: 'group placement' });
      group(w, sub, depth + 1);
      w.line(depth, '</Group>');
    } else if (ch.layer) layer(w, layers.get(ch.layer)!, g, depth);
  }
}

/** One element: its window as a group's time range when it is not the whole composition's, then the element. */
function layer(w: Writer, l: CompiledLayer, g: CompiledGroup, depth: number) {
  const c = w.c,
    fps = c.meta.fps;
  // frames it shows on, and its own time at each
  const n0 = l.startFrame,
    n1 = Math.max(n0, Math.min(l.endFrame, g.endFrame) - 1);
  const windowed = n0 > g.startFrame || n1 < g.endFrame - 1;
  const t0 = windowed ? l.start : g.start;
  const at = (n: number) => layerProps(l, n / fps - l.start, c, theme);
  const cache = new Map<number, Record<string, any>>();
  const P = (n: number) => cache.get(n) ?? (cache.set(n, at(n)), cache.get(n)!);
  const N =
    (k: string, d = 0) =>
    (n: number) => {
      const v = P(n)[k];
      return v === undefined || v === null || v === '' ? d : Number(v);
    };
  const A = (k: string, name = k, d = 0, f: Track = N(k, d)) => attr(name, f, n0, n1, fps, t0, d);
  if (windowed) {
    w.line(
      depth,
      `<Group id=${str(l.id + '@time')} start={${num(n0 / fps - g.start)}} duration={${num((n1 + 1 - n0) / fps)}} offset={${num(n0 / fps - l.start)}}>`,
    );
    depth++;
  }
  const p0 = P(n0);
  const place = some([
    A('x'),
    A('y'),
    A('rotate'),
    A('scale', 'scale', 1),
    A('opacity', 'opacity', 1, (n) => Math.max(0, Math.min(1, N('opacity', 1)(n)))),
    A('z'),
    A('blur'),
  ]);
  if (l.fixed) place.push('fixed');
  const why = (s: string) => w.missing.push({ id: l.id, why: s });
  if (l.motionBlur) place.push(`motionBlur={${l.motionBlur === true ? 180 : Number(l.motionBlur) || 180}}`);
  if (l.idle) why('idle bob');
  const varies = (k: string) => {
    const v = P(n0)[k];
    for (let n = n0; n <= n1; n++) if (P(n)[k] !== v) return true;
    return false;
  };
  // clip: the element shows only inside a rounded box in its container's space (clipX, clipY its centre), when the
  // box has an area; a mask of that box
  const clipped = (n: number) => !!(Number(P(n).clipW) && Number(P(n).clipH));
  let clip = false;
  for (let n = n0; n <= n1 && !clip; n++) clip = clipped(n);
  const before = w.lines.length;
  if (clip) {
    const C = (k: string, open: number) => (n: number) => (clipped(n) ? Number(P(n)[k]) || 0 : open);
    const box = [
      attr('x', C('clipX', 0), n0, n1, fps, t0, 0),
      attr('y', C('clipY', 0), n0, n1, fps, t0, 0),
      attr('w', C('clipW', 1e5), n0, n1, fps, t0),
      attr('h', C('clipH', 1e5), n0, n1, fps, t0),
      attr('radius', C('clipR', 0), n0, n1, fps, t0, 0),
    ].filter(Boolean);
    w.line(depth, `<Group id=${str(l.id + '@clip')} mask="alpha">`);
    w.line(depth + 1, `<Rect id="box" ${box.join(' ')} fill="#fff" />`);
    depth++;
  }
  const id = str(l.id);
  const opened = w.lines.length;
  switch (l.type) {
    case 'rect':
    case 'shape': {
      const colour = (k: string) => (n: number) => {
        const v = P(n)[k];
        return v === undefined || v === null ? undefined : String(resolve(v, c.tokens, theme) ?? v);
      };
      const fillA = colorAttr('fill', colour('fill'), n0, n1, fps, t0),
        strokeA = colorAttr('stroke', colour('stroke'), n0, n1, fps, t0);
      const fill = fillA ? ' ' + fillA : '',
        stroke = strokeA ? ' ' + strokeA : '';
      const draw = [A('drawStart', 'trimStart', 0), A('draw', 'trimEnd', 1)].filter(Boolean);
      if (Array.isArray(p0.points) && p0.points.length >= 2) {
        // a line through points, which may lie in depth
        if (varies('points')) why('points change over time (kept at their first)');
        // core draws it as a Catmull-Rom curve through them (core/depth.ts smooth): the points along that curve are written
        const pts = catmullRom((p0.points as number[][]).map((q) => [0, 1, 2].map((j) => Number(q[j]) || 0)))
          .map((q) => `[${q.map((v) => num(v)).join(', ')}]`)
          .join(', ');
        const sw = A('strokeWidth', 'strokeWidth', 8, N('strokeWidth', 8));
        // its draw is how much is drawn after drawStart, not where it ends
        const ends = [A('drawStart', 'trimStart', 0), A('draw', 'trimEnd', 1, (n) => Math.min(1, N('drawStart')(n) + N('draw', 1)(n)))];
        w.line(depth, `<Path id=${id} ${place.join(' ')} points={[${pts}]}${stroke}${stroke ? ` ${sw ?? ''}` : ''} ${ends.filter(Boolean).join(' ')} />`);
      } else if (drawsPath(p0)) {
        if (varies('w') || varies('h') || varies('d')) why('path data changes over time (kept at its first)');
        const wd = Number(p0.w) || 0,
          ht = Number(p0.h) || 0;
        // a path is drawn in its w × h box, placed by its centre
        w.line(depth, `<Group id=${id} ${place.join(' ')}>`);
        w.line(
          depth + 1,
          `<Path id="path" x={${num(-wd / 2)}} y={${num(-ht / 2)}} d=${str(pathOf(p0, wd, ht))}${fill}${stroke ? `${stroke} ${A('strokeWidth', 'strokeWidth', 8, N('strokeWidth', 8)) ?? 'strokeWidth={8}'}` : ''} ${draw.join(' ')} />`,
        );
        w.line(depth, '</Group>');
      } else {
        // a box's border is inside it; a path's stroke is centred on its outline
        const sw = stroke ? N('strokeWidth', 2) : () => 0;
        const size = [
          A('w', 'w', 0, (n) => Math.max(0, N('w')(n) - sw(n))),
          A('h', 'h', 0, (n) => Math.max(0, N('h')(n) - sw(n))),
          A('radius', 'radius', 0, (n) => Math.max(0, N('radius')(n) - sw(n) / 2)),
        ].filter(Boolean);
        w.line(
          depth,
          `<Rect id=${id} ${[...place, ...size].join(' ')}${fill}${stroke ? `${stroke} ${A('strokeWidth', 'strokeWidth', 2, sw) ?? ''}` : ''} ${draw.join(' ')} />`,
        );
      }
      break;
    }
    case 'text': {
      // typed out (core: cadenced typing, or a typed share) with its caret: how many characters show, the one typing in
      // fading over TYPE_FADE_FRAMES, the caret solid while typing and blinking half a second on and off while it waits
      const typing: string[] = [];
      let typedAny = !!l.typing,
        caretAny = false;
      for (let n = n0; n <= n1; n++) {
        typedAny ||= P(n).typed !== undefined && P(n).typed !== null && P(n).typed !== '';
        caretAny ||= !!P(n).caret;
      }
      if (typedAny || caretAny) {
        const chars = Array.from(String(p0.text ?? ''));
        const beats = l.typing ? typeTimes(String(p0.text ?? ''), l.typing, fps) : null;
        const lt = (n: number) => n / fps - l.start;
        const typed = (n: number): number => {
          if (beats) {
            const k = beats.filter((b) => b <= lt(n) + 1e-9).length;
            if (!k) return 0;
            return k - 1 + Math.max(0, Math.min(1, ((lt(n) - beats[k - 1]!) * fps) / TYPE_FADE_FRAMES));
          }
          const share = P(n).typed;
          if (share === undefined || share === null || share === '') return chars.length;
          return Math.round(Math.max(0, Math.min(1, Number(share))) * chars.length);
        };
        typing.push(attr('typed', typed, n0, n1, fps, t0, -1) ?? '');
        if (p0.hold === true) typing.push('hold');
        if (caretAny) {
          const on = (n: number) => {
            if (!P(n).caret) return 0;
            const k = typed(n);
            const busy = beats ? k > 0 && lt(n) < beats[beats.length - 1]! + 2 / fps : k > 0 && k < chars.length;
            return busy || Math.floor(lt(n) * 2) % 2 === 0 ? 1 : 0;
          };
          typing.push(attr('caret', on, n0, n1, fps, t0, 0) ?? '');
        }
      }
      // a split text: each unit plays the same move, one stagger after another (core/core.ts unitDelays)
      const units: string[] = [];
      if (p0.split && !l.typing && !p0.caret && p0.typed === undefined) {
        if (l.props.staggerFrom || l.props.staggerEase) why('stagger from or eased (drawn in order)');
        const each = Number(resolve(l.props.stagger, c.tokens, theme)) || 1 / 30;
        units.push(`split=${str(/word/.test(String(p0.split)) ? 'words' : 'chars')}`, `stagger={${num(each)}}`);
        for (const [k, name, d] of [
          ['char:opacity', 'unitOpacity', 1],
          ['char:y', 'unitY', 0],
          ['char:scale', 'unitScale', 1],
          ['char:blur', 'unitBlur', 0],
        ] as const) {
          const a = A(k, name, d, N(k, d));
          if (a) units.push(a);
        }
        // a weight wave: each unit at its own weight, unset units at the text's
        const base = Number(p0.fontWeight) || 700;
        const wave = A('char:fontWeight', 'unitWeight', base, N('char:fontWeight', base));
        if (wave) units.push(wave);
      }
      const a = [
        A('fontSize', 'size', 16),
        `weight={${Number(p0.fontWeight) || 700}}`,
        colorAttr('color', (n) => String(resolve(P(n).color, c.tokens, theme) ?? P(n).color ?? '#000'), n0, n1, fps, t0) ?? 'color="transparent"',
        `align=${str(String(p0.align || 'center'))}`,
        p0.w ? `w={${num(Number(p0.w))}}` : '',
        p0.wrap ? 'wrap' : '',
        p0.letterSpacing !== undefined ? `letterSpacing={${num(Number(p0.letterSpacing))}}` : '',
        p0.font ? `font=${str(String(p0.font))}` : '',
        ...units,
        ...typing,
      ].filter(Boolean);
      w.line(depth, `<Text id=${id} text=${str(String(p0.text ?? ''))} ${[...place, ...a].join(' ')} />`);
      break;
    }
    case 'image':
    case 'video': {
      const a = [
        A('w', 'w', 0, (n) => Math.max(0, N('w')(n))),
        A('h', 'h', 0, (n) => Math.max(0, N('h')(n))),
        A('radius'),
        `src=${str(media(String(p0.src ?? '')))}`,
        p0.fit ? `fit=${str(String(p0.fit))}` : '',
      ];
      if (l.type === 'video')
        a.push(`start={${num(Number(p0.start) || 0)}}`, `offset={${num(Number(p0.in) || 0)}}`, `speed={${num(p0.rate === undefined ? 1 : Number(p0.rate))}}`);
      w.line(depth, `<${l.type === 'image' ? 'Image' : 'Video'} id=${id} ${[...place, ...a].filter(Boolean).join(' ')} />`);
      break;
    }
    case 'audio':
      w.line(
        depth,
        `<Audio id=${id} src=${str(media(String(p0.src ?? '')))}${p0.volume !== undefined ? ` volume={${num(Number(p0.volume))}}` : ''}${p0.fadeOut ? ` fadeOut={${num(Number(p0.fadeOut))}}` : ''} />`,
      );
      break;
    case 'composition': {
      const name = String(p0.composition);
      const child = c.nested?.[name];
      if (!child) {
        why(`nested composition ${name} not found`);
        break;
      }
      const tag = w.import(convert(name, child), `./${name}.tsx`);
      const cw = child.meta.width,
        ch = child.meta.height;
      if (Number(p0.w) && (Number(p0.w) !== cw || Number(p0.h) !== ch)) why('nested composition shown at another size');
      // its own time, as core reads it (held on its first frame before it starts); past its end it is gone. Core
      // floors it onto the child's frames, a stair no line follows: the line is written, and the engine floors it the
      // same way (a composition used as a component keeps its own frames)
      const end = duration(child) - 1 / child.meta.fps;
      const tf = (n: number) => {
        const on = nestedTime(P(n), n / fps - l.start, child);
        if (on === null) return null;
        const q = P(n);
        const t = (Number(q.in) || 0) + Math.max(0, n / fps - l.start - (Number(q.start) || 0)) * (q.rate === undefined ? 1 : Number(q.rate));
        if (q.loop) return on;
        return Math.max(0, q.hold ? Math.min(t, end) : t);
      };
      let last = n1;
      while (last >= n0 && tf(last) === null) last--;
      if (last < n0) break;
      const time = attr('time', (n) => tf(n) ?? 0, n0, last, fps, t0);
      w.line(depth, `<Group id=${id} ${place.join(' ')} ${last < n1 ? `duration={${num((last + 1) / fps - t0)}} ` : ''}${time}>`);
      w.line(depth + 1, `<${tag} id="c" x={${num(-cw / 2)}} y={${num(-ch / 2)}} />`);
      w.line(depth, '</Group>');
      break;
    }
    case 'component': {
      if (p0.tag === 'm3e-shape') m3eShape(w, l, depth, place, P, n0, n1, t0);
      else if (p0.tag === 'm3e-loading-indicator') loader(w, l, depth, place, P, n0, n1, t0);
      else if (p0.tag === 'm3e-icon-button') iconButton(w, l, depth, place, P, n0, n1, t0);
      else if (p0.tag === 'pill-headline') pillHeadline(w, l, depth, place, P, n0, n1, t0);
      else if (p0.tag === 'chat-bubble') chatBubble(w, l, depth, place, P, n0, n1, t0);
      else if (p0.tag === 'night-ground') nightGround(w, l, depth, place, P, n0, n1, t0);
      else if (p0.tag === 'taste-card') tasteCard(w, l, depth, place, P, n0, n1, t0);
      else why(`component <${p0.tag}>`);
      break;
    }
    default:
      why(`${l.type} element`);
  }
  // nothing drawn (an element the engine does not draw yet): no mask either
  if (clip && w.lines.length === opened) {
    w.lines.length = before;
    depth--;
  } else if (clip) w.line(--depth, '</Group>');
  if (windowed) w.line(depth - 1, '</Group>');
}

/** An icon (Lucide's nodes, 24 × 24) as SVG path data. */
function iconPath(tag: string, a: Record<string, string>): string | null {
  const n = (k: string) => Number(a[k]) || 0;
  switch (tag) {
    case 'path':
      return a.d ?? null;
    case 'line':
      return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
    case 'circle': {
      const [x, y, r] = [n('cx'), n('cy'), n('r')];
      return `M${x - r} ${y}A${r} ${r} 0 1 0 ${x + r} ${y}A${r} ${r} 0 1 0 ${x - r} ${y}Z`;
    }
    case 'ellipse': {
      const [x, y, rx, ry] = [n('cx'), n('cy'), n('rx'), n('ry')];
      return `M${x - rx} ${y}A${rx} ${ry} 0 1 0 ${x + rx} ${y}A${rx} ${ry} 0 1 0 ${x - rx} ${y}Z`;
    }
    case 'rect': {
      const [x, y, wd, ht] = [n('x'), n('y'), n('width'), n('height')];
      const r = Math.min(n('rx') || n('ry'), wd / 2, ht / 2);
      if (!r) return `M${x} ${y}H${x + wd}V${y + ht}H${x}Z`;
      return `M${x + r} ${y}H${x + wd - r}A${r} ${r} 0 0 1 ${x + wd} ${y + r}V${y + ht - r}A${r} ${r} 0 0 1 ${x + wd - r} ${y + ht}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + ht - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
    }
    case 'polyline':
    case 'polygon': {
      const v = (a.points ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      let d = '';
      for (let i = 0; i + 1 < v.length; i += 2) d += `${i ? 'L' : 'M'}${v[i]} ${v[i + 1]}`;
      return d ? d + (tag === 'polygon' ? 'Z' : '') : null;
    }
  }
  return null;
}

/** The colour a role names (`var(--md-sys-color-x)`), or a colour mixed from two, as rgba, in the project's theme. */
function roleColor(c: Compiled, v: string): [number, number, number, number] {
  const m = /^var\(--md-sys-color-([a-z-]+)\)$/.exec(v);
  const css = m ? String(resolve(`{md.sys.color.${m[1]}}`, c.tokens, theme) ?? '') : v;
  return rgba(css) ?? [0, 0, 0, 0];
}
const parseRgba = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
const mixRgba = (a: number[], b: number[], k: number) => {
  // premultiplied, as color-mix in srgb mixes
  const pa = [a[0]! * a[3]!, a[1]! * a[3]!, a[2]! * a[3]!],
    pb = [b[0]! * b[3]!, b[1]! * b[3]!, b[2]! * b[3]!];
  const al = a[3]! + (b[3]! - a[3]!) * k;
  if (al <= 0) return 'rgba(0, 0, 0, 0)';
  const ch = (i: number) => Math.round((pa[i]! + (pb[i]! - pa[i]!) * k) / al);
  return `rgba(${ch(0)}, ${ch(1)}, ${ch(2)}, ${+al.toFixed(4)})`;
};

/**
 * An <m3e-icon-button> from basics: its face a rounded Rect (the corner and colours toggled `selected` of the way,
 * squished by `pressed`), its border inside the face, and the Lucide icon's strokes as Paths in the middle.
 */
/** The project's own <m3e-icon-button> code (its sizes, colours and icons), when it has it. */
const iconButtonKit = await (async () => {
  const lib = path.resolve(dir!, 'components/m3e-icon-button');
  if (!fs.existsSync(path.join(lib, 'm3e.ts'))) return null;
  const m3e = await import(path.join(lib, 'm3e.ts'));
  const icons = await import(path.join(lib, 'icons.ts'));
  return { m3e, ICONS: icons.ICONS, ALIASES: icons.ALIASES };
})();

function iconButton(w: Writer, l: CompiledLayer, depth: number, place: string[], P: (n: number) => Record<string, any>, n0: number, n1: number, t0: number) {
  const c = w.c,
    fps = c.meta.fps;
  const why = (s: string) => w.missing.push({ id: l.id, why: s });
  if (!iconButtonKit) return why('component <m3e-icon-button> (its files are not in the project)');
  const { m3e, ICONS, ALIASES } = iconButtonKit;
  const a = (n: number, k: string) => P(n)['attr:' + k] ?? (P(n).attrs as Record<string, unknown> | undefined)?.[k];
  const size = (String(a(n0, 'size') ?? 's') as string) in m3e.SIZES ? String(a(n0, 'size') ?? 's') : 's';
  const S = m3e.SIZES[size];
  const variant = String(a(n0, 'variant') ?? 'filled'),
    shape = String(a(n0, 'shape') ?? 'round'),
    toggle = !!a(n0, 'toggle'),
    widthKind = String(a(n0, 'width') ?? 'default');
  const sel = (n: number) => Number(a(n, 'selected')) || 0,
    press = (n: number) => Number(a(n, 'pressed')) || 0;
  const wd = widthKind === 'narrow' ? S.narrow : widthKind === 'wide' ? S.wide : S.h;
  // the colours either side of the toggle, as m3e.ts buttonColors gives them at 0 and 1
  const off = m3e.buttonColors(variant === 'standard' ? 'standard' : variant, 0, toggle),
    on = m3e.buttonColors(variant === 'standard' ? 'standard' : variant, 1, toggle);
  // each colour at a frame, as premultiplied-mixed rgba numbers
  const mixed = (k: 'bg' | 'fg' | 'border') => {
    const [x, y] = [String(off[k]), String(on[k])];
    const a0 = x === 'transparent' ? [...roleColor(c, y).slice(0, 3), 0] : roleColor(c, x);
    const a1 = y === 'transparent' ? [...roleColor(c, x).slice(0, 3), 0] : roleColor(c, y);
    return (n: number) => parseRgba(mixRgba(a0, a1, Math.max(0, Math.min(1, sel(n)))));
  };
  const ends = (k: 'bg' | 'fg' | 'border') => (n: number) => mixRgba(mixed(k)(n), mixed(k)(n), 0);
  // pressed lays the content colour over the face at 10 % (m3e.ts stateLayer)
  const face = (n: number) => mixRgba(mixed('bg')(n), mixed('fg')(n), Math.max(0, Math.min(1, press(n))) * 0.1);
  const radius = attr('radius', (n) => m3e.buttonCorner(size, shape, sel(n), toggle, press(n)), n0, n1, fps, t0, 0);
  const fill = colorAttr('fill', face, n0, n1, fps, t0);
  const border = off.border === 'transparent' && on.border === 'transparent' ? null : colorAttr('stroke', ends('border'), n0, n1, fps, t0);
  w.line(depth, `<Group id=${str(l.id)} ${place.join(' ')}>`);
  w.line(depth + 1, `<Rect id="face" w={${wd}} h={${S.h}} ${[radius, fill, border, border ? `strokeWidth={${S.outline}}` : ''].filter(Boolean).join(' ')} />`);
  const name = String(a(n0, 'icon') ?? '');
  const nodes = ICONS[name] ?? ICONS[ALIASES[name] ?? ''];
  if (!nodes) why(`m3e-icon-button icon "${name}" not found`);
  else {
    const fg = colorAttr('stroke', ends('fg'), n0, n1, fps, t0);
    const sw = S.icon >= 32 ? 2.25 : 2;
    w.line(depth + 1, `<Group id="icon" scale={${num(S.icon / 24)}}>`);
    (nodes as [string, Record<string, string>][]).forEach(([tag, at], i) => {
      const d = iconPath(tag, at);
      if (!d) return why(`m3e-icon-button icon <${tag}>`);
      w.line(depth + 2, `<Path id=${str(`p${i}`)} x={-12} y={-12} d=${str(d)} ${fg} strokeWidth={${sw}} />`);
    });
    w.line(depth + 1, '</Group>');
  }
  w.line(depth, '</Group>');
}

/**
 * A <pill-headline> from basics: a Row of its words (each rising in as `reveal` counts up and lifting away as `hide`
 * does, as its component.js draws them), parted by the pill: a Row with the accent behind it and the dots popping in
 * inside it, as wide as its full width × `open`, with a margin either side.
 */
function pillHeadline(w: Writer, l: CompiledLayer, depth: number, place: string[], P: (n: number) => Record<string, any>, n0: number, n1: number, t0: number) {
  const c = w.c,
    fps = c.meta.fps;
  const why = (s: string) => w.missing.push({ id: l.id, why: s });
  const a = (n: number, k: string) => P(n)['attr:' + k] ?? (P(n).attrs as Record<string, unknown> | undefined)?.[k];
  const color = (v: unknown, d: string) => String(resolve(v ?? d, c.tokens, theme) ?? d);
  if (a(n0, 'anchor') === 'slot') why('pill-headline anchor slot');
  const fs = Number(a(n0, 'fontSize')) || 100;
  const weight = Number(a(n0, 'weight')) || 600;
  const tracking = a(n0, 'tracking') ?? -0.03;
  const ink = color(a(n0, 'color'), '#08090a');
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const out = (x: number) => 1 - Math.pow(1 - clamp(x), 3);
  const reveal = (n: number) => (a(n, 'reveal') == null ? 1e9 : Number(a(n, 'reveal')));
  const hide = (n: number) => Number(a(n, 'hide')) || 0;
  const open = (n: number) => Math.max(0, Number(a(n, 'open')) || 0);
  const colors = (Array.isArray(a(n0, 'colors')) && (a(n0, 'colors') as string[]).length ? (a(n0, 'colors') as string[]) : ['#ffffff']).map((x) =>
    color(x, '#fff'),
  );
  const dot = fs * 0.3,
    gap = fs * 0.14;
  const full = Number(a(n0, 'gap')) > 0 ? Number(a(n0, 'gap')) : colors.length * dot + (colors.length - 1) * gap + fs * 0.7;
  // words and the white space before each, as the component splits them (a zero-width space breaks without a space)
  const words = (s: unknown) => {
    const out: string[] = [];
    let pad = '';
    for (const t of String(s ?? '').split(/(\s+|​)/)) {
      if (!t.length || t === '​') continue;
      if (/^\s+$/.test(t)) pad += t;
      else {
        out.push(pad + t);
        pad = '';
      }
    }
    return out;
  };
  let i = 0;
  const text = (word: string) => {
    const k = i++;
    const inn = (n: number) => out((reveal(n) - k) / 2),
      gone = (n: number) => out((hide(n) - k) / 2);
    const at = [
      attr('opacity', (n) => inn(n) * (1 - gone(n)), n0, n1, fps, t0, 1),
      attr('y', (n) => ((1 - inn(n)) * 0.32 - gone(n) * 0.22) * fs, n0, n1, fps, t0, 0),
      attr('blur', (n) => (gone(n) > 0.01 ? gone(n) * fs * 0.05 : 0), n0, n1, fps, t0, 0),
    ].filter(Boolean);
    w.line(
      depth + 1,
      `<Text id=${str(`w${k}`)} text=${str(word)} font="Inter" size={${num(fs)}} weight={${weight}} letterSpacing={${num(Number(tracking))}} color=${str(ink)} ${at.join(' ')} />`,
    );
  };
  // the pill's margin either side, kept even when it is closed
  const margin = attr('w', (n) => fs * (0.1 + 0.16 * clamp(open(n))), n0, n1, fps, t0);
  w.line(depth, `<Row id=${str(l.id)} ${place.join(' ')}>`);
  for (const word of words(a(n0, 'before'))) text(word);
  w.line(depth + 1, `<Rect id="m0" ${margin} h={0} />`);
  const accent = color(a(n0, 'accent'), '#0f9d63');
  const pillW = attr('w', (n) => full * open(n), n0, n1, fps, t0);
  const k = (n: number) => clamp(Number(a(n, 'dots')) || 0) * (colors.length + 1);
  const shows = accent !== 'transparent' || colors.length > 1;
  w.line(
    depth + 1,
    `<Row id="pill" ${pillW} h={${num(fs * 1.12)}} radius={${num(fs * 0.56)}} gap={${num(gap)}} justify="center" clip${accent !== 'transparent' ? ` fill=${str(accent)}` : ''}>`,
  );
  if (shows)
    colors.forEach((col, j) => {
      const s = (n: number) => clamp(k(n) - j);
      const sc = attr('scale', (n) => (s(n) < 1 ? s(n) * (1 + 0.35 * Math.sin(s(n) * Math.PI)) : 1), n0, n1, fps, t0, 1);
      w.line(depth + 2, `<Ellipse id=${str(`d${j}`)} w={${num(dot)}} h={${num(dot)}} fill=${str(col)} ${sc ?? ''} />`);
    });
  w.line(depth + 1, '</Row>');
  w.line(depth + 1, `<Rect id="m1" ${margin} h={0} />`);
  for (const word of words(a(n0, 'after'))) text(word);
  w.line(depth, '</Row>');
}

/**
 * A <chat-bubble> from basics, as its component.js draws it: a Row the size of its box puts the bubble left or right;
 * the bubble is a Row in the tone's colour around the words (typed in) or three typing dots, its tail corner square,
 * growing from that corner as `in` goes 0 → 1.
 */
function chatBubble(w: Writer, l: CompiledLayer, depth: number, place: string[], P: (n: number) => Record<string, any>, n0: number, n1: number, t0: number) {
  const c = w.c,
    fps = c.meta.fps;
  const a = (n: number, k: string) => P(n)['attr:' + k] ?? (P(n).attrs as Record<string, unknown> | undefined)?.[k];
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const TONES: Record<string, [string, string]> = { green: ['#0f9d63', '#ffffff'], grey: ['#ececee', '#08090a'], black: ['#000000', '#ffffff'] };
  const tone = String(a(n0, 'tone') ?? 'grey');
  const [bg, ink] = TONES[tone] ?? TONES.grey!;
  const fs = Number(a(n0, 'fontSize')) || 44;
  const right = a(n0, 'align') === 'right';
  const tail = !!a(n0, 'tail');
  const width = Number(a(n0, 'width')) || 0;
  const box = P(n0);
  // one line: as tall as a line (1.36) and its padding, so round at the ends
  const h = fs * 1.36 + fs * 0.84;
  const v = (n: number) => Math.max(0, Number(a(n, 'in') ?? 1));
  const look = [
    attr('scale', v, n0, n1, fps, t0, 1),
    attr('opacity', (n) => clamp(v(n) * 2), n0, n1, fps, t0, 1),
    `originX={${right ? 1 : 0}} originY={1}`,
    tail ? `${right ? 'radiusBottomRight' : 'radiusBottomLeft'}={0}` : '',
    width > 0 ? `w={${num(width)}}` : '',
  ].filter(Boolean);
  w.line(
    depth,
    `<Row id=${str(l.id)} ${place.join(' ')} w={${num(Number(box.w) || 0)}} h={${num(Number(box.h) || 0)}} justify=${str(right ? 'end' : 'start')}>`,
  );
  w.line(
    depth + 1,
    `<Row id="bubble" h={${num(h)}} radius={${num(h / 2)}} paddingX={${num(fs * 0.62)}} gap={${num(fs * 0.22)}} fill=${str(bg)} clip ${look.join(' ')}>`,
  );
  if (a(n0, 'typing')) {
    for (let i = 0; i < 3; i++) {
      const k = (n: number) => clamp((a(n, 'dots') == null ? 3 : Number(a(n, 'dots'))) - i);
      const at = [
        attr('w', (n) => fs * 0.28 * k(n), n0, n1, fps, t0),
        attr('h', (n) => fs * 0.28 * k(n), n0, n1, fps, t0),
        attr('opacity', (n) => 0.35 + 0.65 * Math.max(0, Math.sin((n / fps - t0) * 6 - i * 0.9)), n0, n1, fps, t0, 1),
      ];
      w.line(depth + 2, `<Ellipse id=${str(`dot${i}`)} ${at.join(' ')} fill=${str(ink)} />`);
    }
  } else {
    const all = Array.from(String(a(n0, 'text') ?? ''));
    const shown = (n: number) => {
      const chars = a(n, 'chars');
      const k = chars != null && Number(chars) >= 0 ? Number(chars) : (a(n, 'typed') == null ? 1 : Number(a(n, 'typed'))) * all.length;
      return Math.max(0, Math.min(all.length, Math.ceil(k - 1e-6)));
    };
    const typed = attr('typed', shown, n0, n1, fps, t0, all.length);
    w.line(
      depth + 2,
      `<Text id="words" text=${str(all.join(''))} font="Inter" size={${num(fs)}} weight={${tone === 'green' ? 500 : 400}} letterSpacing={-0.01} color=${str(ink)}${typed ? ` ${typed}` : ''} />`,
    );
  }
  w.line(depth + 1, '</Row>');
  w.line(depth, '</Row>');
}

/**
 * A <night-ground> from basics: near-black green with two green glows in opposite corners that breathe a little. Its
 * radial gradients (full at the corner, clear at 70% of their radii) are drawn as blurred ellipses, which fall off
 * alike; its 6%-white dot grid (a dot every W/480 px) is left out.
 */
function nightGround(w: Writer, l: CompiledLayer, depth: number, place: string[], P: (n: number) => Record<string, any>, n0: number, n1: number, t0: number) {
  const fps = w.c.meta.fps;
  const a = (n: number, k: string) => P(n)['attr:' + k] ?? (P(n).attrs as Record<string, unknown> | undefined)?.[k];
  const W = Number(P(n0).w) || 1920,
    H = Number(P(n0).h) || 1080;
  const g = (n: number) => Math.max(0, Number(a(n, 'glow') ?? 1));
  const b = (n: number) => 1 + 0.04 * Math.sin((n / fps - t0) * 1.3);
  w.missing.push({ id: l.id, why: 'night-ground dot grid' });
  w.line(depth, `<Group id=${str(l.id)} ${place.join(' ')}>`);
  w.line(depth + 1, `<Rect id="ground" w={${num(W)}} h={${num(H)}} fill="#010d06" />`);
  for (const [id, cx, cy, rx, ry, alpha] of [
    ['glow-a', -W / 2, H / 2, 0.4, 0.55, 0.8],
    ['glow-b', W / 2, -H / 2, 0.34, 0.46, 0.6],
  ] as const) {
    // the gradient's radii; an ellipse 0.7 of them across, blurred by a fifth of them, fades as it does
    const at = [
      attr('w', (n) => rx * W * b(n) * 0.7 * 2 * 0.6, n0, n1, fps, t0),
      attr('h', (n) => ry * H * b(n) * 0.7 * 2 * 0.6, n0, n1, fps, t0),
      attr('blur', (n) => Math.min(rx * W, ry * H) * b(n) * 0.22, n0, n1, fps, t0),
      attr('opacity', (n) => Math.min(1, g(n)), n0, n1, fps, t0, 1),
    ];
    w.line(depth + 1, `<Ellipse id=${str(id)} x={${num(cx)}} y={${num(cy)}} ${at.join(' ')} fill=${str(`rgba(11, 90, 56, ${alpha})`)} />`);
  }
  w.line(depth, '</Group>');
}

/**
 * A <taste-card> from basics, as its component.js draws it: a green Column (its corners round, clipped) with the top
 * over a foot. The top is a white sheet on which the palette's bands grow in as `fill` goes 0 → 1, beside an "Aa" in
 * the face; or, given `video`, the film's still filling it with a play button. The foot parts the title and its line
 * from a link mark. `in` grows the whole card from its top left.
 */
function tasteCard(w: Writer, l: CompiledLayer, depth: number, place: string[], P: (n: number) => Record<string, any>, n0: number, n1: number, t0: number) {
  const fps = w.c.meta.fps;
  const a = (n: number, k: string) => P(n)['attr:' + k] ?? (P(n).attrs as Record<string, unknown> | undefined)?.[k];
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const W = Number(P(n0).w) || 800,
    H = Number(P(n0).h) || 460;
  // the foot is as tall as its padding, the title's line, the gap and the sub's line (lines 1.2 high); the top takes
  // the rest
  const title = W * 0.046,
    sub = W * 0.03;
  const foot = W * 0.035 * 2 + title * 1.2 + W * 0.008 + sub * 1.2;
  const top = Math.max(0, H - foot);
  const v = (n: number) => Math.max(0, Number(a(n, 'in') ?? 1));
  const look = [attr('scale', v, n0, n1, fps, t0, 1), attr('opacity', (n) => clamp(v(n) * 2), n0, n1, fps, t0, 1), 'originX={0} originY={0}'].filter(Boolean);
  w.line(
    depth,
    `<Column id=${str(l.id)} ${place.join(' ')} w={${num(W)}} h={${num(H)}} radius={${num(Math.min(W * 0.032, H * 0.05))}} fill="#0f9d63" clip ${look.join(' ')}>`,
  );
  w.line(depth + 1, `<Group id="top" w={${num(W)}} h={${num(top)}}>`);
  const video = a(n0, 'video');
  if (video) {
    const play = W * 0.13;
    w.line(depth + 2, `<Image id="still" x={${num(W / 2)}} y={${num(top / 2)}} w={${num(W)}} h={${num(top)}} src=${str(media(String(video)))} fit="cover" />`);
    w.line(depth + 2, `<Group id="play" x={${num(W / 2)}} y={${num(top / 2)}}>`);
    w.line(depth + 3, `<Ellipse id="disc" w={${num(play)}} h={${num(play)}} fill="rgba(0, 0, 0, 0.55)" />`);
    w.line(
      depth + 3,
      `<Path id="mark" x={${num((-12 * (play * 0.46)) / 24)}} y={${num((-12 * (play * 0.46)) / 24)}} scale={${num((play * 0.46) / 24)}} d="M8 5.5v13l11-6.5z" fill="#fff" />`,
    );
    w.line(depth + 2, '</Group>');
  } else {
    // its gradient (slate → green → slate) is drawn in the green it passes through
    w.missing.push({ id: l.id, why: 'taste-card top gradient' });
    const colors: string[] = Array.isArray(a(n0, 'colors')) && (a(n0, 'colors') as string[]).length ? (a(n0, 'colors') as string[]) : ['#0f9d63'];
    const px = W * 0.09,
      py = top * 0.05;
    const pw = W - 2 * px,
      ph = top - py;
    const pad = [pw * 0.06, ph * 0.05];
    const inner = [pw - 2 * pad[0]!, ph - 2 * pad[1]!];
    // the bands take 1.2 shares of the sheet's width and the specimen 1, 6% apart
    const bw = ((inner[0]! - pw * 0.06) * 1.2) / 2.2;
    const gap = inner[1]! * 0.05;
    const bh = (inner[1]! - gap * (colors.length - 1)) / colors.length;
    const f = (n: number) => clamp(Number(a(n, 'fill') ?? 1)) * (colors.length + 0.5);
    w.line(depth + 2, `<Rect id="ground" x={${num(W / 2)}} y={${num(top / 2)}} w={${num(W)}} h={${num(top)}} fill="#19815c" />`);
    w.line(
      depth + 2,
      `<Row id="paper" x={${num(W / 2)}} y={${num(py + ph / 2)}} w={${num(pw)}} h={${num(ph)}} paddingX={${num(pad[0]!)}} paddingY={${num(pad[1]!)}} gap={${num(pw * 0.06)}} fill="#fff" radius={10} radiusBottomLeft={0} radiusBottomRight={0}>`,
    );
    w.line(depth + 3, `<Column id="bands" w={${num(bw)}} h={${num(inner[1]!)}} gap={${num(gap)}} align="start">`);
    colors.forEach((col, i) => {
      const bwAt = attr('w', (n) => clamp(f(n) - i) * bw, n0, n1, fps, t0);
      w.line(depth + 4, `<Rect id=${str(`b${i}`)} ${bwAt} h={${num(bh)}} radius={6} fill=${str(String(col))} stroke="rgba(0, 0, 0, 0.08)" strokeWidth={1} />`);
    });
    w.line(depth + 3, '</Column>');
    w.line(depth + 3, `<Column id="spec" align="start">`);
    w.line(depth + 4, `<Text id="aa" text="Aa" font="Inter" size={${num(W * 0.13)}} weight={600} letterSpacing={-0.04} color="#1c1c22" />`);
    const face = String(a(n0, 'font') ?? '');
    if (face) w.line(depth + 4, `<Text id="face" y={${num(W * 0.02)}} text=${str(face)} font="Inter" size={${num(W * 0.032)}} color="#8e8e93" />`);
    w.line(depth + 3, '</Column>');
    w.line(depth + 2, '</Row>');
  }
  w.line(depth + 1, '</Group>');
  const mark = W * 0.055;
  w.line(depth + 1, `<Row id="foot" w={${num(W)}} h={${num(foot)}} paddingX={${num(W * 0.05)}} justify="between">`);
  w.line(depth + 2, `<Column id="words" gap={${num(W * 0.008)}} align="start">`);
  w.line(depth + 3, `<Text id="title" text=${str(String(a(n0, 'title') ?? ''))} font="Inter" size={${num(title)}} weight={500} color="#fff" />`);
  w.line(depth + 3, `<Text id="sub" text=${str(String(a(n0, 'sub') ?? ''))} font="Inter" size={${num(sub)}} color="#fff" opacity={0.8} />`);
  w.line(depth + 2, '</Column>');
  w.line(depth + 2, `<Group id="link" w={${num(mark)}} h={${num(mark)}}>`);
  w.line(
    depth + 3,
    `<Path id="chain" scale={${num(mark / 24)}} d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" stroke="#fff" strokeWidth={2} />`,
  );
  w.line(depth + 2, '</Group>');
  w.line(depth + 1, '</Row>');
  w.line(depth, '</Column>');
}

/** Points along a Catmull-Rom curve through pts, SPAN per span, as core/depth.ts smooth draws a line in depth. */
function catmullRom(pts: number[][], SPAN = 12): number[][] {
  if (pts.length < 3) return pts;
  const out: number[][] = [pts[0]!];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[Math.max(0, i - 1)]!,
      b = pts[i]!,
      c = pts[i + 1]!,
      d = pts[Math.min(pts.length - 1, i + 2)]!;
    for (let k = 1; k <= SPAN; k++) {
      const t = k / SPAN,
        t2 = t * t,
        t3 = t2 * t;
      out.push(
        [0, 1, 2].map(
          (j) => 0.5 * (2 * b[j]! + (c[j]! - a[j]!) * t + (2 * a[j]! - 5 * b[j]! + 4 * c[j]! - d[j]!) * t2 + (3 * b[j]! - a[j]! - 3 * c[j]! + d[j]!) * t3),
        ),
      );
    }
  }
  return out;
}

/** An <m3e-shape>: a morph between two of the library's shapes; where the pair changes, one morph for each stretch. */
function m3eShape(w: Writer, l: CompiledLayer, depth: number, place: string[], P: (n: number) => Record<string, any>, n0: number, n1: number, t0: number) {
  const c = w.c,
    fps = c.meta.fps;
  const a = (n: number, k: string) => {
    const p = P(n);
    return p['attr:' + k] ?? (p.attrs as Record<string, unknown> | undefined)?.[k];
  };
  const why = (s: string) => w.missing.push({ id: l.id, why: s });
  if (a(n0, 'icon')) why('m3e-shape icon');
  const size = (n: number) => Number(a(n, 'width') ?? P(n).w) || 0;
  const sizeH = (n: number) => Number(a(n, 'height') ?? P(n).h) || 0;
  const pair = (n: number) => `${a(n, 'from') || 'circle'}>${a(n, 'to') || a(n, 'from') || 'circle'}`;
  // a stretch "ends" that turns from wide to tall is drawn as two runs, one each way
  const way = (n: number) => (a(n, 'stretch') === 'ends' && sizeH(n) > size(n) + 0.5 ? '|' : '');
  const run = (n: number) => pair(n) + way(n);
  // stretches of frames with one pair of shapes
  const runs: [number, number][] = [];
  for (let n = n0; n <= n1; n++) {
    if (!runs.length || run(n) !== run(runs[runs.length - 1]![0])) runs.push([n, n]);
    else runs[runs.length - 1]![1] = n;
  }
  const colour = (n: number) => {
    const v = a(n, 'color');
    const s = String(resolve(v, c.tokens, theme) ?? v ?? '');
    const k = Math.max(0, Math.min(1, a(n, 'fillOpacity') ?? 1));
    return k > 0 ? withAlpha(s, k) : null;
  };
  w.line(depth, `<Group id=${str(l.id)} ${place.join(' ')}>`);
  for (const [r0, r1] of runs) {
    const [from, to] = pair(r0).split('>') as [string, string];
    const T = (n: number) => n / fps - t0;
    const windowed = runs.length > 1;
    const d = depth + 1 + (windowed ? 1 : 0);
    if (windowed)
      w.line(depth + 1, `<Group id=${str(`${from}-${to}@${r0}`)} start={${num(T(r0))}} duration={${num((r1 + 1 - r0) / fps)}} offset={${num(T(r0))}}>`);
    const fill = colorAttr('fill', (n) => colour(n) ?? 'transparent', r0, r1, fps, t0);
    const swAt = (n: number) => Math.max(0, Number(a(n, 'strokeWidth')) || 0);
    let sw = 0;
    for (let n = r0; n <= r1; n++) sw = Math.max(sw, swAt(n));
    const stroke = sw ? colorAttr('stroke', (n) => String(resolve(a(n, 'strokeColor') || a(n, 'color'), c.tokens, theme) ?? ''), r0, r1, fps, t0) : null;
    // an outline drawn along its length (draw, 0–1)
    const draw = sw ? attr('trimEnd', (n) => Math.max(0, Math.min(1, a(n, 'draw') ?? 1)), r0, r1, fps, t0, 1) : null;
    const progress = attr('progress', (n) => Number(a(n, 'morph')) || 0, r0, r1, fps, t0, 0);
    const turn = attr('rotate', (n) => Number(a(n, 'rotation')) || 0, r0, r1, fps, t0, 0);
    const A = w.import(tagOf(from), `${library}/${from}.tsx`),
      B = w.import(tagOf(to), `${library}/${to}.tsx`);
    const morph = (d: number, id: string, more: (string | null)[]) => {
      w.line(d, `<Morph id=${str(id)} ${[progress, turn, ...more].filter(Boolean).join(' ')}>`);
      w.line(d + 1, `<${A} id="from" />`);
      w.line(d + 1, `<${B} id="to" />`);
      w.line(d, '</Morph>');
    };
    let square = true;
    for (let n = r0; n <= r1 && square; n++) square = Math.abs(size(n) - sizeH(n)) <= 0.5;
    const paint = (k: number) => [fill, stroke, stroke ? (attr('strokeWidth', (n) => swAt(n) / Math.max(1e-6, k), r0, r1, fps, t0) ?? '') : '', draw];
    if (square) morph(d, 'shape', [attr('scale', (n) => size(n) / 100, r0, r1, fps, t0, 1), ...paint(size(r0) / 100)]);
    else if (a(r0, 'stretch') !== 'ends') {
      // stretched as a whole: the turned outline scaled to w × h
      w.line(
        d,
        `<Group id="size" ${[attr('scaleX', (n) => size(n) / 100, r0, r1, fps, t0, 1), attr('scaleY', (n) => sizeH(n) / 100, r0, r1, fps, t0, 1)].filter(Boolean).join(' ')}>`,
      );
      morph(d + 1, 'shape', paint(Math.sqrt((size(r0) * sizeH(r0)) / 1e4)));
      w.line(d, '</Group>');
    } else {
      // stretch "ends": the outline at the short side, its two halves pushed apart along the long side and the gap
      // between them filled by the outline's own cross-section there (a thin slice of it scaled up across the gap)
      const wide = !way(r0);
      const [along, across, sAlong] = wide ? ['x', 'y', 'scaleX'] : ['y', 'x', 'scaleY'];
      const [wa, ha] = wide ? ['w', 'h'] : ['h', 'w'];
      const r = attr('scale', (n) => Math.min(size(n), sizeH(n)) / 100, r0, r1, fps, t0, 1);
      const gap = (k: number) => (n: number) => (k * Math.max(0, Math.abs(size(n) - sizeH(n)))) / 2;
      w.line(d, `<Union id="shape" ${paint(1).filter(Boolean).join(' ')}>`);
      for (const [id, k] of [
        ['a', -1],
        ['b', 1],
      ] as const) {
        w.line(d + 1, `<Intersect id=${str(id)} ${attr(along, gap(k), r0, r1, fps, t0, 0) ?? ''}>`);
        morph(d + 2, 'half', [r]);
        w.line(d + 2, `<Rect id="side" ${along}={${k * 1e4}} ${across}={0} ${wa}={2e4} ${ha}={2e4} />`);
        w.line(d + 1, '</Intersect>');
      }
      w.line(d + 1, `<Intersect id="bridge">`);
      w.line(d + 2, `<Rect id="gap" ${attr(wa, (n) => 2 * gap(1)(n), r0, r1, fps, t0) ?? `${wa}={0}`} ${ha}={2e4} />`);
      w.line(d + 2, `<Group id="slice" ${sAlong}={1000}>`);
      morph(d + 3, 'middle', [r]);
      w.line(d + 2, '</Group>');
      w.line(d + 1, '</Intersect>');
      w.line(d, '</Union>');
    }
    if (windowed) w.line(depth + 1, '</Group>');
  }
  w.line(depth, '</Group>');
}

/**
 * An <m3e-loading-indicator> (packages/m3e/m3e-loading-indicator): one morph through its seven shapes in turn, each
 * morph landing on a spring while the whole turns; its progress and turn worked out here from `phase`, frame by frame.
 */
const LOADER = ['soft-burst', 'cookie-9', 'pentagon', 'pill', 'sunny', 'cookie-4', 'oval'];
function loaderAt(phase: number) {
  const BEAT = 0.65,
    K = 200,
    Z = 0.6;
  const spring = (t: number) => {
    if (t <= 0) return 0;
    const w = Math.sqrt(K),
      wd = w * Math.sqrt(1 - Z * Z);
    return 1 - Math.exp(-Z * w * t) * (Math.cos(wd * t) + ((Z * w) / wd) * Math.sin(wd * t));
  };
  const i = Math.floor(phase / BEAT);
  let pos = 0;
  for (let k = i; k >= 0; k--) {
    const s = phase - k * BEAT;
    if (s > 3) {
      pos += k + 1;
      break;
    }
    pos += spring(s);
  }
  // unwrapped: the component takes it modulo 360, which only matters for a picture, not for a key
  const turn = 140 * i + 50 * ((phase - i * BEAT) / BEAT) + 90 * (pos - i);
  return { pos, turn };
}
function loader(w: Writer, l: CompiledLayer, depth: number, place: string[], P: (n: number) => Record<string, any>, n0: number, n1: number, t0: number) {
  const c = w.c,
    fps = c.meta.fps;
  const a = (n: number, k: string) => P(n)['attr:' + k] ?? (P(n).attrs as Record<string, unknown> | undefined)?.[k];
  const shapes = ((a(n0, 'shapes') as string[] | undefined)?.length ?? 0) >= 2 ? (a(n0, 'shapes') as string[]) : LOADER;
  const phase = (n: number) => Math.max(0, Number(a(n, 'phase')) || 0);
  let most = 0;
  for (let n = n0; n <= n1; n++) most = Math.max(most, loaderAt(phase(n)).pos);
  const size = Number(a(n0, 'size') ?? P(n0).w) || 48;
  const contained = !!a(n0, 'contained');
  const inner = contained ? size * 0.79 * 0.8 : size * 0.79;
  const colour = String(resolve(contained ? '{md.sys.color.on-primary-container}' : a(n0, 'color'), c.tokens, theme) ?? a(n0, 'color') ?? '#000');
  w.line(depth, `<Group id=${str(l.id)} ${place.join(' ')}>`);
  if (contained)
    w.line(
      depth + 1,
      `<Ellipse id="container" w={${num(size)}} h={${num(size)}} fill=${str(String(resolve('{md.sys.color.primary-container}', c.tokens, theme)))} />`,
    );
  const progress = attr('progress', (n) => loaderAt(phase(n)).pos, n0, n1, fps, t0, 0);
  const turn = attr('rotate', (n) => loaderAt(phase(n)).turn, n0, n1, fps, t0, 0);
  w.line(depth + 1, `<Morph id="shape" scale={${num(inner / 100)}} ${[progress, turn].filter(Boolean).join(' ')} fill=${str(colour)}>`);
  for (let k = 0; k <= Math.floor(most) + 1; k++) {
    const name = shapes[k % shapes.length]!;
    w.line(depth + 2, `<${w.import(tagOf(name), `${library}/${name}.tsx`)} id=${str(`s${k}`)} />`);
  }
  w.line(depth + 1, '</Morph>');
  w.line(depth, '</Group>');
}

/** A CSS colour at `alpha` of its own opacity; null for one this cannot read. */
function withAlpha(c: string, alpha: number): string | null {
  if (alpha >= 1) return c;
  const hex = /^#([0-9a-f]{3,8})$/i.exec(c)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((x) => x + x).join('') : hex;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    const a0 = full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1;
    return `rgba(${r}, ${g}, ${b}, ${+(a0 * alpha).toFixed(4)})`;
  }
  const rgb = /^rgba?\(([^)]*)\)$/i.exec(c)?.[1];
  if (rgb) {
    const [r, g, b, a0 = '1'] = rgb.split(/[\s,/]+/).filter(Boolean);
    return `rgba(${r}, ${g}, ${b}, ${+(Number(a0) * alpha).toFixed(4)})`;
  }
  return null;
}

const report: ({ composition: string } & Missing)[] = [];
const t0 = performance.now();
convert(composition, top);
const byWhy = new Map<string, number>();
for (const m of report) byWhy.set(m.why, (byWhy.get(m.why) ?? 0) + 1);
fs.writeFileSync(path.join(out, 'convert.json'), JSON.stringify({ composition, theme, missing: report }, null, 2) + '\n');
console.log(
  JSON.stringify(
    {
      out: path.relative(process.cwd(), out),
      files: written.size,
      ms: Math.round(performance.now() - t0),
      kb: Math.round([...written.keys()].reduce((s, n) => s + fs.statSync(path.join(out, `${n}.tsx`)).size, 0) / 1024),
      missing: Object.fromEntries([...byWhy].sort((a, b) => b[1] - a[1])),
    },
    null,
    2,
  ),
);
