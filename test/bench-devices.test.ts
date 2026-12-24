import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgeExport, judgePlay, report, studioPlays, type Row } from '../scripts/bench-devices.ts';

const exported = { code: 0, frames: 600, seconds: 20, sound: true, psnr: 45, swapMiB: 0 };
const played = { frames: 1200, videoFresh: 600, videoBehind: 0, videoWaiting: 0, clipFreshShare: 1, pagesFresh: 0, pagesStale: 0, unpresented: 0, swapMiB: 0 };
const row = (o: Partial<Row>): Row => ({
  what: 'export',
  project: 'cut-1080',
  run: 'cold 1',
  machine: { model: 'A', os: 'x', cpu: 'c', cores: 8, gpus: ['g'], ramGiB: 8, unified: true, freeDiskGiB: 10, build: 'b' },
  missed: [],
  ...o,
});

test('an export passes only when it is whole, right and did not live on swap', () => {
  assert.deepEqual(judgeExport(exported), []);
  for (const bad of [{ code: 1 }, { frames: 599 }, { seconds: 19 }, { sound: false }, { psnr: 20 }, { psnr: undefined }, { swapMiB: 4000 }, { swapMiB: NaN }])
    assert.equal(judgeExport({ ...exported, ...bad }).length, 1, JSON.stringify(bad));
});

test('a play that showed nothing is refused, not passed or failed', () => {
  assert.deepEqual(judgePlay(played), []);
  assert.throws(() => judgePlay({ ...played, frames: 0 }), /no frame/);
  assert.throws(() => judgePlay({ ...played, videoFresh: 0 }), /no frame/);
  assert.equal(judgePlay({ ...played, videoFresh: 300 }).length, 1);
  assert.equal(judgePlay({ ...played, pagesFresh: 300, pagesStale: 300 }).length, 1);
});

test("the Studio's line for a play is read, and a moved sound or an uneven play fails it", () => {
  const line = (p95: number, skipped: number, sound: string) =>
    `INFO stage play: ${600 - skipped} frames over 20.0 s at 30.000 fps (33.3 ms): on screen every 33.3/${p95}/50.1 ms (p50/p95/max), off an even cadence by 6.9 ms (p5 to p95) and 6.9 ms (all), ${skipped} skipped, sound moved ${sound}`;
  const plays = studioPlays(
    [line(34.7, 0, '0 times'), line(80.2, 0, '0 times'), line(34.7, 60, '0 times'), line(34.7, 0, '2 times'), line(34.7, 0, '(no sound)')].join('\n'),
  );
  assert.deepEqual(
    plays.map((p) => p.missed.length),
    [0, 1, 1, 1, 1],
  );
});

test('a computer passes on three clean runs, one bad run fails it, and what was not run is named', () => {
  const good = [1, 2, 3].map((k) => row({ run: `cold ${k}`, peakMiB: 1000 * k }));
  assert.match(report(good), /\| passed \| 3000 \|/);
  assert.match(report(good.slice(1)), /too few runs/);
  assert.match(report([...good, row({ missed: ['no sound'] })]), /failed: no sound/);
  assert.match(report(good), /Not tested on any computer: .*preview cut-1080/);
});
