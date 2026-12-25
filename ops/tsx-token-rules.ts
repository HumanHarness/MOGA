// A size written as a number that a design token already holds, in a TSX composition: `size={48}` where
// `size={token("video.type.headline")}` says the same and changes with the token.
import fs from 'node:fs';
import path from 'node:path';
import type { Lint } from '../core/chat-rpc.ts';
import { flattenTokens } from '../core/core.ts';
import { RULES } from '../core/lint.ts';
import type { TsxEl } from '../core/tsx-tree.ts';
import { numberOf } from '../core/tsx-time.ts';
import type { Project } from './project.ts';
import { readOwn } from './tokens.ts';
import { parseTsx, TsxError } from './tsx-parse.ts';
import { partsFolder, tsxFiles } from './tsx-files.ts';

/** The attributes that hold a size a design system names. */
const SIZES = ['size', 'radius', 'gap', 'padding'];

/** One finding for each such size, in the composition at `rel` and its parts. */
export function sizeFindings(p: Project, rel: string): Lint['issues'] {
  const sizes = Object.entries(flattenTokens(p.tokens())).filter(([, t]) => t.type === 'dimension');
  const own = flattenTokens(readOwn(p));
  // the project's own first; of MOGA's, the type sizes, for a text
  const tokenOf = (el: TsxEl, attr: string, v: number) => {
    const same = sizes.filter(([, t]) => t.value === v).map(([name]) => name);
    return same.find((name) => name in own) ?? (el.tag === 'Text' && attr === 'size' ? same.find((name) => name.startsWith('video.type.')) : undefined);
  };
  const out: Lint['issues'] = [];
  const visit = (el: TsxEl) => {
    for (const attr of SIZES) {
      const v = numberOf(el, attr);
      const token = typeof v === 'number' && v > 0 ? tokenOf(el, attr, v) : undefined;
      if (!token) continue;
      out.push({
        rule: 'token/raw-size',
        severity: RULES['token/raw-size'].sev,
        element: el.id,
        param: attr,
        message: `${attr}: ${v} is {${token}}`,
        fix: `write ${attr}={token("${token}")}, so changing the token changes it here too`,
      });
    }
    el.children.forEach(visit);
  };
  const parts = tsxFiles(p.dir).filter((f) => f.startsWith(`${partsFolder(rel)}/`));
  for (const f of [rel, ...parts]) {
    try {
      parseTsx(fs.readFileSync(path.join(p.dir, f), 'utf8')).root.forEach(visit);
    } catch (e) {
      // a part that is a component with parameters has no tree of its own; what is wrong in a file the compiler says
      if (!(e instanceof TsxError)) throw e;
    }
  }
  return out;
}
