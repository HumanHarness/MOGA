import { INTERPRETATION_IDS } from './colour-interpretations.ts';
import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { valueOf, type Value } from './tsx-values.ts';
import { pageValuesOf } from './page-values.ts';
import { resolvedSource } from './tsx-shared.ts';

import type { Input } from './tsx-tree.ts';
export type { Definition, Definitions } from './tsx-tree.ts';
// Only literals from the static declaration. Never evaluate a project's JavaScript.
export function declarations(tree: TsxTree): Record<string, Input> {
  const t = tree.tops.find((t) => t.id === 'export:params');
  if (!t) return {};
  const src = t.src.replace(/^[^=]*=/, '').replace(/;\s*$/, '');
  return Object.fromEntries(
    Object.entries(literals<Input>(src)).filter(([, x]) => x && ['number', 'boolean', 'string', 'layout', 'list', 'color'].includes(x.type)),
  );
}
function literals<T>(src: string): Record<string, T> {
  const json = src.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[A-Za-z_$][\w$]*(?=\s*:)|,(?=\s*[}\]])/g, (m) => {
    if (m.startsWith('"')) return m;
    if (m.startsWith("'")) return '"' + m.slice(1, -1).replace(/\\'|\\.|"/g, (ch) => (ch === "\\'" ? "'" : ch === '"' ? '\\"' : ch)) + '"';
    return m.startsWith('/') || m === ',' ? '' : JSON.stringify(m);
  });
  try {
    const value = JSON.parse(json);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export const controlTypes = ['number', 'boolean', 'color', 'point2', 'point3', 'choice', 'element'] as const;
export type RigControl = {
  type: (typeof controlTypes)[number];
  default: string | number | boolean | number[];
  group?: string;
  id?: string;
  min?: number;
  max?: number;
  options?: string[];
};
export function rigControls(el: TsxEl): Record<string, RigControl> {
  if (el.tag !== 'Null' || !el.attrs.controls) return {};
  return Object.fromEntries(Object.entries(literals<RigControl>(el.attrs.controls.slice(1, -1))).filter(([, d]) => d && controlTypes.includes(d.type)));
}
/** An element's attributes as an instance reads them: a shared value it names (core/tsx-shared.ts) read where it is
 * written, a rig's controls and a composition's inputs at their defaults when unset. */
export function instanceAttrs(el: TsxEl, tree?: TsxTree) {
  const attrs = { ...el.attrs };
  if (tree) for (const [k, src] of Object.entries(attrs)) attrs[k] = resolvedSource(tree, src)!;
  if (el.tag === 'Null') {
    delete attrs.controls;
    for (const [key, d] of Object.entries(rigControls(el)))
      attrs[key] ??= typeof d.default === 'string' ? JSON.stringify(d.default) : '{' + JSON.stringify(d.default) + '}';
  }
  for (const [key, d] of Object.entries(tree?.definitions?.[el.tag]?.inputs ?? {})) {
    if (key in attrs || d.type === 'list') continue;
    if (d.type === 'layout') {
      attrs[key] = '';
      continue;
    }
    const v = d.default ?? (d.type === 'boolean' ? false : d.type === 'number' ? 0 : d.type === 'color' ? 'transparent' : '');
    attrs[key] = typeof v === 'string' ? JSON.stringify(v) : '{' + String(v) + '}';
  }
  return attrs;
}
export function resting(v: Value) {
  return v.kind === 'number'
    ? v.n
    : v.kind === 'switch'
      ? v.on
      : v.kind === 'text'
        ? v.text
        : v.kind === 'color'
          ? v.color
          : v.kind === 'keys'
            ? v.stops[0]?.value
            : undefined;
}
/** Values the source node draws before a layer has any explicit override. */
export function layerLogAttrs(el: TsxEl): Record<string, string> {
  return el.tag === 'Video' || el.tag === 'Image'
    ? { logEnabled: el.attrs.logEnabled ?? '{true}', logPreset: el.attrs.logPreset ?? '"inherit"', logStrength: el.attrs.logStrength ?? '{100}' }
    : {};
}
/** The colour space transform's fixed node, after the Log node: its values before the layer sets any. */
export function layerCstAttrs(el: TsxEl): Record<string, string> {
  return el.tag === 'Video' || el.tag === 'Image'
    ? {
        cstEnabled: el.attrs.cstEnabled ?? '{true}',
        cstSource: el.attrs.cstSource ?? '"working"',
        cstTarget: el.attrs.cstTarget ?? '"working"',
        cstStrength: el.attrs.cstStrength ?? '{100}',
      }
    : {};
}
/** A colour space transform's built-in ends (engine/format `CST_SPACES`); a project's configuration adds `ocio:<name>`. */
export const CST_SPACES = ['working', ...INTERPRETATION_IDS];
export const choices: Record<string, string[]> = {
  logPreset: ['inherit', ...INTERPRETATION_IDS],
  cstSource: CST_SPACES,
  cstTarget: CST_SPACES,
  align: ['left', 'center', 'right'],
  fit: ['cover', 'contain', 'fill', 'none', 'scale-down'],
  // engine/format BLENDS, in its order (test/tsx-inputs-choices.test.ts holds them together)
  blend: [
    'normal',
    'multiply',
    'screen',
    'add',
    'overlay',
    'softLight',
    'difference',
    'exclusion',
    'darken',
    'lighten',
    'colorDodge',
    'colorBurn',
    'hardLight',
    'subtract',
    'divide',
    'hue',
    'saturation',
    'color',
    'luminosity',
  ],
  // a clip at another speed: its pitch kept (time stretched) or moved with its speed (docs/decisions/media.md#speed)
  pitch: ['keep', 'shift'],
};
/** Choices written once, never keyed: a sound's pitch is the same all along it (engine/format `PITCHES`). */
const unkeyed: Record<string, string[]> = { Video: ['pitch'], Audio: ['pitch'] };
export const keyable = (tag: string, attr: string) => !unkeyed[tag]?.includes(attr);
export { isLifeCurve } from './keyframe-domain.ts';
const fixed: Record<string, string[]> = {
  Camera: ['shutter', 'orient'],
  Audio: ['offset', 'fadeIn', 'fadeOut'],
  Shader: ['resolution'],
  // a Noise's speed and rate are one value: its pattern at t is the value times t, so a key would jump
  Noise: ['type', 'color', 'seed', 'resolution', 'speed', 'rate'],
  // a clip's and a group's speed are keyed (their source time is its integral: docs/decisions/media.md#speed)
  Video: ['offset', 'fadeIn', 'fadeOut'],
  Html: ['offset'],
  Track: ['volume'],
  Text: ['weight', 'stagger', 'staggerSeed', 'lineHeight', 'unitOriginY'],
  Layer: ['offset'],
  Emitter: ['seed'],
  Repeat: ['stagger'],
};
const colorNames = ['color', 'fill', 'stroke', 'gradientMap', 'markColor', 'markText'];
export const isDiscrete = (type: string) => type === 'text' || type === 'boolean' || type === 'choice';
/** A lens as px: a number, or "50mm" on a 36 mm film across the composition's width. */
export function lensPx(src: string | undefined, width: number): number | null {
  if (src === undefined) return 0;
  const v = valueOf(src);
  if (v.kind === 'number') return v.n;
  const mm = v.kind === 'text' ? /^\s*([\d.]+)\s*mm\s*$/.exec(v.text) : null;
  return mm ? +((width * Number(mm[1])) / 36).toFixed(4) : null;
}

export function trackKind(tree: TsxTree, el: TsxEl, attr: string, src: string) {
  const d = tree.definitions?.[el.tag]?.inputs?.[attr];
  const v = valueOf(src);
  if (v.kind === 'source' || v.kind === 'ref') return;
  const kind = rigControls(el)[attr]?.type;
  if (kind) return kind === 'number' || kind === 'boolean' || kind === 'color' ? kind : undefined;
  if (d) return d.type === 'list' || d.type === 'layout' ? undefined : d.type === 'string' ? 'text' : d.type;
  if (
    el.tag === 'Composition' ||
    ['id', 'threeD', 'fixed', 'motionBlur', 'motionBlurOff', 'miterLimit', 'duration', 'fps'].includes(attr) ||
    (el.tag !== 'Trim' && (attr === 'start' || attr === 'end')) ||
    fixed[el.tag]?.includes(attr)
  )
    return;
  if ((el.tag === 'Video' || el.tag === 'Image') && (attr === 'logEnabled' || attr === 'cstEnabled')) return 'boolean';
  if (el.tag === 'Camera' && attr === 'lens' && lensPx(src, 36) !== null) return 'number';
  if (el.tag === 'Text' && attr === 'text') return 'text';
  if (el.tag === 'Path' && attr === 'd') return 'text';
  if (
    (el.tag === 'Text' && attr === 'align') ||
    (['Video', 'Image'].includes(el.tag) && ['fit', 'logPreset', 'cstSource', 'cstTarget'].includes(attr)) ||
    attr === 'blend' ||
    (['Video', 'Audio'].includes(el.tag) && attr === 'pitch')
  )
    return 'choice';
  const declared = pageValuesOf(tree, el)?.[attr]?.type;
  if (declared) return declared;
  if (v.kind === 'number' || (v.kind === 'keys' && v.numeric)) return 'number';
  if (attr.startsWith('param:') && v.kind === 'text') return 'text';
  if (colorNames.includes(attr) || (((el.tag === 'Shader' && /^u[A-Z]/.test(attr)) || attr.startsWith('param:')) && v.kind !== 'switch')) return 'color';
  return;
}
