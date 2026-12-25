// Starting and writing a whole TSX composition (compositions/<name>.tsx), step 4 batch 3: new_composition writes an
// empty one with its format (its title, label and icon in its meta), put_composition writes one whole from its source, both printed in canonical layout and
// checked by the compiler on the way (ops/registry/tsx-run.ts). Part of the operation registry (DP6).
import fs from 'node:fs';
import path from 'node:path';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { CLEAR } from '../../core/ground.ts';
import { durationSeconds } from '../../core/rate.ts';
import { printTree } from '../../core/tsx-tree.ts';
import type { Context } from '../context.ts';
import { parseTsx } from '../tsx-parse.ts';
import { writeFileAtomic } from '../write-atomic.ts';
import { evenSides, formatSize } from './editing.ts';
import { tagMade } from './library-filing.ts';
import { withMeta } from '../tsx-meta.ts';
import { coded } from '../../core/error-code.ts';

function free(ctx: Context, name: string) {
  if (ctx.project.list('compositions').includes(name)) throw coded('composition/taken', { name }, `composition "${name}" exists already, in JSON`);
}

export function tsxNewComposition(ctx: Context, rel: string, i: RpcInput<'new_composition'>) {
  free(ctx, i.name);
  if (fs.existsSync(path.join(ctx.project.dir, rel))) throw coded('composition/taken', { name: i.name }, `composition "${i.name}" exists already`);
  const size = formatSize(i, { width: 1920, height: 1080 });
  evenSides(size);
  const fps = i.fps ?? 30;
  const meta = { ...size, fps, duration: durationSeconds(i.duration ?? 5, fps) };
  const attrs = [
    `id=${JSON.stringify(i.name)}`,
    ...Object.entries(meta).map(([k, v]) => `${k}={${v}}`),
    `background=${JSON.stringify(i.background || CLEAR)}`,
    ...(i.theme ? [`theme=${JSON.stringify(i.theme)}`] : []),
  ];
  const body = i.timeline === 'tracks' ? 'timeline="tracks"><Track id="v1" /></Composition>' : '/>';
  const tree = withMeta(parseTsx(`export default (<Composition ${attrs.join(' ')} ${body});`), { title: i.title, label: i.label, icon: i.icon });
  write(ctx, rel, printTree(tree));
  tagMade(ctx.project, 'composition', i.name, i.tags);
  return { name: i.name, path: rel, meta };
}

export function tsxPutComposition(ctx: Context, rel: string, i: RpcInput<'put_composition'>) {
  free(ctx, i.name);
  const text = write(ctx, rel, i.tsx);
  tagMade(ctx.project, 'composition', i.name, i.tags);
  return { path: rel, text, tree: parseTsx(text) };
}

/** The source in canonical layout, its root's id the file's name. */
function write(ctx: Context, rel: string, source: string): string {
  const tree = parseTsx(source);
  const root = tree.root.find((e) => e.tag === 'Composition');
  if (!root) throw new Error('the file must export one <Composition> as its default');
  const name = path.basename(rel, '.tsx');
  if (root.id !== name) throw new Error(`its <Composition> has id "${root.id}": give it id="${name}", the composition's name`);
  const text = printTree(tree);
  fs.mkdirSync(path.join(ctx.project.dir, 'compositions'), { recursive: true });
  writeFileAtomic(path.join(ctx.project.dir, rel), text);
  return text;
}
