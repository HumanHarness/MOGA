// An extension in a folder and a project with one TSX composition, for the extension tests.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext, type Context } from '../ops/context.ts';
import { openLease } from '../ops/extension-access.ts';
import { REPO } from './helpers.ts';

export const FILE = 'compositions/wind.tsx';
/** Has the element `badge` with a numeric x. */
const SOURCE = path.join(REPO, 'engine/fixture/source/layers.tsx');
const temp = (name: string) => fs.mkdtempSync(path.join(os.tmpdir(), `moga-${name}-`));

export function project(): Context {
  const dir = temp('project');
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Wind' }));
  fs.copyFileSync(SOURCE, path.join(dir, FILE));
  return createContext(dir);
}
export const source = (ctx: Context) => fs.readFileSync(path.join(ctx.project.dir, FILE), 'utf8');

const MANIFEST = {
  manifest: 1,
  id: '@local/wind',
  version: '1.0.0',
  title: 'Wind controller',
  moga: '>=0.0.1 <9.0.0',
  sdk: 1,
  contributes: { panels: [{ id: 'wind', title: 'Wind', entry: 'panel.tsx' }] },
  grants: { operations: ['read_tsx', 'performance_keys'] },
};
/** The manifest with fields changed; undefined takes one away. */
export const manifest = (change: Record<string, unknown> = {}) => JSON.stringify({ ...MANIFEST, ...change });

/** An extension's folder, or the one given with its manifest (and code) changed. */
export function extension(change: Record<string, unknown> = {}, dir = temp('extension'), code = 'export default null;\n') {
  fs.writeFileSync(path.join(dir, 'extension.json'), manifest(change));
  fs.writeFileSync(path.join(dir, 'panel.tsx'), code);
  return dir;
}
export const asks = (...operations: string[]) => ({ grants: { operations } });
export const move = (x: number, more: Record<string, unknown> = {}) => ({ path: FILE, sets: [{ element: 'badge', attr: 'x', value: `{${x}}` }], ...more });
/** A lease for an extension whose panel the person bound to the badge's x. */
export function bound(id: string, dir: string) {
  const lease = openLease(id, dir);
  lease.reach = { path: FILE, element: 'badge', attrs: ['x'] };
  return lease;
}
