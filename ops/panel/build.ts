// An extension's panel made into one script for its QuickJS: its own TSX and @moga/panel, nothing else. esbuild reads the
// files it is handed, never the disk, so an import out of the extension's folder finds nothing.
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from '../project.ts';

const MAX_SOURCE = 64 << 10;
const LOADERS = { '.tsx': 'tsx', '.ts': 'ts', '.json': 'json' } as const;
const SDK = { '@moga/panel': 'panel-sdk.ts', '@moga/panel/jsx-runtime': 'panel-jsx.ts', '@moga/panel/start': 'panel-guest.ts' };

export async function buildPanel(files: Map<string, Buffer>, entry: string): Promise<string> {
  const { build } = await import('esbuild');
  const used = new Map<string, number>();
  const own = (from: string, name: string) => {
    const at = path.posix.normalize(path.posix.join(path.posix.dirname(from), name));
    return [at, `${at}.tsx`, `${at}.ts`].find((f) => files.has(f));
  };
  const r = await build({
    stdin: {
      contents: `import panel from ${JSON.stringify('./' + entry)}; import { start } from '@moga/panel/start'; globalThis.mogaPanel = start(panel);`,
      sourcefile: 'start.ts',
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'iife',
    target: 'es2023',
    jsx: 'automatic',
    jsxImportSource: '@moga/panel',
    // an author's or the computer's tsconfig has no say
    tsconfigRaw: '{}',
    logLevel: 'silent',
    plugins: [
      {
        name: 'extension',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) => {
            if (a.kind === 'entry-point') return;
            if (Object.hasOwn(SDK, a.path)) {
              if (a.path === '@moga/panel/start' && a.importer !== 'start.ts') return { errors: [{ text: `A panel imports @moga/panel, not ${a.path}` }] };
              return { namespace: 'sdk', path: SDK[a.path as keyof typeof SDK] };
            }
            if (a.namespace === 'sdk') return { namespace: 'sdk', path: path.posix.basename(a.path) };
            const f = /^\.\.?\//.test(a.path) ? own(a.namespace === 'extension' ? a.importer : 'start.ts', a.path) : undefined;
            if (f && path.extname(f) in LOADERS) return { namespace: 'extension', path: f };
            return {
              errors: [{ text: `"${a.path.slice(0, 80)}" is not in the extension: a panel imports @moga/panel and its own .ts, .tsx and .json files` }],
            };
          });
          b.onLoad({ filter: /.*/, namespace: 'sdk' }, (a) => ({ contents: fs.readFileSync(path.join(REPO, 'core', a.path), 'utf8'), loader: 'ts' }));
          b.onLoad({ filter: /.*/, namespace: 'extension' }, (a) => {
            const contents = files.get(a.path)!;
            used.set(a.path, contents.length);
            if ([...used.values()].reduce((n, x) => n + x, 0) > MAX_SOURCE) return { errors: [{ text: `A panel's code is at most ${MAX_SOURCE >> 10} KB` }] };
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
