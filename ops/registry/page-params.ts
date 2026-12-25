// The values an `<Html>` page declares in its one `application/moga+json` block (docs/decisions/html-pages.md, section
// 2), on what `element_params` answers for the element that shows it: each under the page's own label, type, range and
// group, and one the element does not write at the page's default, so a panel shows everything the page lets a person
// tune. What is wrong in a block is lint's to say (`html/block`): a page that cannot be read adds nothing here.
import fs from 'node:fs';
import path from 'node:path';
import type { ElementParams } from '../../core/params.ts';
import { valueOf } from '../../core/tsx-values.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';

const BLOCK = /<script\s[^>]*type\s*=\s*["']?application\/moga\+json["']?[^>]*>([\s\S]*?)<\/script\s*>/i;
const TYPES = { number: 'number', color: 'color', string: 'text' } as const;

type Declared = { type?: unknown; default?: unknown; min?: unknown; max?: unknown; label?: unknown; group?: unknown };

/** The text of the page an `<Html>` shows: the file `src` names in the project, or its folder's index.html. */
function pageText(dir: string, el: TsxEl): string | null {
  const src = el.attrs.src === undefined ? null : valueOf(el.attrs.src);
  if (src?.kind !== 'text') return null;
  const file = path.resolve(dir, src.text);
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

/** Gives `params`, what an element's own attributes answered, the looks its page declares, and adds what it leaves out. */
export function withPageParams(dir: string, el: TsxEl, params: ElementParams['params']) {
  if (el.tag !== 'Html') return;
  const page = pageText(dir, el);
  if (page === null) return;
  for (const [id, d] of declaredIn(page)) {
    const type = TYPES[d.type as keyof typeof TYPES];
    if (!type) continue;
    const name = `param:${id}`;
    const look = {
      type,
      label: typeof d.label === 'string' ? d.label : id,
      ...(typeof d.min === 'number' ? { min: d.min } : {}),
      ...(typeof d.max === 'number' ? { max: d.max } : {}),
      ...(typeof d.group === 'string' ? { group: d.group } : {}),
    };
    const at = params.findIndex((p) => p.name === name);
    if (at >= 0) params[at] = { ...params[at]!, ...look };
    else params.push({ name, prop: name, keyable: type !== 'text', value: d.default, ...look });
  }
}
