import fs from 'node:fs';
import path from 'node:path';
import type { SourceUse } from '../../core/operation-rpc.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { valueOf } from '../../core/tsx-values.ts';
import { videoPath } from '../media-ids.ts';
import type { Project } from '../project.ts';
import { tsxFiles } from '../tsx-files.ts';
import { parseTsx } from '../tsx-parse.ts';

// These are direct uses. A nested composition owns its own elements, however many times it is placed.
export function sourceUses(project: Project, file: string): SourceUse[] {
  const dir = project.dir;
  const target = videoPath(dir, file);
  const matches = (src: unknown) => typeof src === 'string' && videoPath(dir, src) === target;
  const uses: SourceUse[] = [];
  for (const composition of tsxFiles(dir)) {
    let tree;
    try {
      tree = parseTsx(fs.readFileSync(path.join(dir, composition), 'utf8'));
    } catch {
      continue;
    }
    function visit(elements: TsxEl[], parent?: string) {
      for (const e of elements) {
        const layer = e.tag === 'Layer' ? e.id : parent;
        const src = e.attrs.src && valueOf(e.attrs.src);
        if (src && src.kind === 'text' && matches(src.text) && e.id)
          uses.push({ composition, element: layer || e.id, ...(layer && layer !== e.id ? { node: e.id } : {}) });
        visit(e.children, layer);
      }
    }
    visit(tree.root);
  }
  return uses;
}
