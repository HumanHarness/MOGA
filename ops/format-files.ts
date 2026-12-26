// A view of a public link in an earlier format (a project its owner has not opened since) cannot be moved on disk: what
// is read and drawn from it is moved in memory, as opening it would write it (core/tsx-upgrade.ts), with the files
// that are written for its groups. The engine's source (ops/engine-preview.ts sourceFiles) and the operations that read
// a composition (ops/tsx-nodes.ts readTsx) both take it from here.
import fs from 'node:fs';
import path from 'node:path';
import { behind } from '../core/format-version.ts';
import type { PageFiles } from '../core/page-domains-named.ts';
import { inFormat } from '../core/project-format.ts';
import { printTree } from '../core/tsx-tree.ts';
import { upgrade, type TsxFile } from '../core/tsx-upgrade.ts';
import { fileMemo } from './memo.ts';
import { parseTsx, TsxError } from './tsx-format-reader.ts';

/** TSX files (path in the project → text) of the format `said` as today's, with those written for them. One that does
 * not parse is left as written, as convert_project leaves it. beside: the other `.tsx` files there. */
function movedTexts(texts: Record<string, string>, said: unknown, beside: Iterable<string> = []): Record<string, string> {
  const read: TsxFile[] = [];
  for (const [path, text] of Object.entries(texts))
    try {
      read.push({ path, tree: parseTsx(text) });
    } catch (e) {
      if (!(e instanceof TsxError)) throw e;
    }
  const was = new Map(read.map((f) => [f.path, JSON.stringify(f.tree)]));
  const out = { ...texts };
  for (const f of upgrade(read, said, beside).files) if (was.get(f.path) !== JSON.stringify(f.tree)) out[f.path] = printTree(f.tree);
  return out;
}

/** Every `.tsx` file of the project written in its format, by path in the project, in a stable order. */
export function formatFiles(dir: string): string[] {
  return ['compositions', 'components', 'packages'].flatMap((sub) => {
    const root = path.join(dir, sub);
    if (!fs.existsSync(root)) return [];
    return (fs.readdirSync(root, { recursive: true }) as string[])
      .map((f) => `${sub}/${f.split(path.sep).join('/')}`)
      .filter(inFormat)
      .sort();
  });
}

/** What a project's pages may be of, as the step to 5.0 reads them (core/page-domains-named.ts): its files, without what
 * MOGA makes or keeps aside. */
export function pageFilesIn(dir: string): PageFiles {
  const paths: string[] = [];
  const walk = (sub: string) => {
    for (const e of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules' || (!sub && ['out', 'history', 'archive', 'chats'].includes(e.name))) continue;
      if (e.isDirectory()) walk(`${sub}${e.name}/`);
      else if (e.isFile()) paths.push(`${sub}${e.name}`);
    }
  };
  walk('');
  return { paths, read: (rel) => fs.readFileSync(path.join(dir, rel), 'utf8') };
}

const said = fileMemo<{ format?: unknown; view?: unknown } | undefined>();
const moved = fileMemo<Record<string, string>>();

/** The TSX files of a view in an earlier format as they read here, by path in the project; none for a project that may
 * change, which is moved on disk before it is read (convert_project), so its files are what they say. */
export function movedView(dir: string): Record<string, string> | undefined {
  const config = path.join(dir, 'moga.json');
  const is = said(dir, [config], () => {
    try {
      return (JSON.parse(fs.readFileSync(config, 'utf8')) ?? undefined) as { format?: unknown; view?: unknown } | undefined;
    } catch {
      return undefined; // the engine says why
    }
  });
  if (!is?.view || !behind(is.format)) return undefined;
  const files = () => formatFiles(dir);
  return moved(
    dir,
    () => [config, ...files().map((f) => path.join(dir, f))],
    () => movedTexts(Object.fromEntries(files().map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')])), is.format),
  );
}

/** A TSX file of the project as it reads here. */
export const readFormatFile = (dir: string, rel: string): string => movedView(dir)?.[rel] ?? fs.readFileSync(path.join(dir, rel), 'utf8');
