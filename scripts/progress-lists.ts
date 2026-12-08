// Design lint, progress/remount: a progress indicator in a list keeps its place while the list changes. A progress
// line glides from one value to the next because its component lives on between values (ui/progress.tsx follows the
// value on a spring, progress-follow.ts). A list drawn with `.map()` inside JSX is drawn again, every row made anew,
// whenever the list changes, and a list of jobs changes on every step it reports: each new bar starts at the value it
// is given, so the line jumps from step to step instead of growing (the Exports panel did, while the library's
// placeholders, in a keyed <Each>, glided). The check: a `.map()` (or `.flatMap()`) whose callback draws a progress
// indicator, or a component of the Studio that draws one, however deep. Draw the list with
// `<Each of={…} key={(x) => x.id}>`, which keeps each row while its key stays.
import path from 'node:path';
import { parseSync } from 'vite';

/** The Studio's progress indicators (studio/ui/progress.tsx, studio/ui/button.tsx). */
export const PROGRESS = new Set(['LinearProgress', 'CircularProgress', 'ProgressButton']);

export type ProgressFinding = { rule: string; file: string; line: number; message: string; fix: string };
type Node = { type: string; start: number; end: number; [k: string]: unknown };

const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string';
function walk(n: Node, f: (n: Node) => void) {
  f(n);
  for (const [k, v] of Object.entries(n)) {
    if (k === 'parent') continue;
    for (const x of Array.isArray(v) ? v : [v]) if (isNode(x)) walk(x, f);
  }
}
const FUNCTIONS = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);
const nameOf = (n: unknown): string | null => (isNode(n) && (n.type === 'Identifier' || n.type === 'JSXIdentifier') ? String(n.name) : null);
/** The component names a node draws (`<Name …>`), and whether it runs `progressFrames(…)` (an indicator of its own). */
function drawn(n: Node): { tags: Set<string>; frames: boolean } {
  const tags = new Set<string>();
  let frames = false;
  walk(n, (x) => {
    if (x.type === 'JSXOpeningElement' && nameOf(x.name)) tags.add(nameOf(x.name)!);
    if (x.type === 'CallExpression' && nameOf(x.callee) === 'progressFrames') frames = true;
  });
  return { tags, frames };
}

function resolveImport(from: string, spec: string, known: Set<string>): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)).replace(/\.(tsx?)$/, '');
  for (const ext of ['.tsx', '.ts', '/index.tsx', '/index.ts']) if (known.has(base + ext)) return base + ext;
  return null;
}

export function checkProgressLists(files: { rel: string; text: string }[]): ProgressFinding[] {
  const parsed = files
    .filter((f) => f.rel.startsWith('studio/') && /\.tsx?$/.test(f.rel))
    .map((f) => ({ ...f, root: parseSync(f.rel, f.text, { lang: f.rel.endsWith('x') ? 'tsx' : 'ts' }).program as unknown as Node }));
  const known = new Set(parsed.map((f) => f.rel));
  // every component of the Studio (a capitalised function) as `file:name`, with what it draws, and each file's imported
  // names, so a <Row> is the Row its own file means
  const components = new Map<string, { tags: Set<string>; frames: boolean }[]>();
  const imports = new Map<string, Map<string, string>>();
  for (const f of parsed) {
    const mine = new Map<string, string>();
    imports.set(f.rel, mine);
    const add = (name: string | null, fn: unknown) => {
      if (!name || !/^[A-Z]/.test(name) || !isNode(fn) || !FUNCTIONS.has(fn.type)) return;
      const k = `${f.rel}:${name}`;
      components.set(k, [...(components.get(k) ?? []), drawn(fn)]);
    };
    walk(f.root, (n) => {
      if (n.type === 'FunctionDeclaration') add(nameOf(n.id), n);
      else if (n.type === 'VariableDeclarator') add(nameOf(n.id), n.init);
      else if (n.type === 'ImportDeclaration') {
        const from = resolveImport(f.rel, String((n.source as Node).value), known);
        if (from)
          for (const s of n.specifiers as Node[])
            if (s.type === 'ImportSpecifier') mine.set(nameOf(s.local)!, `${from}:${nameOf(s.imported) ?? String((s.imported as Node).value)}`);
      }
    });
  }
  /** The component a tag drawn in `file` names: its own, or the one it imports. */
  const target = (file: string, tag: string) => (components.has(`${file}:${tag}`) ? `${file}:${tag}` : (imports.get(file)?.get(tag) ?? null));
  // the components that draw a progress indicator, through any depth of components
  const draws = new Set<string>();
  const indicator = (file: string, tag: string) => {
    const t = target(file, tag);
    return t ? draws.has(t) || PROGRESS.has(t.split(':')[1]!) : PROGRESS.has(tag);
  };
  for (let grew = true; grew;) {
    grew = false;
    for (const [k, bodies] of components) {
      const file = k.slice(0, k.lastIndexOf(':'));
      if (!draws.has(k) && bodies.some((b) => b.frames || [...b.tags].some((t) => indicator(file, t)))) {
        draws.add(k);
        grew = true;
      }
    }
  }
  const out: ProgressFinding[] = [];
  for (const f of parsed)
    walk(f.root, (n) => {
      if (n.type !== 'CallExpression' || !isNode(n.callee) || n.callee.type !== 'MemberExpression') return;
      const method = nameOf(n.callee.property);
      const fn = (n.arguments as Node[])[0];
      if ((method !== 'map' && method !== 'flatMap') || !isNode(fn) || !FUNCTIONS.has(fn.type)) return;
      const d = drawn(fn);
      const hit = [...d.tags].find((t) => indicator(f.rel, t)) ?? (d.frames ? 'progressFrames' : null);
      if (!hit) return;
      out.push({
        rule: 'progress/remount',
        file: f.rel,
        line: f.text.slice(0, n.start).split('\n').length,
        message: `.${method}() draws ${PROGRESS.has(hit) || hit === 'progressFrames' ? hit : `<${hit}>, which draws a progress indicator,`} anew on every change of its list, so the bar jumps from value to value`,
        fix: 'Draw the list with <Each of={list()} key={(x) => x.id}>{(x) => …}</Each>, so each row and its bar live on while the value glides.',
      });
    });
  return out;
}
