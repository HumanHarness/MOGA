// An extension's code made into one script: a panel's for its QuickJS, with its own TSX and @moga/panel, nothing else; a
// view's for NSH, with its own TSX, @moga/extension and NSH's modules, its JSX left for NSH's compiler
// (studio/ext/moga-native/src/extension.rs). esbuild reads the files it is handed, never the disk, so an import out of
// the extension's folder finds nothing.
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from '../project.ts';

const LOADERS = { '.tsx': 'tsx', '.ts': 'ts', '.json': 'json' } as const;
type Kind = {
  /** What it may import besides its own files, by the file of MOGA's that it is. */
  sdk: Record<string, string>;
  /** Only MOGA's own start may import it. */
  start: string;
  contents: (entry: string) => string;
  nsh: boolean;
  maxKb: number;
  says: string;
};
const PANEL: Kind = {
  sdk: { '@moga/panel': 'panel-sdk.ts', '@moga/panel/jsx-runtime': 'panel-jsx.ts', '@moga/panel/start': 'panel-guest.ts' },
  start: '@moga/panel/start',
  contents: (entry) => `import panel from ${entry}; import { start } from '@moga/panel/start'; globalThis.mogaPanel = start(panel);`,
  nsh: false,
  maxKb: 64,
  says: 'a panel imports @moga/panel and its own .ts, .tsx and .json files',
};
const VIEW: Kind = {
  sdk: { '@moga/extension': 'view-sdk.ts', '@moga/extension/start': 'view-start.ts' },
  start: '@moga/extension/start',
  // imported by start(), which can then say what the file threw
  contents: (entry) => `import { start } from '@moga/extension/start'; start(() => import(${entry}));`,
  nsh: true,
  maxKb: 1024,
  says: 'a view imports nsh, @moga/extension and its own .ts, .tsx and .json files',
};
export const buildPanel = (files: Map<string, Buffer>, entry: string) => bundle(PANEL, files, entry);
export const buildView = (files: Map<string, Buffer>, entry: string) => bundle(VIEW, files, entry);

async function bundle(kind: Kind, files: Map<string, Buffer>, entry: string): Promise<string> {
  const { build } = await import('esbuild');
  const used = new Map<string, number>();
  const own = (from: string, name: string) => {
    const at = path.posix.normalize(path.posix.join(path.posix.dirname(from), name));
    return [at, `${at}.tsx`, `${at}.ts`].find((f) => files.has(f));
  };
  const r = await build({
    stdin: {
      contents: kind.contents(JSON.stringify('./' + entry)),
      sourcefile: 'start.ts',
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: kind.nsh ? 'esm' : 'iife',
    target: 'es2023',
    ...(kind.nsh ? { jsx: 'preserve' as const } : { jsx: 'automatic' as const, jsxImportSource: '@moga/panel' }),
    // an author's or the computer's tsconfig has no say
    tsconfigRaw: '{}',
    logLevel: 'silent',
    plugins: [
      {
        name: 'extension',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) => {
            if (a.kind === 'entry-point') return;
            if (kind.nsh && /^nsh(\/[a-z0-9/-]+)?$/.test(a.path)) return { external: true, path: a.path };
            if (Object.hasOwn(kind.sdk, a.path)) {
              if (a.path === kind.start && a.importer !== 'start.ts')
                return { errors: [{ text: `An extension imports ${path.posix.dirname(a.path)}, not ${a.path}` }] };
              return { namespace: 'sdk', path: kind.sdk[a.path]! };
            }
            if (a.namespace === 'sdk') return { namespace: 'sdk', path: path.posix.basename(a.path) };
            const f = /^\.\.?\//.test(a.path) ? own(a.namespace === 'extension' ? a.importer : 'start.ts', a.path) : undefined;
            if (f && path.extname(f) in LOADERS) return { namespace: 'extension', path: f };
            return {
              errors: [{ text: `"${a.path.slice(0, 80)}" is not in the extension: ${kind.says}` }],
            };
          });
          b.onLoad({ filter: /.*/, namespace: 'sdk' }, (a) => ({ contents: fs.readFileSync(path.join(REPO, 'core', a.path), 'utf8'), loader: 'ts' }));
          b.onLoad({ filter: /.*/, namespace: 'extension' }, (a) => {
            const contents = files.get(a.path)!;
            used.set(a.path, contents.length);
            if ([...used.values()].reduce((n, x) => n + x, 0) > kind.maxKb << 10) return { errors: [{ text: `Its code is at most ${kind.maxKb} KB` }] };
            return { contents, loader: LOADERS[path.extname(a.path) as keyof typeof LOADERS] };
          });
        },
      },
    ],
  }).catch((e: { errors?: { text: string; location: { file: string; line: number; column: number } | null }[] }) => {
    const first = e.errors?.[0];
    if (!first) throw e;
    const l = first.location;
    throw new Error(`${l ? `${l.file.replace(/^extension:/, '')}:${l.line}:${l.column + 1} ` : ''}${first.text}`);
  });
  return r.outputFiles[0]!.text;
}
