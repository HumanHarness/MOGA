// Which spaces of a project's colour configuration its layers' colour space transforms name (docs/decisions/colour.md,
// "A colour space transform on a layer"): `cstSource` and `cstTarget` on a Video or Image written `ocio:<name>`, fixed
// or keyed. set_project_colour reads them before it replaces a config, so a change that would leave one naming a space
// the new config lacks (or cannot convert) is refused with every such use, before anything is written.
import fs from 'node:fs';
import path from 'node:path';
import type { ColourConfigInfo } from '../colour-config.ts';
import { parseTsx } from '../tsx-parse.ts';
import { tsxFiles } from '../tsx-files.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';

/** One layer's use of a configuration's space: the file, the element's ids from the root, the attribute, the space. */
export type CstUse = { path: string; element: string; attr: 'cstSource' | 'cstTarget'; space: string };

const ATTRS = ['cstSource', 'cstTarget'] as const;
// a quoted string anywhere in the attribute's source: a fixed value, or each key's value
const OCIO = /(["'])ocio:((?:(?!\1).)+)\1/g;

/** Every `ocio:` space a composition's layers name, in file and tree order. A file that does not parse is passed over:
 * it names nothing the engine draws. */
export function cstUses(dir: string): CstUse[] {
  const out: CstUse[] = [];
  for (const rel of tsxFiles(dir)) {
    let root: TsxEl[];
    try {
      root = parseTsx(fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8')).root;
    } catch {
      continue;
    }
    const walk = (el: TsxEl, at: string[]) => {
      const ids = el.id ? [...at, el.id] : at;
      if (el.tag === 'Video' || el.tag === 'Image')
        for (const attr of ATTRS)
          for (const m of (el.attrs[attr] ?? '').matchAll(OCIO)) out.push({ path: rel, element: ids.slice(1).join('/') || el.id, attr, space: m[2]! });
      for (const c of el.children) walk(c, ids);
    };
    for (const el of root) walk(el, []);
  }
  return out;
}

/** The uses a configuration cannot serve: a space it does not have by name or alias (OpenColorIO finds them without
 * regard to case), or one MOGA cannot convert, each with why. */
export function brokenUses(uses: CstUse[], info: Pick<ColourConfigInfo, 'spaces' | 'roles'>): (CstUse & { why: string })[] {
  const roles = new Map(Object.entries(info.roles ?? {}).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]));
  const find = (name: string) => {
    const n = roles.get(name.toLowerCase()) ?? name.toLowerCase();
    return info.spaces.find((s) => s.name.toLowerCase() === n || s.aliases.some((a) => a.toLowerCase() === n));
  };
  return uses.flatMap((u) => {
    const s = find(u.space);
    if (!s) return [{ ...u, why: 'the configuration has no such space' }];
    if (!s.usable) return [{ ...u, why: s.why ?? 'MOGA cannot convert it' }];
    return [];
  });
}

/** set_project_colour's check of a configuration before anything is written (ops/project-colour.ts `ColourCheck`):
 * throws `ocio/cst-space` with every layer the configuration would break. */
export function checkCstUses(dir: string, info: Pick<ColourConfigInfo, 'spaces' | 'roles'>) {
  const broken = brokenUses(cstUses(dir), info);
  if (!broken.length) return;
  const message = describeBroken(broken);
  throw Object.assign(new Error(message), { cause: { code: 'ocio/cst-space', message, space: broken[0]!.space }, broken });
}

export function describeBroken(broken: (CstUse & { why: string })[]): string {
  const list = broken.map((b) => `${b.path} ${b.element} ${b.attr}="ocio:${b.space}" (${b.why})`);
  return `this configuration would break ${broken.length === 1 ? 'a colour space transform' : `${broken.length} colour space transforms`}: ${list.join('; ')}. Choose a configuration that has these spaces, or change those layers first (set_tsx_attr cstSource/cstTarget)`;
}
