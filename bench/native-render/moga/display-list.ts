// The seam between MOGA's document and a native painter: a composition, compiled by MOGA's own core, read at a frame
// into a flat list of draw ops in world pixels. The core decides every value (keyframes, eases, tokens, groups); the
// painter only draws. What a tracer does not cover yet is listed in `skipped`, so a parity check knows what to mask.
//   node display-list.ts <project dir> <composition> <from frame> <to frame>   → one JSON line per frame on stdout
import { Project } from '../../../ops/project.ts';
import { clamp, groupsAt, layerLive, layerProps, MOTION_DEFAULTS, resolve, typeTimes, TYPE_FADE_FRAMES, unitDelays } from '../../../core/core.ts';
import { typedText } from '../../../runtime/typing.ts';
import { propsOf } from '../../../runtime/props.ts';
import { kindPath } from '../../../core/shapes.ts';
import type { Compiled, CompiledGroup, CompiledLayer } from '../../../core/types.ts';

export type Op =
  | { k: 'fill'; color: string }
  | {
      k: 'box';
      clip?: Clip;
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rotate: number;
      scale: number;
      opacity: number;
      fill?: string;
      radius: number;
      stroke?: string;
      strokeWidth: number;
      shadow: boolean;
    }
  | {
      k: 'path';
      clip?: Clip;
      draw?: number;
      drawStart?: number;
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      rotate: number;
      scale: number;
      opacity: number;
      d: string;
      fill?: string;
      stroke?: string;
      strokeWidth: number;
    }
  | {
      k: 'text';
      clip?: Clip;
      id: string;
      x: number;
      y: number;
      rotate: number;
      scale: number;
      opacity: number;
      /** a CSS font-family list, as the stage sets it */
      family: string[];
      fontSize: number;
      fontWeight: number;
      color: string;
      align: string;
      /** the box's width (0: as wide as its text) and whether its lines wrap in it */
      w: number;
      wrap: boolean;
      letterSpacing: number;
      spans: Span[];
    };
/** A piece of a text's line, in order: plain text, a unit entering on its own (split, typing), the untyped rest that
 * only keeps its space (hide), or the caret (an inline block 0.07em wide, 1em tall). */
export type Span = { t: string; o?: number; dy?: number; sc?: number; wt?: number; unit?: boolean; hide?: boolean; caret?: boolean };
/** A world-space rounded box the element shows only inside (clipX, clipY: its centre; clipW, clipH, clipR). */
export type Clip = { x: number; y: number; w: number; h: number; r: number };
export type Frame = { frame: number; width: number; height: number; ops: Op[]; skipped: { id: string; type: string }[] };

// the stage's families (runtime/runtime.ts FONTS; the body's own for sans)
const FONTS: Record<string, string[]> = {
  sans: ['Roboto', 'Noto Sans SC'],
  serif: ['Noto Serif', 'Noto Sans SC'],
  mono: ['JetBrains Mono', 'Noto Sans SC'],
  flex: ['Google Sans Flex Variable', 'Noto Sans SC'],
};
const units = (text: string, by: string) => (by === 'word' ? text.split(/(\s+)/).filter((u) => u !== '') : Array.from(text));

/** A text's line as the stage builds it at lt (runtime/runtime.ts paintLayer, runtime/typing.ts paintTyping). */
function spansOf(l: CompiledLayer, p: Record<string, any>, lt: number, c: Compiled, theme: string): Span[] {
  const full = String(p.text ?? '');
  const g = Array.from(full);
  if (l.typing) {
    const at = typeTimes(full, l.typing, c.meta.fps);
    const out: Span[] = [];
    let shown = 0;
    g.forEach((ch, i) => {
      if (lt < at[i]!) return;
      shown = i + 1;
      const a = clamp(((lt - at[i]!) * c.meta.fps) / TYPE_FADE_FRAMES);
      out.push(a >= 1 ? { t: ch } : { t: ch, o: Math.max(a, 0.15) });
    });
    const typing = shown > 0 && lt < at[g.length - 1]! + 2 / c.meta.fps;
    if (p.caret) out.push({ t: '', caret: true, o: typing || Math.floor(lt * 2) % 2 === 0 ? 1 : 0 });
    if (p.hold === true && shown < g.length) out.push({ t: g.slice(shown).join(''), hide: true });
    return out;
  }
  if (p.split && !p.caret && p.typed === undefined) {
    const us = units(full, String(l.props.split));
    const n = us.filter((u) => !/^\s+$/.test(u)).length;
    const delays = unitDelays(l.props, n, c.tokens);
    let i = 0;
    return us.map((u) => {
      if (/^\s+$/.test(u)) return { t: u };
      const q = layerProps(l, lt - delays[i++]!, c, theme);
      const v = (k: string) => (q[k] === undefined ? MOTION_DEFAULTS[k]! : Number(q[k]));
      return {
        t: u,
        unit: true,
        o: clamp(v('char:opacity')),
        dy: v('char:y'),
        sc: v('char:scale'),
        wt: q['char:fontWeight'] === undefined ? undefined : Number(q['char:fontWeight']),
      };
    });
  }
  if (p.caret || p.typed !== undefined) {
    const shown = typedText(full, p.typed);
    const typing = shown.length < full.length && shown.length > 0;
    const out: Span[] = [{ t: shown }];
    if (p.caret) out.push({ t: '', caret: true, o: typing || Math.floor(lt * 2) % 2 === 0 ? 1 : 0 });
    if (p.typed !== undefined && p.hold === true) out.push({ t: full.slice(shown.length), hide: true });
    return out;
  }
  return [{ t: full }];
}

const none = (c: unknown) => !c || c === 'none' || c === 'transparent';

export function frameAt(c: Compiled, frame: number, theme = c.meta.theme || 'light'): Frame {
  const t = frame / c.meta.fps;
  const ops: Op[] = [],
    skipped: Frame['skipped'] = [];
  const bg = resolve(c.meta.background, c.tokens, theme);
  if (!none(bg)) ops.push({ k: 'fill', color: String(bg) });
  const live = groupsAt(c, t);
  const byId = new Map(live.map((l) => [l.group.id, l]));
  const paintGroup = (g: CompiledGroup) => {
    if (!none(g.background) && g.parent !== null) ops.push({ k: 'fill', color: String(resolve(g.background, c.tokens, theme)) });
    for (const ch of g.children) {
      if (ch.group) {
        const sub = byId.get(ch.group);
        if (sub) paintGroup(sub.group);
        continue;
      }
      const l = g.layers.find((x) => x.id === ch.layer) as CompiledLayer | undefined;
      if (!l || !layerLive(l, g, t)) continue;
      paintLayer(l, t - l.start);
    }
  };
  const paintLayer = (l: CompiledLayer, lt: number) => {
    const p = propsOf(l, lt, c, theme);
    const bob = l.idle ? Math.sin(lt * Math.PI * 2 * 0.3 + l.id.length) * 6 : 0;
    const base = {
      id: l.id,
      x: +p.x || 0,
      y: (+p.y || 0) + bob,
      w: +p.w || 0,
      h: +p.h || 0,
      rotate: +p.rotate || 0,
      scale: p.scale ?? 1,
      opacity: Math.min(1, Math.max(0, p.opacity ?? 1)),
    };
    if (base.opacity <= 0) return;
    const clip = p.clipW && p.clipH ? { clip: { x: +p.clipX || 0, y: +p.clipY || 0, w: +p.clipW, h: +p.clipH, r: +p.clipR || 0 } } : {};
    if (l.type === 'shape' || l.type === 'rect') {
      const d = kindPath(p, base.w, base.h) ?? (typeof p.d === 'string' ? p.d : null);
      if (d)
        ops.push({
          k: 'path',
          ...base,
          ...clip,
          d,
          draw: p.draw === undefined ? undefined : +p.draw,
          drawStart: +p.drawStart || 0,
          fill: none(p.fill) ? undefined : p.fill,
          stroke: none(p.stroke) ? undefined : p.stroke,
          strokeWidth: p.strokeWidth ?? 8,
        });
      else
        ops.push({
          k: 'box',
          ...base,
          ...clip,
          fill: none(p.fill) ? undefined : p.fill,
          radius: +p.radius || 0,
          stroke: none(p.stroke) ? undefined : p.stroke,
          strokeWidth: p.strokeWidth ?? 2,
          shadow: !!p.shadow,
        });
      return;
    }
    if (l.type === 'text') {
      const font = String(p.font || 'sans');
      const { w, h: _h, ...at } = base;
      ops.push({
        k: 'text',
        ...at,
        ...clip,
        family: FONTS[font] ?? [font.replace(/"/g, ''), 'Noto Sans SC'],
        fontSize: +p.fontSize || 16,
        fontWeight: +p.fontWeight || 700,
        color: String(p.color ?? '#000'),
        align: p.align || 'center',
        w,
        wrap: !!w && !!p.wrap,
        letterSpacing: p.letterSpacing !== undefined ? +p.letterSpacing : -0.01,
        spans: spansOf(l, p, lt, c, theme),
      });
      return;
    }
    skipped.push({ id: l.id, type: l.type });
  };
  const root = live.find((l) => l.group.parent === null);
  if (root) paintGroup(root.group);
  return { frame, width: c.meta.width, height: c.meta.height, ops, skipped };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir, composition, from = '0', to = from] = process.argv.slice(2);
  const c = new Project(dir!).compiled({ composition: composition! });
  for (let f = +from; f <= +to; f++) process.stdout.write(JSON.stringify(frameAt(c, f)) + '\n');
}
