// The engine as npm carries it: one package per platform (moga-studio-linux-x64, ...) with moga-gpu, the build with CEF
// where that is a program of its own, and moga-denoise. `moga-studio` (scripts/npm-package.ts) names them as optional at
// its own version, and npm installs the one for the computer (ops/engine-package.ts finds it).
//
// They are the very programs of the desktop release, so nothing is built twice and what npm brings was checked with the
// app: `studio-release.ts package` packs one beside each archive, `upload` puts it in the GitHub release, and the
// workflow npm-publish.yml publishes the release's four, then `moga-studio`.
//   node scripts/engine-package.ts [--bin <folder>] [--out <folder>]
//       packs this computer's, from engine/target/release or <folder>, into out/npm-engines/
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { enginePackageName } from '../ops/engine-package.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
export const ENGINES_OUT = path.join(ROOT, 'out', 'npm-engines');

/** The version of the app and of every package of its release. */
export const releaseVersion = () => (JSON.parse(fs.readFileSync(path.join(ROOT, 'studio', 'nsh.json'), 'utf8')) as { version: string }).version;
export const engineTarball = (platform: string, arch: string) => `${enginePackageName(platform, arch)}-${releaseVersion()}.tgz`;

/** Packs the programs in `bin`, and the `licenses` of what is linked into them, for Node's `platform` and `arch`. */
export function packEngine(platform: string, arch: string, bin: string, out: string, licenses?: string): string {
  const name = enginePackageName(platform, arch);
  const dir = path.join(ROOT, 'out', 'npm-engine', name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'bin'), { recursive: true });
  const exe = platform === 'win32' ? '.exe' : '';
  for (const program of ['moga-gpu', 'moga-gpu-cef', 'moga-denoise']) {
    const from = path.join(bin, program + exe);
    const to = path.join(dir, 'bin', program + exe);
    if (!fs.existsSync(from)) continue;
    fs.copyFileSync(from, to);
    fs.chmodSync(to, 0o755);
    // The app's are signed for the hardened runtime, which loads only a CEF signed by us, as the app's is. Here CEF is
    // the one downloaded, so they are signed for this computer alone; npm's files are not quarantined, so macOS asks no more.
    if (platform === 'darwin') execFileSync('codesign', ['--force', '--sign', '-', to], { stdio: 'inherit' });
  }
  if (!fs.existsSync(path.join(dir, 'bin', `moga-gpu${exe}`))) throw new Error(`no moga-gpu${exe} in ${bin}`);
  fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(dir, 'LICENSE'));
  if (licenses) fs.cpSync(licenses, path.join(dir, 'licenses'), { recursive: true });
  const pkg = {
    name,
    version: releaseVersion(),
    description: `MOGA's engine for ${platform} ${arch}. Installed by moga-studio.`,
    homepage: 'https://github.com/HumanHarness/MOGA#readme',
    repository: { type: 'git', url: 'git+https://github.com/HumanHarness/MOGA.git' },
    license: 'MIT',
    os: [platform],
    cpu: [arch],
    ...(platform === 'linux' && { libc: ['glibc'] }),
    files: ['bin', 'licenses'],
    // Yarn would leave it zipped, where no program can run
    preferUnplugged: true,
  };
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  fs.mkdirSync(out, { recursive: true });
  execFileSync('npm', ['pack', '--loglevel=error', '--pack-destination', out], { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });
  fs.rmSync(dir, { recursive: true });
  const tgz = path.join(out, engineTarball(platform, arch));
  console.log(`${path.basename(tgz)}: ${(fs.statSync(tgz).size / 1e6).toFixed(1)} MB`);
  return tgz;
}

if (import.meta.main) {
  const flag = (k: string) => {
    const i = process.argv.indexOf(`--${k}`);
    return i < 0 ? undefined : path.resolve(process.argv[i + 1]!);
  };
  packEngine(process.platform, process.arch, flag('bin') ?? path.join(ROOT, 'engine', 'target', 'release'), flag('out') ?? ENGINES_OUT);
}
