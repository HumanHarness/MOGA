// The working space every engine draws a project's frames in (ops/project-colour.ts): moga.json's matrix, read with
// nothing else, so a web engine, a render and the Studio's preview read it the same way.
import fs from 'node:fs';
import path from 'node:path';
import { workingOf } from '../core/project-colour.ts';

/** moga.json's `colour.fromBt709` (BT.709's linear RGB to the working space's, 3×3 by rows), or null for MOGA's
 * built-in colour management. Read from the file each time: an engine is told before it draws
 * (runtime/engine-colours.ts workingChange). */
export function projectWorking(dir: string): number[][] | null {
  try {
    return workingOf(JSON.parse(fs.readFileSync(path.join(dir, 'moga.json'), 'utf8')));
  } catch {
    return null;
  }
}
