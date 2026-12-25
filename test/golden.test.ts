import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { goldenPath, readGolden, writeGolden } from '../ops/golden.ts';

test('a golden is lossless WebP: written from the painted PNG, it reads back the same pixels', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-golden-'));
  const png = new PNG({ width: 37, height: 21 });
  for (let i = 0; i < png.data.length; i += 4) png.data.set([(i * 7) % 256, (i * 13) % 256, (i * 29) % 256, 255], i);
  const frame = path.join(dir, 'f00012-light.png');
  fs.writeFileSync(frame, PNG.sync.write(png));
  const g = goldenPath(path.join(dir, 'golden'), frame);
  assert.equal(path.basename(g), 'f00012-light.webp');
  await writeGolden(frame, g);
  assert.ok(fs.statSync(g).size > 0);
  assert.deepEqual(await readGolden(g, 37, 21, PNG.sync), PNG.sync.read(fs.readFileSync(frame)).data);
  assert.equal(await readGolden(g, 21, 37, PNG.sync), null, 'another size is no match');
  // a project whose goldens are still PNG keeps reading them
  fs.copyFileSync(frame, path.join(dir, 'golden', 'f00012-light.png'));
  assert.equal(goldenPath(path.join(dir, 'golden'), frame), path.join(dir, 'golden', 'f00012-light.png'));
  assert.deepEqual(await readGolden(path.join(dir, 'golden', 'f00012-light.png'), 37, 21, PNG.sync), PNG.sync.read(fs.readFileSync(frame)).data);
  fs.rmSync(dir, { recursive: true });
});
