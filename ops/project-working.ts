// The working space every engine draws a project's frames in (ops/project-colour.ts): moga.json's matrix, read with
// nothing else, so a web engine, a render and the Studio's preview read it the same way.
import fs from 'node:fs';
import path from 'node:path';
import { colourSettingOf, workingOf } from '../core/project-colour.ts';
import { bundle } from './colour-config.ts';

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

/** A project's colour configuration as an engine that reads no files is handed it (the protocol's colourConfig,
 * runtime/engine-colours.ts configChange): the config's text, the files it uses by their paths from its folder with
 * their bytes one after another (base64), and the working space. null for MOGA's built-in colour management, or a
 * copy that does not read (project_colour says why; the engine then draws files named by its spaces by their tags). */
export type ColourBundle = { config: string; working: string; paths: string[]; lengths: number[]; data: string };

/** `settings`: the folder of the moga.json that names it, the project's unless set (an export's copy, ops/export-run.ts). */
export async function projectColourBundle(dir: string, settings = dir): Promise<ColourBundle | null> {
  let setting;
  try {
    setting = colourSettingOf(JSON.parse(fs.readFileSync(path.join(settings, 'moga.json'), 'utf8')));
  } catch {
    return null;
  }
  if (!setting) return null;
  try {
    const b = await bundle(path.resolve(dir, setting.config));
    return { config: b.config, working: setting.working, paths: b.paths, lengths: [...b.lengths], data: Buffer.from(b.data).toString('base64') };
  } catch {
    return null;
  }
}
