import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { parse } from 'yaml';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parallelChecks, testGroups, runChecks, type CheckLane } from '../scripts/check-plan.ts';
import { testFiles } from '../scripts/tests.ts';
import { PROJECTS, reached } from '../scripts/scene-ci.ts';
import {
  formalGroups,
  reachesFormal,
  reaches,
  reachesCef,
  reachesCi,
  reachesEngine,
  reachesLinuxFfmpeg,
  reachesPackages,
  reachesUi,
  SKIP,
} from '../scripts/changes.ts';

test('scene CI renders the example projects a change can reach: its own, none, or all of them', () => {
  assert.deepEqual(reached(['examples/tobs/compositions/teaser.json', 'examples/depth/moga.json']), ['tobs', 'depth']);
  assert.deepEqual(reached(['examples/sample/moga.json']), [], 'an example scene CI does not render');
  assert.deepEqual(reached(['README.md', 'studio/app.tsx', 'hub/worker.ts', 'test/ops.test.ts', 'agent/turn.ts']), []);
  assert.deepEqual(reached(['examples/tobs/x.json', 'runtime/runtime.ts']), PROJECTS);
  assert.deepEqual(reached(['pnpm-lock.yaml']), PROJECTS);
  assert.deepEqual(reached(['examples/product-ui/moga.json']), [], 'its page needs a browser: the cef job checks it');
});

test('pnpm check skips the tests a change cannot reach: docs reach none, the Studio no render tests', () => {
  const runs = (files: string[]) => ({ test: reaches(files, SKIP.test), render: reaches(files, SKIP.render) });
  assert.deepEqual(runs(['docs/decisions/hub.md', 'README.md', '.github/workflows/ci.yml']), { test: false, render: false });
  assert.deepEqual(runs(['skills/brief/SKILL.md']), { test: true, render: true }, 'skills are what the agent reads');
  assert.deepEqual(runs(['studio/features/online.tsx', 'hub/worker.ts', 'test/ops.test.ts']), { test: true, render: false });
  assert.deepEqual(runs(['web/src/ime.ts']), { test: true, render: true }, 'test/web-ime.test.ts loads it');
  assert.deepEqual(runs(['test/render.test.ts']), { test: true, render: true });
  assert.deepEqual(runs(['ops/render.ts']), { test: true, render: true });
  assert.deepEqual(runs(['examples/depth/moga.json']), { test: true, render: false }, 'no render test copies examples/depth');
  assert.deepEqual(runs(['examples/tobs/moga.json']), { test: true, render: true });
  assert.equal(reaches(null, SKIP.render), true, 'when git cannot say, everything runs');
});

test('CI and the local UI check skip only known unrelated paths', () => {
  for (const files of [
    null,
    ['runtime/code.ts'],
    ['tokens/m3e.json'],
    ['examples/tobs/moga.json'],
    ['packages/m3e/button.ts'],
    ['package.json'],
    ['pnpm-lock.yaml'],
    ['scripts/m3e-poster.ts'],
    ['bench/ui-perf.json'],
    ['.github/workflows/ci.yml'],
    ['new-build-input'],
  ]) {
    assert.equal(reachesUi(files), true);
    assert.equal(reachesCi(files), true);
  }
  for (const file of ['bench/native-render/frame.ts', 'formal/stage/test.tla', 'test/ops.test.ts', 'docs/design.md', 'examples/kinetic-type/moga.json']) {
    assert.equal(reachesUi([file]), false);
    assert.equal(reachesCi([file]), true);
    assert.equal(reachesUi([file, 'studio/app.tsx']), true);
  }
  assert.equal(reachesCi(['docs/guide.md', 'README.md']), false);
  assert.equal(reachesUi(['docs/guide.md', 'README.md']), false);
});

test('the engine job runs for the crate, its browser build and the toolchain, and nothing else', () => {
  for (const f of [
    'engine/src/web.rs',
    'engine/web/check.ts',
    'runtime/engine-worker.ts',
    'runtime/engine-media.ts',
    'rust-toolchain.toml',
    '.github/workflows/ci.yml',
  ])
    assert.equal(reachesEngine([f]), true, f);
  for (const f of ['runtime/engine-stage.ts', 'studio/app.tsx', 'docs/decisions/web.md']) assert.equal(reachesEngine([f]), false, f);
  assert.equal(reachesEngine(null), true, 'when git cannot say, it runs');
});

test('the CEF job runs for the engine, its outside fixtures and the job itself, and nothing else', () => {
  for (const f of [
    'engine/src/outside/cef.rs',
    'engine/src/gpu.rs',
    'engine/tests/outside_cef.rs',
    'engine/fixture/outside/page.html',
    'engine/Cargo.lock',
    'engine/build.rs',
    'examples/product-ui/pages/device-3d/index.html',
    '.github/workflows/ci.yml',
  ])
    assert.equal(reachesCef([f]), true, f);
  for (const f of ['engine/format/src/lib.rs', 'engine/fixture/source/film.tsx', 'engine/README.md', 'studio/app.tsx', 'docs/decisions/gpu-engine.md'])
    assert.equal(reachesCef([f]), false, f);
  assert.equal(reachesCef(null), true);
});

test("the Linux app's FFmpeg is built and tested for its script and the code that calls its encoders", () => {
  for (const f of ['scripts/linux-ffmpeg.sh', 'engine/src/media/libav.rs', 'engine/src/encode/ffmpeg.rs', 'ops/encode.ts', 'ops/proxy-variants.ts'])
    assert.equal(reachesLinuxFfmpeg([f]), true, f);
  for (const f of ['engine/src/gpu.rs', 'ops/registry.ts', 'studio/app.tsx']) assert.equal(reachesLinuxFfmpeg([f]), false, f);
  assert.equal(reachesLinuxFfmpeg(null), true);
});

test('the npm package and the Docker image are installed and tried for what makes them and how they find the engine and its fonts', () => {
  for (const f of ['Dockerfile', 'scripts/npm-package.ts', 'ops/engine-package.ts', 'cli/run.ts', 'engine/src/fonts.rs', 'runtime/stage.html'])
    assert.equal(reachesPackages([f]), true, f);
  for (const f of ['engine/src/gpu.rs', 'ops/registry.ts', 'studio/app.tsx', 'README.md']) assert.equal(reachesPackages([f]), false, f);
  assert.equal(reachesPackages(null), true);
});

const plan: { name: string; lane?: CheckLane }[] = [
  { name: 'format' },
  { name: 'fast', lane: 'fast' },
  { name: 'build' },
  { name: 'walk', lane: 'walk' },
  { name: 'scenes', lane: 'walk' },
  { name: 'ui', lane: 'ui' },
];

test('pre-push finishes setup, overlaps independent checks and runs scenes after the key walk', async () => {
  const calls: string[] = [];
  const check = async ({ name }: (typeof plan)[number]) => {
    calls.push(name);
    await Promise.resolve();
    calls.push(name + ' done');
    return 0;
  };
  assert.equal(await runChecks(plan, true, check, () => false), 0);
  assert.deepEqual(calls.slice(0, 7), ['format', 'format done', 'build', 'build done', 'fast', 'walk', 'ui']);
  assert.ok(calls.indexOf('walk done') < calls.indexOf('scenes'));
  assert.equal(calls.length, plan.length * 2);
  calls.length = 0;
  assert.equal(await runChecks(plan, false, check, () => false), 0);
  assert.deepEqual(
    calls,
    plan.flatMap(({ name }) => [name, name + ' done']),
  );
  assert.equal(parallelChecks(4, 32 * 1024 ** 3), false);
  assert.equal(parallelChecks(14, 4 * 1024 ** 3), false);
  assert.equal(parallelChecks(14, 32 * 1024 ** 3), true);
});

test('pre-push drains started work, propagates failure and stops dependent checks', async () => {
  const finished: string[] = [];
  assert.equal(
    await runChecks(
      plan,
      true,
      async ({ name }) => {
        if (name === 'walk') return 7;
        await new Promise<void>((resolve) => setImmediate(resolve));
        finished.push(name);
        return 0;
      },
      () => false,
    ),
    7,
  );
  assert.deepEqual(finished, ['format', 'build', 'fast', 'ui']);
  assert.equal(
    await runChecks(
      plan,
      true,
      async ({ name }) => {
        assert.equal(name, 'format');
        return 2;
      },
      () => false,
    ),
    2,
  );
  assert.equal(
    await runChecks(
      plan,
      true,
      async () => assert.fail('interrupted'),
      () => true,
    ),
    130,
  );
});

test('pre-push runs every fast and render file once with either worker plan', () => {
  const fast = testFiles('fast'),
    render = testFiles('render');
  assert.deepEqual(testGroups(fast, render, false), { fast, render, walk: [], pixels: [] });
  const groups = testGroups(fast, render, true);
  assert.deepEqual(groups.walk, ['test/monkey.test.ts']);
  assert.deepEqual(groups.pixels, ['test/monkey-pixels.test.ts']);
  assert.deepEqual([...groups.fast, ...groups.walk].sort(), fast.sort());
  assert.deepEqual([...groups.render, ...groups.pixels].sort(), render.sort());
});

test('the full CI matrix queues the longest models first without adding them to unrelated changes', () => {
  assert.deepEqual(reachesFormal(null).slice(0, 2), ['sync', 'timeline-tracks']);
  assert.deepEqual(reachesFormal(['docs/guide.md']), []);
});

test('CI compares a pull request with the base its merge was made on, whatever landed since it was pushed', () => {
  const ci = parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as { jobs: { changes: { steps: { id?: string; env?: { BASE: string } }[] } } };
  const base = ci.jobs.changes.steps.find((s) => s.id === 'paths')!.env!.BASE;
  assert.match(base, /pull_request' && 'HEAD\^1'/);
  assert.doesNotMatch(base, /base\.sha/, 'the base when the PR was pushed can be outside the clone, and then every check runs');
});

test('the models a change reaches share a few runners, each model on exactly one', () => {
  const every = reachesFormal(null).filter((m) => m !== 'sync');
  for (const models of [every, every.slice(0, 7), ['media-ids'], ['bake-cache'], ['camera', 'bake-cache'], ['money', 'billing'], []]) {
    const groups = formalGroups(models);
    assert.deepEqual(groups.flatMap((g) => g.models.split(' ')).sort(), [...models].sort());
    assert.equal(new Set(groups.map((g) => g.name)).size, groups.length);
    // the only one whose runner gets a browser
    assert.ok(groups.every((g) => (g.name === 'bake-cache') === g.models.split(' ').includes('bake-cache')));
  }
  assert.ok(formalGroups(every).length * 5 < every.length);
});

test('CI checks the cache strip when its samples, storage or display change', () => {
  for (const file of [
    'studio/features/cache-strip.ts',
    'studio/features/cache-state.ts',
    'studio/features/native-stage.tsx',
    'studio/features/timeline-range.tsx',
    'studio/ext/moga-native/src/stage.rs',
    'ops/engine-baked.ts',
    'formal/cache-strip/StaleReply.cfg',
  ]) {
    assert.ok(reachesFormal([file]).includes('cache-strip'), file);
  }
  assert.ok(!reachesFormal(['ops/tags.ts']).includes('cache-strip'));
});

test('the CI sync groups run every TLC config once with its original module and expected outcome', () => {
  const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const groups: string[] = workflow.jobs.sync.strategy.matrix.group;
  const plan = (...args: string[]) => {
    const models: { module: string; expect: Record<string, string> }[] = JSON.parse(
      execFileSync(process.execPath, ['formal/sync/check.mjs', '--list', ...args], { encoding: 'utf8' }),
    );
    return models.flatMap((m) => Object.entries(m.expect).map(([cfg, want]) => [cfg, m.module, want]));
  };
  const all = plan();
  assert.deepEqual(
    all.map(([cfg]) => cfg + '.cfg').sort(),
    readdirSync('formal/sync')
      .filter((f) => f.endsWith('.cfg'))
      .sort(),
  );
  assert.deepEqual(groups.flatMap((g) => plan(g)).sort(), all.sort());
});

test('CI checks display targets when the clock, its sequences or the native stage change', () => {
  for (const file of [
    'engine/src/playback.rs',
    'engine/src/playback/targets.rs',
    'studio/ext/moga-native/src/stage.rs',
    'formal/display-target/Unguarded.cfg',
  ]) {
    assert.ok(reachesFormal([file]).includes('display-target'), file);
  }
  assert.ok(!reachesFormal(['ops/tags.ts']).includes('display-target'));
});

test('CI checks playback reports across the Studio, native stage and worker', () => {
  for (const file of [
    'studio/features/preview-stage.ts',
    'studio/features/feedback.ts',
    'studio/features/stage-view.tsx',
    'studio/features/native-stage.tsx',
    'studio/ext/moga-native/src/stage.rs',
    'runtime/host.ts',
    'runtime/engine-stage.ts',
    'runtime/engine-serve.ts',
    'runtime/engine-client.ts',
    'runtime/engine-worker.ts',
  ]) {
    assert.ok(reachesFormal([file]).includes('stage'), file);
  }
  assert.ok(!reachesFormal(['ops/tags.ts']).includes('stage'));
});

test('streamed downloads and placement select the sync model', () => {
  for (const file of ['ops/download.ts', 'ops/chunk-fetch.ts', 'ops/cloud-fetch.ts', 'ops/write-atomic.ts']) {
    assert.ok(reachesFormal([file]).includes('sync'), file);
  }
});
