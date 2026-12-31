// Files MOGA keeps as they are under media/ (a 3D model and its textures, data, a font file): how the agent is told of
// them, so a code layer can load them from /media/<path>.
import fs from 'node:fs';
import path from 'node:path';
import { DRIVE_OWN, kindInMedia } from './references.ts';
import { relPath } from './rel.ts';

/** The file a folder is about, when it holds one: a model, before its textures and motions. */
export const MODEL_EXTS = ['.glb', '.gltf', '.vrm', '.pmx', '.pmd', '.fbx', '.obj', '.usdz', '.stl', '.ply'];

/** The name a folder comes in under: its own, or its letter for a whole drive (D:\), as a camera's card is given. */
export function folderName(from: string, p: typeof path = path): string {
  const at = p.resolve(from);
  const name = p.basename(at) || at.replace(/:\\$/, '');
  if (!/^[^/\\\0]{1,128}$/.test(name) || name.startsWith('.')) throw new Error(`not a folder name: ${name}`);
  return name;
}

/** The files under a folder, relative to it, hidden ones and what a drive keeps for Windows left out. */
export function filesIn(root: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name.startsWith('.') || DRIVE_OWN.includes(e.name)) continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) out.push(path.relative(root, f));
    }
  };
  walk(root);
  return out.sort();
}

/** A folder's model, if it holds one. */
export const modelIn = (files: string[]) => MODEL_EXTS.flatMap((x) => files.filter((f) => path.extname(f).toLowerCase() === x))[0];

const sized = (n: number) => (n >= 1 << 20 ? `${(n / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** What a mention of a kept file adds for the agent: its size and where a code layer loads it from. */
export function keptAttrs(dir: string, rel: string): string {
  if (kindInMedia(rel) !== 'file') return '';
  const size = fs.statSync(path.join(dir, rel), { throwIfNoEntry: false })?.size;
  return `${size !== undefined ? ` size="${sized(size)}"` : ''} url="/${rel}"`;
}

/** A line of the agent's list of media/ for what it does not read itself: a folder holding a model is one line (its
 * textures are the model's, not things to list), and any other kept file says its size. None for the rest. */
export function keptLine(dir: string, f: string): string | undefined {
  const st = fs.statSync(f, { throwIfNoEntry: false });
  if (!st || path.basename(f).startsWith('.')) return undefined;
  const rel = relPath(dir, f);
  if (st.isFile()) return kindInMedia(f) === 'file' ? `- ${rel} (file, ${sized(st.size)}; a code layer loads it from /${rel})` : undefined;
  const files = filesIn(f);
  const model = modelIn(files);
  if (!model) return undefined;
  const at = `${rel}/${model.split(path.sep).join('/')}`;
  return `- ${rel}/ (a 3D model and ${files.length - 1} files beside it: ${at}; a code layer loads it from /${at})`;
}
