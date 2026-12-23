// A file read in a space of the project's colour configuration (docs/decisions/colour.md#input-space) reads the same
// on a second copy of a live project: the configuration and media.json's interpretation both arrive, and the second
// copy resolves the same look (its key is the conversion's fingerprint), so its stills and export match the first's.
// The room carries moga.json's colour and library/media.json; the config's files and the picture are media bytes.
// A choice made on the second copy comes back the same way.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { lookOf } from '../ops/input-look.ts';
import { member, ready, until } from './collaboration-member.ts';
import { memoryRoom, virtualClock } from './live-room.ts';

virtualClock();

const FIXTURE = path.resolve(import.meta.dirname, '../engine/fixture/ocio/mini-v1');
const MEDIA = 'media/shot.png';

const colourOf = (dir: string): string | undefined => {
  const at = path.join(dir, 'library/media.json');
  if (!fs.existsSync(at)) return undefined;
  const items = JSON.parse(fs.readFileSync(at, 'utf8')) as Record<string, { path: string; colour?: string }>;
  return Object.values(items).find((m) => m.path === MEDIA)?.colour;
};

test('a config space chosen for a file on one copy reads the same on another', async (t) => {
  const room = memoryRoom('owner', 100, 'org_team');
  const a = member(t, room, 'A', true);
  await ready(room, [a], 1);
  const b = member(t, room, 'B');
  await ready(room, [a, b], 1);
  // the picture's bytes are on both machines, as the Hub leaves them
  const png = new PNG({ width: 4, height: 4 });
  png.data.fill(128);
  for (const m of [a, b]) {
    fs.mkdirSync(path.join(m.dir, 'media'), { recursive: true });
    fs.writeFileSync(path.join(m.dir, MEDIA), PNG.sync.write(png));
  }

  await a.run('set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  // the configuration's files are media bytes, which the Hub moves (sync-kinds; collaboration-media covers it): this
  // room carries the rest, so they are handed across as the picture's are
  fs.cpSync(path.join(a.dir, 'media/colour'), path.join(b.dir, 'media/colour'), { recursive: true });
  await a.run('interpret_media', { media: MEDIA, colour: 'ocio:Camera Log' });
  await until([a, b], () => colourOf(b.dir) === 'ocio:Camera Log');
  await ready(room, [a, b], room.saved.rev);
  const [here, there] = await Promise.all([lookOf(a.dir, 'ocio:Camera Log'), lookOf(b.dir, 'ocio:Camera Log')]);
  assert.ok(here && there, 'both copies read the space from the synced configuration');
  assert.equal(there.key, here.key, 'the same conversion on both copies');
  assert.equal(there.camera, here.camera);

  // and back: the second copy chooses another of the config's spaces
  await b.run('interpret_media', { media: MEDIA, colour: 'ocio:sRGB Encoded' });
  await until([a, b], () => colourOf(a.dir) === 'ocio:sRGB Encoded');
});
