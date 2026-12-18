// Which ceilings of bench/ui-perf.json a machine is held to (scripts/ui-perf/machine.ts): counts everywhere, times
// on CI and on a hardware GPU, never on a cloud sandbox drawing through a software GPU unless asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTime, judge, machineOf } from '../scripts/ui-perf/machine.ts';

import { rendererRss } from '../scripts/ui-perf/studio.ts';

const SWIFTSHADER = 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)';
const APPLE = 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)';

test('times are held on CI and on a hardware GPU, reported on a software GPU elsewhere', () => {
  assert.equal(machineOf(APPLE, {}).strictTimes, true);
  assert.equal(machineOf(SWIFTSHADER, {}).softwareGpu, true);
  assert.equal(machineOf(SWIFTSHADER, {}).strictTimes, false);
  assert.equal(machineOf('llvmpipe (LLVM 17.0.6, 256 bits)', {}).strictTimes, false);
  assert.equal(machineOf('', {}).strictTimes, false, 'no WebGL at all is no GPU');
  assert.equal(machineOf(SWIFTSHADER, { CI: 'true' }).strictTimes, true, 'the ceilings were set on CI runners');
  assert.equal(machineOf(SWIFTSHADER, { MOGA_PERF_TIMES: 'strict' }).strictTimes, true);
  assert.equal(machineOf(APPLE, { CI: 'true', MOGA_PERF_TIMES: 'advisory' }).strictTimes, false);
});

test('only times are measures a machine may be let off', () => {
  for (const k of ['ms', 'toolbarMs', 'middleMs', 'worstFrameMs', 'longMs', 'framesPerSecond', 'stageFps', 'lag']) assert.ok(isTime(k), k);
  for (const k of ['rssMB', 'heapMB', 'calls', 'infoCalls', 'stills', 'expensiveOps', 'drawnMP', 'domPerSecond', 'nodes', 'drawn']) assert.ok(!isTime(k), k);
});

test('a time past its ceiling is slow where times are advisory; a count past it fails anywhere', () => {
  const cloud = machineOf(SWIFTSHADER, {});
  const mac = machineOf(APPLE, {});
  assert.deepEqual(judge('middleMs', 189, { max: 180 }, cloud), { verdict: 'slow', bound: '≤ 180' });
  assert.equal(judge('middleMs', 189, { max: 180 }, mac).verdict, 'fail');
  assert.equal(judge('framesPerSecond', 12, { min: 30 }, cloud).verdict, 'slow');
  assert.equal(judge('expensiveOps', 3, { max: 2 }, cloud).verdict, 'fail');
  assert.equal(judge('rssMB', 2100, { max: 2000 }, cloud).verdict, 'fail');
  assert.equal(judge('middleMs', 120, { max: 180 }, mac).verdict, 'ok');
});

test('page RSS includes only this check’s renderers, excluding parallel browsers and the desktop server', () => {
  const snapshot = ` 13 12 2048 chromium --type=renderer
 10 1 100 node scripts/ui-heavy.ts
 12 10 300 chromium
 14 12 1024 chromium --type=renderer
 15 10 200 node moga serve
 16 15 4096 chromium --type=renderer
 17 1 8192 chromium --type=renderer
 18 10 1024 WebKitWebProcess`;
  assert.equal(rendererRss('chromium', 10, 15, snapshot), 3);
  assert.equal(rendererRss('chromium', 10, null, snapshot), 7);
  assert.equal(rendererRss('ipad', 10, null, snapshot), 1);
  assert.equal(rendererRss('chromium', 99, null, snapshot), null);
});
