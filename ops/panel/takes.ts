// The last take written on each element, as the input came (docs/decisions/tool-panels.md): kept in the MOGA home beside the
// grants, so it can be mapped again after the panel's code or the bound range changed. Never in the project, which needs
// only its keyframes. One file an element; gone with the extension, or when the person clears it.
import fs from 'node:fs';
import path from 'node:path';
import type { InputSample } from '../../core/panel-take.ts';
import { takesDir } from '../extensions.ts';
import { sha } from '../package-format.ts';
import { writeFileAtomic } from '../write-atomic.ts';

export type Kept = { format: 1; control: string; input: InputSample[] };
export type TakeAt = { extension: string; project: string; panel: string; path: string; element: string };

const file = (t: TakeAt) => path.join(takesDir(t.extension), t.project, sha(JSON.stringify([t.panel, t.path, t.element])) + '.json');

export function keepTake(at: TakeAt, control: string, input: InputSample[]) {
  fs.mkdirSync(path.dirname(file(at)), { recursive: true });
  writeFileAtomic(file(at), JSON.stringify({ format: 1, control, input } satisfies Kept));
}
export const hasTake = (at: TakeAt) => fs.existsSync(file(at));
export function keptTake(at: TakeAt): Kept | null {
  try {
    const k = JSON.parse(fs.readFileSync(file(at), 'utf8')) as Kept;
    return k?.format === 1 && Array.isArray(k.input) && k.input.length ? k : null;
  } catch {
    return null;
  }
}
export const forgetTake = (at: TakeAt) => fs.rmSync(file(at), { force: true });
