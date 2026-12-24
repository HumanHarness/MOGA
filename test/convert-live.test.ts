// A project still in JSON opened on a device while its room has a newer JSON (0.3.0 edits it there): the copy is
// converted as it opens, then takes the project its room has, and is converted again before anyone works on it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { registry } from '../ops/registry.ts';
import { member, ready, until } from './collaboration-member.ts';
import { memoryRoom, ticking, virtualClock } from './live-room.ts';

virtualClock();
const old = (...texts: string[]) =>
  JSON.stringify({
    version: 2,
    meta: { title: 'Old', width: 1920, height: 1080, fps: 30, duration: 10, theme: 'light', background: 'transparent' },
    elements: texts.map((text, i) => ({ id: `t${i + 1}`, type: 'text', start: 0, duration: 3, props: { text } })),
  });

test('a copy opened from an older save is in TSX again after it takes the JSON its room has, and so is every copy', async (t) => {
  const room = memoryRoom('owner', undefined, 'org_team');
  const a = member(t, room, 'A', true);
  await ready(room, [a], 1);
  fs.writeFileSync(path.join(a.dir, 'compositions/old.json'), old('saved', 'edited since'));
  await until([a], () => room.saved.rev > 1 && a.sync.status().rev === room.saved.rev && !a.sync.status().pending);

  // opened from the save, and converted, before it joins the room
  const b = member(t, room, 'B', false);
  b.sync.stop();
  fs.copyFileSync(path.join(a.dir, 'moga.json'), path.join(b.dir, 'moga.json'));
  const json = path.join(b.dir, 'compositions/old.json');
  fs.mkdirSync(path.dirname(json), { recursive: true });
  fs.writeFileSync(json, old('saved'));
  const opened = { ...b.ctx, opened: true };
  await ticking(registry.run('info', {}, opened) as Promise<unknown>);
  assert.ok(!fs.existsSync(json), 'converted as it opened');
  b.restart();
  const agreed = () => [a, b].every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev && !m.sync.status().pending);
  await until([a, b], agreed);
  assert.ok(fs.existsSync(json), 'its room is still in JSON, and that project replaced this one');

  await ticking(registry.run('info', {}, opened) as Promise<unknown>);
  await until([a, b], () => agreed() && [a, b].every((m) => !fs.existsSync(path.join(m.dir, 'compositions/old.json'))));
  for (const m of [a, b]) assert.match(fs.readFileSync(path.join(m.dir, 'compositions/old.tsx'), 'utf8'), /text="saved"[^]*text="edited since"/, m.name);
});
