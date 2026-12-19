import fs from 'node:fs';
import path from 'node:path';
import { separateCompositions } from '../core/separate-compositions.ts';
import { isGroup, migrate, nestedNames } from '../core/core.ts';
import type { Doc } from '../core/types.ts';
import { checkWrite, noteRead, noteWrite } from './disk-guard.ts';
import { writeFileAtomic } from './write-atomic.ts';
import { ADDRESS_FILE, noteAddresses, type NoteAddresses } from './composition-note-addresses.ts';
import { jsonText } from '../core/json-tables.ts';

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

/** Runs under the registry's project lock and history. Plan every name before touching any file. */
export function upgradeCompositions(project: CompositionStore) {
  const originals = new Map<string, Doc>();
  const names = project.list('compositions');
  const occupied = new Set(names);
  for (const name of names) {
    const file = project.file('compositions', name);
    noteRead(file);
    const doc = migrate(JSON.parse(fs.readFileSync(file, 'utf8')));
    for (const ref of nestedNames(doc)) occupied.add(ref);
    if (doc.elements?.some(isGroup)) originals.set(name, doc);
  }
  const writes = new Map<string, string>();
  const created: string[] = [];
  const locations = new Map<string, Map<string, { owner: string; from: number }>>();
  for (const [name, doc] of originals) {
    const elements = new Map<string, { owner: string; from: number }>();
    locations.set(name, elements);
    const files = separateCompositions(name, doc, occupied, undefined, (id, owner, from) => elements.set(id, { owner, from }));
    for (const [target, definition] of files) {
      if (target !== name) {
        occupied.add(target);
        created.push(target);
      }
      writes.set(project.file('compositions', target), encoded(definition));
    }
  }
  const examples = path.join(project.dir, 'library', 'examples');
  const addresses: NoteAddresses = {};
  if (locations.size && fs.existsSync(examples))
    for (const item of fs.readdirSync(examples, { withFileTypes: true })) {
      if (!item.isFile() || !item.name.endsWith('.json')) continue;
      const file = path.join(examples, item.name);
      noteRead(file);
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      const location = locations.get(record.composition)?.get(record.layer);
      if (!location || location.owner === record.composition) continue;
      addresses[record.id] = { parent: record.composition, layer: record.layer, ...location };
    }
  if (Object.keys(addresses).length) {
    const file = path.join(project.dir, ADDRESS_FILE);
    noteRead(file);
    writes.set(file, jsonText(ADDRESS_FILE, { ...noteAddresses(project.dir), ...addresses }));
  }
  if (project.config.compositionFiles !== true) {
    const file = path.join(project.dir, 'moga.json');
    noteRead(file);
    writes.set(file, encoded({ ...project.config, compositionFiles: true, openingComposition: names[0] }));
  }
  writeFiles(writes, new Set(created.map((n) => project.file('compositions', n))));
  return { created, updated: [...originals.keys()] };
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
