#!/usr/bin/env node
// Where a packaged MOGA starts (dist/moga.js, scripts/bundle.ts): it reads little itself, so that a start costs what it
// needs (#2788). All of MOGA is 4.5 MB of code; `cli/moga.ts` brings it, and a checkout runs that file.
// - `serve --background` only finds or starts the home's serve, and loads no more than that takes.
// - Everything else runs from the code V8 compiled the last time, kept in the MOGA home (keepCompiled).
import { serveInBackground } from './background.ts';
import { keepCompiled } from './compiled.ts';

const args = process.argv.slice(2);
if (args[0] === 'serve' && args.includes('--background')) await serveInBackground(args.includes('--desktop'));
else {
  keepCompiled(process.argv[1]!);
  await import('./moga.ts');
}
