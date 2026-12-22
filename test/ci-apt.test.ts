// CI must install distro packages even if a runner's unrelated repository returns 403.
// Exercise the checked-in commands with only local stand-ins on PATH.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parse } from 'yaml';

const root = path.resolve(import.meta.dirname, '..');
type Step = { run?: string; uses?: string; if?: string; 'working-directory'?: string };
const workflow: { jobs: Record<string, { steps: Step[] }> } = parse(fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
const packages = {
  fast: 'ffmpeg',
  'engine-build': 'libfontconfig1-dev pkg-config',
  'engine-test': 'mesa-vulkan-drivers ffmpeg libfontconfig1-dev pkg-config',
  'engine-compare': 'mesa-vulkan-drivers ffmpeg',
  formal: 'ffmpeg',
  cef: 'mesa-vulkan-drivers libfontconfig1-dev ffmpeg',
  'ui-perf': 'libfontconfig1-dev libasound2-dev pkg-config mesa-vulkan-drivers',
};

test('CI checks out the signed installer before using it, preserving native and bake-cache guards', () => {
  for (const [name, { steps }] of Object.entries(workflow.jobs)) {
    for (const step of steps) assert.doesNotMatch(step.run ?? '', /\bapt(-get)?\s+(update|install)\b/);
    const installs = steps.filter((s) => s.run?.includes('ci-apt.sh'));
    assert.equal(installs.length, Object.hasOwn(packages, name) ? 1 : 0, name);
  }
  for (const [name, list] of Object.entries(packages)) {
    const steps = workflow.jobs[name].steps;
    const i = steps.findIndex((s) => s.run?.includes('ci-apt.sh'));
    assert.ok(
      steps.slice(0, i).some((s) => s.uses?.startsWith('actions/checkout@')),
      name,
    );
    const step = steps[i];
    const studio = name === 'ui-perf';
    assert.equal(step['working-directory'], studio ? 'studio' : undefined);
    assert.equal(step.run?.trim(), 'sh ' + (studio ? '../' : '') + 'scripts/ci-apt.sh --no-install-recommends ' + list + (studio ? '\nnsh check' : ''));
    assert.equal(
      step.if,
      name === 'formal' ? "${{ matrix.model == 'bake-cache' }}" : ['engine-build', 'engine-test'].includes(name) ? "matrix.target == 'native'" : undefined,
    );
  }
});

test('seed 2356: isolated updates, correct archive, failure propagation and cleanup', { skip: process.platform !== 'linux' }, (t) => {
  if (!/^ID="?ubuntu"?$/m.test(fs.readFileSync('/etc/os-release', 'utf8'))) return t.skip('Ubuntu only');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-apt-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const tmp = path.join(dir, 'temp files');
  fs.mkdirSync(tmp);
  for (const cmd of ['cat', 'mktemp', 'rm', 'cp']) fs.symlinkSync('/usr/bin/' + cmd, path.join(dir, cmd));
  const mock = (cmd: string, body: string) => fs.writeFileSync(path.join(dir, cmd), '#!/bin/sh\nset -eu\n' + body + '\n', { mode: 0o700 });
  mock('dpkg', 'test "$1" = --print-architecture\necho "$ARCH"');
  mock(
    'sudo',
    `
test "$1" = apt-get
# Model a broken third-party source if either selector is missing.
test "$#" -ge 8 || exit 100
case "$3" in Dir::Etc::sourcelist="$TMPDIR"/*) ;; *) exit 100 ;; esac
test "$5" = Dir::Etc::sourceparts=- || exit 100
test "$7" = APT::Get::List-Cleanup=false
file=\${3#Dir::Etc::sourcelist=}
shift 7
cp "$file" "$PATH/$1.sources"
echo "$*" >> "$PATH/log"
if [ "$FAIL" = "$1" ]; then
  if [ "$1" = update ]; then exit 41; else exit 42; fi
fi`,
  );
  // The previous unscoped update fails against the very same isolated mock.
  assert.equal(spawnSync(path.join(dir, 'sudo'), ['apt-get', 'update', '-q'], { env: { PATH: dir, TMPDIR: tmp } }).status, 100);
  let seed = 2356;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cases = Object.entries(packages).flatMap(([job, list]) =>
    ['amd64', 'i386', 'arm64', 'armhf', 'ppc64el', 'riscv64', 's390x', 'unknown'].flatMap((arch) =>
      ['none', 'update', 'install'].map((fail) => ({ job, list, arch, fail, order: next() })),
    ),
  );
  for (const { job, list, arch, fail } of cases.sort((a, b) => a.order - b.order)) {
    const step = workflow.jobs[job].steps.find((s) => s.run?.includes('ci-apt.sh'))!;
    const cwd = path.resolve(root, step['working-directory'] ?? '.');
    const log = path.join(dir, 'log');
    fs.writeFileSync(log, '');
    const result = spawnSync('/bin/sh', [path.relative(cwd, path.join(root, 'scripts/ci-apt.sh')), '--no-install-recommends', ...list.split(' ')], {
      cwd,
      env: { PATH: dir, TMPDIR: tmp, GITHUB_ACTIONS: 'true', ARCH: arch, FAIL: fail },
      encoding: 'utf8',
    });
    assert.equal(
      result.status,
      arch === 'unknown' ? 1 : fail === 'update' ? 41 : fail === 'install' ? 42 : 0,
      JSON.stringify({ job, arch, fail, stderr: result.stderr }),
    );
    assert.deepEqual(fs.readdirSync(tmp), []);
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean);
    assert.deepEqual(
      calls,
      arch === 'unknown' ? [] : ['update --error-on=any -q', ...(fail === 'update' ? [] : ['install -y -q --no-install-recommends ' + list])],
    );
    if (!calls.length) continue;
    const sources = fs.readFileSync(path.join(dir, 'update.sources'), 'utf8');
    if (calls.length === 2) assert.equal(fs.readFileSync(path.join(dir, 'install.sources'), 'utf8'), sources);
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
  }
});
