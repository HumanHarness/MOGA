// The nsh CLI the Studio is built with: NSH from the project's fork (HumanHarness/nsh) at the revision moga-native
// patches in (studio/ext/moga-native/Cargo.toml, `[patch.crates-io]`), built from source. moga-native asks for NSH's
// crates by version, as an nshm does, and a CLI built from a checkout sends them to that checkout: the Studio's hosts
// and moga-native then share one core, at this revision. Change the rev there and run this again.
//
//   node scripts/setup-nsh.ts            # checkout and build once per revision, then print the folder to put on PATH
//   node scripts/setup-nsh.ts --link     # the same, then link it as ~/.local/bin/nsh (scripts/dev-tools.sh); on Windows
//                                        # ~/.cache/moga-nsh/current becomes its folder, to put on PATH once
//   node scripts/setup-nsh.ts --link --if-stale
//                                        # only when the pinned CLI is not built or not the linked one: what the Git hooks
//                                        # (.githooks/post-merge, post-checkout) run, so a pull that moves the pin moves
//                                        # each computer's nsh with it; with --dry it only exits 1 when there is work
//
// The checkout stays next to its build (~/.cache/moga-nsh/<rev>, or MOGA_NSH_DIR), as NSH's own `install.sh --source`
// keeps it: the CLI builds development hosts and runtimes from it. On Linux x86_64 (the cloud, CI) the CLI itself is
// downloaded when the fork has released it for this revision (its `MOGA CLI` workflow; MOGA_NSH_FROM_SOURCE=1 builds
// it anyway). On GitHub Actions the folder is added to the job's PATH; workflows cache ~/.cache/moga-nsh by the
// manifest's hash, so a revision is set up once.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const REPOSITORY = 'https://github.com/HumanHarness/nsh';

/** The revision of NSH moga-native patches in (every NSH crate it names is at the same one). */
export function pinnedRev(manifest = fs.readFileSync(path.join(ROOT, 'studio/ext/moga-native/Cargo.toml'), 'utf8')): string {
  const revs = new Set([...manifest.matchAll(/git = "https:\/\/github\.com\/HumanHarness\/nsh", rev = "([0-9a-f]{40})"/g)].map((m) => m[1]!));
  if (revs.size !== 1) throw new Error(`moga-native must pin NSH's crates at one full revision of ${REPOSITORY}; found ${revs.size}`);
  return [...revs][0]!;
}

/** Where the checkout of NSH at `rev` is kept, and the CLI built in it. */
function kept(rev: string): { dir: string; bin: string; nsh: string } {
  const dir = process.env.MOGA_NSH_DIR ?? path.join(os.homedir(), '.cache', 'moga-nsh', rev);
  const bin = path.join(dir, 'target', 'release');
  return { dir, bin, nsh: path.join(bin, process.platform === 'win32' ? 'nsh.exe' : 'nsh') };
}

/** Puts the pinned CLI first on this process's PATH when it is built here, so what it starts as `nsh` is the revision
 * this checkout pins, whichever one the computer has on PATH (another release, or another checkout's pin). Says what to
 * run when it is not built, and leaves PATH alone. */
export function usePinnedNsh(): void {
  const rev = pinnedRev();
  const { bin, nsh } = kept(rev);
  if (fs.existsSync(nsh)) process.env.PATH = [bin, process.env.PATH].join(path.delimiter);
  else console.warn(`nsh: the pinned ${rev.slice(0, 9)} is not built here, using the one on PATH. Build it with: node scripts/setup-nsh.ts`);
}

function onPath(tool: string): boolean {
  return (process.env.PATH ?? '').split(path.delimiter).some((d) => d && fs.existsSync(path.join(d, tool)));
}

export function setupWebTools(): void {
  if (process.platform !== 'linux') return;
  if (process.env.GITHUB_ACTIONS === 'true') {
    if (!onPath('llvm-ar') || !onPath('clang')) execFileSync('sh', [path.join(ROOT, 'scripts/nsh-llvm.sh')], { stdio: 'inherit' });
  } else if (!onPath('llvm-ar')) console.warn('packaging for the web needs clang and llvm (llvm-ar): install them from your distribution');
}

/** The fork's prebuilt CLI for this revision, where one is released (Linux x86_64: the cloud and CI; the fork's
 * `MOGA CLI` workflow publishes `cli-<rev>` for each commit of its main), put where `cargo build --release` would put
 * it: nsh finds its checkout from the binary's own path, a cargo profile folder (`.cargo-lock`) in the checkout's
 * target. False when there is none for this revision, or it fails its checksum: then the CLI is built from source. */
function prebuilt(rev: string, bin: string): boolean {
  if (process.platform !== 'linux' || process.arch !== 'x64' || process.env.MOGA_NSH_FROM_SOURCE) return false;
  const asset = 'nsh-x86_64-unknown-linux-gnu.tar.gz';
  const base = `${REPOSITORY}/releases/download/cli-${rev}`;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-nsh-'));
  try {
    // curl, not fetch: it goes through the proxy the cloud and CI set in HTTPS_PROXY
    for (const f of [asset, `${asset}.sha256`]) execFileSync('curl', ['-fsSL', '-o', path.join(tmp, f), `${base}/${f}`], { stdio: 'ignore' });
    execFileSync('sha256sum', ['-c', `${asset}.sha256`], { cwd: tmp, stdio: 'ignore' });
    fs.mkdirSync(bin, { recursive: true });
    execFileSync('tar', ['-xzf', path.join(tmp, asset), '-C', bin]);
    fs.writeFileSync(path.join(bin, '.cargo-lock'), '');
    console.log(`nsh: the fork's prebuilt CLI for ${rev.slice(0, 9)}`);
    return true;
  } catch {
    console.log(`nsh: no prebuilt CLI for ${rev.slice(0, 9)}; building it from source`);
    return false;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Drops the variables that tie Git to one repository (`git rev-parse --local-env-vars`: GIT_DIR, GIT_WORK_TREE,
 * GIT_INDEX_FILE, …) from this process, so every git this script starts, and cargo's, acts on the NSH checkout it is
 * pointed at. Git sets them for hooks (GIT_DIR in a linked worktree), and the post-checkout hook runs this script:
 * with them kept, the `git init` below re-initialised the MOGA repository itself and wrote `core.bare = true` there. */
export function leaveRepository(env: NodeJS.ProcessEnv = process.env): void {
  const vars = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8' });
  for (const name of vars.split('\n')) if (name) delete env[name];
}

function setup(): string {
  leaveRepository();
  const rev = pinnedRev();
  const { dir, bin, nsh } = kept(rev);
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { stdio: 'inherit' });
  if (!fs.existsSync(path.join(dir, '.git'))) {
    fs.mkdirSync(dir, { recursive: true });
    git('init', '--quiet');
    git('remote', 'add', 'origin', `${REPOSITORY}.git`);
  }
  let head = '';
  try {
    head = execFileSync('git', ['-C', dir, 'rev-parse', '--verify', '--quiet', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    // a checkout not yet fetched has no HEAD
  }
  if (head !== rev) {
    git('fetch', '--quiet', '--depth', '1', 'origin', rev);
    git('checkout', '--quiet', '--detach', 'FETCH_HEAD');
  }
  if ((!fs.existsSync(nsh) || head !== rev) && !prebuilt(rev, bin)) {
    // the binary in the checkout's own target folder, as NSH's `install.sh --source` builds it (huacnlee/cargo puts
    // it there too, its build units elsewhere)
    const { CARGO_TARGET_DIR: _, ...env } = process.env;
    execFileSync('cargo', ['build', '--release', '--locked', '-p', 'nsh-cli'], { cwd: dir, stdio: 'inherit', env });
  }
  // the CLI builds the web runtime from the checkout when it first packages for the web, with the checkout's toolchain
  // (rust-toolchain.toml), which names no wasm32 target
  execFileSync('rustup', ['target', 'add', 'wasm32-unknown-unknown'], { cwd: dir, stdio: 'inherit' });
  // and the runtime's C code (zstd) is compiled for wasm32 by clang and archived by llvm-ar, as NSH's own website
  // workflow installs them: GitHub's Ubuntu runners have clang but no llvm-ar
  setupWebTools();
  if (process.env.GITHUB_PATH) fs.appendFileSync(process.env.GITHUB_PATH, `${bin}\n`);
  return bin;
}

/** Where `--link` puts the CLI. */
const linkPath = () =>
  process.platform === 'win32' ? path.join(os.homedir(), '.cache', 'moga-nsh', 'current') : path.join(os.homedir(), '.local', 'bin', 'nsh');

/** Whether the pinned CLI is missing here, or (link) is not the one linked. */
export function stale(link: boolean): boolean {
  const { bin, nsh } = kept(pinnedRev());
  if (!fs.existsSync(nsh)) return true;
  if (!link) return false;
  try {
    const to = fs.realpathSync(linkPath());
    return to !== fs.realpathSync(process.platform === 'win32' ? bin : nsh);
  } catch {
    return true;
  }
}

if (import.meta.filename === process.argv[1]) {
  // --dry: only say, by the exit code, whether there is anything to do (1) or not (0)
  if (process.argv.includes('--if-stale')) {
    const behind = stale(process.argv.includes('--link'));
    if (!behind || process.argv.includes('--dry')) process.exit(behind ? 1 : 0);
  }
  const bin = setup();
  console.log(`${execFileSync(path.join(bin, 'nsh'), ['-V'], { encoding: 'utf8' }).trim()} from ${bin}`);
  if (process.argv.includes('--link') && process.platform === 'win32') {
    // a junction needs no administrator; nsh finds its checkout through one
    const current = linkPath();
    fs.rmSync(current, { force: true, recursive: false });
    fs.symlinkSync(bin, current, 'junction');
    console.log(`linked ${current}: keep it on PATH, before any other nsh`);
  } else if (process.argv.includes('--link')) {
    const link = linkPath();
    fs.mkdirSync(path.dirname(link), { recursive: true });
    fs.rmSync(link, { force: true });
    fs.symlinkSync(path.join(bin, 'nsh'), link);
    console.log(`linked ${link}`);
  } else if (!process.env.GITHUB_PATH) console.log(`put it on PATH: ${bin}`);
}
