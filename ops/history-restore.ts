// Going back to a version (the `restore` operation, ops/element-history.ts): the project's files become what they were
// in it, in today's format (ops/version-files.ts).
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { jsonText } from '../core/json-tables.ts';
import { parseFile } from '../core/sync-patch.ts';
import { isTsxPath } from '../core/tsx-tree.ts';
import { pagePath } from './history-files.ts';
import { get, hash, objectFile, treeNow } from './history.ts';
import { textNow } from './media-now.ts';
import type { PackageRecord } from './packages.ts';
import type { Project } from './project.ts';
import { heldNow, sourceRecords } from './source-packages.ts';
import { partsFolder } from './tsx-files.ts';
import { movedFiles, versionFile } from './version-files.ts';

/** The version's settings where its packages' copies here are written otherwise than it says (source-packages.ts). */
function settingsHeld(p: Project, id: string): Record<string, string> {
  const then = versionFile(p, id, 'moga.json') as { packages?: Record<string, PackageRecord> } | undefined;
  if (!then?.packages) return {};
  const packages = heldNow(then.packages, sourceRecords(p));
  return isDeepStrictEqual(packages, then.packages) ? {} : { 'moga.json': jsonText('moga.json', { ...then, packages }) };
}

/** Makes the files match a commit (all tracked files, or only `paths`). The caller records it as a commit. */
export function restore(p: Project, id: string, o: { before?: boolean; paths?: string[] } = {}) {
  const c = get(p, id);
  const at = o.before ? c.parent : c.id;
  const kept = at ? get(p, at).tree : {};
  const moved = at ? { ...movedFiles(p, at), ...settingsHeld(p, at) } : {};
  const to: Record<string, string> = { ...kept };
  for (const [f, text] of Object.entries(moved)) to[f] = hash(Buffer.from(text));
  const now = treeNow(p).tree;
  // a composition is its file and its parts: they go back together
  const parts = (o.paths ?? []).filter(isTsxPath).flatMap((f) => Object.keys({ ...now, ...to }).filter((m) => m.startsWith(`${partsFolder(f)}/`)));
  const files = [...new Set(o.paths ? [...o.paths, ...parts] : [...Object.keys(now), ...Object.keys(to)])];
  const done: string[] = [];
  for (const f of files) if (f.startsWith('pages/') && !pagePath(p, f)) throw new Error(`cannot restore page: ${f}`);
  for (const f of files) {
    if (now[f] === to[f]) continue;
    const abs = path.join(p.dir, f);
    if (moved[f] !== undefined) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, textNow(p.dir, f, Buffer.from(moved[f])));
    } else if (to[f]) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      // comments outlive versions: a composition goes back, its notes (threads, reviews, what is kept) stay as they are
      // (a side that does not parse, written so without MOGA, has none to keep and is put back as it was)
      const both =
        f.startsWith('compositions/') && f.endsWith('.json') && now[f] ? [objectFile(p, to[f]), abs].map((x) => parseFile(f, fs.readFileSync(x, 'utf8'))) : [];
      if (both.length && both.every((v) => v && typeof v === 'object')) {
        const [doc, { notes }] = both as [object, { notes?: unknown }];
        fs.writeFileSync(abs, JSON.stringify({ ...doc, ...(notes ? { notes } : {}) }, null, 2) + '\n');
      } else if (isTsxPath(f)) fs.writeFileSync(abs, textNow(p.dir, f, fs.readFileSync(objectFile(p, to[f]))));
      else fs.copyFileSync(objectFile(p, to[f]), abs);
    } else fs.rmSync(abs, { force: true });
    done.push(f);
  }
  return { to: at, files: done };
}
