// The font sheets MOGA brings to every project, as text: the stage's (the ones runtime/stage.html links) and the packs'
// (engine/library/<pack>/fonts.css). A browser tab has no such folders: web/src/brought-sheets.ts takes its place there
// (web/vite.config.ts tabModules).
import fs from 'node:fs';
import path from 'node:path';
import { fromModules } from './stage-server.ts';

const RUNTIME = path.resolve(import.meta.dirname, '../runtime');
const PACKS = path.resolve(import.meta.dirname, '../engine/library');

const text = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

export async function broughtSheets(): Promise<string[]> {
  const stage = [...text(path.join(RUNTIME, 'stage.html')).matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => path.resolve(RUNTIME, m[1]!));
  const packs = fs.existsSync(PACKS) ? fs.readdirSync(PACKS).map((pack) => path.join(PACKS, pack, 'fonts.css')) : [];
  return [...stage.map((f) => fromModules(f) ?? f), ...packs].map(text);
}
