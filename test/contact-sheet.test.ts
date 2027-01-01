// The contact sheet keeps every frame whole, whatever its shape: a portrait film's rows used to cover one another.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ffmpeg, runFfmpeg } from '../ops/ffmpeg.ts';
import { contactSheet, pictureSize } from '../ops/sheet.ts';

test('a sheet of portrait frames gives each row its frame\u2019s height', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sheet-'));
  const file = path.join(dir, 'frame.png');
  await runFfmpeg(ffmpeg(), ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=90x160:d=1', '-frames:v', '1', file], {});
  const still = { frame: 0, t: 0, file };
  const one = pictureSize(await contactSheet([still, still], path.join(dir, 'one.png'), 2));
  const two = pictureSize(await contactSheet([still, still, still], path.join(dir, 'two.png'), 2));
  assert.ok(one.h > one.w / 2, 'taller than wide, as the frames are');
  assert.equal(two.h, one.h * 2);
  fs.rmSync(dir, { recursive: true });
});
