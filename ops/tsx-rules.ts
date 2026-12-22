// Declarative checks on TSX. Only data crosses this boundary. A project's code rules for JSON
// compositions expect a different document and are never evaluated against a TSX syntax tree.
import fs from 'node:fs';
import path from 'node:path';
import { Ajv } from 'ajv';
import type { Lint } from '../core/chat-rpc.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { valueOf } from '../core/tsx-values.ts';
import { parseTsx } from './tsx-parse.ts';
import { compileTsx, tsxBoxesAt, type TsxBox } from './tsx-compile.ts';
import { sourceFiles } from './engine-preview.ts';

type Finding = Lint['issues'][number];
type Bounds = { min?: number; max?: number; severity?: 'warn' | 'error' };
type Rule = Bounds & {
  id: string;
  overrides?: Record<string, Bounds>;
  compositions?: string[];
  except?: Record<string, string>;
  tag?: string;
  attr?: string;
  pair?: [string, string];
  at?: number[];
};
const schema = new Ajv({ strictRequired: false });
const word = { type: 'string', pattern: '\\S' };
const number = { type: 'number' };
export const ruleSchema = {
  type: 'object',
  required: ['rules'],
  additionalProperties: false,
  properties: {
    rules: {
      type: 'array',
      items: {
        type: 'object',
        required: ['id'],
        additionalProperties: false,
        properties: {
          id: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_-]*$' },
          severity: { enum: ['error', 'warn'] },
          overrides: {
            type: 'object',
            additionalProperties: {
              type: 'object',
              additionalProperties: false,
              minProperties: 1,
              properties: { min: number, max: number, severity: { enum: ['warn', 'error'] } },
            },
          },
          compositions: { type: 'array', minItems: 1, items: word },
          except: { type: 'object', additionalProperties: word },
          tag: word,
          attr: word,
          min: number,
          max: number,
          pair: { type: 'array', items: word, minItems: 2, maxItems: 2, uniqueItems: true },
          at: { type: 'array', items: { type: 'number', minimum: 0 }, minItems: 1, maxItems: 60, uniqueItems: true },
        },
        oneOf: [
          { required: ['tag', 'attr'], anyOf: [{ required: ['min'] }, { required: ['max'] }], not: { anyOf: [{ required: ['pair'] }, { required: ['at'] }] } },
          { required: ['pair', 'at'], not: { anyOf: [{ required: ['tag'] }, { required: ['attr'] }, { required: ['min'] }] } },
        ],
      },
    },
  },
};
const validate = schema.compile<{ rules: Rule[] }>(ruleSchema);
export const RULE_FILE = 'lint/rules.json';

function parse(source: string): Rule[] {
  const value: unknown = JSON.parse(source);
  if (!validate(value)) throw Error(schema.errorsText(validate.errors));
  const seen = new Set<string>();
  for (const rule of value.rules) {
    if (seen.has(rule.id)) throw Error('Duplicate rule ' + rule.id);
    seen.add(rule.id);
    for (const extra of [{}, ...Object.values(rule.overrides ?? {})]) {
      const { min, max } = { ...rule, ...extra };
      if (min !== undefined && max !== undefined && min > max) throw Error(rule.id + ': min exceeds max');
      if (rule.pair && ((max ?? 0) < 0 || min !== undefined)) throw Error(rule.id + ': overlap needs a non-negative maximum');
    }
  }
  return value.rules;
}
function configured(dir: string) {
  const file = path.join(dir, RULE_FILE);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
}
const finding = (r: Rule, fields: Pick<Finding, 'message' | 'fix'> & Partial<Finding>): Finding => ({
  rule: 'project/' + r.id,
  severity: r.severity ?? 'warn',
  ...fields,
});
const problem = (message: string): Finding => ({ rule: 'project/config', severity: 'error', message, fix: 'Check ' + RULE_FILE });

function checkValues(source: string, rules: Rule[]) {
  const issues: Finding[] = [];
  const walk = (el: TsxEl) => {
    for (const rule of rules) {
      if (el.tag !== rule.tag || !rule.attr || !Object.hasOwn(el.attrs, rule.attr)) continue;
      const attr = rule.attr;
      const v = valueOf(el.attrs[attr]!);
      const check = (n: number, t?: number) => {
        const bound = rule.min !== undefined && n < rule.min ? rule.min : rule.max !== undefined && n > rule.max ? rule.max : undefined;
        if (bound === undefined) return;
        const when = t === undefined ? '' : ' at ' + t + 's local';
        issues.push(
          finding(rule, {
            element: el.id,
            param: attr,
            ...(t !== undefined ? { localTime: t } : {}),
            message: attr + when + ' is ' + n,
            fix: 'Set ' + attr + ' ' + (bound > n ? 'at least ' : 'at most ') + bound,
          }),
        );
      };
      if (v.kind === 'number') check(v.n);
      else if (v.kind === 'keys' && v.numeric) {
        for (const key of v.stops) if (typeof key.value === 'number') check(key.value, key.at);
      } else
        issues.push(
          finding(rule, {
            element: el.id,
            param: attr,
            severity: 'review',
            message: attr + ' is not a numeric literal or keyframe',
            fix: 'Check the evaluated value',
          }),
        );
    }
    el.children.forEach(walk);
  };
  parseTsx(source).root.forEach(walk);
  return issues;
}
function overlap(a: TsxBox, b: TsxBox) {
  const length = (axis: 0 | 1) => {
    const x = a.quad.map((p) => p[axis]),
      y = b.quad.map((p) => p[axis]);
    return Math.max(0, Math.min(Math.max(...x), Math.max(...y)) - Math.max(Math.min(...x), Math.min(...y)));
  };
  return length(0) * length(1);
}

export async function projectFindings(dir: string, rel: string, render: boolean, proposed?: string): Promise<Finding[]> {
  const config = configured(dir);
  if (config === undefined) return [];
  try {
    const name = path.basename(rel, '.tsx');
    const rules = parse(config)
      .filter((r) => (!r.compositions || r.compositions.includes(name)) && !Object.hasOwn(r.except ?? {}, name))
      .map((r) => ({ ...r, ...(r.overrides && Object.hasOwn(r.overrides, name) ? r.overrides[name] : {}) }));
    if (!rules.length) return [];
    const file = path.join(dir, rel);
    const issues = checkValues(proposed ?? fs.readFileSync(file, 'utf8'), rules);
    const visual = rules.filter((r) => r.pair);
    if (!visual.length) return issues;
    if (!render) {
      for (const r of visual) issues.push(finding(r, { severity: 'review', message: 'Frame bounds not checked', fix: 'Run lint with render: true' }));
      return issues;
    }
    const files = () => JSON.stringify(sourceFiles(file).files);
    const before = files();
    const times = [...new Set(visual.flatMap((r) => r.at!))];
    const result = await tsxBoxesAt(dir, rel, times);
    if (files() !== before || configured(dir) !== config)
      return [{ ...problem('Composition or rules changed during lint'), severity: 'review', fix: 'Run lint again' }];
    if ('diagnostics' in result) return [...issues, problem('Frame bounds unavailable. Resolve compiler diagnostics first.')];
    for (const r of visual) {
      const [first, second] = r.pair!;
      let measured = false;
      for (const t of r.at!) {
        const boxes = result.frames[times.indexOf(t)]!;
        const a = boxes.find((x) => x.id === first && x.visible),
          b = boxes.find((x) => x.id === second && x.visible);
        if (!a || !b) continue;
        measured = true;
        const area = overlap(a, b);
        if (area > (r.max ?? 0))
          issues.push(
            finding(r, {
              element: first,
              t,
              message: first + ' and ' + second + ' bounds overlap by ' + area.toFixed(1) + ' px² at ' + t + 's',
              fix: 'Reduce overlap to ' + (r.max ?? 0) + ' px² or less',
            }),
          );
      }
      if (!measured) issues.push(finding(r, { severity: 'review', message: 'No sampled frame showed both elements', fix: 'Check pair ids and at times' }));
    }
    return issues;
  } catch (e) {
    return [problem(String(e))];
  }
}

export async function changeNotes(dir: string, rel: string, before?: string) {
  if (configured(dir) === undefined) return '';
  const current = await projectFindings(dir, rel, false);
  const previous = before === undefined ? [] : await projectFindings(dir, rel, false, before);
  const key = (i: Finding) => JSON.stringify([i.rule, i.element, i.param, i.localTime, i.severity]);
  const was = new Set(previous.map(key)),
    now = new Set(current.map(key));
  const messages = current
    .filter((i) => !was.has(key(i)) || i.severity === 'error')
    .map((i) => [i.severity, i.rule, i.element, i.message, i.fix].filter(Boolean).join(' '));
  const resolved = previous.filter((i) => !now.has(key(i)));
  if (resolved.length)
    messages.push(
      'Resolved: ' +
        resolved
          .slice(0, 5)
          .map((i) => [i.rule, i.element].filter(Boolean).join(' '))
          .join(', '),
    );
  return messages.slice(0, 6).join('\n') + (messages.length > 6 ? '\nRun lint for remaining issues.' : '');
}

// Only inspect import relationships in projects that opted into checks.
export function affectedCompositions(dir: string, changed: string[]) {
  if (!changed.some((f) => f.endsWith('.tsx') || f === RULE_FILE) || configured(dir) === undefined) return [];
  const folder = path.join(dir, 'compositions');
  if (!fs.existsSync(folder)) return [];
  const paths = new Set(changed.map((f) => path.resolve(dir, f).split(path.sep).join('/')));
  return fs
    .readdirSync(folder)
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => 'compositions/' + f)
    .filter(
      (rel) => changed.includes(RULE_FILE) || changed.includes(rel) || Object.keys(sourceFiles(path.join(dir, rel)).files).some((file) => paths.has(file)),
    );
}

/** What the compiler refuses in the composition written at `rel` (compositions/<name>.tsx), as lines an agent acts on;
 * nothing for any other file, or one removed. */
export async function compileErrors(dir: string, rel: string): Promise<string> {
  if (!/^compositions\/[^/]+\.tsx$/.test(rel) || !fs.existsSync(path.join(dir, rel))) return '';
  const errors = (await compileTsx(dir, rel)).diagnostics.filter((d) => d.severity === 'error');
  if (!errors.length) return '';
  const lines = errors.slice(0, 5).map((d) => `- line ${d.line}, column ${d.column}: ${d.message}${d.expected ? ` (write: ${d.expected})` : ''}`);
  const more = errors.length > 5 ? `\n- and ${errors.length - 5} more` : '';
  return `${rel} was written but does not compile; fix:\n${lines.join('\n')}${more}`;
}

export async function changedRules(dir: string, changed: string[], before?: string) {
  const notes: string[] = [];
  if (changed.includes(RULE_FILE)) {
    const config = configured(dir);
    if (config !== undefined)
      try {
        parse(config);
      } catch (e) {
        return RULE_FILE + ': ' + String(e);
      }
  }
  for (const rel of affectedCompositions(dir, changed)) {
    const note = await changeNotes(dir, rel, changed.length === 1 && rel === changed[0] ? before : undefined);
    if (note) notes.push(rel + '\n' + note);
  }
  return notes.slice(0, 5).join('\n') + (notes.length > 5 ? '\nMore compositions have findings. Run lint for details.' : '');
}
