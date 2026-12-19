import fs from 'node:fs';
import path from 'node:path';
import type { Asset, Doc } from '../../core/types.ts';
import { docLayers } from '../../core/core.ts';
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
  // Reading through Project.get would also migrate old paths and write them back.
  const assets = new Map<string, Asset | undefined>();
  function asset(name: string) {
    if (!assets.has(name)) {
      try {
        assets.set(name, JSON.parse(fs.readFileSync(project.file('assets', name), 'utf8')));
      } catch {
        assets.set(name, undefined);
      }
    }
    return assets.get(name);
  }
  for (const composition of project.list('compositions')) {
    let doc: Doc;
    let rows;
    try {
      doc = JSON.parse(fs.readFileSync(project.file('compositions', composition), 'utf8'));
      rows = docLayers(doc);
    } catch {
      continue;
    }
    for (const { layer } of rows) {
      const src = layer.props?.src ?? (layer.use && (doc.assets?.[layer.use] ?? asset(layer.use))?.props?.src);
      if (matches(src)) uses.push({ composition, element: layer.id });
    }
  }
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
