// The page drawer (runtime/engine-pages.ts) with all it imports, as one classic script: its exports become globals, for
// tests that run it in a page or a context of their own.
import path from 'node:path';
import { buildSync } from 'esbuild';

export const drawerScript = (...files: string[]): string =>
  buildSync({
    stdin: {
      contents: ['runtime/engine-pages.ts', ...files].map((f) => `export * from './${f}';`).join('\n'),
      resolveDir: path.join(import.meta.dirname, '..'),
      loader: 'ts',
    },
    bundle: true,
    format: 'iife',
    globalName: 'drawerExports',
    target: 'es2022',
    write: false,
  }).outputFiles[0]!.text + '\nObject.assign(globalThis, drawerExports);\n';
