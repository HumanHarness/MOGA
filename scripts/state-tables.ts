// Design lint, state/table: a value that moves through states keeps them in a table and moves only through it. A type
// that is a union of objects told apart by a string `s` (`{ s: 'idle' } | { s: 'loading'; … }`, ops/live-link.ts Link)
// is such a value: its file passes a table of where each state may go to `machine` (core/machine.ts), so a move the
// table does not have throws, and its TLA+ model checks the same table. A file that throws "cannot go from" itself
// keeps a table of its own beside machine's: one way only.
import { parseSync } from 'vite';

export type StateFinding = { rule: string; file: string; line: number; message: string; fix: string };
type Node = { type: string; start: number; [k: string]: unknown };

const isNode = (v: unknown): v is Node => !!v && typeof v === 'object' && typeof (v as Node).type === 'string';
function walk(n: Node, f: (n: Node) => void) {
  f(n);
  for (const v of Object.values(n)) {
    if (Array.isArray(v)) {
      for (const c of v) if (isNode(c)) walk(c, f);
    } else if (isNode(v)) walk(v, f);
  }
}

/** Whether a type is a union of object types, each with a string literal `s`. */
function stateUnion(t: Node): boolean {
  if (t.type !== 'TSUnionType') return false;
  const members = t.types as Node[];
  return (
    members.length >= 2 &&
    members.every(
      (m) =>
        m.type === 'TSTypeLiteral' &&
        (m.members as Node[]).some((p) => {
          if (p.type !== 'TSPropertySignature' || (p.key as Node)?.name !== 's') return false;
          const a = (p.typeAnnotation as Node | undefined)?.typeAnnotation as Node | undefined;
          return a?.type === 'TSLiteralType' && typeof (a.literal as Node).value === 'string';
        }),
    )
  );
}

export function checkStateTables(files: { rel: string; text: string }[]): StateFinding[] {
  const out: StateFinding[] = [];
  for (const f of files) {
    if (!/\.tsx?$/.test(f.rel) || f.rel.startsWith('test/') || f.rel.includes('/test/') || f.rel === 'core/machine.ts') continue;
    if (!f.text.includes("s: '") && !f.text.includes('cannot go from')) continue;
    const root = parseSync(f.rel, f.text, { lang: f.rel.endsWith('x') ? 'tsx' : 'ts' }).program as unknown as Node;
    const line = (at: number) => f.text.slice(0, at).split('\n').length;
    let unions: Node[] = [];
    let machines = 0;
    walk(root, (n) => {
      if (n.type === 'TSTypeAliasDeclaration' && stateUnion(n.typeAnnotation as Node)) unions.push(n);
      if (n.type === 'CallExpression' && (n.callee as Node).type === 'Identifier' && (n.callee as Node).name === 'machine') machines++;
      if (n.type === 'TemplateLiteral' || n.type === 'Literal') {
        const text = n.type === 'Literal' ? String(n.value) : (n.quasis as Node[]).map((q) => (q.value as { raw: string }).raw).join('');
        if (/cannot go from/.test(text))
          out.push({
            rule: 'state/table',
            file: f.rel,
            line: line(n.start),
            message: 'a move between states is refused by hand',
            fix: "Keep the states' table and pass it to machine() (core/machine.ts); its move() refuses what the table does not have.",
          });
      }
    });
    if (machines) unions = [];
    for (const u of unions)
      out.push({
        rule: 'state/table',
        file: f.rel,
        line: line(u.start),
        message: `${(u.id as Node).name} moves through states with no table`,
        fix: 'Write where each state may go as a table beside the type and move only through machine(name, table).move (core/machine.ts); model it in formal/ when it syncs or holds a value.',
      });
  }
  return out;
}
