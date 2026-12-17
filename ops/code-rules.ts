// Code rules (DP5): a project's own lint rules written as code, for what a bound on one feature cannot say ("the
// brand colour covers at least a tenth of every frame", "no two headlines in a row share a size"). Each is a module
// <project>/lint/<id>.ts the agent writes with its own file tools and proves with check_lint_rule. It gets the compiled document, every feature taste
// rules use, colour helpers and, when it asks for them, the painted frames as RGBA pixels; it returns issues, which
// check reports as project/<id> like any rule (guard_example proves them, the library lists them, @ hands them over).
//
//   export default {
//     description: '品牌主色在每个画面里至少占一成',
//     severity: 'warn',            // error | warn | review (default warn)
//     frames: true,                // paint each shot's middle frame (light; themes: ['light', 'dark'] for both)
//     check({ doc, groups, features, color, frames }) {
//       return [{ element: 'intro', message: '…', fix: '…' }];
//     },
//   };
//
// A rule runs with MOGA's own permissions, like any code in the project; only the project's own lint/ folder is
// loaded, and import_item never copies a rule's code from another project.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Issue } from '../core/lint.ts';
import { contrastRatio, deltaE, hueFamily, layerBox, oklch } from '../core/design-features.ts';
import { features, compositionFeatures, type Features } from '../core/taste-rules.ts';
import type { Compiled, Severity } from '../core/types.ts';
import { groupAtTime, groupOf, layerOf, shots } from '../core/core.ts';
import type { Project, Target } from './project.ts';
import { CODE_RULE_ID as ID, codeRuleDir as dirOf, describeRules, ruleFile } from './taste.ts';
import type { Renderer, Theme } from './render.ts';
import { coded } from '../core/error-code.ts';

export { ruleFile as fileOf, describeRules };

/** A painted frame, as the rule reads it. */
export type Frame = {
  /** The group on screen ("" for the composition itself). */
  group: string;
  t: number;
  theme: Theme;
  width: number;
  height: number;
  /** RGBA, row by row. */
  data: Uint8Array;
  /** The pixel at (x, y) in composition pixels: [r, g, b, a]. */
  at(x: number, y: number): [number, number, number, number];
};
export type RuleInput = {
  doc: Compiled;
  /** The composition (id "") and its groups, each with its elements. */
  groups: Compiled['groups'];
  /** Every feature of an element (as features lists it), or of a group (or the composition, ""). */
  features(element: string): Features;
  /** Colour helpers; a colour is a hex string or a pixel as frames give it ([r, g, b] or [r, g, b, a], 0–255). */
  color: {
    oklch: (c: Color) => ReturnType<typeof oklch>;
    deltaE: (a: Color, b: Color) => number;
    contrast: (a: Color, b: Color) => number;
    family: (c: Color) => string;
  };
  /** An element's box at rest in composition pixels (text estimated), or null. */
  box(element: string): { x: number; y: number; w: number; h: number } | null;
  /** The painted frames the rule asked for; empty when lint runs without rendering. */
  frames: Frame[];
};
/** element names the element it is about (layer, the old name, is still read). */
export type Finding = { message: string; fix?: string; element?: string; layer?: string; t?: number; severity?: Severity };
export type CodeRule = {
  id: string;
  file: string;
  description: string;
  severity: Severity;
  frames: false | Theme[];
  check: (x: RuleInput) => Finding[] | Promise<Finding[]>;
};

const SEVERITIES = ['error', 'warn', 'review'];
type Color = string | readonly number[];
/** A colour as the helpers take it: a hex string as it is, a pixel ([r, g, b(, a)]) as its hex. */
export function hexOf(c: Color): string {
  if (typeof c === 'string') return c;
  if (Array.isArray(c) && c.length >= 3)
    return (
      '#' +
      c
        .slice(0, 3)
        .map((v) =>
          Math.max(0, Math.min(255, Math.round(Number(v))))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    );
  throw new Error(`a colour is a hex string ("#1a73e8") or a pixel ([r, g, b]), not ${JSON.stringify(c)}`);
}

/** The rule's module. Node imports the file (stripping its types); the web version's files live in browser storage,
 * which import() cannot reach, so it imports the file's text instead, as JavaScript: a tab has no TypeScript. */
async function importRule(file: string): Promise<{ default?: any }> {
  if (import.meta.url.startsWith('file:')) {
    const version = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    return import(/* @vite-ignore */ pathToFileURL(file).href + '?v=' + version);
  }
  const url = URL.createObjectURL(new Blob([fs.readFileSync(file, 'utf8')], { type: 'text/javascript' }));
  try {
    return await import(/* @vite-ignore */ url);
  } catch (e) {
    const why = (e as Error).message.split('\n')[0];
    throw new Error(
      `it does not run as JavaScript (${why}). The web version runs lint/<id>.ts as plain JavaScript: leave out type annotations, interfaces, \`as\` casts and imports (everything the rule needs comes in check's argument)`,
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Load one rule module (fresh each time its file changes). Throws with what is wrong with it. */
export async function loadRule(file: string): Promise<CodeRule> {
  const id = path.basename(file, '.ts');
  const m = await importRule(file);
  const r = m.default;
  if (!r || typeof r !== 'object') throw new Error('it must `export default { description, check }`');
  if (typeof r.check !== 'function') throw new Error('check must be a function returning a list of issues');
  if (typeof r.description !== 'string' || !r.description.trim()) throw new Error('description must say in words what the rule wants');
  if (r.severity !== undefined && !SEVERITIES.includes(r.severity)) throw new Error(`severity must be one of ${SEVERITIES.join(', ')}`);
  const themes = Array.isArray(r.themes) ? r.themes.filter((t: unknown) => t === 'light' || t === 'dark') : ['light'];
  return {
    id,
    file,
    description: r.description.trim(),
    severity: r.severity ?? 'warn',
    frames: r.frames ? (themes.length ? themes : ['light']) : false,
    check: r.check,
  };
}

/** The project's code rules, each loaded or with why it would not load. */
export async function codeRules(p: Project): Promise<(CodeRule | { id: string; file: string; error: string })[]> {
  const d = dirOf(p);
  if (!fs.existsSync(d)) return [];
  const out = [];
  for (const n of fs
    .readdirSync(d)
    .filter((f) => f.endsWith('.ts') && ID.test(f.slice(0, -3)))
    .sort()) {
    const file = path.join(d, n);
    try {
      out.push(await loadRule(file));
    } catch (e) {
      out.push({ id: n.slice(0, -3), file, error: (e as Error).message.split('\n')[0] });
    }
  }
  return out;
}

async function paint(renderer: Renderer, tg: Target, c: Compiled, themes: Theme[], outDir: string): Promise<Frame[]> {
  const { PNG } = await import('pngjs');
  const frames = shots(c).map((s) => Math.round((s.startFrame + s.endFrame) / 2));
  const out: Frame[] = [];
  for (const theme of themes) {
    const files = await renderer.stills(tg, frames, { theme, outDir: path.join(outDir, 'lint-frames') });
    for (const f of files) {
      const png = PNG.sync.read(fs.readFileSync(f.file));
      const sx = png.width / c.meta.width,
        sy = png.height / c.meta.height;
      const group = groupAtTime(c, f.frame / c.meta.fps).id;
      const data = new Uint8Array(png.data);
      out.push({
        group,
        t: f.t,
        theme,
        width: png.width,
        height: png.height,
        data,
        at(x, y) {
          const px = Math.min(png.width - 1, Math.max(0, Math.round(x * sx))),
            py = Math.min(png.height - 1, Math.max(0, Math.round(y * sy)));
          const k = (py * png.width + px) * 4;
          return [data[k], data[k + 1], data[k + 2], data[k + 3]];
        },
      });
    }
  }
  return out;
}

/** Run every code rule on a compiled target. Rules that need pixels run only when render is on. */
export async function runCodeRules(
  ctx: { project: Project; renderer: Renderer; outDir: string },
  tg: Target,
  c: Compiled,
  render: boolean,
  only?: CodeRule[],
): Promise<Issue[]> {
  const rules = only ?? (await codeRules(ctx.project));
  if (!rules.length) return [];
  const issues: Issue[] = [];
  const wanted = new Set(rules.flatMap((r) => ('check' in r && r.frames && render ? r.frames : [])));
  const frames = wanted.size ? await paint(ctx.renderer, tg, c, [...wanted], ctx.outDir) : [];
  const base: Omit<RuleInput, 'frames'> = {
    doc: c,
    groups: c.groups,
    features: (id) => {
      const g = groupOf(c, id);
      if (g) return compositionFeatures(c, g);
      const l = layerOf(c, id);
      if (!l) throw coded('element/missing', { id }, `no element "${id}"`);
      return features(c, groupOf(c, l.group)!, l);
    },
    color: {
      oklch: (c) => oklch(hexOf(c)),
      deltaE: (a, b) => deltaE(hexOf(a), hexOf(b)),
      contrast: (a, b) => contrastRatio(hexOf(a), hexOf(b)),
      family: (c) => hueFamily(oklch(hexOf(c))),
    },
    box: (id) => {
      const l = layerOf(c, id);
      const b = l ? layerBox(c, l) : null;
      return b ? { x: b.x, y: b.y, w: b.w, h: b.h } : null;
    },
  };
  for (const r of rules) {
    const rule = `project/${r.id}`;
    if (!('check' in r)) {
      issues.push({
        rule,
        severity: 'error',
        message: `lint/${r.id}.ts does not load: ${r.error}`,
        fix: `Fix lint/${r.id}.ts, then check_lint_rule { id: "${r.id}" }.`,
      });
      continue;
    }
    if (r.frames && !render) continue;
    try {
      const found = await r.check({ ...base, frames: r.frames ? frames.filter((f) => (r.frames as Theme[]).includes(f.theme)) : [] });
      if (!Array.isArray(found)) throw new Error('check returned something other than a list');
      for (const x of found) {
        if (!x || typeof x.message !== 'string') continue;
        issues.push({
          rule,
          severity: x.severity && SEVERITIES.includes(x.severity) ? x.severity : r.severity,
          message: x.message,
          fix: x.fix ?? r.description,
          ...((x.element ?? x.layer) ? { layer: x.element ?? x.layer } : {}),
          ...(typeof x.t === 'number' ? { t: x.t } : {}),
        });
      }
    } catch (e) {
      issues.push({
        rule,
        severity: 'error',
        message: `lint/${r.id}.ts failed: ${(e as Error).message.split('\n')[0]}`,
        fix: `Fix lint/${r.id}.ts, then check_lint_rule { id: "${r.id}" }.`,
      });
    }
  }
  return issues;
}
