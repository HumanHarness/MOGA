// The programs of the packaged MOGA, each bundled into one file of dist/ (scripts/npm-package.ts, scripts/engine-build.ts).
// `moga` itself only chooses: an agent's `moga mcp` loads forward.js alone, every other command run.js.
import path from 'node:path';
import type { Plugin } from 'esbuild';

const BESIDE: Record<string, string> = { './run.ts': './run.js', '../mcp/forward.ts': './forward.js' };

/** Each program's source and its file in dist/. */
export const PROGRAMS = [
  ['cli/moga.ts', 'moga.js'],
  ['cli/run.ts', 'run.js'],
  ['mcp/forward.ts', 'forward.js'],
  // turns a JSON composition into TSX (ops/engine-render.ts converter())
  ['engine/convert.ts', 'convert.js'],
  // the process a transcription runs in (ops/speech-job.ts speechProgram())
  ['ops/speech/process.ts', 'transcribe.js'],
  // the process an extension's panel runs in (ops/panel/guest.ts guestProgram())
  ['ops/panel/process.ts', 'panel-guest.js'],
] as const;

/** Leaves what cli/moga.ts chooses from in files of their own. */
export const beside: Plugin = {
  name: 'moga-beside',
  setup(build) {
    build.onResolve({ filter: /\/(run|forward)\.ts$/ }, (a) =>
      path.basename(a.importer) === 'moga.ts' && BESIDE[a.path] ? { path: BESIDE[a.path], external: true } : undefined,
    );
  },
};
