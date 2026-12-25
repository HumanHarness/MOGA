// The Studio as a web page, for `moga serve` to open in a browser: studio/ packaged by NSH for the web target into
// studio-web/ (the npm package ships it; scripts/npm-package.ts). Only the files themselves: `moga serve` sends no
// precompressed .br/.gz copies.
//   pnpm studio:web
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { wasmToolchain } from './engine-wasm.ts';
import { usePinnedNsh } from './setup-nsh.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'studio-web');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-studio-web-'));
usePinnedNsh();
try {
  execFileSync('nsh', ['package', '--target', 'web', '-o', tmp], {
    cwd: path.join(ROOT, 'studio'),
    stdio: 'inherit',
    // NSH compiles its web runtime here, whose C is zstd's as the engine's is
    env: { ...process.env, ...wasmToolchain() },
  });
  const [app] = fs.readdirSync(tmp);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.cpSync(path.join(tmp, app), OUT, { recursive: true, filter: (f) => !/\.(br|gz)$/.test(f) });
  console.log(`studio-web/ ← ${app}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
