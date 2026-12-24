// Writes the @moga/m3e-ui layers (../*.tsx) from the stage's M3 Expressive code layers (packages/m3e/m3e-*): their
// sizes, colour roles and timings are read here from the stage's own tables (m3e.ts) and its icons (icons.ts), and
// each layer is laid out as the stage's DOM lays it out. Change the tables or the icons there and run this again
// (node engine/library/m3e-ui/generate/m3e-ui.ts).
//
// What the format has no way to say yet, each layer does with what it has: a colour that moves between two roles
// (the stage's color-mix) is the second colour laid over the first at that opacity (an icon's colour is mixed, as one copy of
// an icon is large); a shape chosen by name (a Lucide
// icon, an M3 shape) is one group a name, drawn only when named; the stage's state values (`pressed`, `selected`,
// `focused`, `typed` …) are keyframeable here as there, and below 0 they run on the layer's own clock, so the layer
// plays a short demo of itself where it is placed. `zoom` scales the whole layer (1 is the stage's dp size; 2 suits a
// 1080p film).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ICONS } from '../../../../packages/m3e/m3e-button/icons.ts';
import { SIZES } from '../../../../packages/m3e/m3e-button/m3e.ts';
import { shapePoints } from '../../../../examples/components/components/shape-beat/shapes.ts';

const OUT = path.join(import.meta.dirname, '..');
const FAST = '{md.sys.motion.spring.expressive.spatial.fast}';
const SPATIAL = '{md.sys.motion.spring.expressive.spatial.default}';
const EFFECTS = '{md.sys.motion.spring.expressive.effects.fast}';
const role = (r: string) => `'{md.sys.color.${r}}'`;

/** A value by the `size` parameter (xs … xl), from the stage's SIZES table. */
const bySize = (k: keyof (typeof SIZES)['s']) =>
  `(size === 'xs' ? ${SIZES.xs[k]} : size === 'm' ? ${SIZES.m[k]} : size === 'l' ? ${SIZES.l[k]} : size === 'xl' ? ${SIZES.xl[k]} : ${SIZES.s[k]})`;
/** The type size and weight of a type-scale role, by `size`. */
const TYPE: Record<string, [number, number]> = {
  'label-large': [14, 500],
  'title-medium': [16, 500],
  'headline-small': [24, 400],
  'headline-large': [32, 400],
};
const typeBySize = (i: 0 | 1) =>
  `(size === 'm' ? ${TYPE[SIZES.m.type]![i]} : size === 'l' ? ${TYPE[SIZES.l.type]![i]} : size === 'xl' ? ${TYPE[SIZES.xl.type]![i]} : ${TYPE[SIZES.s.type]![i]})`;

/** A choice by a string parameter: `cases` by value, the last entry the default. */
const choose = (param: string, cases: [string, string][], fallback: string) =>
  cases.reduceRight((rest, [v, x]) => `${param} === '${v}' ? ${x} : ${rest}`, fallback);

// ----- the Lucide icons, one shared layer -----
type Node = [string, Record<string, string>];
const n = (a: Record<string, string>, k: string) => Number(a[k] ?? 0);
/** A Lucide node as path data (24 × 24 box). */
function nodePath([tag, a]: Node): string {
  switch (tag) {
    case 'path':
      return a.d!;
    case 'circle': {
      const [cx, cy, r] = [n(a, 'cx'), n(a, 'cy'), n(a, 'r')];
      return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
    }
    case 'ellipse': {
      const [cx, cy, rx, ry] = [n(a, 'cx'), n(a, 'cy'), n(a, 'rx'), n(a, 'ry')];
      return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0Z`;
    }
    case 'line':
      return `M${n(a, 'x1')} ${n(a, 'y1')}L${n(a, 'x2')} ${n(a, 'y2')}`;
    case 'polyline':
    case 'polygon': {
      const p = a
        .points!.trim()
        .split(/[\s,]+/)
        .map(Number);
      let d = '';
      for (let i = 0; i + 1 < p.length; i += 2) d += `${i ? 'L' : 'M'}${p[i]} ${p[i + 1]}`;
      return d + (tag === 'polygon' ? 'Z' : '');
    }
    case 'rect': {
      const [x, y, w, h] = [n(a, 'x'), n(a, 'y'), n(a, 'width'), n(a, 'height')];
      const r = Math.min(n(a, 'rx') || n(a, 'ry'), w / 2, h / 2);
      if (!r) return `M${x} ${y}h${w}v${h}h${-w}Z`;
      return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
    }
  }
  throw new Error(`a Lucide ${tag} is not drawn here`);
}
/** Lucide icons the stage's own list names (its default rows) but its icons.ts lacks, so they drew nothing there. */
const EXTRA: Record<string, Node[]> = {
  compass: [
    ['path', { d: 'm16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z' }],
    ['circle', { cx: '12', cy: '12', r: '10' }],
  ],
  'flask-conical': [
    ['path', { d: 'M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2' }],
    ['path', { d: 'M6.453 15h11.094' }],
    ['path', { d: 'M8.5 2h7' }],
  ],
};
const icons = Object.entries({ ...(ICONS as Record<string, Node[]>), ...EXTRA });
/** An icon's number (1 …) from its name in \`param\`, -1 for one this list lacks (drawn as nothing): a layer hands this to <Icon index>, since an
 * instance's string attribute is written as a literal (a name chosen by the layer's own parameter cannot pass). */
const iconIndex = (param: string) => `(${icons.map(([k], j) => `${param} === '${k}' ? ${j + 1}`).join(' : ')} : -1)`;
const icon = `// <icon> (the stage's Lucide icons, packages/m3e/m3e-button/icons.ts), written by generate/m3e-ui.ts: a Lucide icon
// (lucide.dev, ISC licence) by name, a 24 × 24 stroke drawing scaled to \`size\`, centred where it is placed. The other
// M3 Expressive layers draw their icons with it; an unknown name draws nothing. A layer that
// picks the icon by its own parameter passes \`index\` (its number in this list, from 1) instead of the name. Names: ${icons.map(([k]) => k).join(', ')}.
// prettier-ignore
export const meta = {"preview":{"duration":2}};
export const params = {
  name: { type: 'string', default: 'heart', group: 'Icon' },
  index: { type: 'number', default: 0, min: 0, group: 'Icon' },
  size: { type: 'number', default: 96, min: 0, group: 'Icon' },
  color: { type: 'color', default: '{md.sys.color.on-surface}', group: 'Icon' },
  stroke: { type: 'number', default: 2, min: 0, group: 'Icon' },
};

export default () => (
  <Group id="icon" scale={size / 24}>
    <Group id="box" x={-12} y={-12}>
${icons
  .map(
    ([k, nodes], j) => `      <Group id="${k}" when={index !== 0 ? index === ${j + 1} : name === '${k}'}>
${nodes.map((nd, i) => `        <Path id="${k}-${i}" d="${nodePath(nd)}" fill="transparent" stroke={color} strokeWidth={stroke} lineCap="round" lineJoin="round" />`).join('\n')}
      </Group>`,
  )
  .join('\n')}
    </Group>
  </Group>
);
`;

// ----- buttons -----
type Colors = { bg: string; fg: string; border: string };
const C = (bg: string, fg: string, border = ''): Colors => ({ bg, fg, border });
/** The stage's buttonColors, unselected (`off`) and selected (`on`), as roles ('' for none). */
const OFF: Record<string, Colors> = {
  filled: C('primary', 'on-primary'),
  tonal: C('secondary-container', 'on-secondary-container'),
  outlined: C('', 'on-surface-variant', 'outline-variant'),
  elevated: C('surface-container-low', 'primary'),
  text: C('', 'primary'),
  standard: C('', 'on-surface-variant'),
};
const OFF_TOGGLE: Record<string, Colors> = { ...OFF, filled: C('surface-container', 'on-surface-variant') };
const ON: Record<string, Colors> = {
  filled: C('primary', 'on-primary'),
  tonal: C('secondary', 'on-secondary'),
  outlined: C('inverse-surface', 'inverse-on-surface', 'inverse-surface'),
  elevated: C('primary', 'on-primary'),
  text: C('', 'primary'),
  standard: C('', 'primary'),
};
const VARIANTS = ['filled', 'tonal', 'outlined', 'elevated', 'text', 'standard'];
/** A colour role by variant (the off table when the button is not a toggle), 'transparent' for none. */
const byVariant = (pick: (v: string) => string, fallback: string) =>
  choose(
    'variant',
    VARIANTS.filter((v) => v !== fallback).map((v) => [v, pick(v) ? role(pick(v)) : "'rgba(0, 0, 0, 0)'"]),
    pick(fallback) ? role(pick(fallback)) : "'rgba(0, 0, 0, 0)'",
  );
const offColour = (k: keyof Colors, def: string) => `toggle > 0.5 ? ${byVariant((v) => OFF_TOGGLE[v]![k], def)} : ${byVariant((v) => OFF[v]![k], def)}`;
const onColour = (k: keyof Colors, def: string) => byVariant((v) => ON[v]![k], def);

/** The states a button plays on its own clock: hovered at 0.6 s, pressed from 1.1 s to 1.4 s, toggled at 1.3 s. */
const buttonClock = `const hov = hovered >= 0 ? hovered : clamp(ease('${EFFECTS}', t - 0.6), 0, 1);
          const pr = pressed >= 0 ? pressed : clamp(ease('${FAST}', t - 1.1), 0, 1) * (1 - clamp(ease('${FAST}', t - 1.4), 0, 1));
          const sel = toggle > 0.5 ? (selected >= 0 ? selected : ease('${SPATIAL}', t - 1.3)) : 0;`;
/** \`sel\` of buttonClock as one expression, for a colour (a colour's expression has no \`const\`s). */
const SEL = `clamp(toggle > 0.5 ? (selected >= 0 ? selected : ease('${SPATIAL}', t - 1.3)) : 0, 0, 1)`;
const fnB = (body: string, ret: string) => `{(t) => {
          ${body}
          return ${ret};
        }}`;
const cornerOf = (h: string, sq: string, pressedR: string) =>
  `max(0, mix(mix(shape === 'square' ? ${sq} : ${h} / 2, shape === 'square' ? ${h} / 2 : ${sq}, sel), ${pressedR}, pr))`;

const buttonParams = (
  label: boolean,
) => `${label ? "  label: { type: 'string', default: 'Get started', group: 'Text', translate: true },\n" : ''}  icon: { type: 'string', default: '${label ? '' : 'heart'}', group: 'Text' },
  variant: { type: 'string', default: 'filled', group: 'Look' },
  size: { type: 'string', default: 's', group: 'Look' },
${label ? '' : "  width: { type: 'string', default: 'default', group: 'Look' },\n"}  shape: { type: 'string', default: 'round', group: 'Look' },
  toggle: { type: 'number', default: ${label ? 0 : 1}, min: 0, max: 1, group: 'State' },
  selected: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  pressed: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
${label ? "  hovered: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },\n" : "  hovered: { type: 'number', default: 0, min: -1, max: 1, group: 'State' },\n"}  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },`;

/** A button's face: its plate (off, then on over it at `sel`), outline, state layer, then its content. */
function buttonFace(width: string, content: (off: string, on: string, offOpacity: string, onOpacity: string, sel: string) => string) {
  const h = bySize('h');
  const r = cornerOf(h, bySize('square'), bySize('pressed'));
  return `    <Rect id="plate" w=${fnB(buttonClock, width)} h={${h}} radius=${fnB(buttonClock, r)} fill={${offColour('bg', 'filled')}} />
    <Rect id="plate-on" w=${fnB(buttonClock, width)} h={${h}} radius=${fnB(buttonClock, r)} fill={${onColour('bg', 'filled')}} opacity=${fnB(buttonClock, 'sel')} />
    <Rect
      id="outline"
      when={variant === 'outlined'}
      w=${fnB(buttonClock, width)}
      h={${h}}
      radius=${fnB(buttonClock, r)}
      fill="rgba(0, 0, 0, 0)"
      stroke={toggle > 0.5 ? '{md.sys.color.inverse-surface}' : '{md.sys.color.outline-variant}'}
      strokeWidth={${bySize('outline')}}
      opacity=${fnB(buttonClock, 'toggle > 0.5 ? max(1 - sel, sel) : 1')}
    />
    <Rect id="state" w=${fnB(buttonClock, width)} h={${h}} radius=${fnB(buttonClock, r)} fill={${offColour('fg', 'filled')}} opacity=${fnB(buttonClock, 'hov * 0.08 + pr * 0.1')} />
${content(offColour('fg', 'filled'), onColour('fg', 'filled'), fnB(buttonClock, '1 - sel'), fnB(buttonClock, 'sel'), buttonClock)}`;
}

const button = `// <button> (packages/m3e/m3e-button), written by generate/m3e-ui.ts: M3 Expressive's common button in five sizes
// (xs … xl) and five colour styles (filled, tonal, outlined, elevated, text). \`pressed\` squishes its corners and, with
// \`hovered\`, lays the state layer over it; a \`toggle\` morphs round ↔ square and changes colour as \`selected\` goes
// 0 → 1. Each state below 0 plays on the layer's own clock: hovered at 0.6 s, pressed at 1.1 s (and toggled at 1.3 s).
// \`icon\` is a Lucide icon by name (see icon.tsx). The elevated style's shadow is not drawn.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
${buttonParams(true)}
};

export default () => (
  <Group id="button" scale={zoom}>
    <Text id="measure" text={label} size={${typeBySize(0)}} weight={500} letterSpacing={0.007} opacity={0} />
${buttonFace(
  `${bySize('pad')} * 2 + size('measure').w + (empty(icon) ? 0 : ${bySize('icon')} + ${bySize('gap')})`,
  (off, on, offOp, onOp) => `    <Icon
      id="icon"
      when={!empty(icon)}
      index={${iconIndex('icon')}}
      x={(t) => -(size('measure').w + ${bySize('icon')} + ${bySize('gap')}) / 2 + ${bySize('icon')} / 2}
      size={${bySize('icon')}}
      color={(t) => mix(${off}, ${on}, ${SEL})}
      stroke={${bySize('icon')} >= 32 ? 2.25 : 2}
    />
${(['off', 'on'] as const)
  .map(
    (id) => `    <Text
      id="label-${id}"
      text={label}
      size={${typeBySize(0)}}
      weight={500}
      letterSpacing={0.007}
      x={(t) => (empty(icon) ? 0 : (${bySize('icon')} + ${bySize('gap')}) / 2)}
      color={${id === 'off' ? off : on}}
      opacity=${id === 'off' ? offOp : onOp}
    />`,
  )
  .join('\n')}`,
)}
  </Group>
);
`;

const iconButton = `// <icon-button> (packages/m3e/m3e-icon-button), written by generate/m3e-ui.ts: M3 Expressive's icon-only button:
// standard, filled, tonal or outlined; five sizes (xs … xl) and three widths (narrow, default, wide). A \`toggle\` morphs
// round ↔ square and changes colour as \`selected\` goes 0 → 1; \`pressed\` squishes its corners and lays the state layer
// over it. Below 0 they play on the layer's own clock: pressed at 1.1 s, toggled at 1.3 s. \`icon\` is a Lucide icon by
// name (see icon.tsx).
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
${buttonParams(false)}
};

export default () => (
  <Group id="icon-button" scale={zoom}>
${buttonFace(
  `width === 'narrow' ? ${bySize('narrow')} : width === 'wide' ? ${bySize('wide')} : ${bySize('h')}`,
  (off, on, _offOp, _onOp) => `    <Icon
      id="icon"
      index={${iconIndex('icon')}}
      size={${bySize('icon')}}
      color={(t) => mix(${off}, ${on}, ${SEL})}
      stroke={${bySize('icon')} >= 32 ? 2.25 : 2}
    />`,
)}
  </Group>
);
`;

// ----- chip -----
const chipClock = `const pr = pressed >= 0 ? pressed : clamp(ease('${FAST}', t - 0.8), 0, 1) * (1 - clamp(ease('${FAST}', t - 1.05), 0, 1));
          const k = kind === 'filter' || kind === 'input' ? (selected >= 0 ? clamp(selected, 0, 1) : clamp(ease('${SPATIAL}', t - 1), 0, 1.2)) : 0;
          const lead = kind === 'filter' ? 18 * clamp(k, 0, 1) : empty(icon) ? 0 : 18;
          const w = (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w + (kind === 'input' ? 8 + 18 + 8 : 16);`;
const fnC = (ret: string) => `{(t) => {
          ${chipClock}
          return ${ret};
        }}`;
const chip = `// <chip> (packages/m3e/m3e-chip), written by generate/m3e-ui.ts: M3 Expressive's assist, filter, input and
// suggestion chips. A filter chip's check grows in and it turns secondary-container as \`selected\` goes 0 → 1; an input
// chip carries a close icon; \`pressed\` lays the state layer over it. Below 0 they play on the layer's own clock:
// pressed at 0.8 s, selected at 1 s. \`icon\` is a Lucide icon by name (see icon.tsx). The elevated chip's shadow is not
// drawn.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  kind: { type: 'string', default: 'filter', group: 'Look' },
  label: { type: 'string', default: '工程师', group: 'Text', translate: true },
  icon: { type: 'string', default: '', group: 'Text' },
  selected: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  elevated: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  pressed: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="chip" scale={zoom}>
    <Text id="chip-measure" text={label} size={14} weight={500} opacity={0} />
    <Rect id="plate" w=${fnC('w')} h={32} radius={8} fill={elevated > 0.5 ? '{md.sys.color.surface-container-low}' : 'rgba(0, 0, 0, 0)'} />
    <Rect id="plate-on" w=${fnC('w')} h={32} radius={8} fill="{md.sys.color.secondary-container}" opacity=${fnC('clamp(k, 0, 1)')} />
    <Rect id="outline" when={elevated < 0.5} w=${fnC('w')} h={32} radius={8} fill="rgba(0, 0, 0, 0)" stroke="{md.sys.color.outline-variant}" strokeWidth={1} opacity=${fnC('1 - clamp(k, 0, 1)')} />
    <Rect id="state" w=${fnC('w')} h={32} radius={8} fill="{md.sys.color.on-surface-variant}" opacity=${fnC('pr * 0.1')} />
    <Group id="lead" x=${fnC('-w / 2 + (lead > 0 ? 8 : 16) + lead / 2')} scale=${fnC("kind === 'filter' ? clamp(k, 0, 1.2) : 1")} opacity=${fnC('lead > 0 ? 1 : 0')}>
      <Icon id="check" when={kind === 'filter'} name="check" size={18} color="{md.sys.color.on-secondary-container}" />
      <Icon id="lead-icon" when={kind !== 'filter'} index={${iconIndex('icon')}} size={18} color={kind === 'assist' ? '{md.sys.color.primary}' : '{md.sys.color.on-surface-variant}'} />
    </Group>
    <Text
      id="label"
      text={label}
      size={14}
      weight={500}
      x=${fnC("-w / 2 + (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w / 2")}
      color={kind === 'assist' ? '{md.sys.color.on-surface}' : '{md.sys.color.on-surface-variant}'}
    />
    <Text
      id="label-on"
      text={label}
      size={14}
      weight={500}
      x=${fnC("-w / 2 + (lead > 0 ? 8 : 16) + lead + (lead > 0 ? 8 * min(1, lead / 18) : 0) + size('chip-measure').w / 2")}
      color="{md.sys.color.on-secondary-container}"
      opacity=${fnC('clamp(k, 0, 1)')}
    />
    <Icon id="close" when={kind === 'input'} name="x" size={18} x=${fnC('w / 2 - 8 - 9')} color="{md.sys.color.on-surface-variant}" />
  </Group>
);
`;

// ----- list -----
const ROWS = 4;
const DEF = [
  ['bot', '托布', '总管 · 在线'],
  ['compass', '架构师', '正在评审 PR'],
  ['flask-conical', '测试工程师', '跑完 128 个用例'],
  ['', '', ''],
];
/** How many rows there are: those with a headline. */
const rowsOf = Array.from({ length: ROWS }, (_, j) => `(empty(headline${j + 1}) ? 0 : 1)`).join(' + ');
const listSel = (i: number) => `(active >= 0 ? clamp(1 - abs(active - ${i}), 0, 1) : ${i === 1 ? `clamp(ease('${SPATIAL}', t - 1), 0, 1.1)` : '0'})`;
const rowY = (i: number) => `-((${rowsOf}) * 72 + ((${rowsOf}) - 1) * (segmented > 0.5 ? 2 : 0)) / 2 + ${i} * (72 + (segmented > 0.5 ? 2 : 0)) + 36`;
const row = (i: number) => `    <Group id="row-${i + 1}" when={!empty(headline${i + 1})} y={(t) => ${rowY(i)}}>
      <Rect
        id="row-${i + 1}-plate"
        w={width}
        h={72}
        radius={(t) => (segmented > 0.5 ? mix(${i === 0 ? 20 : `(${rowsOf}) === ${i + 1} ? 20 : 4`}, 28, ${listSel(i)}) : 0)}
        fill={segmented > 0.5 ? '{md.sys.color.surface-container}' : '{md.sys.color.surface}'}
      />
      <Rect id="row-${i + 1}-on" w={width} h={72} radius={(t) => (segmented > 0.5 ? mix(${i === 0 ? 20 : `(${rowsOf}) === ${i + 1} ? 20 : 4`}, 28, ${listSel(i)}) : 0)} fill="{md.sys.color.secondary-container}" opacity={(t) => clamp(${listSel(i)}, 0, 1)} />
      <Rect id="row-${i + 1}-tile" when={!empty(icon${i + 1})} x={-width / 2 + 36} w={40} h={40} radius={(t) => mix(20, 12, ${listSel(i)})} fill="{md.sys.color.primary-container}" />
      <Rect id="row-${i + 1}-tile-on" when={!empty(icon${i + 1})} x={-width / 2 + 36} w={40} h={40} radius={(t) => mix(20, 12, ${listSel(i)})} fill="{md.sys.color.primary}" opacity={(t) => clamp(${listSel(i)}, 0, 1)} />
      <Icon id="row-${i + 1}-icon" when={!empty(icon${i + 1})} x={-width / 2 + 36} index={${iconIndex(`icon${i + 1}`)}} size={20} color={(t) => mix('{md.sys.color.on-primary-container}', '{md.sys.color.on-primary}', clamp(${listSel(i)}, 0, 1))} />
      <Text id="row-${i + 1}-headline" text={headline${i + 1}} size={16} lineHeight={1.5} w={(t) => width - (empty(icon${i + 1}) ? 16 : 72) - 16} align="left" x={(t) => -width / 2 + (empty(icon${i + 1}) ? 16 : 72) + (width - (empty(icon${i + 1}) ? 16 : 72) - 16) / 2} y={(t) => (empty(line${i + 1}) ? 0 : -10)} color="{md.sys.color.on-surface}" />
      <Text id="row-${i + 1}-line" when={!empty(line${i + 1})} text={line${i + 1}} size={14} lineHeight={1.43} w={(t) => width - (empty(icon${i + 1}) ? 16 : 72) - 16} align="left" x={(t) => -width / 2 + (empty(icon${i + 1}) ? 16 : 72) + (width - (empty(icon${i + 1}) ? 16 : 72) - 16) / 2} y={12} color="{md.sys.color.on-surface-variant}" />
    </Group>`;
const list = `// <list> (packages/m3e/m3e-list), written by generate/m3e-ui.ts: M3 Expressive's segmented list, up to ${ROWS} rows. Each
// row has an icon (a Lucide name), a headline and a supporting line (the stage's "icon|headline|supporting" row, as
// \`icon1\`, \`headline1\`, \`line1\` …; a row with no headline is left out); a selected row rounds its corners fully and
// turns secondary-container, its icon tile turning primary. \`active\` is the selected row from 0 (keyframe it to move
// the selection; between two rows both are half selected); below 0 the second row is selected at 1 s on the layer's
// own clock.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
${DEF.map(([ic, h, l], j) => `  icon${j + 1}: { type: 'string', default: '${ic}', group: 'Row ${j + 1}' },\n  headline${j + 1}: { type: 'string', default: '${h}', group: 'Row ${j + 1}', translate: true },\n  line${j + 1}: { type: 'string', default: '${l}', group: 'Row ${j + 1}', translate: true },`).join('\n')}
  active: { type: 'number', default: -1, min: -1, group: 'State' },
  width: { type: 'number', default: 320, min: 0, group: 'Look' },
  segmented: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="list" scale={zoom}>
${Array.from({ length: ROWS }, (_, i) => row(i)).join('\n')}
  </Group>
);
`;

// ----- loading indicator -----
const LOADER = ['soft-burst', 'cookie-9', 'pentagon', 'pill', 'sunny', 'cookie-4', 'oval'];
const loaderOutline = (name: string) =>
  'M' +
  shapePoints(name)
    .map(([x, y]) => `${(x * 50).toFixed(2)} ${(y * 50).toFixed(2)}`)
    .join('L') +
  'Z';
/** The stage's beat: 0.65 s a morph on a spring of stiffness 200 and damping 0.6, each beat turning 140°, with 50° of
 * spin across a beat and 90° more as the morph lands. Morphs past three seconds have settled. */
const loaderClock = `const ph = max(0, phase >= 0 ? phase : t);
          const b = floor(ph / 0.65);
          const w = sqrt(200);
          const wd = w * sqrt(1 - 0.36);
          ${[0, 1, 2, 3, 4]
            .map(
              (j) =>
                `const s${j} = ph - (b - ${j}) * 0.65;\n          const k${j} = b - ${j} < 0 ? 0 : s${j} <= 0 ? 0 : 1 - pow(2.718281828, -0.6 * w * s${j}) * (cos(wd * s${j}) + ((0.6 * w) / wd) * sin(wd * s${j}));`,
            )
            .join('\n          ')}
          const pos = max(0, b - 4) + k0 + k1 + k2 + k3 + k4;`;
const fnL = (ret: string) => `{(t) => {
          ${loaderClock}
          return ${ret};
        }}`;
const loader = `// <loading-indicator> (packages/m3e/m3e-loading-indicator), written by generate/m3e-ui.ts: M3 Expressive's loader,
// a shape that morphs through seven shapes (${LOADER.join(', ')}) while it spins, each morph landing on a spring.
// \`phase\` is seconds on its own loop (keyframe it linearly with time); below 0 it is the layer's own time. \`contained\`
// sits it on a primary-container disc. The shapes are the stage's 120-point outlines in one <Morph> (the eighth child
// is the first again, so the loop closes); \`size\` is in dp, scaled by \`zoom\`.
// prettier-ignore
export const meta = {"preview":{"duration":4}};
export const params = {
  phase: { type: 'number', default: -1, group: 'Timing' },
  contained: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  size: { type: 'number', default: 48, min: 0, group: 'Look' },
  color: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="loading-indicator" scale={zoom}>
    <Ellipse id="disc" when={contained > 0.5} w={size} h={size} fill="{md.sys.color.primary-container}" />
    <Group id="turn" scale={(size * 0.79 * (contained > 0.5 ? 0.8 : 1)) / 100} rotate=${fnL('140 * b + 50 * ((ph - b * 0.65) / 0.65) + 90 * (pos - b)')}>
      <Morph id="shape" fill={contained > 0.5 ? '{md.sys.color.on-primary-container}' : color} progress=${fnL(`pos - floor(pos / ${LOADER.length}) * ${LOADER.length}`)}>
${[...LOADER, LOADER[0]!].map((s, i) => `        <Path id="shape-${i}-${s}" d="${loaderOutline(s)}" />`).join('\n')}
      </Morph>
    </Group>
  </Group>
);
`;

// ----- shape -----
const SHAPE = ['cookie-9', 'flower'];
const shape = `// <shape> (packages/m3e/m3e-shape), written by generate/m3e-ui.ts: an M3 Expressive shape morphing to another
// (${SHAPE.join(' to ')}, the stage's defaults) as \`morph\` goes 0 → 1 (springs overshoot), turned \`rotation\` degrees,
// filled, outlined (\`strokeWidth\`; with \`fillOpacity\` 0 a ring) or both, \`draw\` tracing its outline, with an optional
// Lucide icon in the middle. Below 0, \`morph\` springs at 1 s on the layer's own clock. The pair is fixed here, since a
// path cannot be chosen by a string: another pair is another run of generate/m3e-ui.ts (the 26 shapes alone are
// @moga/m3e-shapes). Stretching into a bar with round ends is not drawn.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  morph: { type: 'number', default: -1, min: -1, group: 'Shape' },
  rotation: { type: 'number', default: 0, group: 'Shape' },
  width: { type: 'number', default: 120, min: 0, group: 'Shape' },
  height: { type: 'number', default: 120, min: 0, group: 'Shape' },
  color: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  fillOpacity: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  strokeWidth: { type: 'number', default: 0, min: 0, group: 'Look' },
  strokeColor: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  draw: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  icon: { type: 'string', default: '', group: 'Icon' },
  iconColor: { type: 'color', default: '{md.sys.color.on-primary}', group: 'Icon' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="shape" scale={zoom}>
    <Group id="size" scaleX={width / 100} scaleY={height / 100} rotate={(t) => rotation}>
      <Morph id="fill" fill={color} opacity={fillOpacity} progress={(t) => (morph >= 0 ? morph : ease('${SPATIAL}', t - 1))}>
${SHAPE.map((s) => `        <Path id="fill-${s}" d="${loaderOutline(s)}" />`).join('\n')}
      </Morph>
      <Trim id="trace" end={draw}>
        <Morph id="line" when={strokeWidth > 0} fill="rgba(0, 0, 0, 0)" stroke={strokeColor} strokeWidth={(strokeWidth * 100) / max(1, min(width, height))} progress={(t) => (morph >= 0 ? morph : ease('${SPATIAL}', t - 1))}>
${SHAPE.map((s) => `          <Path id="line-${s}" d="${loaderOutline(s)}" />`).join('\n')}
        </Morph>
      </Trim>
    </Group>
    <Icon id="glyph" when={!empty(icon)} index={${iconIndex('icon')}} size={min(width, height) * 0.4} color={iconColor} />
  </Group>
);
`;

// ----- text field -----
const fieldClock = `const f = focused >= 0 ? clamp(focused, 0, 1) : clamp(ease('${EFFECTS}', t - 0.4), 0, 1);
          const n = len(value);
          const shown = typed >= 0 ? round(clamp(typed, 0, 1) * n) : clamp(floor((t - 0.9) * 10), 0, n);
          const up = clamp(max(f, shown > 0 ? 1 : 0), 0, 1);
          const filled = variant === 'filled' ? 1 : 0;
          const left = empty(icon) ? 16 : 52;`;
const fnT = (ret: string) => `{(t) => {
          ${fieldClock}
          return ${ret};
        }}`;
const textField = `// <text-field> (packages/m3e/m3e-text-field), written by generate/m3e-ui.ts: M3's filled and outlined text fields.
// \`focused\` (0 → 1) floats the label and colours the outline, \`typed\` (0 → 1) types the value in, and the caret blinks
// on \`phase\` (seconds) while it has focus. Below 0 they play on the layer's own clock: focused at 0.4 s, typing from
// 0.9 s at ten characters a second. \`icon\` is a leading Lucide icon by name (see icon.tsx). The outlined field's label
// sits on a surface-coloured patch over its outline, as the stage's does.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  variant: { type: 'string', default: 'outlined', group: 'Look' },
  label: { type: 'string', default: 'Bot 名字', group: 'Text', translate: true },
  value: { type: 'string', default: '测试工程师', group: 'Text', translate: true },
  typed: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  focused: { type: 'number', default: -1, min: -1, max: 1, group: 'State' },
  phase: { type: 'number', default: -1, group: 'State' },
  supporting: { type: 'string', default: '', group: 'Text', translate: true },
  icon: { type: 'string', default: '', group: 'Text' },
  width: { type: 'number', default: 280, min: 0, group: 'Look' },
  zoom: { type: 'number', default: 2, min: 0, group: 'Look' },
};

export default () => (
  <Group id="text-field" scale={zoom}>
    <Rect id="well" when={variant === 'filled'} w={width} h={56} radius={4} fill="{md.sys.color.surface-container-highest}" />
    <Rect id="well-foot" when={variant === 'filled'} y={14} w={width} h={28} fill="{md.sys.color.surface-container-highest}" />
    <Rect id="rule" when={variant === 'filled'} y=${fnT('28 - mix(1, 2, f) / 2')} w={width} h=${fnT('mix(1, 2, f)')} fill="{md.sys.color.on-surface-variant}" />
    <Rect id="rule-on" when={variant === 'filled'} y=${fnT('28 - mix(1, 2, f) / 2')} w={width} h=${fnT('mix(1, 2, f)')} fill="{md.sys.color.primary}" opacity=${fnT('f')} />
    <Rect id="box" when={variant !== 'filled'} w={width} h={56} radius={4} fill="rgba(0, 0, 0, 0)" stroke="{md.sys.color.outline}" strokeWidth=${fnT('mix(1, 2, f)')} />
    <Rect id="box-on" when={variant !== 'filled'} w={width} h={56} radius={4} fill="rgba(0, 0, 0, 0)" stroke="{md.sys.color.primary}" strokeWidth=${fnT('mix(1, 2, f)')} opacity=${fnT('f')} />
    <Icon id="lead" when={!empty(icon)} x={-width / 2 + 24} index={${iconIndex('icon')}} size={24} color="{md.sys.color.on-surface-variant}" />
    <Text id="label-measure" text={label} size={12} opacity={0} />
    <Rect
      id="notch"
      when={variant !== 'filled'}
      x=${fnT("-width / 2 + left - 4 + (size('label-measure').w + 8) / 2")}
      y={-28}
      w=${fnT("size('label-measure').w + 8")}
      h={4}
      fill="{md.sys.color.surface}"
      opacity=${fnT('up')}
    />
    <Text
      id="label"
      text={label}
      size=${fnT('mix(16, 12, up)')}
      w=${fnT('width - left - 16')}
      align="left"
      x=${fnT('-width / 2 + left + (width - left - 16) / 2')}
      y=${fnT('filled > 0.5 ? mix(0, -12, up) : mix(0, -28, up)')}
      color="{md.sys.color.on-surface-variant}"
    />
    <Text
      id="label-on"
      text={label}
      size=${fnT('mix(16, 12, up)')}
      w=${fnT('width - left - 16')}
      align="left"
      x=${fnT('-width / 2 + left + (width - left - 16) / 2')}
      y=${fnT('filled > 0.5 ? mix(0, -12, up) : mix(0, -28, up)')}
      color="{md.sys.color.primary}"
      opacity=${fnT('f')}
    />
    <Text id="value" text={value} size={16} w=${fnT('width - left - 16')} align="left" x=${fnT('-width / 2 + left + (width - left - 16) / 2')} y=${fnT('filled > 0.5 ? 8 : 0')} color="{md.sys.color.on-surface}" typed=${fnT('shown')} />
    <Text id="typed-measure" text={value} size={16} opacity={0} typed=${fnT('shown')} hug />
    <Rect
      id="caret"
      x=${fnT("-width / 2 + left + (shown > 0 ? size('typed-measure').w : 0) + 2")}
      y=${fnT('filled > 0.5 ? 8 : 0')}
      w={2}
      h={20}
      fill="{md.sys.color.primary}"
      opacity=${fnT('f > 0.5 && floor((phase >= 0 ? phase : t) * 2) - floor((phase >= 0 ? phase : t)) * 2 === 0 ? 1 : 0')}
    />
    <Text id="supporting" when={!empty(supporting)} text={supporting} size={12} w={width - 32} align="left" x={0} y={44} color="{md.sys.color.on-surface-variant}" />
  </Group>
);
`;

const IMPORT = "import Icon from './icon.tsx';\n\n";
const files: Record<string, string> = {
  icon,
  button: button.replace('// prettier-ignore', IMPORT + '// prettier-ignore'),
  'icon-button': iconButton.replace('// prettier-ignore', IMPORT + '// prettier-ignore'),
  chip: chip.replace('// prettier-ignore', IMPORT + '// prettier-ignore'),
  list: list.replace('// prettier-ignore', IMPORT + '// prettier-ignore'),
  'loading-indicator': loader,
  shape: shape.replace('// prettier-ignore', IMPORT + '// prettier-ignore'),
  'text-field': textField.replace('// prettier-ignore', IMPORT + '// prettier-ignore'),
};
for (const [name, src] of Object.entries(files)) {
  const file = path.join(OUT, `${name}.tsx`);
  fs.writeFileSync(file, src);
  // laid out as every file of the repository is
  execFileSync('npx', ['oxfmt', file], { stdio: 'inherit' });
}
