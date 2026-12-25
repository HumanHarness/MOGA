// Reads what the `<Html>` pages of a composition declare may be tuned (core/page-values.ts) onto its tree. What is wrong
// in a block is lint's to say (`html/block`): a page that cannot be read adds nothing here.
import fs from 'node:fs';
import path from 'node:path';
import type { PageValue, PageValues, TsxEl, TsxTree } from '../core/tsx-tree.ts';
import { valueOf } from '../core/tsx-values.ts';

const BLOCK = /<script\s[^>]*type\s*=\s*["']?application\/moga\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/i;
const TYPES: Record<string, PageValue['type']> = { number: 'number', color: 'color', string: 'text' };

type Declared = { type?: unknown; default?: unknown; min?: unknown; max?: unknown; label?: unknown; group?: unknown };

/** The text of the page `src` names: the file in the project, or its folder's index.html. */
function pageText(dir: string, src: string): string | null {
  const v = valueOf(src);
  if (v.kind !== 'text') return null;
  const file = path.resolve(dir, v.text);
  if (path.relative(dir, file).startsWith('..')) return null;
  for (const at of [file, path.join(file, 'index.html')]) if (fs.statSync(at, { throwIfNoEntry: false })?.isFile()) return fs.readFileSync(at, 'utf8');
  return null;
}

function declaredIn(page: string): [string, Declared][] {
  try {
    const block = JSON.parse(BLOCK.exec(page)?.[1] ?? '{}') as { params?: Record<string, Declared> } | null;
    return Object.entries(block?.params ?? {}).filter(([, d]) => !!d && typeof d === 'object');
  } catch {
    return [];
  }
}

function valuesIn(page: string): PageValues {
  const out: PageValues = {};
  for (const [id, d] of declaredIn(page)) {
    const type = TYPES[String(d.type)];
    if (!type) continue;
    out[`param:${id}`] = {
      type,
      label: typeof d.label === 'string' ? d.label : id,
      ...(typeof d.default === (type === 'number' ? 'number' : 'string') ? { default: d.default as number | string } : {}),
      ...(typeof d.min === 'number' ? { min: d.min } : {}),
      ...(typeof d.max === 'number' ? { max: d.max } : {}),
      ...(typeof d.group === 'string' ? { group: d.group } : {}),
    };
  }
  return out;
}

/** The tree with `pages`: what each page its `<Html>` elements show declares, by the source of `src`. */
export function withPages(dir: string, tree: TsxTree): TsxTree {
  const pages: Record<string, PageValues> = {};
  const visit = (el: TsxEl) => {
    const src = el.tag === 'Html' ? el.attrs.src : undefined;
    if (src !== undefined && !(src in pages)) {
      const page = pageText(dir, src);
      if (page !== null) pages[src] = valuesIn(page);
    }
    el.children.forEach(visit);
  };
  tree.root.forEach(visit);
  return Object.keys(pages).length ? { ...tree, pages } : tree;
}
