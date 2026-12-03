// Taste rules (DP3): a person's good and bad picks, measured and turned into rules.
//
//   features()  what can be measured about an element (or the composition it is in) from the document: its entrance (preset, delay,
//               spring, overshoot, settle, speed, distance), text (size, length, split, stagger, typing rate), blur,
//               press, the transition into its composition and its length, and its colour and layout (core/design-features.ts:
//               OKLCH, distance from the brand, contrast, edge, gap, alignment, fill, balance, type scale). Every
//               case and every rule speaks in these names.
//   checkRules() the rules in TASTE.md, applied to every layer (taste/<id> issues).
//   distill()   bad cases against good cases, feature by feature: a feature on which every bad case lies beyond every
//               good one becomes a proposed rule (a max or min halfway between, or the bad names to avoid), with the
//               cases it came from, so it can be checked against them for as long as it lives.
import { resolve, groupOf, layerOf, groupAtTime, prevGroup, nextGroup, inGroupTime } from './core.ts';
import { layerDesign, compositionDesign } from './design-features.ts';
import { layerMoves, unitTail } from './lint.ts';
import type { Compiled, CompiledLayer, CompiledGroup, Issue, Note, TasteRule } from './types.ts';

export type Value = number | string;
export type Features = Record<string, Value>;

const round = (v: number, d = 3) => +v.toFixed(d);

/** Features of a composition (or one nested in it): what kind of cut brings it in, how long it lasts, how much is in it. */
export function compositionFeatures(c: Compiled, s: CompiledGroup): Features {
  return {
    'composition.in': prevGroup(c, s) ? s.transition?.type || 'cut' : 'start',
    ...(s.transition?.dur !== undefined ? { 'composition.inDur': round(s.transition.dur) } : {}),
    'composition.length': round(s.end - s.start),
    'composition.layers': s.layers.length,
    ...(nextGroup(c, s)?.transition ? { 'composition.out': nextGroup(c, s)!.transition!.type } : {}),
    // its colours and layout: background, hue families, strongest chroma, fill, balance, margin, type scale
    ...compositionDesign(c, s).composition,
  };
}

/** Everything measurable about one element, plus the features of the composition it is in. */
export function features(c: Compiled, s: CompiledGroup, own: CompiledLayer): Features {
  // its moves on its group's clock, as the group's other features are
  const l = inGroupTime(own, s);
  const px = c.meta.height / 1080;
  const value = (v: unknown) => Number(resolve(v, c.tokens));
  const f: Features = { ...compositionFeatures(c, s), 'layer.type': l.type };
  const moves = layerMoves(c, l, 0);
  // hand-keyed reveals (no preset) count as the entrance when the layer has no entrance preset
  const reveal = /^(opacity|typed|char:opacity|scale|x|y|blur|char:blur|w)$/;
  const handEnter = moves.some((m) => m.role === 'enter') ? [] : moves.filter((m) => !m.role && reveal.test(m.prop));
  for (const role of ['enter', 'exit'] as const) {
    const ms = role === 'enter' && handEnter.length ? handEnter : moves.filter((m) => m.role === role);
    if (!ms.length) continue;
    f[`${role}.preset`] = ms[0].preset || 'hand-keyed';
    f[`${role}.at`] = round(Math.min(...ms.map((m) => m.t)));
    const spatial = ms.filter((m) => m.curve && !/opacity|blur|color|fill/.test(m.prop));
    const all = ms.filter((m) => m.curve);
    if (all.length) {
      f[`${role}.settle`] = round(Math.max(...all.map((m) => m.curve!.settle)));
      f[`${role}.overshoot`] = round(Math.max(...(spatial.length ? spatial : all).map((m) => m.curve!.overshoot)));
      f[`${role}.peakSpeed`] = Math.max(...ms.map((m) => m.peakSpeed));
      const k = (spatial.length ? spatial : all).find((m) => m.curve!.stiffness !== undefined);
      if (k) {
        f[`${role}.stiffness`] = round(k.curve!.stiffness!, 1);
        f[`${role}.damping`] = round(k.curve!.damping!, 2);
        f[`${role}.bounce`] = round(k.curve!.bounce!, 2);
      }
    }
    const dist = ms.filter((m) => /^(x|y|char:y)$/.test(m.prop)).map((m) => Math.abs(Number(m.to) - Number(m.from)) / px);
    if (dist.length) f[`${role}.distance`] = round(Math.max(...dist), 1);
  }
  // the delay after the transition into its composition has finished: how long the eye waits for this layer
  if (typeof f['enter.at'] === 'number') f['enter.afterCut'] = round((f['enter.at'] as number) - (s.transition?.dur || 0));
  const press = moves.find((m) => m.role === 'emphasis' && /press|squish/.test(m.preset || ''));
  if (press) f['press.preset'] = press.preset!;
  const blurs = l.anim.filter((g) => /^(char:)?blur$/.test(g.prop)).flatMap((g) => [value(g.from), value(g.to)].filter(Number.isFinite));
  if (blurs.length) f['blur.peak'] = round(Math.max(...blurs) / px, 1);
  if (l.type === 'text') {
    const text = String(resolve(l.props.text, c.tokens) ?? '');
    f['text.size'] = round((value(l.props.fontSize) * (value(l.props.scale) || 1)) / px, 1);
    f['text.chars'] = Array.from(text.replace(/\s+/g, '')).length;
    f['text.split'] = String(l.props.split || 'none');
    if (l.props.split) {
      f['text.stagger'] = round(Number(resolve(l.props.stagger, c.tokens)) || 1 / 30);
      f['text.unitTail'] = round(unitTail(l, c));
    }
    if (l.typing) f['typing.cps'] = l.typing.cps;
  }
  if (l.type === 'component') f['component.tag'] = String(l.props.tag || '');
  // its colour (OKLCH, distance from the brand, contrast) and where it sits (edge, gap, alignment, area)
  Object.assign(f, layerDesign(c, s, l));
  return f;
}

/** Where a value breaks a rule, or null. */
export function breaks(rule: TasteRule, v: Value | undefined): string | null {
  if (v === undefined) return null;
  if (typeof v === 'number') {
    if (rule.max !== undefined && v > rule.max) return `${rule.feature} is ${v}, above ${rule.max}`;
    if (rule.min !== undefined && v < rule.min) return `${rule.feature} is ${v}, below ${rule.min}`;
  } else {
    if (rule.not?.includes(v)) return `${rule.feature} is ${v}`;
    if (rule.only && !rule.only.includes(v)) return `${rule.feature} is ${v}, not one of ${rule.only.join(', ')}`;
  }
  return null;
}

/** Whether a layer's features fall in a rule's where (a range on another feature). */
export function inScope(r: TasteRule, f: Features): boolean {
  const w = r.where;
  if (!w?.feature) return true;
  const v = f[w.feature];
  if (typeof v !== 'number') return false;
  return (w.min === undefined || v >= w.min) && (w.max === undefined || v <= w.max);
}

/** Apply the taste rules to every element (composition.* features once per composition and each one nested in it). */
export function checkRules(c: Compiled, rules: TasteRule[]): Issue[] {
  const out: Issue[] = [];
  for (const s of c.groups)
    for (const r of rules) {
      const whole = r.feature.startsWith('composition.');
      const fix = (why: string) =>
        r.max !== undefined || r.min !== undefined
          ? `Keep ${r.feature} ${[r.min !== undefined ? `≥ ${r.min}` : '', r.max !== undefined ? `≤ ${r.max}` : ''].filter(Boolean).join(' and ')}${r.because ? ` (${r.because})` : ''}.`
          : `${r.not ? `Avoid ${r.not.join(', ')}` : `Use one of ${r.only!.join(', ')}`} for ${r.feature}${r.because ? ` (${r.because})` : ''}.${why ? '' : ''}`;
      if (whole) {
        const why = breaks(r, compositionFeatures(c, s)[r.feature]);
        if (why) out.push({ rule: `taste/${r.id}`, severity: r.severity, ...(s.id ? { layer: s.id } : {}), t: s.start, message: why, fix: fix(why) });
        continue;
      }
      for (const l of s.layers) {
        if (r.where?.type && l.type !== r.where.type) continue;
        const f = features(c, s, l);
        if (!inScope(r, f)) continue;
        const why = breaks(r, f[r.feature]);
        if (why)
          out.push({
            rule: `taste/${r.id}`,
            severity: r.severity,
            layer: l.id,
            t: +(s.start + (typeof f['enter.at'] === 'number' ? (f['enter.at'] as number) : 0)).toFixed(3),
            message: why,
            fix: fix(why),
          });
      }
    }
  return out;
}

/** A good or bad note, measured. */
export type Case = { id: string; verdict: 'good' | 'bad'; text: string; layerType?: string; features: Features };

/** The cases in a compiled composition: its notes with a verdict, measured at their element (or, said about a whole composition, at it). */
export function casesOf(c: Compiled, composition: string, notes: Note[] = c.doc.notes || []): Case[] {
  return notes.flatMap((n): Case[] => {
    if (!n.verdict) return [];
    // said about an element, a group, or a moment (then the group on screen)
    const l = n.layer ? layerOf(c, n.layer) : undefined;
    const s = (l && groupOf(c, l.group)) || (n.layer && groupOf(c, n.layer)) || groupAtTime(c, n.t);
    return [
      {
        id: `${composition}#${n.id}`,
        verdict: n.verdict,
        text: n.text,
        ...(l ? { layerType: l.type } : {}),
        features: l ? features(c, s, l) : compositionFeatures(c, s),
      },
    ];
  });
}

export type Proposal = { rule: TasteRule; support: number; margin: number; hinted: number; why: string; bad: string[]; good: string[] };

// What a layer is, not how it is done: never a taste rule on its own (it only tells good and bad apart by accident).
// A hue in degrees is circular, so a bound halfway between is meaningless: color.family and color.hueOffBrand say it.
const IDENTITY = /^(layer\.type|component\.tag|text\.chars|composition\.layers|color\.hue)$/;
// Words in the person's notes that point at a feature ("bounces" → overshoot, "土" → chroma), in English and Chinese
const HINTS: [RegExp, RegExp][] = [
  [/bounc|pop|spring|overshoot|wobbl|jelly|弹|晃|抖|蹦/i, /\.(overshoot|bounce|damping|stiffness|preset)$/],
  [/slow|drag|sluggish|late|long|慢|拖|久|晚/i, /\.(settle|at|afterCut)$|stagger|unitTail|composition\.length/],
  [/fast|rush|jerk|abrupt|快|急|突兀|太猛/i, /peakSpeed|stiffness|\.settle$|inDur|typing\.cps/],
  [/early|before|premature|早|提前/i, /afterCut|\.at$|composition\.(in|out)/],
  [/small|tiny|read|小|看不清/i, /text\.size|color\.contrast/],
  [/blur|soft|fuzzy|focus|糊|模糊|虚/i, /blur\.peak/],
  [/far|distance|jump|远|跳/i, /distance/],
  [/typ|打字/i, /typing\.cps/],
  [/letter|char|one block|as a block|逐字|每个字|一排|整行|一起/i, /text\.(split|stagger|unitTail)|enter\.preset/],
  [/cut|transition|转场|切/i, /composition\.(in|out|inDur)/],
  // colour
  [/muddy|dull|dirty|drab|gr[ae]y|washed|faded|土|脏|灰|闷|暗淡|发灰|旧/i, /color\.(chroma|lightness|family)|composition\.(chromaMax|bgChroma|bgLightness)/],
  [/garish|loud|saturat|neon|vivid|harsh|艳|刺眼|扎眼|荧光|太跳/i, /color\.chroma|composition\.chromaMax/],
  [/too many colou?rs|colou?rful|rainbow|花哨|太花|杂|颜色多|颜色太多/i, /composition\.hues|color\.family/],
  [/brand|on-brand|off-brand|跑偏|品牌|不像我们/i, /color\.(brandDistance|hueOffBrand|token)/],
  [/contrast|legib|readab|washes out|对比|读不清|看不见/i, /color\.contrast/],
  [/too dark|too bright|gloomy|太暗|太亮|偏暗|偏亮|黑乎乎/i, /color\.lightness|composition\.bgLightness/],
  // layout
  [/crowd|cramp|tight|busy|packed|挤|拥挤|太满|塞|密/i, /layout\.(gap|edge)|composition\.(fill|margin)/],
  [/empty|sparse|bare|lonely|空|太散|稀|空洞|单薄/i, /composition\.fill|layout\.area/],
  [/align|crooked|misalign|ragged|歪|不齐|没对齐|对不齐/i, /layout\.alignOff/],
  [/unbalanced|lopsided|off.?cent|heavy on|重心|偏一边|不平衡|失衡/i, /composition\.balance/],
  [/edge|margin|bleed|贴边|靠边|边距|出血/i, /layout\.edge|composition\.margin/],
  [/hierarch|flat|same size|headline|层级|主次|一样大|标题不突出/i, /composition\.(typeRatio|typeSizes)|text\.size/],
];
// how strongly the words point at a feature: the number of hint words found, over the groups that name it
const hinted = (feature: string, texts: string[]) =>
  HINTS.reduce((n, [w, f]) => (f.test(feature) ? n + texts.reduce((k, t) => k + (t.match(new RegExp(w.source, 'gi')) || []).length, 0) : n), 0);

/** One measurable feature, as the agent explains it to a person and turns it into variants. */
export type FeatureInfo = {
  name: string;
  /** layer: measured on each element; composition: once per composition (the whole one, and each nested in it). */
  of: 'layer' | 'composition';
  unit: string;
  /** What it measures, in Chinese, as said to a person. */
  zh: string;
  /** How to make two or three variants that differ in this feature alone. */
  vary: string;
};

/** The colour and layout features (motion and text are in the features op's description), for guiding a person from words to a rule. */
export const DESIGN_FEATURES: FeatureInfo[] = [
  {
    name: 'color.chroma',
    of: 'layer',
    unit: 'OKLCH C, 0 grey … 0.37',
    zh: '彩度：越低越灰、越「土」，越高越艳',
    vary: 'the same hue and lightness at chroma about 0.05, 0.11 and 0.17 (a project colour token for each)',
  },
  {
    name: 'color.lightness',
    of: 'layer',
    unit: 'OKLCH L, 0 black … 1 white',
    zh: '明度：偏暗显得闷，偏亮显得飘',
    vary: 'the same hue and chroma at lightness 0.45, 0.6 and 0.75',
  },
  {
    name: 'color.family',
    of: 'layer',
    unit: 'name (neutral, brown, red, orange, yellow, green, cyan, blue, purple, pink)',
    zh: '色相家族：暗而弱的橙黄算 brown，是常说的「土」',
    vary: 'the same lightness and chroma in two or three hue families',
  },
  {
    name: 'color.brandDistance',
    of: 'layer',
    unit: 'ΔE OKLab × 100 to the nearest brand colour (2 is barely visible)',
    zh: '离品牌主色多远：越大越「不像我们」',
    vary: 'the brand colour itself, a near tint, and the current colour',
  },
  {
    name: 'color.hueOffBrand',
    of: 'layer',
    unit: 'degrees of hue from the nearest brand hue',
    zh: '色相偏离品牌色多少度',
    vary: 'the brand hue, ±30° and ±60°',
  },
  {
    name: 'color.token',
    of: 'layer',
    unit: 'token name, or raw',
    zh: '用的是哪个颜色令牌（raw 是手写颜色）',
    vary: 'two or three scheme tokens (primary, tertiary, a container)',
  },
  {
    name: 'color.contrast',
    of: 'layer',
    unit: 'WCAG ratio of a text against what is behind it',
    zh: '文字和背后颜色的对比度，4.5 以上才好读',
    vary: 'the text colour, or the surface behind it, one step darker or lighter',
  },
  {
    name: 'composition.bgLightness',
    of: 'composition',
    unit: 'OKLCH L of the background',
    zh: '背景明度',
    vary: 'surface, surface-container-high and a key colour as the background',
  },
  {
    name: 'composition.bgChroma',
    of: 'composition',
    unit: 'OKLCH C of the background',
    zh: '背景彩度：灰底还是有色底',
    vary: 'a neutral surface, a tonal container, the key colour',
  },
  {
    name: 'composition.hues',
    of: 'composition',
    unit: 'count of hue families in the composition on screen',
    zh: '一个画面里用了几种色相，多了就「花」',
    vary: 'one, two and three hue families (recolour the extra ones to the brand colour)',
  },
  {
    name: 'composition.chromaMax',
    of: 'composition',
    unit: 'highest OKLCH C in the composition on screen',
    zh: '画面里最艳的那个颜色有多艳',
    vary: 'cap the loudest colour at chroma 0.1, 0.15, 0.2',
  },
  {
    name: 'layout.edge',
    of: 'layer',
    unit: 'px at 1080p from the frame edge (negative: off the frame)',
    zh: '离画面边缘的距离，太小显得贴边',
    vary: 'move or scale it to 48, 96 and 144 px from the edge',
  },
  {
    name: 'layout.gap',
    of: 'layer',
    unit: 'px at 1080p to the nearest separate element',
    zh: '和最近的元素隔多远，太小显得挤',
    vary: 'spacing of 16, 32 and 64 px between the elements',
  },
  {
    name: 'layout.alignOff',
    of: 'layer',
    unit: 'px at 1080p to the nearest shared edge or centre line',
    zh: '离最近的对齐线差几像素，0 是对齐',
    vary: 'aligned (0), and nudged 12 and 40 px',
  },
  { name: 'layout.area', of: 'layer', unit: 'share of the frame its box covers', zh: '占画面的面积比例', vary: 'scale 0.8, 1 and 1.25' },
  {
    name: 'composition.fill',
    of: 'composition',
    unit: 'share of the frame any element covers',
    zh: '画面填充率：低了「空」，高了「满」',
    vary: 'scale the group so it fills about 25%, 40% and 60%',
  },
  {
    name: 'composition.balance',
    of: 'composition',
    unit: 'visual weight off the centre, 0 centred … 1 in a corner',
    zh: '视觉重心偏离中心多少',
    vary: 'the heaviest element centred, a third off, and to one side',
  },
  {
    name: 'composition.margin',
    of: 'composition',
    unit: 'px at 1080p: the closest any element comes to the edge',
    zh: '整个画面的安全边距',
    vary: 'everything inside 48, 96 and 144 px of the edge',
  },
  {
    name: 'composition.typeRatio',
    of: 'composition',
    unit: 'largest text size over the next size',
    zh: '标题和下一级文字的字号比：小了没层次',
    vary: 'ratios 1.25, 1.6 and 2 (change the headline size)',
  },
  { name: 'composition.typeSizes', of: 'composition', unit: 'count of distinct text sizes', zh: '一个画面里有几种字号', vary: 'two, three and four sizes' },
];

/**
 * Which features a person's words point at, strongest first: what to ask about when feedback is vague ("颜色有点土"
 * → chroma, lightness, hue family). Every feature the hints name, motion ones included.
 */
export function suggestFeatures(words: string, known: string[]): { feature: string; hits: number }[] {
  return known
    .map((feature) => ({ feature, hits: hinted(feature, [words]) }))
    .filter((x) => x.hits > 0 && !IDENTITY.test(x.feature))
    .sort((a, b) => b.hits - a.hits || a.feature.localeCompare(b.feature));
}

/**
 * Proposed rules from cases: for each feature measured on at least one bad and one good case, a bound that every
 * bad case breaks and no good case does. Ranked by how many cases back it, then by whether the person's words point
 * at that feature ("bounces" at overshoot), then by how clear the gap is. Features that say what a layer is (its
 * type, its component) are never proposed: they separate the cases only by accident.
 */
export function distill(cases: Case[], existing: TasteRule[] = [], minSupport = 2): Proposal[] {
  const bad = cases.filter((x) => x.verdict === 'bad'),
    good = cases.filter((x) => x.verdict === 'good');
  const names = [...new Set(cases.flatMap((x) => Object.keys(x.features)))];
  const out: Proposal[] = [];
  for (const name of names) {
    if (IDENTITY.test(name)) continue;
    const B = bad.filter((x) => x.features[name] !== undefined),
      G = good.filter((x) => x.features[name] !== undefined);
    if (!B.length || !G.length || B.length + G.length < minSupport) continue;
    const bv = B.map((x) => x.features[name]),
      gv = G.map((x) => x.features[name]);
    // the layer type all bad cases share scopes the rule, so a text rule does not fire on cards
    const types = [...new Set(B.map((x) => x.layerType))];
    // and text rules learned on headlines stay on text about that big (not every label)
    const sizes = B.map((x) => x.features['text.size']).filter((v): v is number => typeof v === 'number');
    const scope =
      types[0] === 'text' && sizes.length === B.length && name !== 'text.size' ? { feature: 'text.size', min: Math.floor(Math.min(...sizes) * 0.8) } : {};
    const where = types.length === 1 && types[0] && !name.startsWith('composition.') ? { where: { type: types[0] as any, ...scope } } : {};
    const id = name
      .replace(/[^a-z0-9]+/gi, '-')
      .toLowerCase()
      .replace(/-+$/, '');
    let rule: TasteRule | null = null,
      margin = 0,
      why = '';
    if (bv.every((v) => typeof v === 'number') && gv.every((v) => typeof v === 'number')) {
      const b = bv as number[],
        g = gv as number[];
      const span = Math.max(...b, ...g) - Math.min(...b, ...g) || 1;
      if (Math.min(...b) > Math.max(...g)) {
        const cut = round((Math.min(...b) + Math.max(...g)) / 2);
        rule = { id: `${id}-max`, feature: name, max: cut, ...where, severity: 'warn' };
        margin = (Math.min(...b) - Math.max(...g)) / span;
        why = `bad cases have ${name} ≥ ${Math.min(...b)}; good cases ≤ ${Math.max(...g)}`;
      } else if (Math.max(...b) < Math.min(...g)) {
        const cut = round((Math.max(...b) + Math.min(...g)) / 2);
        rule = { id: `${id}-min`, feature: name, min: cut, ...where, severity: 'warn' };
        margin = (Math.min(...g) - Math.max(...b)) / span;
        why = `bad cases have ${name} ≤ ${Math.max(...b)}; good cases ≥ ${Math.min(...g)}`;
      }
    } else {
      const bs = [...new Set(bv.map(String))],
        gs = new Set(gv.map(String));
      if (bs.every((v) => !gs.has(v))) {
        rule = { id: `${id}-not`, feature: name, not: bs, ...where, severity: 'warn' };
        margin = 1;
        why = `bad cases use ${bs.join(', ')}; good cases use ${[...gs].join(', ')}`;
      }
    }
    if (!rule) continue;
    // already said by a rule in TASTE.md
    if (existing.some((r) => r.feature === name && (r.max ?? r.min ?? r.not?.join()) !== undefined)) continue;
    rule.cases = [...B, ...G].map((x) => ({ id: x.id, verdict: x.verdict, value: x.features[name] }));
    rule.because = B.map((x) => x.text)
      .filter(Boolean)
      .slice(0, 2)
      .map((t) => t.slice(0, 60))
      .join('; ');
    if (!rule.because) delete rule.because;
    out.push({
      rule,
      support: B.length + G.length,
      margin: round(margin, 2),
      hinted: hinted(
        name,
        B.map((x) => x.text),
      ),
      why,
      bad: B.map((x) => x.id),
      good: G.map((x) => x.id),
    });
  }
  // the most cases first; among equals, what the person's words point at, then a measured bound (it carries over to
  // presets nobody has tried yet) before a list of names, then the clearest gap
  const measured = (p: Proposal) => Number(p.rule.max !== undefined || p.rule.min !== undefined);
  return out.sort((a, b) => b.support - a.support || b.hinted - a.hinted || measured(b) - measured(a) || b.margin - a.margin);
}

/** Does a rule still say what its cases said? Each bad value must break it, no good value may. */
export function regressions(rule: TasteRule): string[] {
  return (rule.cases || []).flatMap((k) => {
    const hit = breaks(rule, k.value) !== null;
    if (k.verdict === 'bad' && !hit) return [`bad case ${k.id} (${rule.feature} ${k.value}) no longer breaks it`];
    if (k.verdict === 'good' && hit) return [`good case ${k.id} (${rule.feature} ${k.value}) now breaks it`];
    return [];
  });
}
