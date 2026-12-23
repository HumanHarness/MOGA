// A project's colour configuration across two live copies (ops/project-colour.ts, docs/decisions/sync.md#kinds): the
// copy under media/colour/ travels as media bytes and moga.json's setting by property, so the other device draws in
// the same working space at once (engines need only the matrix in moga.json) and reads the config when it is
// inspected, a lazy copy fetching it from the cloud first; through a reconnect, and gone again on reset.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { adopt, LiveSync, type Agreed, type MediaMover } from '../ops/live-sync.ts';
import { projectWorking } from '../ops/project-working.ts';
import { syncedBytes, syncKind } from '../ops/sync-kinds.ts';
import { memoryRoom, project, settle, virtualClock } from './live-room.ts';

virtualClock();

const FIXTURE = path.resolve(import.meta.dirname, '../engine/fixture/ocio/mini-v1');
const COPY = 'media/colour/mini-v1';
const FILES = ['config.ocio', 'luts/film-look.cube', 'luts/film-curve.spi1d'];
const start = { 'moga.json': { name: 'Test', format: '2.0' }, 'compositions/main.json': { meta: { duration: 1 }, elements: [] } };
const run = (dir: string, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, createContext(dir));

/** Every file under `rel` in a copy, relative to it. */
function listed(dir: string, rel: string): string[] {
  const root = path.join(dir, rel);
  if (!fs.existsSync(root)) return [];
  return (fs.readdirSync(root, { recursive: true }) as string[])
    .map((f) => f.split(path.sep).join('/'))
    .filter((f) => fs.statSync(path.join(root, f)).isFile())
    .sort();
}

function setup(t: TestContext) {
  const room = memoryRoom();
  const data = new Map<string, Uint8Array>();
  const media = (lazy: boolean): MediaMover => ({
    lazy,
    upload: async (abs, _rel, f) => {
      data.set(f.sha256, fs.readFileSync(abs));
    },
    fetch: async (_rel, f, into) => (fs.writeFileSync(into, data.get(f.sha256)!), 'fetched'),
  });
  const join = async (dir: string, o: { lazy?: boolean; agreed?: Agreed } = {}) => {
    let latest: Agreed;
    const sync = new LiveSync(dir, 'p', {
      token: () => 'good',
      connect: () => room.connect('good'),
      gather: 0,
      media: media(!!o.lazy),
      agreed: o.agreed,
      onAgreed: (v) => {
        latest = structuredClone(v);
      },
    }).start();
    const let_go = adopt(dir, sync);
    t.after(() => {
      let_go();
      sync.stop();
    });
    await settle();
    await sync.idle();
    assert.equal(sync.status().state, 'live', sync.status().error);
    return { dir, sync, last: () => latest };
  };
  /** An operation's files told to its copy, as the app's watcher tells it. */
  const told = async (c: { dir: string; sync: LiveSync }, rels: string[]) => {
    for (const rel of rels) c.sync.noteWrite(path.join(c.dir, rel));
    await settle();
    await c.sync.idle();
  };
  return { room, join, told };
}

test('a colour configuration copy is live media bytes', () => {
  for (const f of FILES) {
    assert.ok(syncedBytes(`${COPY}/${f}`), f);
    assert.equal(syncKind(`${COPY}/${f}`)?.when, 'live');
  }
});

test('the other device draws in the chosen working space, reads the config, keeps it through a reconnect and loses it on reset', async (t) => {
  const { join, told } = setup(t);
  const a = await join(project(start));
  const b = await join(project({}), { lazy: true });
  const chosen = await run(a.dir, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  await told(a, ['moga.json', ...FILES.map((f) => `${COPY}/${f}`)]);
  await settle();

  // the engines draw from moga.json's matrix alone: the lazy copy has it before it has the config's bytes
  assert.deepEqual(projectWorking(b.dir), projectWorking(a.dir));
  assert.deepEqual(listed(b.dir, COPY), [], 'a lazy copy leaves the bytes in the cloud');
  const there = await run(b.dir, 'project_colour');
  assert.equal(there.problem, undefined, there.problem?.message);
  assert.equal(there.fingerprint, chosen.fingerprint);
  assert.equal(there.working, 'ACEScg');
  assert.deepEqual(listed(b.dir, COPY), FILES.slice().sort(), 'inspecting it brought the files');
  for (const f of FILES) assert.deepEqual(fs.readFileSync(path.join(b.dir, COPY, f)), fs.readFileSync(path.join(FIXTURE, f)), f);

  // b away while a changes the working space; b comes back to it
  b.sync.stop();
  await run(a.dir, 'set_project_colour', { working: 'scene_linear' });
  await told(a, ['moga.json']);
  const back = await join(b.dir, { lazy: true, agreed: b.last() });
  assert.equal((await run(back.dir, 'project_colour')).working, 'Linear Rec.709');
  assert.deepEqual(projectWorking(back.dir), projectWorking(a.dir));

  // reset on the other device: both are back on MOGA's built-in colour management, the copy gone from each
  await run(back.dir, 'reset_project_colour');
  await told(back, ['moga.json', ...FILES.map((f) => `${COPY}/${f}`)]);
  await settle();
  for (const c of [a, back]) {
    assert.deepEqual(await run(c.dir, 'project_colour'), { mode: 'built-in' }, c.dir);
    assert.equal(projectWorking(c.dir), null);
    assert.deepEqual(listed(c.dir, COPY), [], c.dir);
  }
});
