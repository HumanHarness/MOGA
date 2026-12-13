// The TSX format's Wasm (engine/format, the moga-format crate): the file read into its tree, printed back and checked,
// with no GPU, for the web version and for Node (ops/tsx-wasm.ts). Builds the crate for wasm32 and binds it for the
// web (`wasm-bindgen --target web`) into engine/format/pkg/, which git ignores.
//
//   node scripts/format-wasm.ts
//
// Needs Rust (engine/format/rust-toolchain.toml pins it, with the wasm32 target) and wasm-bindgen-cli at the version
// of the crate's wasm-bindgen (`cargo install wasm-bindgen-cli --version <it> --locked`).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CRATE = path.resolve(import.meta.dirname, '../engine/format');
const run = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: CRATE, stdio: 'inherit' });

const lock = fs.readFileSync(path.join(CRATE, 'Cargo.lock'), 'utf8');
const want = /name = "wasm-bindgen"\nversion = "([^"]+)"/.exec(lock)?.[1];
let have = '';
try {
  have = execFileSync('wasm-bindgen', ['--version'], { encoding: 'utf8' }).trim().split(' ')[1] ?? '';
} catch {}
if (have !== want) throw new Error(`wasm-bindgen ${want} is needed (found ${have || 'none'}): cargo install wasm-bindgen-cli --version ${want} --locked`);

run('cargo', ['build', '--lib', '--release', '--target', 'wasm32-unknown-unknown']);
run('wasm-bindgen', ['--target', 'web', '--out-dir', 'pkg', 'target/wasm32-unknown-unknown/release/moga_format.wasm']);
const size = fs.statSync(path.join(CRATE, 'pkg/moga_format_bg.wasm')).size;
console.log(`engine/format/pkg: ${(size / 1024).toFixed(0)} KB of Wasm`);
