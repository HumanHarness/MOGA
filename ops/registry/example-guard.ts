// Bad examples as regression tests (guard_example, check_examples): a guard's rule must still find the example as it was
// judged, in either format, and no composition may hold one unchanged. Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import { isTsxSnapshot, type Example, type TsxSnapshot } from '../../core/library.ts';
import { fileOf } from '../code-rules.ts';
import { BUILT } from '../components.ts';
import { CODE_RULE_ID } from '../taste.ts';
import { RULES } from '../../core/lint.ts';
import type { Context } from '../context.ts';
import { RULE_FILE, ruleIds } from '../tsx-rules.ts';
import { tsxNames } from '../tsx-where.ts';
import { check as lint, proveGuard, type GuardProof } from '../verify.ts';
import { tsxLint, tsxOf } from './tsx-read.ts';

/** A rule by its full name: a built-in one, the project's taste rule (taste/<id>) or code rule (project/<id>); a bare id
 * names the project's. Undefined when there is none. */
function ruleNamed(ctx: Context, rule: string, tsx: boolean): string | undefined {
  if (RULES[rule]) return rule;
  const bare = rule.replace(/^(taste|project)\//, '');
  const own = tsx ? ruleIds(ctx.project.dir).includes(bare) : CODE_RULE_ID.test(bare) && fs.existsSync(fileOf(ctx.project, bare));
  if (!rule.startsWith('project/') && ctx.project.taste().rules.some((r) => r.id === bare)) return `taste/${bare}`;
  return own && !rule.startsWith('taste/') ? `project/${bare}` : undefined;
}

const prove = (ctx: Context, e: Example, rule: string): Promise<GuardProof> =>
  isTsxSnapshot(e.snapshot) ? proveTsx(ctx, e, e.snapshot, rule) : proveGuard(ctx, e, rule);

/** Each guarded example, and whether its rule still catches it. */
export async function checkGuards(ctx: Context, bad: Example[]) {
  const out = [];
  for (const e of bad) if (e.guard) out.push({ id: e.id, note: e.note, rule: e.guard.rule, caught: (await prove(ctx, e, e.guard.rule)).caught });
  return out;
}

/** Runs a bad example on its own and shows whether the rule it is to be guarded by catches it. */
export async function proveExample(ctx: Context, e: Example, named: string): Promise<GuardProof> {
  const tsx = isTsxSnapshot(e.snapshot);
  const rule = ruleNamed(ctx, named, tsx);
  // what the engine's compiler finds is a rule too: it is known by finding it
  const proof = rule || tsx ? await prove(ctx, e, rule ?? named) : undefined;
  if (proof && (rule || proof.caught)) return proof;
  throw new Error(
    `unknown rule "${named}". A lesson needs a rule first: add it (${tsx ? RULE_FILE : 'accept_rule for a taste rule, lint/<id>.ts and check_lint_rule for a code rule'}), then guard the example with it.`,
  );
}

async function proveTsx(ctx: Context, e: Example, s: TsxSnapshot, rule: string): Promise<GuardProof> {
  // the files as they were judged, in a folder of their own: what they import is the version judged too. A built folder,
  // which no list shows and no sync, upload or bundle carries
  const at = `compositions/${BUILT}/example-${e.id}`;
  const root = path.join(ctx.project.dir, at);
  try {
    for (const [rel, text] of Object.entries(s.files)) {
      const file = path.join(root, rel);
      if (path.relative(root, file).startsWith('..')) throw new Error(`example ${e.id} keeps a file outside the project: ${rel}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    }
    const { issues } = await tsxLint(ctx, `${at}/${s.file}`, { render: true });
    const own = (id?: string) => !s.element || id === s.element || !!id?.startsWith(s.element + '/');
    // what was judged is always a repeat of itself: that rule proves nothing here
    const hits = issues.filter((x) => x.rule === rule && x.rule !== 'example/repeat' && x.severity !== 'review' && own(x.element));
    return { example: e.id, rule, caught: hits.length > 0, issues: hits };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    // the folder all of them go in, once the last is done
    if (fs.existsSync(path.dirname(root)) && !fs.readdirSync(path.dirname(root)).length) fs.rmdirSync(path.dirname(root));
  }
}

/** Where a bad example is back, unchanged: in the composition named, or in any. */
export async function repeatedExamples(ctx: Context, composition?: string) {
  const out = [];
  for (const name of composition ? [composition] : new Set([...ctx.project.list('compositions'), ...tsxNames(ctx.project)])) {
    const rel = tsxOf(ctx, { composition: name });
    const { issues } = rel ? await tsxLint(ctx, rel) : await lint(ctx, { composition: name, render: false });
    out.push(
      ...issues
        .filter((x) => x.rule === 'example/repeat')
        .map((x) => ({ composition: name, example: x.example, ...(rel ? { element: x.element } : { layer: x.layer }) })),
    );
  }
  return out;
}
