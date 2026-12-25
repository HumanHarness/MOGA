// CI must install distro packages even if a runner's unrelated repository returns 403, and from its cache without asking
// an archive at all.
// Exercise the checked-in commands with only local stand-ins on PATH.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';

const root = path.resolve(import.meta.dirname, '..');
type Step = { run?: string; uses?: string; if?: string; with?: Record<string, string>; env?: Record<string, string> };
const workflow: { jobs: Record<string, { steps: Step[] }> } = parse(fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
const action: { runs: { steps: Step[] } } = parse(fs.readFileSync(path.join(root, '.github/actions/apt/action.yml'), 'utf8'));
const APT = './.github/actions/apt';
const drawing = 'mesa-vulkan-drivers ffmpeg libfontconfig1-dev pkg-config';
const packages = {
  fast: 'ffmpeg',
  'engine-build': 'libfontconfig1-dev pkg-config',
  'engine-test': drawing,
  'engine-compare': drawing,
  formal: 'ffmpeg',
  cef: drawing,
  'npm-package': drawing,
  'studio-native': 'libfontconfig1-dev libasound2-dev pkg-config mesa-vulkan-drivers clang llvm',
  'studio-ui': 'ffmpeg libfontconfig1-dev libasound2-dev pkg-config clang llvm',
  'ui-perf': 'clang llvm',
  'linux-ffmpeg': 'mesa-vulkan-drivers ffmpeg nasm meson ninja-build cmake pkg-config clang libfreetype-dev libharfbuzz-dev libfontconfig1-dev zlib1g-dev',
};

test('CI checks out the cached installer before using it, preserving native and bake-cache guards', () => {
  for (const [name, { steps }] of Object.entries(workflow.jobs)) {
    for (const step of steps) assert.doesNotMatch(step.run ?? '', /\bapt(-get)?\s+(update|install)\b|ci-apt/);
    assert.equal(steps.filter((s) => s.uses === APT).length, Object.hasOwn(packages, name) ? 1 : 0, name);
  }
  for (const [name, list] of Object.entries(packages)) {
    const steps = workflow.jobs[name].steps;
    const i = steps.findIndex((s) => s.uses === APT);
    assert.ok(
      steps.slice(0, i).some((s) => s.uses?.startsWith('actions/checkout@')),
      name,
    );
    assert.equal(steps[i].with?.packages, list);
    assert.equal(
      steps[i].if,
      name === 'formal' ? "${{ matrix.group.name == 'bake-cache' }}" : ['engine-build', 'engine-test'].includes(name) ? "matrix.target == 'native'" : undefined,
    );
  }
});

test('only a push saves the big caches: a pull request would push out those the UAT deploy restores', () => {
  const install: typeof action = parse(fs.readFileSync(path.join(root, '.github/actions/pnpm/action.yml'), 'utf8'));
  const steps = [...Object.values(workflow.jobs), install.runs].flatMap((s) => s.steps);
  const saves = steps.filter((s) => s.uses?.startsWith('actions/cache/save@'));
  assert.ok(saves.length > 0);
  for (const s of saves) assert.match(s.if ?? '', /github\.event_name == 'push' &&/);
  for (const s of steps.filter((s) => s.uses?.startsWith('Swatinem/rust-cache@'))) assert.equal(s.with?.['save-if'], "${{ github.event_name == 'push' }}");
  // the ones that save by themselves are small, and change with a version pin
  for (const s of steps.filter((s) => s.uses?.startsWith('actions/cache@'))) assert.match(s.with?.key ?? '', /^(playwright|tla)-/);
  for (const s of steps.filter((s) => s.uses?.startsWith('actions/setup-node@'))) assert.equal(s.with?.['package-manager-cache'], false);
});

test('a job that sets up NSH has its tools from the cache, so setup-nsh.ts asks no archive', () => {
  const jobs = Object.values(workflow.jobs).filter(({ steps }) => steps.some((s) => s.run?.includes('setup-nsh.ts')));
  assert.ok(jobs.length > 0);
  for (const { steps } of jobs) {
    const before = steps.slice(
      0,
      steps.findIndex((s) => s.run?.includes('setup-nsh.ts')),
    );
    assert.ok(before.some((s) => s.uses === APT && ` ${s.with?.packages}`.endsWith(' clang llvm')));
  }
});

test('the cached packages are the ones of this image, list and script, and only a push saves them', () => {
  const { steps } = action.runs;
  const key = steps.find((s) => s.run?.includes('GITHUB_OUTPUT'))!;
  for (const part of ['$ImageOS', '$ImageVersion', '$RUNNER_ARCH', 'PACKAGES', 'SCRIPT']) assert.ok(key.run!.includes(part), part);
  const [restore, save] = ['restore', 'save'].map((what) => steps.find((s) => s.uses?.startsWith('actions/cache/' + what))!);
  assert.deepEqual(restore.with, save.with);
  assert.match(save.if!, /github\.event_name == 'push'/);
  const install = steps.find((s) => s.run?.includes('ci-apt.sh'))!;
  assert.ok(install.run!.startsWith(`CI_APT_DEBS=${restore.with!.path} `));
});

test('seed 2356: isolated updates, correct archive, failure propagation and cleanup', { skip: process.platform !== 'linux' }, (t) => {
  if (!/^ID="?ubuntu"?$/m.test(fs.readFileSync('/etc/os-release', 'utf8'))) return t.skip('Ubuntu only');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-apt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const tmp = path.join(dir, 'temp files');
  fs.mkdirSync(tmp);
  for (const cmd of ['cat', 'mktemp', 'rm', 'cp', 'mkdir']) fs.symlinkSync('/usr/bin/' + cmd, path.join(dir, cmd));
  const mock = (cmd: string, body: string) => fs.writeFileSync(path.join(dir, cmd), '#!/bin/sh\nset -eu\n' + body + '\n', { mode: 0o700 });
  mock('dpkg', 'test "$1" = --print-architecture\necho "$ARCH"');
  mock(
    'sudo',
    `
if [ "$1" = rm ]; then exec "$@"; fi
test "$1" = apt-get
# Model a broken third-party source if either selector is missing.
test "$#" -ge 6 || exit 100
case "$3" in Dir::Etc::sourcelist="$TMPDIR"/*) ;; *) exit 100 ;; esac
test "$5" = Dir::Etc::sourceparts=- || exit 100
file=\${3#Dir::Etc::sourcelist=}
shift 5
if [ "$1" = -o ]; then test "$2" = APT::Get::List-Cleanup=false; shift 2; fi
what=$1
case "$*" in *--download-only*) what=download ;; esac
cp "$file" "$PATH/$what.sources"
echo "$*" >> "$PATH/log"
case "$FAIL" in "$what") exit 41 ;; esac
if [ "$what" = download ]; then
  for arg; do case "$arg" in Dir::Cache::archives=*) debs=\${arg#*=} ;; esac; done
  mkdir -p "$debs/partial"
  : > "$debs/lock"
  if [ "$HAS" = no ]; then : > "$debs/one_1%3a2_all.deb"; fi
fi`,
  );
  // The previous unscoped update fails against the very same isolated mock.
  assert.equal(spawnSync(path.join(dir, 'sudo'), ['apt-get', 'update', '-q'], { env: { PATH: dir, TMPDIR: tmp } }).status, 100);
  let seed = 2356;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cases = ['amd64', 'i386', 'arm64', 'armhf', 'ppc64el', 'riscv64', 's390x', 'unknown'].flatMap((arch) =>
    ['none', 'update', 'download', 'install'].flatMap((fail) =>
      [false, true].flatMap((keep) => ['no', 'yes'].map((has) => ({ arch, fail, keep, has, order: next() }))),
    ),
  );
  const log = path.join(dir, 'log');
  for (const { arch, fail, keep, has } of cases.sort((a, b) => a.order - b.order)) {
    const debs = path.join(dir, 'kept debs');
    fs.rmSync(debs, { recursive: true, force: true });
    const run = (FAIL: string) => {
      fs.writeFileSync(log, '');
      const env = { PATH: dir, TMPDIR: tmp, GITHUB_ACTIONS: 'true', ARCH: arch, FAIL, HAS: has, ...(keep ? { CI_APT_DEBS: debs } : {}) };
      const { status, stderr } = spawnSync('/bin/sh', [path.join(root, 'scripts/ci-apt.sh'), '--no-install-recommends', ...drawing.split(' ')], {
        env,
        encoding: 'utf8',
      });
      assert.deepEqual(fs.readdirSync(tmp), []);
      return { status, stderr, calls: fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean) };
    };
    const { status, stderr, calls } = run(fail);
    const about = JSON.stringify({ arch, fail, keep, has, calls, stderr });
    if (arch === 'unknown') {
      assert.equal(status, 1, about);
      assert.deepEqual(calls, []);
      continue;
    }
    // an image with every package has nothing to install, so nothing that can fail
    const steps = has === 'yes' ? ['update', 'download'] : ['update', 'download', 'install'];
    const ran = steps.includes(fail) ? steps.slice(0, steps.indexOf(fail) + 1) : steps;
    assert.equal(status, steps.includes(fail) ? 41 : 0, about);
    assert.equal(calls.length, ran.length, about);
    assert.equal(calls[0], 'update --error-on=any -q');
    if (ran.includes('download')) assert.ok(calls[1].endsWith(' --no-install-recommends ' + drawing), about);
    if (ran.includes('install')) {
      assert.match(calls[2], /\/one_1%3a2_all\.deb$/);
      assert.equal(fs.readFileSync(path.join(dir, 'install.sources'), 'utf8'), '', 'the install has no archive to ask');
    }
    const sources = fs.readFileSync(path.join(dir, 'update.sources'), 'utf8');
    if (ran.includes('download')) assert.equal(fs.readFileSync(path.join(dir, 'download.sources'), 'utf8'), sources);
    assert.equal(sources.match(/^Signed-By: \/usr\/share\/keyrings\/ubuntu-archive-keyring.gpg$/gm)?.length, 2);
    assert.doesNotMatch(sources, /Trusted:|microsoft/i);
    const hosts = sources
      .split('\n')
      .filter((line) => line.startsWith('URIs: '))
      .map((line) => line.slice(6));
    assert.deepEqual(
      hosts,
      ['amd64', 'i386'].includes(arch)
        ? ['https://archive.ubuntu.com/ubuntu', 'https://security.ubuntu.com/ubuntu']
        : Array(2).fill('https://ports.ubuntu.com/ubuntu-ports'),
    );
    if (!keep) continue;
    // the next job on this image: a complete folder is installed from as it is, a cut-off one is downloaded again
    const complete = !['update', 'download'].includes(fail);
    if (complete) assert.deepEqual(fs.readdirSync(debs).sort(), has === 'yes' ? ['complete'] : ['complete', 'one_1%3a2_all.deb']);
    const again = run('none');
    assert.equal(again.status, 0, again.stderr);
    assert.deepEqual(
      again.calls.map((c) => c.split(' ')[0]),
      [...(complete ? [] : ['update', 'install']), ...(has === 'yes' ? [] : ['install'])],
      about,
    );
  }
});
