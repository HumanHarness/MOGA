import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { COVER_CARD, COVER_FILE } from '../ops/projects.ts';
import { coverOf, png, run } from './cloud-cover-fixture.ts';
import { tmpProject } from './helpers.ts';
import { test } from './slow-test.ts';

test('setting or remaking a cover reports cloud only when the Hub took a new picture', async () => {
  const dir = tmpProject();
  const { project } = await run(dir, 'cloud_save');
  const media = 'media/cover.png';
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(dir, media), png(40));
  const picked = await run(dir, 'set_cover', { media });
  assert.equal(picked.cloud, true);
  const first = await coverOf(dir, project);
  assert.ok(first);
  assert.deepEqual(Buffer.from(await (await fetch(first)).arrayBuffer()), fs.readFileSync(path.join(dir, COVER_FILE)));
  assert.equal('cloud' in (await run(dir, 'project_cover')), false);

  fs.writeFileSync(path.join(dir, media), png(80));
  assert.deepEqual(await run(dir, 'project_cover'), { media, cover: COVER_CARD, cloud: true });
  const next = await coverOf(dir, project);
  assert.ok(next && next !== first);
  assert.deepEqual(Buffer.from(await (await fetch(next)).arrayBuffer()), fs.readFileSync(path.join(dir, COVER_FILE)));
});
