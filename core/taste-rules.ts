// Taste rules (DP3): a person's good and bad picks, measured and turned into rules.
//
//   features()  what can be measured about a layer (or its scene) from the document: its entrance (preset, delay,
//               spring, overshoot, settle, speed, distance), text (size, length, split, stagger, typing rate), blur,
//               press, and the scene's transition and length. Every case and every rule speaks in these names.
//   checkRules() the rules in TASTE.md, applied to every layer (taste/<id> issues).
//   distill()   bad cases against good cases, feature by feature: a feature on which every bad case lies beyond every
//               good one becomes a proposed rule (a max or min halfway between, or the bad names to avoid), with the
//               cases it came from, so it can be checked against them for as long as it lives.
import { resolve } from './core.ts';
import { layerMoves, unitTail } from './lint.ts';
import type { Compiled, CompiledLayer, CompiledScene, Issue, Note, TasteRule } from './types.ts';

export type Value = number | string;
export type Features = Record<string, Value>;

const round = (v: number, d = 3) => +v.toFixed(d);

/** Scene-level features: what kind of cut brings the scene in, how long it lasts, how much is in it. */
export function sceneFeatures(c: Compiled, s: CompiledScene): Features {
  return {
    'scene.in': s.index > 0 ? s.transition?.type || 'cut' : 'start',
    ...(s.transition?.dur !== undefined ? { 'scene.inDur': round(s.transition.dur) } : {}),
    'scene.length': round(s.end - s.start),
    'scene.layers': s.layers.length,
    ...(c.scenes[s.index + 1]?.transition ? { 'scene.out': c.scenes[s.index + 1].transition!.type } : {}),
  };
}

/** Everything measurable about one layer, plus its scene's features. */
export function features(c: Compiled, s: CompiledScene, l: CompiledLayer): Features {
  const px = c.meta.height / 1080;
  const value = (v: unknown) => Number(resolve(v, c.tokens));
  const f: Features = { ...sceneFeatures(c, s), 'layer.type': l.type };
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
  // the delay after the transition into the scene has finished: how long the eye waits for this layer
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

/** Apply the taste rules to every layer (scene.* features once per scene). */
export function checkRules(c: Compiled, rules: TasteRule[]): Issue[] {
  const out: Issue[] = [];
  for (const s of c.scenes)
    for (const r of rules) {
      const scenic = r.feature.startsWith('scene.');
      const fix = (why: string) =>
        r.max !== undefined || r.min !== undefined
          ? `Keep ${r.feature} ${[r.min !== undefined ? `≥ ${r.min}` : '', r.max !== undefined ? `≤ ${r.max}` : ''].filter(Boolean).join(' and ')}${r.because ? ` (${r.because})` : ''}.`
          : `${r.not ? `Avoid ${r.not.join(', ')}` : `Use one of ${r.only!.join(', ')}`} for ${r.feature}${r.because ? ` (${r.because})` : ''}.${why ? '' : ''}`;
      if (scenic) {
        const why = breaks(r, sceneFeatures(c, s)[r.feature]);
        if (why) out.push({ rule: `taste/${r.id}`, severity: r.severity, scene: s.id, t: s.start, message: why, fix: fix(why) });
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
            scene: s.id,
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

/** The cases in a compiled composition: its notes with a verdict, measured at their layer (or their scene). */
export function casesOf(c: Compiled, composition: string, notes: Note[] = c.doc.notes || []): Case[] {
  return notes.flatMap((n): Case[] => {
    if (!n.verdict) return [];
    const s = c.scenes.find((x) => x.id === n.scene) || c.scenes.find((x) => n.t >= x.start && n.t < x.end);
    if (!s) return [];
    const l = n.layer ? s.layers.find((x) => x.id === n.layer) : undefined;
    return [
      {
        id: `${composition}#${n.id}`,
        verdict: n.verdict,
        text: n.text,
        ...(l ? { layerType: l.type } : {}),
        features: l ? features(c, s, l) : sceneFeatures(c, s),
      },
    ];
  });
}

export type Proposal = { rule: TasteRule; support: number; margin: number; hinted: number; why: string; bad: string[]; good: string[] };

// What a layer is, not how it is done: never a taste rule on its own (it only tells good and bad apart by accident)
const IDENTITY = /^(layer\.type|component\.tag|text\.chars|scene\.layers)$/;
// Words in the person's notes that point at a feature ("bounces" → overshoot), in English and Chinese
const HINTS: [RegExp, RegExp][] = [
  [/bounc|pop|spring|overshoot|wobbl|jelly|弹|晃|抖|蹦/i, /\.(overshoot|bounce|damping|stiffness|preset)$/],
  [/slow|drag|sluggish|late|long|慢|拖|久|晚/i, /\.(settle|at|afterCut)$|stagger|unitTail|scene\.length/],
  [/fast|rush|jerk|abrupt|快|急|突兀|太猛/i, /peakSpeed|stiffness|\.settle$|inDur|typing\.cps/],
  [/early|before|premature|早|提前/i, /afterCut|\.at$|scene\.(in|out)/],
  [/small|tiny|read|小|看不清/i, /text\.size/],
  [/blur|soft|fuzzy|focus|糊|模糊|虚/i, /blur\.peak/],
  [/far|distance|jump|远|跳/i, /distance/],
  [/typ|打字/i, /typing\.cps/],
  [/letter|char|one block|as a block|逐字|每个字|一排|整行|一起/i, /text\.(split|stagger|unitTail)|enter\.preset/],
  [/cut|transition|转场|切/i, /scene\.(in|out|inDur)/],
];
// how strongly the words point at a feature: the number of hint words found, over the groups that name it
const hinted = (feature: string, texts: string[]) =>
  HINTS.reduce((n, [w, f]) => (f.test(feature) ? n + texts.reduce((k, t) => k + (t.match(new RegExp(w.source, 'gi')) || []).length, 0) : n), 0);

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
    const where = types.length === 1 && types[0] && !name.startsWith('scene.') ? { where: { type: types[0] as any, ...scope } } : {};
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
