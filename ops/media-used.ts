// The media files a composition or an asset draws or plays (FR1), nested compositions and the assets it uses included,
// by path (media ids resolved): what its preview waits on while a project's media still come (media-state.ts).
import fs from 'node:fs';
import path from 'node:path';
import { resolveMedia } from './media-ids.ts';
import { tsxReader } from '../core/tsx-reader.ts';
import { mediaNamed } from '../core/tsx-values.ts';
import { mediaIn } from './exchange.ts';
import type { Project } from './project.ts';

export function mediaUsed(p: Project, what: { composition: string } | { asset: string }): string[] {
  // a composition written in TSX names its media in its source: the Studio's preview of one redraws when a file it
  // names changes (media-state.ts redrawIfShown), which never happened while this read only JSON compositions
  if ('composition' in what && !p.list('compositions').includes(what.composition) && fs.existsSync(tsxFile(p.dir, what.composition)))
    return tsxMediaNamed(p.dir, what.composition);
  const doc = resolveMedia(p.dir, 'asset' in what ? p.assetDoc(what.asset) : p.stageDoc(what.composition)) as unknown as Record<string, unknown>;
  // a stage doc carries every asset of the project: only those its elements use count
  const { assets, ...rest } = doc;
  const named = JSON.stringify(rest);
  const used = Object.entries((assets as Record<string, unknown> | undefined) ?? {}).filter(([name]) => named.includes(JSON.stringify(name)));
  return [...mediaIn([rest, used.map(([, a]) => a)])].sort();
}

const tsxFile = (dir: string, name: string) => path.join(dir, 'compositions', `${name}.tsx`);

/** The media files a TSX composition names, whether the project holds them yet or not (one still to come is named
 * too). Follow local imports too, including pictures named only in a shader file. */
export function tsxMediaNamed(dir: string, name: string): string[] {
  const media = new Set<string>();
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const tree = tsxReader().tree(fs.readFileSync(file, 'utf8'));
    for (const src of mediaNamed(tree.root)) media.add(src);
    for (const top of tree.tops) {
      const spec = /^\s*import\s+[\w$]+\s+from\s+["'](\.[^"']+\.tsx)["']/.exec(top.src)?.[1];
      if (!spec) continue;
      const child = path.resolve(path.dirname(file), spec);
      const rel = path.relative(dir, child);
      if (!rel.startsWith('..') && !path.isAbsolute(rel) && fs.statSync(child, { throwIfNoEntry: false })?.isFile()) visit(child);
    }
  };
  visit(tsxFile(dir, name));
  return [...media].sort();
}
