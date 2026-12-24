// A sound's decode shared by everyone who asks for it (ops/sound-conform.ts): who stops asking is let go at once, the
// others still get it whole, and once nobody asks its ffmpeg is gone too, waiting for memory or not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChildProcess, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startFfmpeg } from '../ops/ffmpeg.ts';
import { poolState } from '../ops/memory-lease.ts';
import { setMemoryCap, UI_GIB } from '../ops/memory.ts';
import { conformSound } from '../ops/sound-conform.ts';
import { tmpProject } from './helpers.ts';
import { schedules } from './collaboration-seeds.ts';

const skip = spawnSync('ffmpeg', ['-version']).error ? 'no ffmpeg' : false;
const SECONDS = 20;

function tone(dir: string, name: string) {
  const file = path.join(dir, name);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=duration=${SECONDS}:sample_rate=48000`, file]);
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}
const parts = (dir: string) => fs.readdirSync(path.join(dir, 'out/footage'), { recursive: true }).filter((n) => String(n).endsWith('.part'));

test('a decode that waits for memory ends when nobody asks for it any more', { skip, timeout: 20_000 }, async (t) => {
  const dir = tmpProject();
  const file = tone(dir, 'waits.wav');
  setMemoryCap(UI_GIB);
  t.after(() => setMemoryCap(0));
  // the one place past an empty pool is taken
  const other = startFfmpeg('ffmpeg', () => new ChildProcess());
  const stop = new AbortController();
  const asked = conformSound(dir, file, stop.signal);
  stop.abort(new Error('cancelled'));
  await assert.rejects(asked, /cancelled/);
  other.emit('close', 0);
  setMemoryCap(0);
  // had it gone on waiting, it would decode now
  await sleep(500);
  assert.deepEqual(
    fs.readdirSync(path.join(dir, 'out/footage'), { recursive: true }).filter((n) => String(n).endsWith('pcm.f32')),
    [],
  );
});

if (!skip)
  schedules('askers of one sound come and go; who stays gets it whole', async (_seed, r) => {
    const dir = tmpProject();
    for (let round = 0; round < 6; round++) {
      const file = tone(dir, `r${round}.wav`);
      const askers: Promise<void>[] = [];
      for (let i = 0; i < 8; i++) {
        const stop = r() < 0.7 ? new AbortController() : undefined;
        const why = new Error(`asker ${i} left`);
        if (stop) setTimeout(() => stop.abort(why), r() * 60);
        askers.push(
          conformSound(dir, file, stop?.signal).then(
            (c) => assert.equal(c.frames, SECONDS * c.rate, 'a sound that is not whole'),
            (e) => assert.equal(e, why, 'ended by somebody else leaving'),
          ),
        );
        if (r() < 0.6) await sleep(r() * 25);
      }
      await Promise.all(askers);
      assert.equal((await conformSound(dir, file)).frames, SECONDS * 48000);
      assert.deepEqual(parts(dir), []);
    }
    assert.equal(poolState().held, 0);
  });
