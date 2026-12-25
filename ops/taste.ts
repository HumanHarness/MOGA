// Styles and taste (DP1.6), after WeftCut ADR 0126.
//   styles/<name>/STYLE.md   a reusable style package: YAML front matter (seed, variant, tokens, motion presets and
//                            limits, maxHold) and prose that says what the style is going for. Built-ins ship in
//                            MOGA's styles/; a project may add its own in <project>/styles/<name>/.
//   <project>/TASTE.md       the project's taste: "extends: <style>[@<hash prefix>]", overrides, and prose.
// MOGA only reads TASTE.md; a person or an agent edits the file. Reads never fail: a bad field is dropped with a
// diagnostic and the style's value stands; an unknown style falls back to the default.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { BASE_LIMITS, mergeTokens } from '../core/core.ts';
import { parseDocument } from 'yaml';
import type { MotionLimits, MotionPreset, MotionRole, TasteRule, TokenTree } from '../core/types.ts';
import { relPath } from './rel.ts';
import { fileMemo } from './memo.ts';

export const DEFAULT_STYLE = 'm3-expressive';
const ROLES: MotionRole[] = ['enter', 'exit', 'emphasis', 'hold', 'progress'];

type Front = {
  name?: string;
  version?: number;
  description?: string;
  extends?: string;
  seed?: string;
  variant?: string;
  tokens?: TokenTree;
  maxHold?: number;
  motion?: { presets?: Record<string, unknown>; limits?: Record<string, unknown> };
  rules?: unknown;
};
export type StyleInfo = { name: string; version: number; description: string; hash: string; builtin: boolean; dir: string };
export type Taste = {
  /** The style TASTE.md extends, and the pin it asked for (if any). */
  style: StyleInfo;
  pin?: string;
  /** Where TASTE.md is, or null when the project has none (the default style applies). */
  file: string | null;
  seed?: string;
  variant?: string;
  tokens: TokenTree;
  maxHold: number;
  motion: Record<string, MotionPreset>;
  limits: MotionLimits;
  /** Taste rules: the style's, then the project's (same id replaces). */
  rules: TasteRule[];
  /** Where each rule (by id) is written: the style package it extends, or the project's TASTE.md. */
  ruleFrom: Record<string, 'style' | 'project'>;
  /** What the style and the project are going for, in words. */
  prose: { style: string; project: string };
  diagnostics: string[];
};

const BUILTIN = path.resolve(import.meta.dirname, '..', 'styles');

function split(text: string, where: string, diag: string[]): { front: Front; prose: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) return { front: {}, prose: text.trim() };
  try {
    const front = parseYaml(m[1]) ?? {};
    if (typeof front !== 'object' || Array.isArray(front)) throw new Error('front matter is not a map');
    return { front, prose: m[2].trim() };
  } catch (e) {
    diag.push(`${where}: front matter ignored (${(e as Error).message.split('\n')[0]})`);
    return { front: {}, prose: m[2].trim() };
  }
}

// Every file in a package counts toward its identity.
function hashDir(dir: string): string {
  const h = crypto.createHash('sha256');
  const walk = (d: string) => {
    for (const n of fs.readdirSync(d).sort()) {
      const p = path.join(d, n);
      if (fs.statSync(p).isDirectory()) walk(p);
      else h.update(path.relative(dir, p) + '\0').update(fs.readFileSync(p));
    }
  };
  walk(dir);
  return h.digest('hex');
}

/** Every file and folder the style packages a project can see are made of, for telling when one changed. */
export function styleFiles(projectDir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    out.push(d);
    if (!fs.existsSync(d)) return;
    for (const n of fs.readdirSync(d, { withFileTypes: true }))
      if (n.isDirectory()) walk(path.join(d, n.name));
      else out.push(path.join(d, n.name));
  };
  walk(BUILTIN);
  walk(path.join(projectDir, 'styles'));
  return out;
}
const memo = fileMemo<any>();

/** Style packages a project can extend: its own, then the built-ins (a project style never shadows a built-in). */
export function listStyles(projectDir: string): StyleInfo[] {
  return memo(
    'styles:' + projectDir,
    () => styleFiles(projectDir),
    () => readStyles(projectDir),
  );
}
function readStyles(projectDir: string): StyleInfo[] {
  const out = new Map<string, StyleInfo>();
  for (const [root, builtin] of [
    [BUILTIN, true],
    [path.join(projectDir, 'styles'), false],
  ] as const) {
    if (!fs.existsSync(root)) continue;
    for (const name of fs.readdirSync(root).sort()) {
      const dir = path.join(root, name);
      const f = path.join(dir, 'STYLE.md');
      if (out.has(name) || !fs.existsSync(f)) continue;
      const { front } = split(fs.readFileSync(f, 'utf8'), f, []);
      out.set(name, {
        name,
        version: Number(front.version) || 1,
        description: String(front.description || ''),
        hash: hashDir(dir),
        builtin,
        dir,
      });
    }
  }
  return [...out.values()];
}

const num = (v: unknown, ok: (n: number) => boolean) => typeof v === 'number' && Number.isFinite(v) && ok(v);

function presets(raw: unknown, where: string, diag: string[]): Record<string, MotionPreset> {
  const out: Record<string, MotionPreset> = {};
  if (raw === undefined) return out;
  if (!raw || typeof raw !== 'object') {
    diag.push(`${where}: motion.presets is not a map`);
    return out;
  }
  for (const [name, p] of Object.entries(raw as Record<string, any>)) {
    const bad = (why: string) => diag.push(`${where}: motion preset "${name}" dropped (${why})`);
    if (!/^[a-z][a-z0-9-]*$/.test(name)) bad('name: lowercase letters, digits and -');
    else if (!p || !ROLES.includes(p.role)) bad(`role must be one of ${ROLES.join(', ')}`);
    else if (!Array.isArray(p.steps) || !p.steps.length || p.steps.some((s: any) => !s || typeof s.prop !== 'string'))
      bad('steps: a list of { prop, from?, to?, at?, ease }');
    else out[name] = { role: p.role, ...(p.description ? { description: String(p.description) } : {}), steps: p.steps };
  }
  return out;
}

function limits(base: MotionLimits, raw: unknown, where: string, diag: string[], floorOnly: boolean): MotionLimits {
  const out = structuredClone(base);
  if (raw === undefined) return out;
  if (!raw || typeof raw !== 'object') {
    diag.push(`${where}: motion.limits is not a map`);
    return out;
  }
  const r = raw as Record<string, any>;
  for (const key of ['overshoot', 'settle'] as const)
    for (const [role, v] of Object.entries(r[key] || {})) {
      if (ROLES.includes(role as MotionRole) && num(v, (n) => n >= 0)) out[key][role as MotionRole] = v as number;
      else diag.push(`${where}: motion.limits.${key}.${role} ignored (a role and a number ≥ 0)`);
    }
  if (r.maxSpeed !== undefined) {
    if (!num(r.maxSpeed, (n) => n > 0)) diag.push(`${where}: motion.limits.maxSpeed ignored (a number of px/s)`);
    else if (floorOnly && r.maxSpeed > out.maxSpeed)
      diag.push(`${where}: motion.limits.maxSpeed ${r.maxSpeed} ignored: a taste may lower the speed limit (${out.maxSpeed}), not raise it`);
    else out.maxSpeed = r.maxSpeed;
  }
  if (r.minStagger !== undefined) {
    if (num(r.minStagger, (n) => n >= 0)) out.minStagger = r.minStagger;
    else diag.push(`${where}: motion.limits.minStagger ignored (seconds)`);
  }
  return out;
}

const SEVERITIES = ['error', 'warn', 'review'];
const LAYER_TYPES = ['text', 'rect', 'image', 'video', 'audio', 'component', 'shape', 'composition', 'code', 'html', 'adjustment'];
/** One taste rule from YAML, or the reason it is not one. */
export function checkRule(r: any): TasteRule | string {
  if (!r || typeof r !== 'object') return 'not a map';
  if (typeof r.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(r.id)) return 'id: lowercase letters, digits and -';
  if (typeof r.feature !== 'string' || !r.feature) return 'feature: a feature name (distill lists them)';
  // scene.* is the old name of composition.* (what a whole composition, or one nested in it, measures)
  if (r.feature.startsWith('scene.')) r = { ...r, feature: 'composition.' + r.feature.slice(6) };
  const n = (k: string) => r[k] === undefined || num(r[k], () => true);
  const names = (k: string) => r[k] === undefined || (Array.isArray(r[k]) && r[k].every((x: unknown) => typeof x === 'string'));
  if (!n('max') || !n('min')) return 'max/min: numbers';
  if (!names('not') || !names('only')) return 'not/only: lists of names';
  if (r.max === undefined && r.min === undefined && !r.not && !r.only) return 'needs max, min, not or only';
  if (r.severity !== undefined && !SEVERITIES.includes(r.severity)) return `severity: ${SEVERITIES.join(', ')}`;
  if (r.where?.type !== undefined && !LAYER_TYPES.includes(r.where.type)) return `where.type: ${LAYER_TYPES.join(', ')}`;
  // rect is the old name of a shape with no path
  if (r.where?.type === 'rect') r = { ...r, where: { ...r.where, type: 'shape' } };
  return {
    id: r.id,
    feature: r.feature,
    ...(r.max !== undefined ? { max: r.max } : {}),
    ...(r.min !== undefined ? { min: r.min } : {}),
    ...(r.not ? { not: r.not } : {}),
    ...(r.only ? { only: r.only } : {}),
    ...(r.where && (r.where.type || r.where.feature)
      ? {
          where: {
            ...(r.where.type ? { type: r.where.type } : {}),
            ...(typeof r.where.feature === 'string' ? { feature: r.where.feature } : {}),
            ...(num(r.where.min, () => true) ? { min: r.where.min } : {}),
            ...(num(r.where.max, () => true) ? { max: r.where.max } : {}),
          },
        }
      : {}),
    severity: r.severity || 'warn',
    ...(r.because ? { because: String(r.because) } : {}),
    ...(Array.isArray(r.cases)
      ? {
          cases: r.cases
            .filter((k: any) => k && typeof k.id === 'string' && (k.verdict === 'good' || k.verdict === 'bad') && ['number', 'string'].includes(typeof k.value))
            .map((k: any) => ({ id: k.id, verdict: k.verdict, value: k.value })),
        }
      : {}),
  };
}
function rules(raw: unknown, where: string, diag: string[]): TasteRule[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    diag.push(`${where}: rules is not a list`);
    return [];
  }
  return raw.flatMap((r, i) => {
    const ok = checkRule(r);
    if (typeof ok === 'string') {
      diag.push(`${where}: rule ${r?.id ?? i} dropped (${ok})`);
      return [];
    }
    return [ok];
  });
}

/** Add a rule to TASTE.md (or replace the one with its id), keeping the rest of the file as written. */
export function writeRule(projectDir: string, rule: TasteRule): void {
  const file = path.join(projectDir, 'TASTE.md');
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : `---\nextends: ${DEFAULT_STYLE}\n---\n`;
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n?[\s\S]*)$/.exec(text);
  const doc = parseDocument(m ? m[1] : '');
  const list = ((doc.toJS() || {}).rules || []) as TasteRule[];
  const next = [...list.filter((r) => r.id !== rule.id), rule];
  doc.set('rules', doc.createNode(next, { flow: false }));
  const front = String(doc).trimEnd();
  fs.writeFileSync(file, `---\n${front}\n---${m ? m[2] : '\n' + text}`);
}

/** The project's merged taste: its style, then TASTE.md over it. Kept until TASTE.md or a style package changes: a
 * shared value, never changed in place. */
export function readTaste(projectDir: string): Taste {
  return memo(
    'taste:' + projectDir,
    () => [path.join(projectDir, 'TASTE.md'), ...styleFiles(projectDir)],
    () => parseTaste(projectDir),
  );
}
function parseTaste(projectDir: string): Taste {
  const diag: string[] = [];
  const file = path.join(projectDir, 'TASTE.md');
  const has = fs.existsSync(file);
  const own = has ? split(fs.readFileSync(file, 'utf8'), 'TASTE.md', diag) : { front: {} as Front, prose: '' };
  const styles = listStyles(projectDir);
  const [name, pin] = String(own.front.extends || DEFAULT_STYLE).split('@');
  let style = styles.find((s) => s.name === name);
  if (!style) {
    diag.push(`TASTE.md: style "${name}" not found (styles: ${styles.map((s) => s.name).join(', ')}); using ${DEFAULT_STYLE}`);
    style = styles.find((s) => s.name === DEFAULT_STYLE)!;
  }
  if (pin && !style.hash.startsWith(pin))
    diag.push(`TASTE.md: pinned ${style.name}@${pin}, but the package is now @${style.hash.slice(0, 8)}; check what changed and update the pin`);
  const sf = path.join(style.dir, 'STYLE.md');
  const st = split(fs.readFileSync(sf, 'utf8'), `${style.name}/STYLE.md`, diag);

  const pick = <K extends 'seed' | 'variant'>(k: K) => {
    for (const [f, w] of [
      [own.front, 'TASTE.md'],
      [st.front, `${style.name}/STYLE.md`],
    ] as const) {
      const v = f[k];
      if (v === undefined) continue;
      if (typeof v === 'string' && /^[a-z-]+$/.test(v)) return v;
      diag.push(`${w}: ${k} ignored (a scheme name such as classic-blue, tonal-spot)`);
    }
    return undefined;
  };
  const tree = (v: unknown, w: string): TokenTree => {
    if (v === undefined) return {};
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as TokenTree;
    diag.push(`${w}: tokens ignored (a DTCG token tree)`);
    return {};
  };
  const hold = (v: unknown, w: string, fallback: number) => {
    if (v === undefined) return fallback;
    if (num(v, (n) => n > 0)) return v as number;
    diag.push(`${w}: maxHold ignored (seconds)`);
    return fallback;
  };
  const sw = `${style.name}/STYLE.md`;
  const ownRules = rules(own.front.rules, 'TASTE.md', diag);
  const styleRules = rules(st.front.rules, sw, diag).filter((r) => !ownRules.some((o) => o.id === r.id));
  return {
    style: { ...style, dir: relPath(projectDir, style.dir) || '.' },
    ...(pin ? { pin } : {}),
    file: has ? file : null,
    seed: pick('seed'),
    variant: pick('variant'),
    tokens: mergeTokens(tree(st.front.tokens, sw), tree(own.front.tokens, 'TASTE.md')),
    maxHold: hold(own.front.maxHold, 'TASTE.md', hold(st.front.maxHold, sw, 3)),
    motion: { ...presets(st.front.motion?.presets, sw, diag), ...presets(own.front.motion?.presets, 'TASTE.md', diag) },
    limits: limits(limits(BASE_LIMITS, st.front.motion?.limits, sw, diag, true), own.front.motion?.limits, 'TASTE.md', diag, true),
    rules: [...styleRules, ...ownRules],
    ruleFrom: Object.fromEntries([...styleRules.map((r) => [r.id, 'style'] as const), ...ownRules.map((r) => [r.id, 'project'] as const)]),
    prose: { style: st.prose, project: own.prose },
    diagnostics: diag,
  };
}

export type TasteMerge = {
  /** TASTE.md did not exist and is now the incoming one as it was. */
  created: boolean;
  presets: string[];
  rules: string[];
  tokens: string[];
  limits: string[];
  /** What differs and was kept as it is here. */
  warnings: string[];
};
/**
 * Brings another project's taste (the text of its TASTE.md) into this one. With no TASTE.md here it is taken as it
 * is. Otherwise only what is missing here is added (motion presets, rules by id, tokens, limits, and seed, variant,
 * maxHold or extends when this one leaves them unset), its prose is added under a heading naming where it came from,
 * and everything this taste already says stays: a difference is reported, never overwritten.
 */
export function mergeTaste(projectDir: string, theirsText: string, origin: string): TasteMerge {
  const file = path.join(projectDir, 'TASTE.md');
  const theirs = split(theirsText, `${origin} TASTE.md`, []);
  const t = theirs.front;
  const tokenLeaves = (tree: unknown, at: string[] = [], out: [string[], unknown][] = []) => {
    for (const [k, v] of Object.entries((tree as Record<string, unknown>) || {}))
      if (v && typeof v === 'object') {
        if ('$value' in v) out.push([[...at, k], v]);
        else tokenLeaves(v, [...at, k], out);
      }
    return out;
  };
  const out: TasteMerge = { created: false, presets: [], rules: [], tokens: [], limits: [], warnings: [] };
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, theirsText);
    out.created = true;
    out.presets = Object.keys(t.motion?.presets || {});
    out.rules = (Array.isArray(t.rules) ? t.rules : []).map((r: any) => String(r?.id));
    out.tokens = tokenLeaves(t.tokens).map(([p]) => p.join('.'));
    out.limits = Object.keys(t.motion?.limits || {});
    return out;
  }
  const text = fs.readFileSync(file, 'utf8');
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n?[\s\S]*)$/.exec(text);
  const doc = parseDocument(m ? m[1] : '');
  const mine = (doc.toJS() || {}) as Front;
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const differs = (what: string) => out.warnings.push(`${what}：这里已有，和「${origin}」的不同，保留了这里的`);
  for (const k of ['extends', 'seed', 'variant', 'maxHold'] as const) {
    if (t[k] === undefined) continue;
    if (mine[k] === undefined) doc.set(k, t[k]);
    else if (!same(mine[k], t[k])) differs(k);
  }
  for (const [n, v] of Object.entries(t.motion?.presets || {})) {
    const here = mine.motion?.presets?.[n];
    if (here === undefined) {
      doc.setIn(['motion', 'presets', n], doc.createNode(v));
      out.presets.push(n);
    } else if (!same(here, v)) differs(`动效预设 ${n}`);
  }
  for (const [n, v] of Object.entries(t.motion?.limits || {})) {
    const here = mine.motion?.limits?.[n];
    if (here === undefined) {
      doc.setIn(['motion', 'limits', n], doc.createNode(v));
      out.limits.push(n);
    } else if (!same(here, v)) differs(`motion.limits.${n}`);
  }
  for (const [p, v] of tokenLeaves(t.tokens)) {
    const here = p.reduce<any>((n, k) => (n && typeof n === 'object' ? n[k] : undefined), mine.tokens);
    if (here === undefined) {
      doc.setIn(['tokens', ...p], doc.createNode(v));
      out.tokens.push(p.join('.'));
    } else if (!same(here, v)) differs(`token ${p.join('.')}`);
  }
  const list = (Array.isArray(mine.rules) ? mine.rules : []) as TasteRule[];
  const added: TasteRule[] = [];
  for (const r of Array.isArray(t.rules) ? (t.rules as TasteRule[]) : []) {
    const here = list.find((x) => x?.id === r?.id);
    if (!here) added.push(r);
    else if (!same(here, r)) differs(`规则 ${r.id}`);
  }
  if (added.length) {
    doc.set('rules', doc.createNode([...list, ...added], { flow: false }));
    out.rules = added.map((r) => r.id);
  }
  let rest = m ? m[2] : '\n' + text;
  const heading = `## 来自「${origin}」的品味`;
  if (theirs.prose && !rest.includes(heading)) rest = `${rest.trimEnd()}\n\n${heading}\n\n${theirs.prose}\n`;
  fs.writeFileSync(file, `---\n${String(doc).trimEnd()}\n---${rest}`);
  return out;
}

/** A rule's bound in one line: "enter.overshoot ≤ 0.055", "color.family not brown", "text.split only char, word". */
export function boundOf(r: TasteRule): string {
  const parts = [
    r.min !== undefined ? `≥ ${r.min}` : '',
    r.max !== undefined ? `≤ ${r.max}` : '',
    r.not ? `not ${r.not.join(', ')}` : '',
    r.only ? `only ${r.only.join(', ')}` : '',
  ].filter(Boolean);
  const w = r.where;
  const scope = w
    ? [w.type, w.feature ? `${w.feature}${w.min !== undefined ? ` ≥ ${w.min}` : ''}${w.max !== undefined ? ` ≤ ${w.max}` : ''}` : ''].filter(Boolean).join(', ')
    : '';
  return `${r.feature} ${parts.join(' and ')}${scope ? ` (${scope})` : ''}`;
}

// ---------------------------------------------------------------- code rules: where they live (ops/code-rules.ts runs them)
export const CODE_RULE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const codeRuleDir = (p: { dir: string }) => path.join(p.dir, 'lint');
export const ruleFile = (p: { dir: string }, id: string) => {
  if (!CODE_RULE_ID.test(id)) throw new Error(`invalid rule id "${id}": lowercase letters, digits and dashes`);
  return path.join(codeRuleDir(p), id + '.ts');
};

/** A rule's description without running it (the library lists these; a broken one says why). */
export function describeRules(p: { dir: string }): { id: string; file: string; description: string }[] {
  const d = codeRuleDir(p);
  if (!fs.existsSync(d)) return [];
  return fs
    .readdirSync(d)
    .filter((f) => f.endsWith('.ts') && CODE_RULE_ID.test(f.slice(0, -3)))
    .sort()
    .map((n) => {
      const file = path.join(d, n);
      // the description as written, read without importing the module
      const m = /description\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/.exec(fs.readFileSync(file, 'utf8'));
      return { id: n.slice(0, -3), file, description: m ? m[2] : '' };
    });
}

// ---------------------------------------------------------------- one rule of the project's own TASTE.md (bundles)
const frontOf = (text: string) => /^---\r?\n([\s\S]*?)\r?\n---(\r?\n?[\s\S]*)$/.exec(text);

/** A rule written in this project's TASTE.md (not one its style brings), as written. */
export function ownTasteRule(projectDir: string, id: string): TasteRule | undefined {
  const file = path.join(projectDir, 'TASTE.md');
  if (!fs.existsSync(file)) return undefined;
  const m = frontOf(fs.readFileSync(file, 'utf8'));
  const rules = ((m ? parseYaml(m[1]) : null)?.rules ?? []) as TasteRule[];
  return Array.isArray(rules) ? rules.find((r) => r?.id === id) : undefined;
}

/** Writes a rule into TASTE.md: replaces the one with its id, or adds it at the end; the rest of the file is kept. */
export function putTasteRule(projectDir: string, rule: TasteRule): void {
  const file = path.join(projectDir, 'TASTE.md');
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '---\n\n---\n';
  const m = frontOf(text);
  const doc = parseDocument(m ? m[1] : '');
  const list = ((doc.toJS() || {}).rules ?? []) as TasteRule[];
  const k = list.findIndex((r) => r?.id === rule.id);
  const next = k >= 0 ? list.map((r, j) => (j === k ? rule : r)) : [...list, rule];
  doc.set('rules', doc.createNode(next, { flow: false }));
  const rest = m ? m[2] : '\n' + text;
  fs.writeFileSync(file, `---\n${String(doc).trimEnd()}\n---${rest}`);
}

/** TASTE.md's text without the tokens in its front matter; undefined when it has none. */
export function withoutTokens(projectDir: string): string | undefined {
  const file = path.join(projectDir, 'TASTE.md');
  const m = fs.existsSync(file) ? frontOf(fs.readFileSync(file, 'utf8')) : null;
  if (!m) return undefined;
  const doc = parseDocument(m[1]);
  return doc.delete('tokens') ? `---\n${String(doc).trimEnd()}\n---${m[2]}` : undefined;
}
