// moga.json, changed one field at a time: read, changed, written whole (ops/write-atomic.ts).
import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic } from './write-atomic.ts';

export function changeConfig(dir: string, change: (cfg: Record<string, any>) => void) {
  const file = path.join(dir, 'moga.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(cfg);
  writeFileAtomic(file, JSON.stringify(cfg, null, 2) + '\n');
  return cfg;
}
