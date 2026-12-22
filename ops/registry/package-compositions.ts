// Each component opens as an editable composition. Only the package copy (or the market's own cache)
// is touched. A bundle's real compositions always keep their names.
import fs from 'node:fs';
import path from 'node:path';
import type { Doc } from '../../core/types.ts';
import { previewDoc, previewHint } from '../component-build.ts';
import { parseTsx } from '../tsx-parse.ts';
import { previewTiming } from '../tsx-components.ts';
import { textExamples } from '../market-examples.ts';
import { componentSource } from './component-source.ts';
import { componentFolders, type AnyManifest } from '../package-format.ts';
import type { Project } from '../project.ts';
import { convertProject } from './convert-project.ts';
import { compileTsxSources } from '../tsx-compile.ts';
import { sourceFiles } from '../engine-preview.ts';

export async function packageCompositions(project: Project, m: AnyManifest, market?: { tag: string; theme: 'light' | 'dark' }) {
  const { tag: only, theme } = market ?? {};
  const tags = m.kind === 'source' ? m.components : componentFolders(m).map(([tag]) => tag);
  if (only !== undefined && !tags.includes(only)) throw new Error(`${m.name} has no component "${only}"`);
  if (!tags.length) return;
  const dir = project.dir;
  const taken = new Set(fs.readdirSync(path.join(dir, 'compositions')).map((f) => f.replace(/\.(json|tsx)$/, '').toLowerCase()));
  const previews = new Map<string, Doc>();
  const schemas = m.kind === 'source' ? {} : project.components();
  for (const tag of only === undefined ? tags : [only]) {
    let name = tag;
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${tag}-${i}`;
    taken.add(name.toLowerCase());
    if (m.kind === 'source') {
      const rel = `compositions/${name}.tsx`;
      const file = path.join(dir, rel);
      // A package can import its own files only. Never resolve external paths from a downloaded definition.
      const root = `packages/${m.name}/`;
      const read = (f: string) => {
        if (f !== 'moga.json' && (!f.startsWith(root) || !Object.hasOwn(m.files, f.slice(root.length))))
          throw new Error(`${tag} imports a file outside its package: ${f}`);
        return fs.readFileSync(path.join(dir, f), 'utf8');
      };
      const from = `${m.name}/${tag}.tsx`;
      const example = market && textExamples[`${m.name}/${tag}`];
      const text = componentSource(from, previewTiming(parseTsx(read('packages/' + from))), theme, example ? ' ' + example.props : '');
      const { entry, files } = sourceFiles(file, { root: dir, read: (f) => (f === rel ? text : read(f)) });
      const result = await compileTsxSources(entry, files);
      const error = result.diagnostics.find((d) => d.severity === 'error');
      if (error || !result.composition) throw new Error(`${tag}.tsx cannot be opened: ${error?.message ?? 'invalid composition'}`);
      fs.writeFileSync(file, text);
    } else {
      const schema = schemas[tag];
      if (!schema) throw new Error(`${m.name} has no usable component "${tag}"`);
      previews.set(name, previewDoc(tag, schema, { dur: previewHint(schema).dur ?? 3 }));
    }
  }
  if (previews.size) await convertProject({ project }, { theme }, previews);
}
