// The engine's Wasm build into engine/pkg (wasm-bindgen --target web), as CI's engine job makes it: what the Studio's
// preview imports from the stage server (/engine/pkg/moga_gpu.js, ops/stage-server.ts), what the npm package ships
// (scripts/npm-package.ts) and what the web version draws TSX with in the tab (web/vite.config.ts wasmPkg). With
// `denoise`, the denoiser's into engine/denoise/pkg instead: what the tab takes a sound's noise out with
// (web/src/denoise-job.ts).
//   node scripts/engine-wasm.ts [denoise]
// Needs Rust (rust-toolchain.toml, with wasm32-unknown-unknown) and wasm-bindgen-cli at the crate's wasm-bindgen version.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

/**
 * The C the engine links (zstd, through zstd-sys) is compiled for wasm32 by cc-rs, which needs a clang that targets
 * wasm32 and an `ar` that indexes wasm objects. Apple's `ar` writes an archive with no symbol index, and rust-lld then
 * stops on undefined ZSTD_* symbols, so on macOS this takes Homebrew's LLVM (`brew install llvm`). On Windows cc-rs
 * would take Visual Studio's clang, which has no WebAssembly target, so this takes LLVM's own (`winget install
 * LLVM.LLVM`), or the clang of an Android NDK, which targets wasm32 too. Either is skipped when
 * AR_wasm32_unknown_unknown is already set.
 */
export function wasmToolchain(): Record<string, string> {
  if (process.env.AR_wasm32_unknown_unknown) return {};
  if (process.platform === 'darwin')
    return found(['/opt/homebrew/opt/llvm/bin', '/usr/local/opt/llvm/bin'], '', 'run `brew install llvm` (Apple ar cannot index wasm objects)');
  if (process.platform === 'win32')
    return found([...windowsLlvm(), ...ndkLlvm()], '.exe', "run `winget install LLVM.LLVM` (Visual Studio's clang has no WebAssembly target)");
  return {};
}

/** The first of `dirs` with clang and llvm-ar, as the wasm32 C compiler and archiver; else an error saying `how`. */
function found(dirs: string[], ext: string, how: string): Record<string, string> {
  const bin = dirs.find((d) => fs.existsSync(path.join(d, `llvm-ar${ext}`)) && fs.existsSync(path.join(d, `clang${ext}`)));
  if (!bin) throw new Error(`the Wasm build needs LLVM's clang and llvm-ar: ${how}, or set AR_wasm32_unknown_unknown and CC_wasm32_unknown_unknown`);
  return { AR_wasm32_unknown_unknown: path.join(bin, `llvm-ar${ext}`), CC_wasm32_unknown_unknown: path.join(bin, `clang${ext}`) };
}

/** Where LLVM's Windows installer puts it, and LLVM_HOME. */
function windowsLlvm(): string[] {
  const { LLVM_HOME, ProgramFiles } = process.env;
  return [LLVM_HOME && path.join(LLVM_HOME, 'bin'), ...[ProgramFiles, process.env['ProgramFiles(x86)']].map((d) => d && path.join(d, 'LLVM', 'bin'))].filter(
    (d): d is string => !!d,
  );
}

/** The LLVM of each Android NDK installed (ANDROID_NDK_HOME, or the SDK's ndk/ folder), newest first. */
function ndkLlvm(): string[] {
  const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? (process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'));
  const ndks = [
    ...(process.env.ANDROID_NDK_HOME ? [process.env.ANDROID_NDK_HOME] : []),
    ...(sdk && fs.existsSync(path.join(sdk, 'ndk'))
      ? fs
          .readdirSync(path.join(sdk, 'ndk'))
          .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
          .map((v) => path.join(sdk, 'ndk', v))
      : []),
  ];
  return ndks.map((n) => path.join(n, 'toolchains', 'llvm', 'prebuilt', 'windows-x86_64', 'bin'));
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

/** Builds engine/denoise/pkg: the model runtime's matrix kernels in Wasm SIMD (every browser MOGA runs in has it), its
 * own profile (engine/Cargo.toml `denoise-wasm`) so the engine's build is not rebuilt for its flags, and its names left
 * out, which halve what the browser fetches. */
export function buildDenoiseWasm() {
  const shell = process.platform === 'win32';
  execFileSync(
    'cargo',
    [
      'build',
      '--profile',
      'denoise-wasm',
      '--lib',
      '-p',
      'moga-denoise',
      '--target',
      'wasm32-unknown-unknown',
      '--manifest-path',
      path.join(ROOT, 'engine', 'Cargo.toml'),
    ],
    { cwd: ROOT, stdio: 'inherit', env: { ...process.env, CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS: '-C target-feature=+simd128' } },
  );
  execFileSync(
    'wasm-bindgen',
    [
      '--target',
      'web',
      '--remove-name-section',
      '--remove-producers-section',
      '--out-dir',
      path.join(ROOT, 'engine', 'denoise', 'pkg'),
      path.join(ROOT, 'engine', 'target', 'wasm32-unknown-unknown', 'denoise-wasm', 'moga_denoise.wasm'),
    ],
    { cwd: ROOT, stdio: 'inherit', shell },
  );
}

if (import.meta.main) (process.argv[2] === 'denoise' ? buildDenoiseWasm : buildEngineWasm)();
