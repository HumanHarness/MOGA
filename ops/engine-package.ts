// The engine's programs as npm carries them. `moga-studio` itself is the same on every computer; moga-gpu and
// moga-denoise are not, so each platform's are a package of their own (`moga-studio-linux-x64`, made by
// scripts/engine-package.ts from what the desktop app carries) that `moga-studio` names as optional: npm installs the
// one whose `os` and `cpu` are this computer's. Chromium (CEF) is not in it: 140 to 440 MB that only a composition
// with `<Html>` layers needs, so it is downloaded the first time one is drawn (ops/cef.ts).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

/** The platforms an engine package is published for: those the desktop app is released for. */
export const ENGINE_PLATFORMS = ['darwin-arm64', 'darwin-x64', 'linux-x64', 'win32-x64'] as const;

export const enginePackageName = (platform: string = process.platform, arch: string = process.arch) => `moga-studio-${platform}-${arch}`;

const exe = () => (process.platform === 'win32' ? '.exe' : '');

/** The folder of this computer's engine programs, installed beside the package `from` is a file of; undefined without. */
export function installedEngine(from: string): string | undefined {
  try {
    const bin = path.join(path.dirname(createRequire(from).resolve(`${enginePackageName()}/package.json`)), 'bin');
    return fs.existsSync(path.join(bin, `moga-gpu${exe()}`)) ? bin : undefined;
  } catch {
    return undefined;
  }
}

/** Has this process, and those it starts, use the engine programs in `bin`. A program the person named stays theirs. */
export function useEngine(bin: string) {
  const use = (name: string, program: string) => {
    const file = path.join(bin, `${program}${exe()}`);
    if (!process.env[name] && fs.existsSync(file)) process.env[name] = file;
  };
  // on Linux and Windows the build with CEF is a program of its own, for `<Html>` pages: it cannot start without CEF
  use('MOGA_GPU_PAGES', 'moga-gpu-cef');
  use('MOGA_GPU', 'moga-gpu');
  use('MOGA_DENOISE', 'moga-denoise');
}

/** How to get `program` (a crate of engine/) where it is missing: from a package, npm left its engine out. */
export function engineInstall(program: 'moga-gpu' | 'moga-denoise' = 'moga-gpu'): string {
  if (path.basename(import.meta.dirname) !== 'dist') return `cargo build --release -p ${program} --manifest-path engine/Cargo.toml`;
  const platform = `${process.platform}-${process.arch}`;
  if (!(ENGINE_PLATFORMS as readonly string[]).includes(platform))
    return `MOGA's engine is not published for ${platform}. Build it from source (https://github.com/HumanHarness/MOGA) and name it in ${program === 'moga-gpu' ? 'MOGA_GPU' : 'MOGA_DENOISE'}`;
  return 'npm install -g --include=optional moga-studio@latest';
}

/** What is said when a program of the engine is not there. */
export const engineMissing = (program: 'moga-gpu' | 'moga-denoise' = 'moga-gpu') =>
  `MOGA's engine (${program}) is not installed here. To get it: ${engineInstall(program)}`;
