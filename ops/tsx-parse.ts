// Reads a MOGA 1.0 TSX file into the tree live sync carries (core/tsx-tree.ts), with oxc's parser. Throws a TsxError
// for a file that is not the format: it is then held on its copy and not sent (docs/decisions/tsx-format.md#recommend).
// A stand-in until the engine's own parser (engine/src/format.rs, the same oxc) answers trees to TypeScript; the trees
// must be the same.
import * as oxc from 'oxc-parser';
import { parseSync } from 'oxc-parser';
import { canonValue, freeId, type TsxEl, type TsxTop, type TsxTree } from '../core/tsx-tree.ts';
import { useTsxParser } from '../core/sync-patch.ts';

export class TsxError extends Error {
  readonly code: string;
  /** the byte offset it is at */
  readonly at: number;
  constructor(code: string, message: string, at: number) {
    super(message);
    this.code = code;
    this.at = at;
  }
}

type Comment = { type: 'Line' | 'Block'; value: string; start: number; end: number };
// oxc's ESTree nodes, as far as this reads them
type Node = { type: string; start: number; end: number; [k: string]: any };

/** A comment's text as lines, without its markers. */
const linesOf = (c: Comment) =>
  c.type === 'Line'
    ? [c.value.trim()]
    : c.value
        .split('\n')
        .map((l) => l.replace(/^\s*\*?\s?/, '').trimEnd())
        .filter((l, i, a) => l || (i > 0 && i < a.length - 1));

export function parseTsx(text: string): TsxTree {
  const r = parseSync('file.tsx', text, { lang: 'tsx' });
  if (r.errors.length) {
    const e = r.errors[0] as { message: string; labels?: { start: number }[] };
    throw new TsxError('syntax', e.message, e.labels?.[0]?.start ?? 0);
  }
  const comments = (r.comments as Comment[]).slice().sort((a, b) => a.start - b.start);
  let ci = 0;
  /** The comments starting before `pos` not yet taken, as lines. */
  const before = (pos: number): string[] => {
    const out: string[] = [];
    while (ci < comments.length && comments[ci]!.start < pos) out.push(...linesOf(comments[ci++]!));
    return out;
  };
  /** Skips the comments inside [start, end) (they stay in that source text). */
  const inside = (start: number, end: number) => {
    let has = false;
    while (ci < comments.length && comments[ci]!.start < end) {
      if (comments[ci]!.start >= start) has = true;
      ci++;
    }
    return has;
  };
  const hasComment = (start: number, end: number) => comments.some((c) => c.start >= start && c.end <= end);
  const src = (n: Node) => text.slice(n.start, n.end);

  /** `items.map((item, i) => <… />)`: the list, the function's parameters as written, and the element it draws. */
  const mapped = (x: Node): { list: string; params: string; body: Node } | null => {
    const f = x.type === 'CallExpression' ? x.arguments?.[0] : null;
    const m = x.callee;
    if (!f || f.type !== 'ArrowFunctionExpression' || m?.type !== 'MemberExpression' || m.computed) return null;
    if (m.object.type !== 'Identifier' || m.property.name !== 'map' || x.arguments.length !== 1) return null;
    let body = f.expression ? f.body : null;
    while (body?.type === 'ParenthesizedExpression') body = body.expression;
    // one element; or, where two copies' merge left the template two, a fragment of them (printed so by printEl)
    if ((body?.type !== 'JSXElement' && body?.type !== 'JSXFragment') || f.params.some((p: Node) => p.type !== 'Identifier')) return null;
    return { list: m.object.name, params: f.params.map((p: Node) => p.name as string).join(', '), body };
  };

  const el = (n: Node, lead: string[]): TsxEl => {
    const o = n.openingElement as Node;
    if (o.name.type !== 'JSXIdentifier') throw new TsxError('unknown-element', 'an element is named by one identifier', o.start);
    const tag = o.name.name as string;
    let id: string | undefined;
    const attrs: Record<string, string> = {};
    const between: string[] = [];
    for (const a of o.attributes as Node[]) {
      between.push(...before(a.start));
      if (a.type !== 'JSXAttribute') throw new TsxError('unsupported-syntax', 'spread attributes are not the format', a.start);
      const name = a.name.type === 'JSXIdentifier' ? (a.name.name as string) : src(a.name);
      const v = a.value as Node | null;
      if (name === 'id') {
        const lit = v?.type === 'Literal' ? v : v?.type === 'JSXExpressionContainer' && v.expression.type === 'Literal' ? v.expression : null;
        if (!lit || typeof lit.value !== 'string') throw new TsxError('bad-id', 'an id is a string literal', a.start);
        id = lit.value;
        inside(a.start, a.end);
        continue;
      }
      attrs[name] = v ? canonValue(src(v), hasComment(v.start, v.end)) : '{true}';
      inside(a.start, a.end);
    }
    between.push(...before(o.end));
    const children: TsxEl[] = [];
    let pending: string[] = [];
    for (const c of (n.children ?? []) as Node[]) {
      if (c.type === 'JSXText') {
        if (c.value.trim()) throw new TsxError('unsupported-child', 'text goes in a <Text> element’s `text`', c.start);
        continue;
      }
      if (c.type === 'JSXExpressionContainer' && c.expression.type === 'JSXEmptyExpression') {
        pending.push(...before(c.end));
        continue;
      }
      const map = c.type === 'JSXExpressionContainer' ? mapped(c.expression as Node) : null;
      if (map) {
        // `{items.map((item, i) => <… />)}`: its one element, under a `{map}` node that names the list and the function's
        // parameters
        const lead = [...pending, ...before(c.start)];
        const body =
          map.body.type === 'JSXFragment'
            ? (map.body.children as Node[]).filter((x) => x.type === 'JSXElement').map((x) => el(x, before(x.start)))
            : [el(map.body, before(map.body.start))];
        inside(map.body.end, c.end);
        pending = [];
        children.push({
          id: `{map}${map.list}`,
          tag: '{map}',
          attrs: { list: map.list, params: map.params },
          ...(lead.length ? { lead } : {}),
          children: body,
        });
        continue;
      }
      if (c.type !== 'JSXElement')
        throw new TsxError(
          'unsupported-child',
          'a child is an element or `{list.map((item, i) => <… />)}`; other computed children are not the format',
          c.start,
        );
      const child = el(c, [...pending, ...before(c.start)]);
      pending = [];
      children.push(child);
    }
    const tail = [...pending, ...before(n.end)];
    // an element with no id gets one, the same on every copy (lint's fix, written back when the file is printed)
    const taken = new Set(children.map((c) => c.id));
    for (const c of children)
      if (c.id.startsWith('\0')) {
        c.id = freeId(c.tag.toLowerCase(), taken);
        taken.add(c.id);
      }
    const ids = new Set<string>();
    for (const c of children) {
      if (ids.has(c.id)) throw new TsxError('duplicate-id', `two children of "${id ?? tag}" have the id "${c.id}"`, n.start);
      ids.add(c.id);
    }
    const lines = [...lead, ...between];
    return {
      id: id ?? `\0${tag}`,
      tag,
      attrs,
      ...(lines.length ? { lead: lines } : {}),
      children,
      ...(tail.length ? { tail } : {}),
    };
  };

  const tops: TsxTop[] = [];
  let root: TsxEl | undefined;
  let form: 'value' | 'fn' = 'value';
  let name: string | undefined;
  const lets: string[] = [];
  let n = 0;
  const trailing: string[] = [];
  for (const st of r.program.body as Node[]) {
    const lead = before(st.start);
    if (st.type === 'ExportDefaultDeclaration') {
      let d = st.declaration as Node;
      if ((d.type === 'ArrowFunctionExpression' || d.type === 'FunctionDeclaration') && !d.params.length) {
        form = 'fn';
        if (d.type === 'FunctionDeclaration' && d.id) name = d.id.name as string;
        if (d.type === 'ArrowFunctionExpression' && d.expression) d = d.body;
        else {
          // `const` lines, then one return: the lines are kept as written, one statement a line
          const body = (d.body?.body ?? []) as Node[];
          const ret = body.at(-1);
          if (!ret || ret.type !== 'ReturnStatement' || body.slice(0, -1).some((x) => x.type !== 'VariableDeclaration' || x.kind !== 'const'))
            throw new TsxError('no-export', 'a component is `const` lines and one return of an element', d.start);
          for (const x of body.slice(0, -1)) {
            lets.push(...before(x.start).map((c) => `// ${c}`));
            lets.push(canonValue(src(x).replace(/;?\s*$/, ';')));
          }
          lets.push(...before(ret.start).map((c) => `// ${c}`));
          d = ret.argument;
        }
      }
      while (d?.type === 'ParenthesizedExpression') d = d.expression;
      if (d?.type === 'JSXElement') {
        root = el(d, [...lead, ...before(d.start)]);
        if (root.id.startsWith('\0')) root.id = root.tag.toLowerCase();
        trailing.push(...before(st.end));
        continue;
      }
      throw new TsxError('no-export', 'the default export is an element, or a function with no parameters that answers one', st.start);
    }
    const id =
      st.type === 'ImportDeclaration'
        ? `import:${st.source.value}`
        : st.type === 'ExportNamedDeclaration' && st.declaration?.type === 'VariableDeclaration'
          ? `export:${st.declaration.declarations[0].id.name}`
          : `stmt:${++n}`;
    if (tops.some((t) => t.id === id)) throw new TsxError('duplicate-import', `"${id}" is written twice`, st.start);
    inside(st.start, st.end);
    tops.push({ id, src: src(st).trim(), ...(lead.length ? { lead } : {}) });
  }
  const end = [...trailing, ...before(Infinity)];
  return {
    $tsx: 1,
    tops,
    form,
    ...(name ? { name } : {}),
    ...(lets.length ? { lets } : {}),
    root: root ? [root] : [],
    ...(end.length ? { end } : {}),
  };
}

// where the parser loads when first needed (the web version's Wasm, web/src/node/oxc.ts), sync waits for it
useTsxParser(parseTsx, (oxc as { load?: () => Promise<void> }).load);
