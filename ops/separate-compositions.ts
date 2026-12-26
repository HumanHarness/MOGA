import fs from 'node:fs';
import path from 'node:path';
import { separateCompositions } from '../core/separate-compositions.ts';
import type { Doc } from '../core/types.ts';
import { checkWrite, noteWrite } from './disk-guard.ts';
import { writeFileAtomic } from './write-atomic.ts';

const encoded = (data: unknown) => JSON.stringify(data, null, 2) + '\n';

type CompositionStore = {
  dir: string;
  config: { compositionFiles?: boolean };
  list(kind: 'compositions'): string[];
  file(kind: 'compositions', name: string): string;
  get(kind: 'compositions', name: string): Doc;
};

/** An older caller may still submit several definitions as a tree in one edit. */
export function putCompositionFiles(project: CompositionStore, name: string, doc: Doc): Doc {
  const occupied = new Set(project.list('compositions'));
  const files = separateCompositions(name, doc, occupied, (n) => (occupied.has(n) ? project.get('compositions', n) : undefined));
  const created = new Set<string>();
  const writes = new Map<string, string>();
  for (const [target, definition] of files) {
    const file = project.file('compositions', target);
    if (!occupied.has(target)) created.add(file);
    writes.set(file, encoded(definition));
  }
  fs.mkdirSync(path.dirname(project.file('compositions', name)), { recursive: true });
  writeFiles(writes, created);
  return files.get(name)!;
}

function writeFiles(writes: Map<string, string>, created: Set<string>) {
  const undo = new Map<string, string | null>();
  try {
    for (const [file, data] of writes) {
      const exists = fs.existsSync(file);
      if (created.has(file) && exists) throw new Error(`composition appeared on disk during migration: ${file}`);
      checkWrite(file);
      const before = exists ? fs.readFileSync(file, 'utf8') : null;
      if (before === null) fs.writeFileSync(file, data, { flag: 'wx' });
      else writeFileAtomic(file, data);
      undo.set(file, before);
      noteWrite(file);
    }
  } catch (error) {
    for (const [file, before] of [...undo].reverse()) {
      if (fs.readFileSync(file, 'utf8') !== writes.get(file)) continue;
      if (before === null) fs.unlinkSync(file);
      else writeFileAtomic(file, before);
    }
    throw error;
  }
}
