// A copy edits a file again while its first change to it is still on its way, and another copy's change, the same as
// that second edit, reaches the room first. The copy then has the room's file for a moment, so it took the file as
// no longer changed here; the room applied its first change last, and the second edit, the one the copy shows, was
// never sent (formal/sync/Room.tla, Noticed). It must reach every copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Socket } from '../ops/live-sync.ts';
import { LOOK_MS } from '../ops/live-stamps.ts';
import { F, memoryRoom, project, settle, write } from './live-room.ts';

const start = { meta: { title: 'Launch' }, scenes: [{ id: 's1', layers: [{ id: 'a', props: { x: 0 } }] }] };
const x = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, F), 'utf8')).scenes[0].layers[0].props.x as number;
const at = (v: number) => ({ ...start, scenes: [{ id: 's1', layers: [{ id: 'a', props: { x: v } }] }] });

/** Two copies of a project in one room; the second one's messages to the room are held back while `hold` is set. */
async function copies(room: ReturnType<typeof memoryRoom>, name: string, files: Record<string, unknown> = { 'moga.json': { name: 'P' }, [F]: start }) {
  const one = new LiveSync(project(files), name, { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  one.start();
  await settle();
  const h = { hold: false, held: [] as string[], inner: null as Socket | null };
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), name, {
    token: () => 'good',
    connect: () => {
      const i = room.connect('good');
      h.inner = i;
      const outer: Socket = {
        send: (t) => (h.hold ? h.held.push(t) : i.send(t)),
        close: () => i.close(),
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      i.onopen = () => outer.onopen?.();
      i.onclose = () => outer.onclose?.();
      i.onerror = (e) => outer.onerror?.(e);
      i.onmessage = (e) => outer.onmessage?.(e);
      return outer;
    },
    gather: 0,
  });
  two.start();
  await settle();
  return { one, two, h };
}

test("an edit made again while the first is on its way is sent, though another copy's change matched it meanwhile", async () => {
  const room = memoryRoom();
  const { one, two, h } = await copies(room, 'room-0009');
  assert.equal(x(two.dir), 0);
  h.hold = true;
  write(two, F, at(1)); // on its way, held
  await settle();
  write(two, F, at(2)); // again, while the first waits for its answer
  await settle();
  write(one, F, at(2)); // the other copy's change, the same as the second edit, reaches the room first
  await settle();
  h.hold = false;
  for (const t of h.held.splice(0)) h.inner!.send(t);
  // longer than the copy's own look at its stamps (live-stamps.ts LOOK_MS): no look finds it, the file is unchanged
  await new Promise((r) => setTimeout(r, LOOK_MS + 500));
  assert.equal(x(two.dir), 2, 'the second copy keeps its later edit');
  assert.equal(x(one.dir), 2, 'and it reaches the other copy');
  one.stop();
  two.stop();
});

test('a change the room never had, across a dropped socket, is sent again though the room had it so for a moment', async () => {
  const room = memoryRoom();
  const { one, two, h } = await copies(room, 'room-0010');
  h.hold = true;
  write(two, F, at(1)); // on its way, and lost with the socket
  await settle();
  write(one, F, at(1)); // the room has it so from the other copy: no longer changed here, it seemed
  await settle();
  write(one, F, at(2)); // then the other copy moves on, while the second copy's change still waits
  await settle();
  h.held.splice(0);
  h.hold = false;
  room.drop(); // the held change never reaches the room; the copy says hello again
  await new Promise((r) => setTimeout(r, LOOK_MS + 500));
  assert.equal(x(one.dir), x(two.dir), 'the copies agree');
  one.stop();
  two.stop();
});
