import fs from 'node:fs';
import path from 'node:path';
import { fileMemo } from './memo.ts';

/** The change to a film's structure is undoable; the reviewer's conversation has its own lifetime. Keep only
 * the address change in project history, so undoing the edit preserves replies added since it. */
export const ADDRESS_FILE = 'library/composition-note-addresses.json';
export type NoteAddresses = Record<string, { parent: string; layer: string; owner: string; from: number }>;
const cached = fileMemo<NoteAddresses>();
export function noteAddresses(dir: string): NoteAddresses {
  const file = path.join(dir, ADDRESS_FILE);
  return cached(file, [file], () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}));
}
export function noteAddress<T extends { id: string; layer?: string; composition?: string; t?: number; from?: number; to?: number }>(
  e: T,
  addresses: NoteAddresses,
  saving = false,
): T {
  const a = addresses[e.id];
  if (!a || e.layer !== a.layer || e.composition !== (saving ? a.owner : a.parent)) return e;
  const result = { ...e, composition: saving ? a.parent : a.owner };
  for (const key of ['t', 'from', 'to'] as const) if (e[key] !== undefined) result[key] = +(e[key]! + (saving ? a.from : -a.from)).toFixed(9);
  return result;
}
