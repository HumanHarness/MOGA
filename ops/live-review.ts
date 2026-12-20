// One empty marker per pending file. Its name is the entire record, so a
// truncated body cannot lose the list. Write it after copying the bytes and
// before replacing the original. Until then the active lease still recovers it.
import fs from 'node:fs';
import path from 'node:path';
import { checkedPath } from './branch-migrate.ts';
import type { SyncStatus } from './live-options.ts';

const root = ['.moga', 'fence-review'];
export function markReview(dir: string, ask: string, chat: string, files: string[]) {
  for (const f of files) {
    const file = checkedPath(dir, ...root, ask, chat, ...f.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '', { flush: true });
  }
}

export function pendingReview(dir: string): NonNullable<SyncStatus['fenced']> {
  const base = checkedPath(dir, ...root);
  if (!fs.existsSync(base)) return [];
  const entries = new Map<string, NonNullable<SyncStatus['fenced']>[number]>();
  function walk(parts: string[]) {
    for (const item of fs.readdirSync(path.join(base, ...parts), { withFileTypes: true })) {
      if (item.isDirectory()) {
        walk([...parts, item.name]);
        continue;
      }
      const [ask, chat, ...folders] = parts;
      if (!ask || !chat || !item.isFile()) continue;
      const file = [...folders, item.name];
      const kept = checkedPath(dir, '.moga', 'fenced', ask, ...file);
      if (!fs.statSync(kept, { throwIfNoEntry: false })?.isFile()) {
        fs.unlinkSync(path.join(base, ...parts, item.name));
        continue;
      }
      let entry = entries.get(ask);
      if (!entry) {
        const review: string[] = [];
        entry = { ask, chat, files: review, dir: '.moga/fenced/' + ask, review };
        entries.set(ask, entry);
      }
      entry.files.push(file.join('/'));
    }
  }
  walk([]);
  return [...entries.values()];
}
