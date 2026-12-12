// Prototype: a TSX composition file seen as a structure (elements by id path, attributes by name, top-level
// statements by key), a diff between two versions as changes, and those changes applied to any version of the text as
// splices. Not MOGA code: a throwaway to test whether structural sync of TSX holds up (see README.md).
import { parseSync } from 'oxc-parser';
import * as prettier from 'prettier';

type Span = { start: number; end: number };
export type Attr = {
  name: string;
  src: string;
  span: Span;
  valueSpan: Span | null;
};
export type El = {
  path: string;
  tag: string;
  parent: string; // '' for a root
  index: number;
  attrs: Map<string, Attr>;
  span: Span;
  open: Span; // the opening element
  selfClosing: boolean;
  lead: string; // comment lines right above it
  src: string;
};
export type Top = { key: string; src: string; span: Span };
export type Model = {
  text: string;
  els: Map<string, El>;
  order: string[];
  tops: Map<string, Top>;
  errors: number;
};

// Whitespace outside strings does not count: two versions that differ only in layout are the same value.
export const norm = (s: string) => s.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\s+/g, (m, q) => q ?? '').replace(/,([\]}])/g, '$1');

function leadComments(text: string, start: number): string {
  // the run of `//` lines and `{/* */}` right above start, read backwards line by line
  const out: string[] = [];
  let end = text.lastIndexOf('\n', start - 1);
  while (end > 0) {
    const s = text.lastIndexOf('\n', end - 1) + 1;
    const l = text.slice(s, end).trim();
    if (l.startsWith('//') || (l.startsWith('{/*') && l.endsWith('*/}'))) out.unshift(l);
    else break;
    end = s - 1;
  }
  return out.join('\n');
}

export function model(text: string): Model {
  const r = parseSync('f.tsx', text);
  const els = new Map<string, El>();
  const order: string[] = [];
  const tops = new Map<string, Top>();
  const walk = (node: any, parent: string, index: number) => {
    if (node?.type !== 'JSXElement') return;
    const o = node.openingElement;
    const attrs = new Map<string, Attr>();
    for (const a of o.attributes) {
      if (a.type !== 'JSXAttribute') continue;
      const name = a.name.name;
      const v = a.value;
      attrs.set(name, {
        name,
        src: v ? text.slice(v.start, v.end) : '{true}',
        span: { start: a.start, end: a.end },
        valueSpan: v ? { start: v.start, end: v.end } : null,
      });
    }
    const id = attrs.get('id')?.src.replace(/^\{?["']|["']\}?$/g, '') ?? `#${index}`;
    const path = parent ? `${parent}/${id}` : id;
    els.set(path, {
      path,
      tag: o.name.name,
      parent,
      index,
      attrs,
      span: { start: node.start, end: node.end },
      open: { start: o.start, end: o.end },
      selfClosing: o.selfClosing,
      lead: leadComments(text, node.start),
      src: text.slice(node.start, node.end),
    });
    order.push(path);
    let i = 0;
    for (const c of node.children ?? []) if (c.type === 'JSXElement') walk(c, path, i++);
  };
  for (const st of r.program.body as any[]) {
    let key: string;
    if (st.type === 'ImportDeclaration') key = `import:${st.source.value}`;
    else if (st.type === 'ExportDefaultDeclaration') {
      let d = st.declaration;
      while (d?.type === 'ParenthesizedExpression') d = d.expression;
      if (d?.type === 'JSXElement') {
        walk(d, '', 0);
        continue;
      }
      key = 'export:default';
    } else if (st.type === 'ExportNamedDeclaration' && st.declaration?.declarations) key = `export:${st.declaration.declarations[0].id.name}`;
    else key = `stmt:${text.slice(st.start, st.end).slice(0, 40)}`;
    tops.set(key, {
      key,
      src: text.slice(st.start, st.end),
      span: { start: st.start, end: st.end },
    });
  }
  return { text, els, order, tops, errors: r.errors.length };
}

export type Change =
  | { k: 'attr'; el: string; name: string; src: string }
  | { k: 'unattr'; el: string; name: string }
  | { k: 'add'; el: string; parent: string; after: string | null; src: string }
  | { k: 'del'; el: string }
  | { k: 'lead'; el: string; text: string }
  | { k: 'top'; key: string; src: string | null; after: string | null }
  /** the order of an element's attributes, or of its children (by id path); names not given keep theirs after */
  | { k: 'aorder'; el: string; names: string[] }
  | { k: 'corder'; el: string; ids: string[] };

export function diff(a: Model, b: Model): Change[] {
  const out: Change[] = [];
  const topKeys = [...b.tops.keys()];
  for (const [k, t] of b.tops) {
    const old = a.tops.get(k);
    if (!old || norm(old.src) !== norm(t.src))
      out.push({
        k: 'top',
        key: k,
        src: t.src,
        after: topKeys[topKeys.indexOf(k) - 1] ?? null,
      });
  }
  for (const k of a.tops.keys()) if (!b.tops.has(k)) out.push({ k: 'top', key: k, src: null, after: null });
  for (const p of a.order) if (!b.els.has(p) && !(a.els.get(p)!.parent && !b.els.has(a.els.get(p)!.parent))) out.push({ k: 'del', el: p });
  for (const p of b.order) {
    const e = b.els.get(p)!;
    const o = a.els.get(p);
    if (!o) {
      if (e.parent && !a.els.has(e.parent)) continue; // comes with its new parent
      const sibs = b.order.filter((q) => b.els.get(q)!.parent === e.parent);
      const prev = sibs[sibs.indexOf(p) - 1] ?? null;
      out.push({
        k: 'add',
        el: p,
        parent: e.parent,
        after: prev,
        src: (e.lead ? e.lead + '\n' : '') + e.src,
      });
      continue;
    }
    for (const [n, at] of e.attrs) {
      const oa = o.attrs.get(n);
      if (!oa || norm(oa.src) !== norm(at.src)) out.push({ k: 'attr', el: p, name: n, src: at.src });
    }
    for (const n of o.attrs.keys()) if (!e.attrs.has(n)) out.push({ k: 'unattr', el: p, name: n });
    if (o.lead !== e.lead) out.push({ k: 'lead', el: p, text: e.lead });
  }
  for (const p of b.order) {
    const o = a.els.get(p);
    if (!o) continue;
    const e = b.els.get(p)!;
    const an = [...e.attrs.keys()].filter((n) => o.attrs.has(n));
    const ao = [...o.attrs.keys()].filter((n) => e.attrs.has(n));
    if (an.join() !== ao.join()) out.push({ k: 'aorder', el: p, names: [...e.attrs.keys()] });
    const kids = (m: Model) => m.order.filter((q) => m.els.get(q)!.parent === p);
    const cn = kids(b).filter((q) => a.els.has(q));
    const co = kids(a).filter((q) => b.els.has(q));
    if (cn.join() !== co.join()) out.push({ k: 'corder', el: p, ids: kids(b) });
  }
  return out;
}

const indentAt = (text: string, pos: number) => {
  const ls = text.lastIndexOf('\n', pos - 1) + 1;
  return text.slice(ls, pos).match(/^\s*/)![0];
};

/** Applies changes in order to text; a change whose target is gone is dropped (as live sync does today). */
export function apply(text: string, changes: Change[]): { text: string; dropped: Change[] } {
  const dropped: Change[] = [];
  for (const c of changes) {
    const m = model(text);
    const splice = (s: number, e: number, t: string) => (text = text.slice(0, s) + t + text.slice(e));
    if (c.k === 'top') {
      const t = m.tops.get(c.key);
      if (c.src === null) {
        if (t) splice(t.span.start, t.span.end + (text[t.span.end] === '\n' ? 1 : 0), '');
      } else if (t) splice(t.span.start, t.span.end, c.src);
      else {
        const after = c.after ? m.tops.get(c.after) : null;
        const pos = after ? after.span.end : 0;
        splice(pos, pos, after ? '\n' + c.src : c.src + '\n');
      }
      continue;
    }
    if (c.k === 'add') {
      if (m.els.has(c.el)) continue; // already there
      const parent = c.parent ? m.els.get(c.parent) : null;
      if (c.parent && !parent) {
        dropped.push(c);
        continue;
      }
      const after = c.after ? m.els.get(c.after) : null;
      let pos: number, ind: string;
      if (after && after.parent === c.parent) {
        pos = after.span.end;
        ind = indentAt(text, after.span.start);
      } else if (parent) {
        if (parent.selfClosing) {
          dropped.push(c);
          continue;
        }
        pos = parent.open.end;
        ind = indentAt(text, parent.span.start) + '  ';
      } else {
        dropped.push(c);
        continue;
      }
      splice(pos, pos, '\n' + ind + c.src.split('\n').join('\n' + ind));
      continue;
    }
    const e = m.els.get(c.el);
    if (!e) {
      dropped.push(c);
      continue;
    }
    if (c.k === 'del') {
      let s = e.span.start;
      while (s > 0 && /[ \t]/.test(text[s - 1])) s--;
      if (text[s - 1] === '\n') s--;
      splice(s, e.span.end, '');
    } else if (c.k === 'attr') {
      const a = e.attrs.get(c.name);
      if (a?.valueSpan) splice(a.valueSpan.start, a.valueSpan.end, c.src);
      else if (a) splice(a.span.start, a.span.end, `${c.name}=${c.src}`);
      else {
        const last = [...e.attrs.values()].pop();
        const pos = last ? last.span.end : e.open.start + 1 + e.tag.length;
        splice(pos, pos, ` ${c.name}=${c.src}`);
      }
    } else if (c.k === 'unattr') {
      const a = e.attrs.get(c.name);
      if (a) {
        let s = a.span.start;
        while (/\s/.test(text[s - 1])) s--;
        splice(s, a.span.end, '');
      }
    } else if (c.k === 'aorder') {
      const cur = [...e.attrs.values()];
      if (!cur.length) continue;
      const want = [...c.names.filter((n) => e.attrs.has(n)), ...cur.map((a) => a.name).filter((n) => !c.names.includes(n))];
      splice(cur[0].span.start, cur[cur.length - 1].span.end, want.map((n) => text.slice(e.attrs.get(n)!.span.start, e.attrs.get(n)!.span.end)).join(' '));
    } else if (c.k === 'corder') {
      const kids = m.order.filter((q) => m.els.get(q)!.parent === c.el).map((q) => m.els.get(q)!);
      if (kids.length < 2) continue;
      const from = (k: El) => (k.lead ? text.lastIndexOf(k.lead.split('\n')[0], k.span.start) : k.span.start);
      const want = [...c.ids.filter((q) => kids.some((k) => k.path === q)), ...kids.map((k) => k.path).filter((q) => !c.ids.includes(q))];
      const ind = indentAt(text, kids[0].span.start);
      const s0 = from(kids[0]),
        e0 = kids[kids.length - 1].span.end;
      splice(s0, e0, want.map((q) => text.slice(from(m.els.get(q)!), m.els.get(q)!.span.end)).join('\n' + ind));
    } else if (c.k === 'lead') {
      const old = e.lead;
      const ind = indentAt(text, e.span.start);
      let s = e.span.start - ind.length;
      if (old) s = text.lastIndexOf(old.split('\n')[0], s);
      s = text.lastIndexOf('\n', s) + 1;
      splice(
        s,
        e.span.start,
        c.text
          ? c.text
              .split('\n')
              .map((l) => ind + l)
              .join('\n') +
              '\n' +
              ind
          : ind,
      );
    }
  }
  return { text, dropped };
}

/** The canonical layout: every write of a TSX file is printed this way, so layout is never a change. */
export const fmt = (text: string) =>
  prettier.format(text, {
    parser: 'typescript',
    filepath: 'f.tsx',
    printWidth: 120,
    singleQuote: true,
  });

// The other way round: the structure (JSON, merged by MOGA's own core/sync-patch.ts, unchanged) is what syncs and is
// kept, and the TSX file is only printed from it. Values the structure cannot read (an expression) are kept as their
// source text. Attributes are printed in one fixed order (id, then by name): an object's key order is not synced.
export type J = {
  id: string;
  tag: string;
  props: Record<string, string>;
  lead?: string;
  children: J[];
};
export function toJson(text: string) {
  const m = model(text);
  const node = (p: string): J => {
    const e = m.els.get(p)!;
    const props: Record<string, string> = {};
    for (const [n, a] of e.attrs) if (n !== 'id') props[n] = norm(a.src);
    return {
      id: p.split('/').pop()!,
      tag: e.tag,
      props,
      ...(e.lead ? { lead: e.lead } : {}),
      children: m.order.filter((q) => m.els.get(q)!.parent === p).map(node),
    };
  };
  const root = m.order.find((p) => !m.els.get(p)!.parent)!;
  return {
    tops: [...m.tops.values()].map((t) => ({ id: t.key, src: t.src })),
    root: [node(root)],
  };
}
export function print(doc: ReturnType<typeof toJson>): Promise<string> {
  const el = (j: J): string => {
    const at = [
      `id="${j.id}"`,
      ...Object.entries(j.props)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([n, v]) => `${n}=${v}`),
    ].join(' ');
    const lead = j.lead ? j.lead + '\n' : '';
    return lead + (j.children.length ? `<${j.tag} ${at}>\n${j.children.map(el).join('\n')}\n</${j.tag}>` : `<${j.tag} ${at} />`);
  };
  return fmt(`${doc.tops.map((t) => t.src).join('\n')}\n\nexport default (\n${el(doc.root[0])}\n);\n`);
}
