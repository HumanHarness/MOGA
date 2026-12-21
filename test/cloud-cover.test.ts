// A cloud project's card shows the project's cover (project_cover's light picture): the first cloud save sends it, a
// save with the same cover sends nothing more, a new cover goes with the next save, and making the cover of a project
// already in the cloud sends it at once. Against the Worker in this process (hub/local.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sendCover } from '../ops/cloud.ts';
import { COVER_FILE } from '../ops/projects.ts';
import { coverOf, png, run } from './cloud-cover-fixture.ts';
import { tmpProject } from './helpers.ts';
import { checkGrain, picture, shaderFiles } from './shader-files.ts';
import { grainPreview } from './shader-preview.ts';

const setCover = (dir: string, grey: number) => {
  fs.mkdirSync(path.dirname(path.join(dir, COVER_FILE('light'))), { recursive: true });
  fs.writeFileSync(path.join(dir, COVER_FILE('light')), png(grey));
};

test("a cloud save sends the project's cover once, and again when it changes", async () => {
  const dir = tmpProject();
  setCover(dir, 100);
  const { project } = await run(dir, 'cloud_save');
  const first = await coverOf(dir, project);
  assert.ok(first, 'the first save sends the cover');
  const r = await fetch(first!);
  assert.equal(r.status, 200);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), png(100));

  // the same picture: nothing to send
  assert.equal(await sendCover(dir), false);
  await run(dir, 'cloud_save');
  assert.equal(await coverOf(dir, project), first);

  // a new picture goes with the next save
  setCover(dir, 200);
  await run(dir, 'cloud_save');
  const second = await coverOf(dir, project);
  assert.ok(second && second !== first);
});

test('a folder that is not in the cloud, or has no cover, sends nothing', async () => {
  const local = tmpProject();
  setCover(local, 50);
  assert.equal(await sendCover(local), false);
  const bare = tmpProject();
  const { project } = await run(bare, 'cloud_save');
  assert.equal(await coverOf(bare, project), undefined);
});

test('a private cloud save restores a package shader and the picture it samples', async (t) => {
  const dir = tmpProject();
  for (const [rel, data] of Object.entries({ ...shaderFiles, [picture]: png(80) })) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), data);
  }
  const { project } = await run(dir, 'cloud_save');
  const copy = await run(dir, 'cloud_open', { id: project, name: 'Grain' });
  const preview = await grainPreview(t, copy.dir);
  await checkGrain(copy.dir, png(80));
  fs.writeFileSync(path.join(dir, picture), png(120));
  await preview(png(80));
  await run(dir, 'cloud_save');
  await run(copy.dir, 'cloud_pull');
  await checkGrain(copy.dir, png(120));
  await preview(png(120));
  fs.unlinkSync(path.join(dir, picture));
  await run(dir, 'cloud_save');
  await run(copy.dir, 'cloud_pull');
  await preview(null);
  assert.ok(!fs.existsSync(path.join(copy.dir, picture)));
});
