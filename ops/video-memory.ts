// How much of a GPU's own memory all of MOGA may take on this device: the limit a person set (Settings, kept in the MOGA
// home's settings.json `videoMemory`, in GiB), else all the GPU has. The processes that draw keep to it among themselves
// and read it as they look at the GPU, once a second (engine/src/memory/video/share.rs); each says what it uses in
// <MOGA home>/memory/gpu/<pid>.json, which this reads for Settings and the CLI. A GPU that works in the computer's memory
// has no such limit: its textures are in MOGA's memory (ops/memory.ts), and no process says anything here.
import fs from 'node:fs';
import path from 'node:path';
import { memoryFolder } from './memory-folder.ts';
import { alive } from './memory-ledger.ts';
import { readSettings, writeSetting } from './memory.ts';

/** The limit a person set, in GiB; 0 when MOGA goes by what the GPU has. */
export const videoMemoryCap = (): number => {
  const m = Number(readSettings().videoMemory);
  return m > 0 ? m : 0;
};

/** Sets the limit (GiB; 0: what the GPU has). */
export const setVideoMemoryCap = (gib: number): void => writeSetting('videoMemory', gib > 0 ? gib : undefined);

/** What one process says of the GPU it draws on, in bytes (share.rs `Entry`). */
type Entry = { card: string; total: number; used: number; kept: number };

function entries(): Entry[] {
  const dir = path.join(memoryFolder(), 'gpu');
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    const pid = Number(/^(\d+)\.json$/.exec(name)?.[1]);
    if (!pid || !alive(pid)) return [];
    try {
      return [JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) as Entry];
    } catch {
      // its process ended since
      return [];
    }
  });
}

const gib = (bytes: number) => Math.round((bytes / 2 ** 30) * 10) / 10;

/** The limit and what the GPU MOGA draws on has and holds of it now; without `total` where no MOGA process draws, or on
 * a GPU that works in the computer's memory. */
export function videoMemoryState(): { cap: number; total?: number; in_use?: number; spare?: number } {
  const cap = videoMemoryCap();
  // a laptop's windows and exports draw on one of its GPUs; of several, the one most drawn on
  const cards = new Map<string, Entry[]>();
  for (const e of entries()) cards.set(e.card, [...(cards.get(e.card) ?? []), e]);
  const sum = (of: Entry[], what: 'used' | 'kept') => of.reduce((n, e) => n + e[what], 0);
  const [most] = [...cards.values()].sort((a, b) => sum(b, 'used') - sum(a, 'used'));
  if (!most) return { cap };
  return { cap, total: gib(most[0].total), in_use: gib(sum(most, 'used')), spare: gib(sum(most, 'kept')) };
}
