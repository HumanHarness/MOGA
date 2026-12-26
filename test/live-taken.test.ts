// A project opened from the cloud and changed before the app ever joined its room (by a command, an agent or an editor):
// those changes go on top of the room's project, as edits made offline do (ops/live-taken.ts, #2977,
// formal/system KeepBase).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { d1, r2, serve } from '../hub/local.ts';
import { createContext } from '../ops/context.ts';
import { forgetTaken } from '../ops/cloud.ts';
import { Agreement, agreedFile, keepNative, readAgreed } from '../ops/live-owner.ts';
import { LiveSync } from '../ops/live-sync.ts';
import { registry } from '../ops/registry.ts';
import { filmProject } from './helpers.ts';
import { memoryRoom, settle } from './live-room.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
process.env.MOGA_HUB_TOKEN = 'secret';
const { server, url } = await serve({ DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' });
process.env.MOGA_HUB_URL = url;
after(() => server.close());

const MAIN = 'compositions/main.tsx';
const film = (id: string) => `export default (
  <Composition id="${id}" width={640} height={360} fps={30} duration={2}>
    <Text id="a" text="A" x={200} y={80} size={40} />
    <Text id="b" text="B" x={200} y={180} size={40} />
  </Composition>
);
`;
const run = (dir: string, op: string, input: object = {}, opened = false): Promise<any> => registry.run(op, input, { ...createContext(dir), opened });
const say = (dir: string, element: string, text: string) => run(dir, 'set_tsx_attr', { path: MAIN, element, attr: 'text', value: JSON.stringify(text) });
const at = (dir: string, f = MAIN) => path.join(dir, f);
const text = (dir: string, f = MAIN) => fs.readFileSync(at(dir, f), 'utf8');

/** A project in the cloud, live on the computer that made it, and what opens it on another. */
async function shared(t: { after: (fn: () => void) => void }, dir = filmProject()) {
  if (!fs.existsSync(at(dir, 'compositions/old.json'))) for (const name of ['main', 'extra']) await run(dir, 'put_composition', { name, tsx: film(name) });
  const id = (await run(dir, 'cloud_save')).project as string;
  const room = memoryRoom();
  const live = async (d: string, agreement?: Agreement) => {
    const agreed = agreement && readAgreed(agreedFile(id));
    const s = new LiveSync(d, id, { token: () => 'good', connect: () => room.connect('good'), gather: 0, agreed, onAgreed: (a) => agreement?.note(a) });
    t.after(() => s.stop());
    s.start();
    for (let i = 0; i < 4; i++) await settle();
    return s;
  };
  const change = async (s: LiveSync, fn: () => Promise<unknown>, f = MAIN) => {
    await fn();
    s.noteWrite(at(s.dir, f));
    for (let i = 0; i < 3; i++) await settle();
  };
  return { id, live, change, dir, open: async () => (await run(dir, 'cloud_open', { id })).dir as string };
}
/** The two folders after the second joined a room the first changed since. */
async function joined(t: { after: (fn: () => void) => void }, before: (dir: string) => unknown) {
  const p = await shared(t);
  const one = await p.live(p.dir);
  const dir = await p.open();
  await p.change(one, () => say(p.dir, 'b', 'later, by the first'));
  await before(dir);
  await p.live(dir);
  return [p.dir, dir];
}

test("a command's edit before the first join is kept, and reaches the others", async (t) => {
  for (const d of await joined(t, (dir) => say(dir, 'a', 'by a command'))) assert.match(text(d), /by a command[^]*later, by the first/);
});

test('so is one saved to the cloud before the first join', async (t) => {
  const both = await joined(t, async (dir) => {
    await say(dir, 'a', 'edited, then saved');
    await run(dir, 'cloud_save');
  });
  for (const d of both) assert.match(text(d), /edited, then saved[^]*later, by the first/);
});

test('so is one an editor made in the file itself', async (t) => {
  for (const d of await joined(t, (dir) => fs.writeFileSync(at(dir), text(dir).replace('y={80}', 'y={99}'))))
    assert.match(text(d), /y=\{99\}[^]*later, by the first/);
});

test('a composition added and one deleted before the first join are added and deleted', async (t) => {
  const both = await joined(t, async (dir) => {
    await run(dir, 'put_composition', { name: 'new', tsx: film('new') });
    fs.rmSync(at(dir, 'compositions/extra.tsx'));
  });
  for (const d of both) {
    assert.ok(fs.existsSync(at(d, 'compositions/new.tsx')));
    assert.ok(!fs.existsSync(at(d, 'compositions/extra.tsx')));
  }
});

test("MOGA's own conversion of an older save as it opens is no edit: what the converted room has since stays", async (t) => {
  const source = filmProject();
  const old = { version: 2, meta: { title: 'Old', width: 640, height: 360, fps: 30, duration: 2, theme: 'light', background: 'transparent' } };
  const el = (id: string) => ({ id, type: 'text', start: 0, duration: 2, props: { text: id } });
  fs.writeFileSync(at(source, 'compositions/old.json'), JSON.stringify({ ...old, elements: [el('a'), el('b')] }));
  const p = await shared(t, source);
  const dir = await p.open();
  await run(p.dir, 'info', {}, true);
  const one = await p.live(p.dir);
  const tsx = 'compositions/old.tsx';
  const set = (d: string, element: string, v: string) => run(d, 'set_tsx_attr', { path: tsx, element, attr: 'text', value: JSON.stringify(v) });
  await p.change(one, () => set(p.dir, 'b', 'later, by the first'), tsx);
  await run(dir, 'info', {}, true);
  await set(dir, 'a', 'by a command');
  await p.live(dir);
  for (const d of [p.dir, dir]) assert.match(text(d, tsx), /by a command[^]*later, by the first/);
});

test("a copy that ends right after its first join does not send the room's own words back as its edits", async (t) => {
  const p = await shared(t);
  const one = await p.live(p.dir);
  const dir = await p.open();
  await p.change(one, () => say(p.dir, 'b', 'first'));
  const agreement = () =>
    new Agreement(
      p.id,
      () => null,
      () => forgetTaken(dir),
      keepNative,
    );
  const [ended, again] = [agreement(), agreement()];
  t.after(() => again.stop());
  const two = await p.live(dir, ended);
  assert.match(text(dir), /first/);
  // the process ends: nothing it meant to do later happens
  ended.stop();
  two.stop();
  await p.change(one, () => say(p.dir, 'b', 'second'));
  await p.live(dir, again);
  for (const d of [p.dir, dir]) assert.match(text(d), /second/);
});
