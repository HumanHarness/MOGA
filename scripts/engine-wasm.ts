// The engine's Wasm build into engine/pkg (wasm-bindgen --target web), as CI's engine job makes it: what the Studio's
// preview imports from the stage server (/engine/pkg/moga_gpu.js, ops/stage-server.ts), what the npm package ships
// (scripts/npm-package.ts) and what the web version draws TSX with in the tab (web/vite.config.ts enginePkg).
//   node scripts/engine-wasm.ts
// Needs Rust (rust-toolchain.toml, with wasm32-unknown-unknown) and wasm-bindgen-cli at the crate's wasm-bindgen version.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * The C the engine links (zstd, through zstd-sys) is compiled for wasm32 by cc-rs, which needs a clang that targets
 * wasm32 and an `ar` that indexes wasm objects. Apple's `ar` writes an archive with no symbol index, and rust-lld then
 * stops on undefined ZSTD_* symbols, so on macOS this takes Homebrew's LLVM (`brew install llvm`) unless
 * AR_wasm32_unknown_unknown is already set.
 */
function wasmToolchain(): Record<string, string> {
  if (process.platform !== 'darwin' || process.env.AR_wasm32_unknown_unknown) return {};
  const bin = ['/opt/homebrew/opt/llvm/bin', '/usr/local/opt/llvm/bin'].find((d) => fs.existsSync(path.join(d, 'llvm-ar')));
  if (!bin)
    throw new Error(
      'the Wasm build needs LLVM on macOS (Apple ar cannot index wasm objects): run `brew install llvm`, or set AR_wasm32_unknown_unknown and CC_wasm32_unknown_unknown',
    );
  return { AR_wasm32_unknown_unknown: path.join(bin, 'llvm-ar'), CC_wasm32_unknown_unknown: path.join(bin, 'clang') };
}

/** Builds engine/pkg. */
export function buildEngineWasm() {
  const shell = process.platform === 'win32';
  execFileSync('cargo', ['build', '--release', '--lib', '--target', 'wasm32-unknown-unknown', '--manifest-path', path.join(ROOT, 'engine', 'Cargo.toml')], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...wasmToolchain() },
  });
  execFileSync(
    'wasm-bindgen',
    [
      '--target',
      'web',
      '--out-dir',
      path.join(ROOT, 'engine', 'pkg'),
      path.join(ROOT, 'engine', 'target', 'wasm32-unknown-unknown', 'release', 'moga_gpu.wasm'),
    ],
    { cwd: ROOT, stdio: 'inherit', shell },
  );
}

if (import.meta.main) buildEngineWasm();
