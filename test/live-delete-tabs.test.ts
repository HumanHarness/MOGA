// A composition deleted on another device (or by a cloud agent) closes its preview tabs here too (#600). Two copies of
// a project (LiveSync) joined by a RoomCore in memory; the second is served as the desktop app serves it. The other
// copy deletes one composition and writes others in the same change, so the files land here together: the Studio's
// event stream has to name the deleted composition's file among them (server/http.ts), and the project, asked what
// is left, takes only that composition's tabs (studio/features/live.ts, drop-gone.ts, tabs-gone.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const { LiveSync } = await import('../ops/live-sync.ts');
const { RoomCore, joinedAs } = await import('../hub/room.ts');
const { createContext } = await import('../ops/context.ts');
const { createHandler, listen } = await import('../server/http.ts');
const { registry } = await import('../ops/registry.ts');
const { missing } = await import('../studio/features/tabs-gone.ts');
const { tmpProject } = await import('./helpers.ts');
import type { Socket } from '../ops/live-sync.ts';
import type { FromRoom, ToRoom } from '../hub/room.ts';
import type { Applied, Files } from '../core/sync-patch.ts';

const tick = () => new Promise((r) => setTimeout(r, 5));
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 600 && !ok(); i++) await tick();
  assert.ok(ok(), what);
}

/** The room in memory, as the Hub's Durable Object keeps it. */
function memoryRoom() {
  let saved = { rev: 0, owner: null as string | null, files: {} as Files };
  const log: Applied[] = [];
  const core = new RoomCore({
    load: async () => structuredClone(saved),
    save: async (rev, o, files, applied) => {
      saved = { rev, owner: o, files: { ...saved.files, ...files } };
      for (const [k, v] of Object.entries(files)) if (v === undefined) delete saved.files[k];
      if (applied) log.push(structuredClone(applied));
    },
    since: async (rev) => log.filter((a) => a.rev > rev),
  });
  const joined = new Set<Socket>();
  let chain = Promise.resolve();
  let n = 0;
  return (): Socket => {
    const id = `c${++n}`;
    let name = id;
    const s: Socket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      onerror: null,
      close: () => void joined.delete(s),
      send: (text) => {
        const m = JSON.parse(text) as ToRoom;
        chain = chain.then(async () => {
          const out = await core.receive(m.t === 'hello' ? id : name, { id: 'u1', admin: false }, m);
          if (m.t === 'hello') name = joinedAs(out) ?? id;
          if (m.t === 'hello') joined.add(s);
          for (const { to, msg } of out)
            for (const x of to === 'all' ? [...joined] : [s]) setTimeout(() => x.onmessage?.({ data: JSON.stringify(msg satisfies FromRoom) }), 0);
        });
      },
    };
    setTimeout(() => s.onopen?.(), 0);
    return s;
  };
}

test('a composition deleted on another device closes its tabs here, and only its tabs', async (t) => {
  const connect = memoryRoom();
  const other = new LiveSync(tmpProject(), 'room-0600', { token: () => 'good', connect, gather: 0 }).start();
  await until(() => other.status().state === 'live', 'the other device starts the room');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-here-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), '{"name":"empty"}\n');
  const here = new LiveSync(dir, 'room-0600', { token: () => 'good', connect, gather: 0 }).start();
  await until(() => fs.existsSync(path.join(dir, 'compositions', 'teaser-slash.json')), 'this device joins and gets the project');

  const ctx = createContext(dir);
  const srv = await listen(createHandler(ctx.project, { registry, ctx }));
  const port = (srv.address() as { port: number }).port;
  const req = http.get(`http://127.0.0.1:${port}/api/events`);
  let events = '';
  req.on('response', (res) => res.on('data', (d) => (events += d)));
  await new Promise((r) => req.once('response', r));
  t.after(async () => {
    req.destroy();
    here.stop();
    other.stop();
    await ctx.renderer.close();
    srv.close();
  });
  const files = () => [...events.matchAll(/^data: (.*)\n/gm)].map((m) => (JSON.parse(m[1]!) as { file?: string }).file?.replace(/\\/g, '/'));
  // The HTTP response can precede the first usable FSEvents batch. Probe an unrelated file until
  // the stream sees a fresh write, then count only notifications from the single remote change.
  let probe = 0;
  await t.waitFor(
    () => {
      if (!files().includes('watch-ready.json')) fs.writeFileSync(path.join(dir, 'watch-ready.json'), JSON.stringify(++probe));
      assert.ok(files().includes('watch-ready.json'), 'the project watch is ready');
    },
    { interval: 250, timeout: 20_000 },
  );
  events = '';

  // the other device (a cloud agent there) deletes teaser-slash and, in the same change, edits teaser and the
  // project's settings: here the files are removed and written together, the deleted one first
  const at = (f: string) => path.join(other.dir, f);
  fs.rmSync(at('compositions/teaser-slash.json'));
  other.noteWrite(at('compositions/teaser-slash.json'));
  const teaser = JSON.parse(fs.readFileSync(at('compositions/teaser.json'), 'utf8'));
  fs.writeFileSync(at('compositions/teaser.json'), JSON.stringify({ ...teaser, meta: { ...teaser.meta, title: 'Renamed' } }, null, 2) + '\n');
  other.noteWrite(at('compositions/teaser.json'));
  const moga = JSON.parse(fs.readFileSync(at('moga.json'), 'utf8'));
  fs.writeFileSync(at('moga.json'), JSON.stringify({ ...moga, name: 'Edited elsewhere' }, null, 2) + '\n');
  other.noteWrite(at('moga.json'));
  await until(() => !fs.existsSync(path.join(dir, 'compositions', 'teaser-slash.json')), 'the delete reaches this device');
  await until(() => files().includes('moga.json'), 'the Studio hears of the change');
  await until(() => files().includes('compositions/teaser-slash.json'), 'the Studio hears of the deleted composition');

  // and what is left takes the deleted composition's tab, its elements' tabs and its pin, and nothing else
  const answer = await fetch(`http://127.0.0.1:${port}/api/ops/info`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const info = ((await answer.json()) as { result: { compositions: { name: string }[]; assets: string[] } }).result;
  const open = [
    { kind: 'composition', name: 'teaser' },
    { kind: 'composition', name: 'teaser-slash' },
    { kind: 'doc', name: 'layer:teaser-slash#s1#headline' },
    { kind: 'doc', name: 'layer:teaser#s1#headline' },
    { kind: 'asset', name: 'ctaButton' },
    { kind: 'compare', name: 'abc..now' },
  ];
  assert.deepEqual(missing(open, info), [{ kind: 'composition', name: 'teaser-slash' }]);
});
