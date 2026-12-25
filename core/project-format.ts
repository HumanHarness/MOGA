// A whole project's files in today's format (docs/decisions/tsx-format.md#versions): its TSX files (tsx-upgrade.ts), the
// notes on them, whose targets name elements by path, and the format moga.json says, with the domains its pages read from
// (page-domains-named.ts). Pure, and the same for the same
// files: opening an older project writes it (ops/registry/convert-project.ts), and two copies of one synced project,
// one converted and one not, are compared after it (core/sync-format.ts).
import type { Target } from './feedback-targets.ts';
import { behind, FORMAT, projectFormat } from './format-version.ts';
import { withDomains, type PageFiles } from './page-domains-named.ts';
import { parseFile, type Files } from './sync-patch.ts';
import { isTree, isTsxPath, printTree, type TsxTree } from './tsx-tree.ts';
import { upgrade, type Upgraded } from './tsx-upgrade.ts';

const CONFIG = 'moga.json';
const NOTE = /^library\/examples\/[^/]+\.json$/;
const TSX = /^(compositions|components|packages)\/.+\.tsx$/;

/** Whether a file's content is written in the project's format. */
export const inFormat = (path: string) => path === CONFIG || TSX.test(path) || NOTE.test(path);

/** A note's target where the file it was in is in today's format: its path, and what it is there. */
export function movedTarget(g: Target, now: Upgraded, rel: string): Target {
  const to = (p: string) => {
    const [home, ...ids] = p.split('/');
    const at = now.moved(rel, ids);
    return { path: [home, ...at.ids].join('/'), tag: at.tag };
  };
  if ('element' in g) {
    const { path: element, tag } = to(g.element);
    return { ...g, element, ...(tag && g.kind ? { kind: tag } : {}) };
  }
  return 'keys' in g ? { ...g, keys: to(g.keys).path } : 'node' in g ? { ...g, node: to(g.node).path } : g;
}

/** The element a note was said on (`layer`, `layers`), named by its path once it is in a file its composition places. */
export function movedLayers(record: Record<string, unknown>, now: Upgraded, rel: string): Record<string, unknown> {
  const to = (id: unknown) => {
    if (typeof id !== 'string') return id;
    const at = now.moved(rel, id.split('/'));
    return at.file === rel ? id : at.ids.join('/');
  };
  return {
    ...(record.layer !== undefined ? { layer: to(record.layer) } : {}),
    ...(Array.isArray(record.layers) ? { layers: record.layers.map(to) } : {}),
  };
}

export type ProjectUpgrade = {
  /** every file given, as it is in today's format, and those written for them */
  files: Files;
  /** the files that are not as they were, moga.json aside */
  changed: string[];
  notes: string[];
};

/** A project's files (their paths and what they hold: a tree or its text, a JSON value) in today's format. A file that
 * does not parse is left as it is, and said. Files that say today's format, or a newer one, are answered as given. beside:
 * its other files, named by path. pages: its files that its pages may be of; without them no domain is named, as where
 * two copies are compared, each of which names its own when it is opened. */
export function upgradeProject(files: Files, beside: Iterable<string> = [], pages?: PageFiles): ProjectUpgrade {
  const from = projectFormat(files);
  if (!behind(from)) return { files, changed: [], notes: [] };
  const out: Files = { ...files };
  const notes: string[] = [];
  const changed: string[] = [];
  const read = new Map<string, TsxTree>();
  const all = Object.keys(files)
    .filter((f) => TSX.test(f))
    .sort();
  for (const f of all) {
    // read as a composition is, wherever it lies
    const v = isTree(files[f]) ? files[f] : parseFile('compositions/a.tsx', String(files[f]));
    if (isTree(v)) read.set(f, v);
    else notes.push(`${f} does not parse, so it is left in format ${from}`);
  }
  const now = upgrade(
    [...read].map(([path, tree]) => ({ path, tree })),
    from,
    [...all, ...beside],
  );
  notes.push(...now.notes);
  for (const { path, tree } of now.files) {
    if (JSON.stringify(tree) === JSON.stringify(read.get(path))) continue;
    // as a copy that wrote it to disk reads it again
    const text = printTree(tree);
    out[path] = isTsxPath(path) ? parseFile(path, text) : text;
    changed.push(path);
  }
  const moved = new Set(changed);
  for (const n of moved.size ? Object.keys(files).filter((f) => NOTE.test(f)) : []) {
    const record = files[n] as (Record<string, unknown> & { composition?: string; targets?: unknown }) | null;
    const rel = `compositions/${record?.composition}.tsx`;
    if (!record || !moved.has(rel) || !Array.isArray(record.targets)) continue;
    const said = { ...record, ...movedLayers(record, now, rel), targets: record.targets.map((g) => movedTarget(g as Target, now, rel)) };
    if (JSON.stringify(said) === JSON.stringify(record)) continue;
    out[n] = said;
    changed.push(n);
  }
  const config = { ...(files[CONFIG] as object | undefined), format: FORMAT };
  out[CONFIG] = pages ? withDomains(config, [...read.values()], pages) : config;
  return { files: out, changed, notes };
}
