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
      else if (p0.tag === 'web-preview') webPreview(w, l, depth, place, P, n0, n1, t0);
      else if (p0.tag === 'studio-window') studioWindow(w, l, depth, place, P, n0, n1, t0);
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

/** How wide a line of text is, guessed as the engine guesses before its fonts load: CJK 1em, the rest 0.55em. */
const guessWidth = (text: string, size: number) => Array.from(text).reduce((sum, c) => sum + (c.codePointAt(0)! >= 0x2e80 ? 1 : 0.55), 0) * size;

/**
 * A <web-preview> from basics, as its component.js draws it, laid out for a 1620-wide window and scaled to its box: a
 * browser window (traffic lights, the link), the film's still on the left with a box dragged out on it (`mark`) and its
 * pin, a play bar, and the conversation on the right: Kiko's message, the viewer's (landing as `sent` goes 0 → 1, with
 * the mark's chip), Kiko's reply (`reply`: dots to ½, then its words), and the composer the chip drops into (`chipIn`)
 * and the note is typed into (`typed`). The pointer follows `curX`, `curY` and presses with `press`.
 */
function webPreview(w: Writer, l: CompiledLayer, depth: number, place: string[], P: (n: number) => Record<string, any>, n0: number, n1: number, t0: number) {
  const fps = w.c.meta.fps;
  const a = (n: number, k: string) => P(n)['attr:' + k] ?? (P(n).attrs as Record<string, unknown> | undefined)?.[k];
  const s = (k: string) => String(a(n0, k) ?? '');
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const back = (x: number) => {
    x = clamp(x);
    return 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;
  };
  const A = (name: string, f: (n: number) => number, fallback?: number) => attr(name, f, n0, n1, fps, t0, fallback) ?? '';
  const MARK = '#ff5a36';
  const W = Number(P(n0).w) || 1620,
    u = W / 1620,
    H = (Number(P(n0).h) || 1000) / u;
  const L = (d: number, line: string) => w.line(depth + d, line);
  L(0, `<Group id=${str(l.id)} ${place.join(' ')}>`);
  L(1, `<Group id="laid" x={${num(-W / 2)}} y={${num((-H * u) / 2)}} scale={${num(u)}}>`);
  // the window: its shadow, then the page clipped to its corners, then its hairline
  L(2, `<Rect id="shadow" x={810} y={${num(H / 2 + 30)}} w={1620} h={${num(H)}} radius={22} fill="rgba(20, 24, 40, 0.16)" blur={40} />`);
  L(2, `<Row id="window" x={810} y={${num(H / 2)}} w={1620} h={${num(H)}} radius={22} fill="#fff" clip>`);
  L(3, `<Group id="page" w={1620} h={${num(H)}}>`);
  // the bar: traffic lights, the link in its field, a line under it
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => L(4, `<Ellipse id=${str(`light${i}`)} x={${33 + 23 * i}} y={32} w={14} h={14} fill=${str(c)} />`));
  L(4, `<Rect id="bar-line" x={810} y={64.5} w={1620} h={1} fill="#eceef2" />`);
  L(4, `<Row id="url" x={810} y={32} h={38} paddingX={18} gap={8} radius={12} fill="#f1f2f5">`);
  L(5, `<Group id="lock" w={18} h={18}>`);
  L(6, `<Path id="lock-body" scale={0.75} d="M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2z" stroke="#8e8e93" strokeWidth={2.2} />`);
  L(6, `<Path id="lock-arc" scale={0.75} d="M8 11V8a4 4 0 0 1 8 0v3" stroke="#8e8e93" strokeWidth={2.2} />`);
  L(5, '</Group>');
  L(5, `<Text id="link" text=${str(s('url'))} font="Inter" size={19} color="#5b6170" />`);
  L(4, '</Row>');
  // the film's still, 16:9, and the mark dragged out on it from its top left
  const SX = 24,
    SY = 86,
    SW = 1016,
    SH = (SW * 9) / 16;
  L(4, `<Rect id="stage" x={${SX + SW / 2}} y={${num(SY + SH / 2)}} w={${SW}} h={${num(SH)}} radius={14} fill="#f7f8fd" />`);
  if (s('still'))
    L(4, `<Image id="still" x={${SX + SW / 2}} y={${num(SY + SH / 2)}} w={${SW}} h={${num(SH)}} radius={14} src=${str(media(s('still')))} fit="cover" />`);
  const num0 = (k: string, d: number) => Number(a(n0, k) ?? d);
  const left = SX + num0('boxX', 0.43) * SW,
    top = SY + num0('boxY', 0.45) * SH;
  const m = (n: number) => clamp(Number(a(n, 'mark')) || 0);
  const bw = (n: number) => num0('boxW', 0.21) * SW * m(n),
    bh = (n: number) => num0('boxH', 0.21) * SH * m(n);
  L(
    4,
    `<Rect id="mark" ${A('x', (n) => left + bw(n) / 2)} ${A('y', (n) => top + bh(n) / 2)} ${A('w', bw)} ${A('h', bh)} radius={10} fill="rgba(255, 90, 54, 0.08)" stroke=${str(MARK)} strokeWidth={3.5} ${A('opacity', (n) => (m(n) > 0 ? 1 : 0), 1)} />`,
  );
  const pin = (d: number, id: string, size: number, font: number, more = '') => {
    L(d, `<Row id=${str(id)} w={${size}} h={${size}} radius={${size / 2}} fill=${str(MARK)} justify="center"${more}>`);
    L(d + 1, `<Text id="n" text="1" font="Inter" size={${font}} weight={700} color="#fff" />`);
    L(d, '</Row>');
  };
  pin(4, 'pin', 34, 20, ` x={${num(left + 3)}} y={${num(top + 3)}} ${A('scale', (n) => Math.max(0, back((m(n) - 0.9) / 0.1)), 1)}`);
  // the play bar: its button, the track (13% played) and the time
  const time = s('time');
  const track = SW - 24 - 32 - guessWidth(time, 17);
  L(4, `<Row id="play" x={${SX + SW / 2}} y={${num(SY + SH + 18 + 15)}} w={${SW}} h={30} gap={16}>`);
  L(5, `<Group id="button" w={24} h={24}>`);
  L(6, `<Path id="triangle" d="M7 5v14l12-7z" fill="#1b1d1f" />`);
  L(5, '</Group>');
  L(5, `<Group id="track" w={${num(track)}} h={6}>`);
  L(6, `<Rect id="rail" x={${num(track / 2)}} y={3} w={${num(track)}} h={6} radius={3} fill="#e6e8ee" />`);
  L(6, `<Rect id="played" x={${num(track * 0.065)}} y={3} w={${num(track * 0.13)}} h={6} radius={3} fill="#1b1d1f" />`);
  L(5, '</Group>');
  L(5, `<Text id="time" text=${str(time)} font="Inter" size={17} color="#8e8e93" />`);
  L(4, '</Row>');
  // the conversation's side: its ground and line, Kiko's name over the thread
  const SIDE = 1620 - 1064,
    CX = 1064 + SIDE / 2;
  L(4, `<Rect id="side" x={${CX}} y={${num(H / 2)}} w={${SIDE}} h={${num(H)}} fill="#fbfbfd" />`);
  L(4, `<Rect id="side-line" x={1064.5} y={${num(H / 2)}} w={1} h={${num(H)}} fill="#eceef2" />`);
  L(4, `<Row id="head" x={${CX}} y={108} gap={10}>`);
  L(5, `<Group id="avatar" w={34} h={34}>`);
  L(6, `<Group id="kiko" scale={0.34}>`);
  L(7, `<Ellipse id="face" x={50} y={54} w={80} h={80} fill="#000" />`);
  L(7, `<Rect id="eye0" x={41} y={56} w={8} h={18} radius={4} fill="#fff" />`);
  L(7, `<Rect id="eye1" x={59} y={56} w={8} h={18} radius={4} fill="#fff" />`);
  L(7, `<Rect id="lens0" x={38.5} y={56} w={26.6} h={32.6} radius={9.3} stroke="#3ddc84" strokeWidth={3.6} />`);
  L(7, `<Rect id="lens1" x={61.5} y={56} w={26.6} h={32.6} radius={9.3} stroke="#3ddc84" strokeWidth={3.6} />`);
  L(7, `<Path id="arms" d="M27 49 L16 47 M73 49 L84 47" stroke="#3ddc84" strokeWidth={3.6} />`);
  L(6, '</Group>');
  L(5, '</Group>');
  L(5, `<Text id="who" text=${str(s('who'))} font="Inter" size={20} weight={600} color="#1b1d1f" />`);
  L(4, '</Row>');
  // the thread, from 150 down to the composer
  const INNER = SIDE - 52;
  const words = (id: string, text: string, color: string) => {
    const wide = guessWidth(text, 22) > 420 - 36;
    return `<Text id=${str(id)} text=${str(text)} font="Inter" size={22} color=${str(color)}${wide ? ' w={384} wrap align="left"' : ''} />`;
  };
  const sent = (n: number) => clamp(Number(a(n, 'sent')) || 0);
  const chip = (d: number, id: string, mine: boolean, more = '') => {
    L(
      d,
      `<Row id=${str(id)} h={36} radius={18} paddingLeft={4} paddingRight={12} gap={6} fill=${str(mine ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 90, 54, 0.12)')}${more}>`,
    );
    pin(d + 1, 'pin', 30, 19);
    L(d + 1, `<Text id="label" text=${str(s('chip'))} font="Inter" size={18} weight={600} color=${str(mine ? '#fff' : MARK)} />`);
    L(d, '</Row>');
  };
  L(4, `<Column id="thread" x={${CX}} y={${150 + (500 - 16 - 150) / 2}} w={${SIDE}} h={${500 - 16 - 150}} paddingX={26} gap={16} align="start">`);
  L(5, `<Row id="kiko-says" paddingX={18} paddingY={12} radius={20} fill="#eef0f4">`);
  L(6, words('words', s('kiko'), '#1b1d1f'));
  L(5, '</Row>');
  L(5, `<Row id="mine" w={${INNER}} justify="end">`);
  L(
    6,
    `<Column id="bubble" paddingX={18} paddingY={12} gap={6} radius={20} fill="#1b1d1f" align="start" originX={1} originY={0} ${A('scale', (n) => Math.max(0, back(sent(n))), 1)} ${A('opacity', (n) => clamp(sent(n) * 2), 1)}>`,
  );
  chip(7, 'chip', true);
  L(7, words('note', s('note'), '#fff'));
  L(6, '</Column>');
  L(5, '</Row>');
  const r = (n: number) => clamp(Number(a(n, 'reply')) || 0);
  const RH = 22 * 1.15 + 24;
  L(5, `<Group id="reply" w={${INNER}} h={${num(RH)}}>`);
  L(6, `<Row id="dots-line" x={${INNER / 2}} y={${num(RH / 2)}} w={${INNER}} h={${num(RH)}}>`);
  L(
    7,
    `<Row id="dots" paddingX={18} paddingY={12} radius={20} fill="#eef0f4" originX={0} originY={0} ${A('scale', (n) => (r(n) < 0.5 ? Math.max(0, back(r(n) * 2)) : 1), 1)} ${A('opacity', (n) => (r(n) < 0.5 && r(n) > 0.001 ? clamp(r(n) * 4) : 0), 1)}>`,
  );
  L(
    8,
    `<Text id="dots" text="●●●" font="Inter" size={22} letterSpacing={0.18} color="#8e8e93" ${A('typed', (n) => 1 + Math.floor(((n / fps - t0) * 6) % 3), 3)} />`,
  );
  L(7, '</Row>');
  L(6, '</Row>');
  L(6, `<Row id="answer-line" x={${INNER / 2}} y={${num(RH / 2)}} w={${INNER}} h={${num(RH)}}>`);
  L(7, `<Row id="answer" paddingX={18} paddingY={12} radius={20} fill="#eef0f4" ${A('opacity', (n) => (r(n) >= 0.5 ? 1 : 0), 1)}>`);
  L(8, words('words', s('replyText'), '#1b1d1f'));
  L(7, '</Row>');
  L(6, '</Row>');
  L(5, '</Group>');
  L(4, '</Column>');
  // the composer: the chip dropped in, the note typed (or the placeholder), the send button
  const gone = (n: number) => (sent(n) > 0.05 ? 0 : 1);
  const ch = (n: number) => clamp(Number(a(n, 'chip_in') ?? a(n, 'chipIn')) || 0) * gone(n);
  const ty = (n: number) => clamp(Number(a(n, 'typed')) || 0) * gone(n);
  const chipW = 4 + 30 + 6 + guessWidth(s('chip'), 18) + 12;
  const CW = SIDE - 44;
  const room = CW - 24 - 50 - 10 - 10 - chipW;
  const note = Array.from(s('note'));
  L(
    4,
    `<Row id="composer" x={${CX}} y={536} w={${CW}} h={72} radius={36} paddingLeft={14} paddingRight={10} justify="between" fill="#fff" stroke="#e3e5ea" strokeWidth={1}>`,
  );
  L(5, `<Row id="draft" gap={10}>`);
  L(6, `<Group id="chip-slot" ${A('w', (n) => (ch(n) > 0.01 ? chipW : 0))} h={36}>`);
  chip(
    7,
    'chip',
    false,
    ` x={${num(chipW / 2)}} y={18} originX={0} ${A('scale', (n) => Math.max(0, back(ch(n))), 1)} ${A('opacity', (n) => (ch(n) > 0.01 ? 1 : 0), 1)}`,
  );
  L(6, '</Group>');
  L(6, `<Group id="field" w={${num(room)}} h={30}>`);
  for (const [id, text, color, shown] of [
    ['placeholder', s('placeholder'), '#a0a4ad', (n: number) => (ty(n) > 0 ? 0 : 1)],
    ['typing', note.join(''), '#1b1d1f', (n: number) => (ty(n) > 0 ? 1 : 0)],
  ] as const) {
    L(7, `<Row id=${str(id)} x={${num(room / 2)}} y={15} w={${num(room)}} h={30} clip ${A('opacity', shown, 1)}>`);
    const typed = id === 'typing' ? ` ${A('typed', (n) => Math.round(note.length * ty(n)), note.length)}` : '';
    L(8, `<Text id="words" text=${str(text)} font="Inter" size={21} color=${str(color)}${typed} />`);
    L(7, '</Row>');
  }
  L(6, '</Group>');
  L(5, '</Row>');
  L(5, `<Row id="send" w={50} h={50} radius={25} fill="#1b1d1f" justify="center" ${A('opacity', (n) => (ty(n) > 0 ? 1 : 0.35), 1)}>`);
  L(6, `<Text id="arrow" text="↑" font="Inter" size={24} weight={700} color="#fff" />`);
  L(5, '</Row>');
  L(4, '</Row>');
  L(3, '</Group>');
  L(2, '</Row>');
  L(2, `<Rect id="hairline" x={810} y={${num(H / 2)}} w={1622} h={${num(H + 2)}} radius={23} stroke="rgba(20, 24, 40, 0.07)" strokeWidth={1} />`);
  // the pointer, its tip at (curX, curY) of the window, pressing in about 15% 10% of its 46 px
  const pr = (n: number) => clamp(Number(a(n, 'press')) || 0);
  const cx = (n: number) => Number(a(n, 'curX') ?? -1);
  L(
    2,
    `<Group id="pointer" ${A('x', (n) => cx(n) * 1620)} ${A('y', (n) => Number(a(n, 'curY') ?? 0) * H)} ${A('opacity', (n) => (a(n, 'curX') == null || cx(n) < 0 ? 0 : 1), 1)}>`,
  );
  L(3, `<Group id="press" x={6.9} y={4.6} ${A('scale', (n) => ((1 - 0.18 * pr(n)) * 46) / 24)}>`);
  L(
    4,
    `<Path id="arrow" x={-3.6} y={-2.4} d="M4 2.5 L4 19 L8.6 14.8 L11.6 21.4 L14.4 20.2 L11.5 13.7 L17.6 13.4 Z" fill="#000" stroke="#fff" strokeWidth={1.6} />`,
  );
  L(3, '</Group>');
  L(2, '</Group>');
  L(1, '</Group>');
  L(0, '</Group>');
}

/** A circle of radius r about (cx, cy) as a path, starting at its top and going clockwise (as a ring's progress). */
const circlePath = (cx: number, cy: number, r: number) => `M${cx} ${cy - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}`;

/**
 * A <studio-window> from basics, as its component.js draws it: a device seen from its top edge (a dark bezel round a
 * green screen) holding six reference pictures, each scanned in turn as `progress` goes 0 → 1, with a sweep, corner
 * brackets and chips of the colours and the design token found. The black island on top opens (`open`); with `call`
 * 1 it shows a film arriving (avatar, dismiss, accept), at work Kiko (who lands in it as `kiko` goes 0 → 1, `dent`
 * squashing the island) reads behind its glasses, with a label, the colours found so far and a progress ring.
 * The screen's linear gradient and the last picture's radial one are drawn as blurred glows over a flat fill.
 */
function studioWindow(w: Writer, l: CompiledLayer, depth: number, place: string[], P: (n: number) => Record<string, any>, n0: number, n1: number, t0: number) {
  const fps = w.c.meta.fps;
  const a = (n: number, k: string) => P(n)['attr:' + k] ?? (P(n).attrs as Record<string, unknown> | undefined)?.[k];
  const s = (k: string) => String(a(n0, k) ?? '');
  const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
  const back = (x: number) => {
    x = clamp(x);
    return 1 + 2.9 * (x - 1) ** 3 + 1.9 * (x - 1) ** 2;
  };
  const A = (name: string, f: (n: number) => number, fallback?: number) => attr(name, f, n0, n1, fps, t0, fallback) ?? '';
  const L = (d: number, line: string) => w.line(depth + d, line);
  const GREEN = '#3ddc84';
  const W = Number(P(n0).w) || 1200,
    H = Number(P(n0).h) || 900;
  const R = W * 0.165,
    PAD = W * 0.038;
  const SW = W - 2 * PAD,
    SH = H - PAD;
  const tl = (n: number) => n / fps - t0;
  const open = (n: number) => clamp(Number(a(n, 'open')) || 0, 0, 1.2);
  const ih = (n: number) => W * (0.05 + 0.14 * open(n)),
    iw = (n: number) => W * (0.2 + 0.65 * open(n));
  const dent = (n: number) => Number(a(n, 'dent')) || 0;
  const kv = (n: number) => clamp(Number(a(n, 'kiko')) || 0),
    call = (n: number) => clamp(Number(a(n, 'call')) || 0);
  const show = (n: number) => clamp((open(n) - 0.8) / 0.2);
  const prog = (n: number) => clamp(Number(a(n, 'progress')) || 0);
  const busy = (n: number) => kv(n) * (1 - call(n)) * (prog(n) < 1 ? 1 : 0);
  const SHOTS = 6;
  const found = (n: number, i: number) => back((prog(n) * SHOTS - i - 0.7) / 0.3);
  w.missing.push({ id: l.id, why: 'studio-window gradients drawn as glows' });

  L(0, `<Group id=${str(l.id)} ${place.join(' ')}>`);
  L(1, `<Group id="laid" x={${num(-W / 2)}} y={${num(-H / 2)}}>`);
  // the bezel, lit along its top edge
  const top = `radiusBottomLeft={0} radiusBottomRight={0}`;
  L(2, `<Rect id="rim" x={${num(W / 2)}} y={${num(H / 2)}} w={${num(W)}} h={${num(H)}} radius={${num(R)}} ${top} fill="#3a3c40" />`);
  L(2, `<Rect id="bezel" x={${num(W / 2)}} y={${num(H / 2 + 1)}} w={${num(W)}} h={${num(H - 2)}} radius={${num(R)}} ${top} fill="#1b1d1f" />`);
  L(2, `<Row id="screen" x={${num(W / 2)}} y={${num(PAD + SH / 2)}} w={${num(SW)}} h={${num(SH)}} radius={${num(R - PAD)}} ${top} fill="#19815c" clip>`);
  L(3, `<Group id="glass" w={${num(SW)}} h={${num(SH)}}>`);
  L(4, `<Ellipse id="light" x={0} y={0} w={${num(SW * 1.1)}} h={${num(SH * 0.9)}} fill="#1fa16c" blur={${num(SW * 0.12)}} />`);
  L(4, `<Ellipse id="shade" x={${num(SW)}} y={${num(SH)}} w={${num(SW * 1.1)}} h={${num(SH * 0.9)}} fill="#12684a" blur={${num(SW * 0.12)}} />`);

  // the pictures, three across
  const gx = W * 0.06,
    gy = W * 0.245,
    gap = W * 0.026;
  const cw = (SW - 2 * gx - 2 * gap) / 3,
    chh = (cw * 9) / 16;
  const fs = W * 0.019;
  type Shape = [number, number, number, number, string, number | 'pill' | 'top', string?];
  const PICTURES: Shape[][] = [
    [[0.44, 0.4, 0.12, 0.22, '#08090a', 0.3]],
    [
      [0.18, 0.3, 0.3, 0.1, '#08090a', 3],
      [0.52, 0.28, 0.22, 0.14, '#0f9d63', 'pill'],
      [0.44, 0.56, 0.12, 0.22, '#08090a', 0.3],
    ],
    [
      [0.24, 0.4, 0.52, 0.7, '#19815c', 'top'],
      [0.38, 0.46, 0.24, 0.09, '#000', 'pill'],
    ],
    [
      [0.14, 0.26, 0.56, 0.16, '#0f9d63', 'pill'],
      [0.14, 0.48, 0.46, 0.16, '#ececee', 'pill'],
      [0.48, 0.7, 0.38, 0.14, '#000', 'pill'],
    ],
    [
      [0.22, 0.24, 0.56, 0.56, '#fff', 6, '#e3e5ea'],
      [0.28, 0.34, 0.3, 0.06, '#d5d6d7', 3],
    ],
    [[0.3, 0.44, 0.4, 0.1, '#fff', 3]],
  ];
  const PAL = [
    ['#f7f8fd', '#08090a', '#c9cbd3'],
    ['#0f9d63', '#08090a', '#f7f8fd'],
    ['#19815c', '#000000', '#f7f8fd'],
    ['#0f9d63', '#ececee', '#000000'],
    ['#ffffff', '#d5d6d7', '#e3e5ea'],
    ['#010d06', '#0b5a38', '#ffffff'],
  ];
  const tokens = s('tokens').split('|');
  PICTURES.forEach((shapes, i) => {
    const x = gx + (i % 3) * (cw + gap),
      y = gy + Math.floor(i / 3) * (chh + gap);
    const d = (n: number) => prog(n) * SHOTS - i;
    const scan = (n: number) => clamp(d(n) / 0.75);
    L(
      4,
      `<Row id=${str(`shot${i}`)} x={${num(x + cw / 2)}} y={${num(y + chh / 2)}} w={${num(cw)}} h={${num(chh)}} radius={${num(cw * 0.08)}} fill="#f7f8fd" clip>`,
    );
    L(5, `<Group id="picture" w={${num(cw)}} h={${num(chh)}}>`);
    if (i === 5) {
      L(6, `<Rect id="night" x={${num(cw / 2)}} y={${num(chh / 2)}} w={${num(cw)}} h={${num(chh)}} fill="#010d06" />`);
      L(6, `<Ellipse id="glow" x={0} y={${num(chh)}} w={${num(cw * 0.9)}} h={${num(chh * 1.3)}} fill="#0b5a38" blur={${num(chh * 0.2)}} />`);
    }
    shapes.forEach(([sx, sy, sw, sh, fill, r, ring], j) => {
      const bw = sw * cw,
        bh = sh * chh;
      const radius =
        r === 'pill'
          ? `radius={${num(bh / 2)}}`
          : r === 'top'
            ? `radius={${num(bw * 0.14)}} radiusBottomLeft={0} radiusBottomRight={0}`
            : `radius={${num(r < 1 ? Math.min(bw, bh) * r : r)}}`;
      L(
        6,
        `<Rect id=${str(`s${j}`)} x={${num(sx * cw + bw / 2)}} y={${num(sy * chh + bh / 2)}} w={${num(bw)}} h={${num(bh)}} ${radius} fill=${str(fill)}${ring ? ` stroke=${str(ring)} strokeWidth={1}` : ''} />`,
      );
    });
    // the part not yet scanned, dimmed; the sweep and its glow
    const dimH = (n: number) => chh * (1 - scan(n));
    L(6, `<Rect id="dim" x={${num(cw / 2)}} ${A('y', (n) => chh - dimH(n) / 2)} w={${num(cw)}} ${A('h', dimH)} fill="rgba(18, 40, 30, 0.5)" />`);
    const sweep = (n: number) => (scan(n) > 0 && scan(n) < 1 ? 1 : 0);
    L(
      6,
      `<Rect id="glow" x={${num(cw / 2)}} ${A('y', (n) => scan(n) * chh)} w={${num(cw + 8)}} h={11} fill="rgba(61, 220, 132, 0.7)" blur={7} ${A('opacity', sweep, 1)} />`,
    );
    L(6, `<Rect id="sweep" x={${num(cw / 2)}} ${A('y', (n) => scan(n) * chh)} w={${num(cw)}} h={3} fill=${str(GREEN)} ${A('opacity', sweep, 1)} />`);
    // corner brackets: the outline of a rounded box, shown only near its corners
    const on = (n: number) => (d(n) > 0 && d(n) < 0.95 ? Math.min(1, d(n) / 0.08, (0.95 - d(n)) / 0.15) : 0);
    const bx = cw * 0.86,
      by = chh * 0.86;
    L(6, `<Group id="brackets" x={${num(cw / 2)}} y={${num(chh / 2)}} ${A('scale', (n) => 1.06 - 0.06 * clamp(d(n) / 0.2), 1)} ${A('opacity', on, 1)}>`);
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ].forEach(([qx, qy], k) => {
      const kw = bx * 0.22,
        kh = by * 0.3;
      const ox = -bx / 2 + qx! * (bx - kw),
        oy = -by / 2 + qy! * (by - kh);
      L(7, `<Group id=${str(`corner${k}`)} x={${num(ox)}} y={${num(oy)}} w={${num(kw)}} h={${num(kh)}} clip>`);
      L(
        8,
        `<Rect id="edge" x={${num(bx / 2 - qx! * (bx - kw))}} y={${num(by / 2 - qy! * (by - kh))}} w={${num(bx)}} h={${num(by)}} radius={10} stroke=${str(GREEN)} strokeWidth={3} />`,
      );
      L(7, '</Group>');
    });
    L(6, '</Group>');
    // the chips found in it, popping in one after another
    L(
      6,
      `<Row id="corner" x={${num(cw / 2)}} y={${num(chh / 2)}} w={${num(cw)}} h={${num(chh)}} paddingLeft={${num(cw * 0.05)}} paddingTop={${num(chh * 0.07)}} align="start">`,
    );
    L(6, `<Column id="chips" gap={${num(fs * 0.45)}} align="start">`);
    const kinds: string[] = ['palette'];
    if (tokens[i]) kinds.push('token');
    kinds.forEach((kind, j) => {
      const v = (n: number) => back((d(n) - 0.7 - j * 0.12) / 0.3);
      L(
        7,
        `<Row id=${str(kind)} h={${num(fs * 2)}} radius={${num(fs)}} paddingLeft={${num(fs * (j ? 0.75 : 0.5))}} paddingRight={${num(fs * 0.75)}} gap={${num(fs * 0.45)}} fill="rgba(255, 255, 255, 0.94)" originX={0} ${A('scale', (n) => Math.max(0, v(n)), 1)} ${A('opacity', (n) => clamp(v(n) * 2), 1)}>`,
      );
      if (kind === 'palette') {
        L(8, `<Row id="dots" gap={${num(-fs * 0.3)}}>`);
        PAL[i]!.forEach((c, k) =>
          L(9, `<Ellipse id=${str(`dot${k}`)} w={${num(fs * 0.95)}} h={${num(fs * 0.95)}} fill=${str(c)} stroke="rgba(27, 29, 31, 0.35)" strokeWidth={1} />`),
        );
        L(8, '</Row>');
        L(8, `<Text id="label" text=${str(s('paletteLabel'))} font="Inter" size={${num(fs)}} weight={600} color="#1b1d1f" />`);
      } else L(8, `<Text id="token" text=${str(tokens[i]!)} font="Inter" size={${num(fs)}} weight={600} color="#1b1d1f" />`);
      L(7, '</Row>');
    });
    L(6, '</Column>');
    L(6, '</Row>');
    L(5, '</Group>');
    L(4, '</Row>');
  });

  // the status bar, until the island opens over it
  L(
    4,
    `<Row id="status" x={${num(SW / 2)}} y={${num(W * 0.03 + W * 0.012)}} w={${num(SW)}} paddingX={${num(W * 0.1)}} justify="between" ${A('opacity', (n) => 1 - show(n), 1)}>`,
  );
  L(5, `<Text id="clock" text="9:41" font="Inter" size={${num(W * 0.02)}} weight={600} color="#fff" />`);
  L(5, `<Text id="signal" text="●●● ▮" font="Inter" size={${num(W * 0.02)}} weight={600} color="#fff" />`);
  L(4, '</Row>');

  // the island: pushed down and squashed as Kiko lands in it
  const ty = (n: number) => W * 0.02 + dent(n) * ih(n) * 0.42;
  L(
    4,
    `<Row id="island" x={${num(SW / 2)}} ${A('y', (n) => ty(n) + ih(n) / 2)} ${A('w', iw)} ${A('h', ih)} ${A('radius', (n) => ih(n) / 2)} ${A('paddingLeft', (n) => ih(n) * 0.15)} ${A('paddingRight', (n) => ih(n) * 0.2)} justify="between" fill="#000" clip originY={0} ${A('scaleX', (n) => 1 + 0.05 * dent(n), 1)} ${A('scaleY', (n) => 1 - 0.24 * dent(n), 1)}>`,
  );
  L(5, `<Row id="lead" ${A('gap', (n) => ih(n) * 0.08)}>`);
  // who: the film's avatar, or Kiko (busy at work: reading, blinking, bobbing, a ring turning round it)
  const kd = (n: number) => ih(n) * 0.7;
  L(6, `<Group id="who" ${A('w', kd)} ${A('h', kd)} ${A('opacity', (n) => Math.max(kv(n), show(n) * call(n)), 1)}>`);
  L(7, `<Group id="box" ${A('scale', (n) => kd(n) / 100)}>`);
  L(
    8,
    `<Path id="spin" x={50} y={50} d=${str(circlePath(0, 0, 48 * 1.24))} stroke=${str(GREEN)} strokeWidth={${num(3.2 * 1.24)}} trimEnd={0.22} ${A('rotate', (n) => tl(n) * 300)} ${A('opacity', busy, 1)} />`,
  );
  L(8, `<Group id="film" ${A('opacity', (n) => 1 - kv(n), 1)}>`);
  L(9, `<Ellipse id="disc" x={50} y={50} w={100} h={100} fill="#8e8e93" />`);
  L(9, `<Rect id="frame" x={50} y={50} w={46} h={34} radius={6} fill="#d1d1d6" />`);
  L(9, `<Path id="play" d="M45 42 L58 50 L45 58 Z" fill="#8e8e93" />`);
  L(8, '</Group>');
  L(8, `<Group id="kiko" x={50} y={50} ${A('scale', (n) => 0.4 + 0.6 * kv(n), 1)} ${A('opacity', kv, 1)}>`);
  L(9, `<Ellipse id="disc" w={100} h={100} fill="#fff" />`);
  const bob = (n: number) => busy(n) * 2.2 * Math.sin(tl(n) * 6);
  L(9, `<Group id="body" x={-50} ${A('y', (n) => -50 + bob(n), -50)}>`);
  L(10, `<Ellipse id="head" x={50} y={58} w={60} h={60} fill="#000" />`);
  const look = (n: number) => {
    const rd = (tl(n) * 1.25) % 1;
    return rd < 0.8 ? -1 + 2 * (rd / 0.8) : 1 - 2 * ((rd - 0.8) / 0.2);
  };
  const blink = (n: number) => (busy(n) && tl(n) % 1.7 < 0.1 ? 0.15 : 1);
  L(10, `<Group id="eyes" ${A('x', (n) => look(n) * 6 * busy(n), 0)} ${A('y', (n) => -2 * busy(n), 0)}>`);
  for (const [k, ex] of [
    [0, 42],
    [1, 58],
  ] as const)
    L(11, `<Rect id=${str(`eye${k}`)} x={${ex}} y={59.5} w={7} ${A('h', (n) => 15 * blink(n), 15)} radius={3.5} fill="#fff" />`);
  L(10, '</Group>');
  const glint = (n: number) => 3.2 + busy(n) * 1.2 * (0.5 + 0.5 * Math.sin(tl(n) * 9));
  for (const [k, gx2] of [
    [0, 39.5],
    [1, 60.5],
  ] as const)
    L(
      10,
      `<Rect id=${str(`lens${k}`)} x={${gx2}} y={59} ${A('w', (n) => 21 + glint(n))} ${A('h', (n) => 23 + glint(n))} radius={7.6} stroke=${str(GREEN)} ${A('strokeWidth', glint)} />`,
    );
  L(10, `<Path id="arms" d="M29 54 L21 52.5 M71 54 L79 52.5" stroke=${str(GREEN)} ${A('strokeWidth', glint)} />`);
  L(9, '</Group>');
  L(8, '</Group>');
  L(7, '</Group>');
  L(6, '</Group>');
  // what it says: the call's words, or the work's
  const fsI = (n: number) => Math.max(24, ih(n) * 0.19);
  const label = Math.max(guessWidth(s('callLabel'), 51), guessWidth(s('label'), 51), guessWidth(s('callSub'), 41), guessWidth(s('sub'), 41));
  const lineH = (n: number) => fsI(n) * 1.25 + Math.max(20, fsI(n) * 0.8) * 1.25;
  L(6, `<Group id="words" w={${num(label)}} ${A('h', lineH)} ${A('opacity', show, 1)}>`);
  for (const [id, sub, main, when] of [
    ['call', 'callSub', 'callLabel', (n: number) => (call(n) > 0.5 ? 1 : 0)],
    ['work', 'sub', 'label', (n: number) => (call(n) > 0.5 ? 0 : 1)],
  ] as const) {
    L(7, `<Row id=${str(id)} x={${num(label / 2)}} ${A('y', (n) => lineH(n) / 2)} w={${num(label)}} ${A('opacity', when, 1)}>`);
    L(8, `<Column id="lines" align="start">`);
    L(9, `<Text id="small" text=${str(s(sub))} font="Inter" ${A('size', (n) => Math.max(20, fsI(n) * 0.8))} weight={400} color="#8e8e93" />`);
    L(9, `<Text id="big" text=${str(s(main))} font="Inter" ${A('size', fsI)} weight={400} color="#fff" />`);
    L(8, '</Column>');
    L(7, '</Row>');
  }
  L(6, '</Group>');
  L(5, '</Row>');
  // the right: the colours found so far and the ring (at work), or dismiss and accept (a call)
  L(5, `<Row id="end" ${A('gap', (n) => ih(n) * 0.14)}>`);
  L(6, `<Row id="found" ${A('opacity', (n) => show(n) * (1 - call(n)), 1)}>`);
  for (let i = 0; i < SHOTS; i++) {
    const dd = (n: number) => ih(n) * 0.2 * Math.max(0, found(n, i));
    L(
      7,
      `<Ellipse id=${str(`c${i}`)} ${A('w', dd)} ${A('h', dd)} ${i ? A('x', (n) => -ih(n) * 0.2 * 0.22 * clamp(found(n, i)) * i, 0) : ''} fill=${str(PAL[i]![0]!)} stroke="rgba(255, 255, 255, 0.35)" strokeWidth={1} ${A('opacity', (n) => clamp(found(n, i) * 3), 1)} />`,
    );
  }
  L(6, '</Row>');
  const rd = (n: number) => (call(n) >= 1 ? 0 : ih(n) * 0.55);
  L(6, `<Group id="ring" ${A('w', rd)} ${A('h', rd)} ${A('opacity', (n) => show(n) * (1 - call(n)), 1)}>`);
  L(7, `<Group id="box" ${A('scale', (n) => rd(n) / 100)}>`);
  L(8, `<Path id="track" d=${str(circlePath(50, 50, 46))} stroke="rgba(255, 255, 255, 0.16)" strokeWidth={8} />`);
  L(
    8,
    `<Path id="done" d=${str(circlePath(50, 50, 46))} stroke=${str(GREEN)} strokeWidth={8} ${A('trimEnd', prog, 1)} ${A('opacity', (n) => (prog(n) > 0 ? 1 : 0), 1)} />`,
  );
  L(7, '</Group>');
  const pct = a(n0, 'percent') !== false;
  if (pct)
    L(
      7,
      `<Text id="percent" ${A('x', (n) => rd(n) / 2)} ${A('y', (n) => rd(n) / 2)} text="{}%" ${A('value', (n) => Math.round(prog(n) * 100))} font="Inter" ${A('size', (n) => ih(n) * 0.15)} weight={600} color="#fff" ${A('opacity', (n) => (prog(n) >= 1 ? 0 : 1), 1)} />`,
    );
  L(
    7,
    `<Text id="tick" ${A('x', (n) => rd(n) / 2)} ${A('y', (n) => rd(n) / 2)} text="✓" font="Inter" ${A('size', (n) => ih(n) * 0.24)} weight={600} color=${str(GREEN)} ${A('opacity', (n) => (prog(n) >= 1 ? 1 : 0), 1)} />`,
  );
  L(6, '</Group>');
  const bd = (n: number) => (call(n) > 0 ? ih(n) * 0.55 : 0);
  L(6, `<Row id="answer" ${A('gap', (n) => ih(n) * 0.14)} ${A('opacity', (n) => show(n) * call(n), 1)}>`);
  for (const [id, bg, d] of [
    ['dismiss', '#ff3b30', 'M36 36 L64 64 M64 36 L36 64'],
    ['accept', '#34c759', 'M32 51 L45 64 L69 38'],
  ] as const) {
    L(7, `<Group id=${str(id)} ${A('w', bd)} ${A('h', bd)}>`);
    L(8, `<Group id="box" ${A('scale', (n) => bd(n) / 100)}>`);
    L(9, `<Ellipse id="disc" x={50} y={50} w={100} h={100} fill=${str(bg)} />`);
    L(9, `<Path id="mark" d=${str(d)} stroke="#fff" strokeWidth={9} />`);
    L(8, '</Group>');
    L(7, '</Group>');
  }
  L(6, '</Row>');
  L(5, '</Row>');
  L(4, '</Row>');
  L(3, '</Group>');
  L(2, '</Row>');
  L(1, '</Group>');
  L(0, '</Group>');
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
