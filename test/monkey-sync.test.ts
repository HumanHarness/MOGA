// The monkey through live sync (docs/decisions/render-graph.md, row 12): the monkey's operations run on one copy of
// its project, and a second copy joined to the same room (a RoomCore in memory, test/live-room.ts) takes each change
// in, as another device does. The second copy keeps its own project open the whole time and reads its film after
// every change it hears, as the Studio's preview does; its frame keys must stay what a cold project computes from its
// files, and the keys that name no file stamp (the bake keys) what the first copy computes. Now and then the second
// copy goes offline for a few steps and catches up on its return: its process started again, or its link paused and
// started again; with every other seed the room keeps only its last 3 changes, so it comes back past the room's log
// (docs/decisions/sync.md#join: the whole project, with its own changes on top).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bakeFrameKeyer } from '../core/bake-key.ts';
import { forgetReusedFrameKeys } from '../core/frame-keyer.ts';
import type { Compiled } from '../core/types.ts';
import { createContext } from '../ops/context.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import * as history from '../ops/history.ts';
import { scan } from '../ops/cloud.ts';
import { livePaths } from '../ops/live-files.ts';
import { commitOf, LiveSync, writes, type Agreed, type MediaMover } from '../ops/live-sync.ts';
import { clearMemos } from '../ops/memo.ts';
import { Project } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { syncedBytes, syncedNow } from '../ops/sync-kinds.ts';
import { LOG } from '../hub/room.ts';
import { memoryRoom, project, tick } from './live-room.ts';
import { monkeyProject, random } from './monkey/project.ts';

const STEPS = Number(process.env.MONKEY_STEPS ?? 150);
const SEEDS = process.env.MONKEY_SEEDS ? process.env.MONKEY_SEEDS.split(',').map(Number) : [1, 2];
/** The share of the folder watcher's events lost (MONKEY_DROP, 0 for a watcher that hears everything). */
const DROP = Number(process.env.MONKEY_DROP ?? 0.3);

/** The folder's watcher as a Mac's can be, on every system (FSEvents drops some of a burst's events, more so with
 * several watchers in one process; Linux's never does, so CI never saw it): an event is lost (DROP), or comes up to
 * 150 ms late, or twice. Live sync must still send every write, by its files' stamps (ops/live-stamps.ts). */
function unreliable(heard: (abs: string) => void, r: () => number) {
  return (abs: string) => {
    if (r() < DROP) return;
    const twice = r() < 0.1;
    setTimeout(
      () => {
        heard(abs);
        if (twice) heard(abs);
      },
      Math.floor(r() * 150),
    );
  };
}

async function until(ok: () => boolean, what: () => string, ms = 20_000) {
  for (const end = Date.now() + ms; !ok() && Date.now() < end;) await tick();
  assert.ok(ok(), what());
}

/** Every file live sync carries in a copy, by path: a document parsed, anything else as its bytes. */
function synced(dir: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of livePaths(dir, (rel) => syncedNow(rel) || syncedBytes(rel))) {
    if (f.startsWith('chats/')) continue;
    const bytes = fs.readFileSync(path.join(dir, f));
    out[f] = f.endsWith('.json') ? JSON.parse(bytes.toString('utf8')) : bytes.toString('base64');
  }
  return out;
}
/** A value as text, whatever order its keys are in (a merged document's keys can come in another order). */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x,
  );
function differ(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((f) => canonical(a[f]) !== canonical(b[f])).sort();
}

/** The Hub's chunks, in memory: bytes by their hash. */
function memoryMedia(): MediaMover {
  const kept = new Map<string, Buffer>();
  return {
    upload: async (abs, _rel, f) => void kept.set(f.sha256, fs.readFileSync(abs)),
    fetch: async (rel, f, into) => {
      const b = kept.get(f.sha256);
      if (!b) throw new Error(`no chunks for ${rel}`);
      fs.writeFileSync(into, b);
      return 'fetched';
    },
  };
}

/** One copy of the project in the room, wired as ops/live-sync.ts begin wires one: the project's lock, its history,
 * and a watcher on its folder. */
function join(dir: string, room: ReturnType<typeof memoryRoom>, media: MediaMover, agreed: Agreed | null, watcher: () => number, heard?: () => void) {
  const kept = { agreed };
  const sync = new LiveSync(dir, 'room-monkey', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    media,
    lock: (fn) => history.exclusiveAfter(dir, fn),
    commit: (from) => {
      const p = new Project(dir);
      if (!history.head(p)) history.checkpoint(p);
      else history.record(p, { ...commitOf(from), synced: true });
    },
    agreed,
    onAgreed: (a) => void (kept.agreed = structuredClone(a)),
    onRemote: () => heard?.(),
  });
  const unwatch = writes.watch(
    dir,
    unreliable((abs) => sync.noteWrite(abs), watcher),
  );
  sync.start();
  let unwatched = unwatch;
  return {
    sync,
    kept,
    stop: () => {
      unwatched();
      sync.stop();
    },
    /** The same copy started again, as a link paused after LINK_GIVE_UP_MS offline is (reconnectLiveSync). */
    resume: () => {
      unwatched = writes.watch(
        dir,
        unreliable((abs) => sync.noteWrite(abs), watcher),
      );
      sync.start();
    },
  };
}

for (const seed of SEEDS) {
  test(`monkey ${seed} through live sync: after each of ${STEPS} operations on one copy, the other copy's kept keys equal a cold project's and its bake keys the first copy's`, async () => {
    const a = await monkeyProject({
      'clip.mp4': Buffer.from('video one'),
      'clip2.mp4': Buffer.from('video two'),
      'pic.png': Buffer.from('picture one'),
      'pic2.png': Buffer.from('picture two'),
    });
    const bDir = project({});
    const room = memoryRoom('u1', seed % 2 ? LOG : 3);
    // how the second copy comes back (a separate stream, so the seeds' operations stay what they were)
    const ways = random(seed + 2000);
    const media = memoryMedia();
    // the watchers' losses, by the seed (their timing is the system's)
    const watcher = random(seed + 1000);
    const one = join(a.dir, room, media, null, watcher);
    await until(
      () => one.sync.state === 'live' && room.saved.rev > 0,
      () => `the first copy never uploaded: ${JSON.stringify(one.sync.status())}`,
    );
    // the second copy's open project, read after every change it hears (the preview drawing it again)
    let ctx: ReturnType<typeof createContext> | null = null;
    const bake = (c: Compiled) => Array.from({ length: c.frames }, (_, n) => n).map(bakeFrameKeyer(c, 'light'));
    const keysOf = (c: Compiled, dir: string) => ({
      bake: bake(c),
      render: frameKeys(
        c,
        Array.from({ length: c.frames }, (_, n) => n),
        { scale: 1, quality: 97, alpha: true, dir },
      ),
    });
    const film = () => {
      if (!ctx) return null;
      try {
        return ctx.project.compiled({ composition: 'film' });
      } catch {
        // a change on its way in part (a composition before the file it names): the next one completes it
        return null;
      }
    };
    const heard = () => {
      const c = film();
      if (c) keysOf(c, bDir);
    };
    let two = join(bDir, room, media, null, watcher, heard);
    await until(
      () => !differ(synced(a.dir), synced(bDir)).length && two.sync.state === 'live',
      () => `the second copy never took the project in: ${differ(synced(a.dir), synced(bDir)).join(', ')}`,
    );
    await two.sync.idle();
    ctx = createContext(bDir);
    let away = 0;
    /** An edit on the second copy, made before it heard the first copy's last change. */
    const theirs = async (i: number) => {
      const film = JSON.parse(fs.readFileSync(path.join(bDir, 'compositions', 'film.json'), 'utf8')) as { elements?: { id: string }[] };
      const els = film.elements ?? [];
      if (!els.length) return;
      const el = els[Math.floor(r() * els.length)]!;
      const props = r() < 0.5 ? { opacity: Math.round(r() * 100) / 100 } : { x: Math.round(r() * 1000) / 10 };
      try {
        await registry.run('edit_elements', { composition: 'film', elements: [{ element: el.id, props }] }, ctx!);
      } catch (e) {
        // an element the first copy changed meanwhile so that it takes no such prop
        if (!/not|cannot|unknown|has no/i.test((e as Error).message)) throw new Error(`step ${i}: the second copy's edit of ${el.id}: ${(e as Error).message}`);
      }
    };
    const r = random(seed);
    try {
      for (let i = 0; i < STEPS; i++) {
        // now and then the second copy goes offline for a few steps, and catches up when it comes back
        if (!away && r() < 0.04) {
          away = 2 + Math.floor(r() * 6);
          await two.sync.idle();
          two.stop();
        }
        const { label } = await a.step(r, i);
        // Comparing two live scans alone cannot detect a file the scanner overlooks on both copies.
        const live = new Set(livePaths(a.dir, (rel) => syncedNow(rel) || syncedBytes(rel)));
        for (const { rel } of scan(a.dir).entries) {
          if (rel.startsWith('history/')) continue;
          assert.ok(live.has(rel), label + ' wrote a file missing from live sync: ' + rel);
        }
        if (process.env.MONKEY_TRACE) console.log('TRACE', label);
        // meanwhile the second copy changes the film too (offline, it sends its change when it comes back)
        if (r() < 0.3) await theirs(i);
        if (away > 1) {
          away--;
          continue;
        }
        if (away) {
          away = 0;
          if (ways() < 0.5) two.resume();
          else two = join(bDir, room, media, two.kept.agreed, watcher, heard);
        }
        await until(
          () => !differ(synced(a.dir), synced(bDir)).length && one.sync.state === 'live' && two.sync.state === 'live',
          () =>
            `${label}: the copies differ in ${differ(synced(a.dir), synced(bDir)).join(', ')} (${JSON.stringify(one.sync.status())} / ${JSON.stringify(two.sync.status())})`,
        );
        await two.sync.idle();
        const c = film();
        assert.ok(c, `${label}: the second copy's film does not compile`);
        const warm = JSON.stringify(keysOf(c, bDir));
        assert.equal(JSON.stringify(bake(c)), JSON.stringify(bake(a.ctx.project.compiled({ composition: 'film' }))), `${label}: the copies' films differ`);
        const warmA = JSON.stringify(keysOf(a.ctx.project.compiled({ composition: 'film' }), a.dir));
        forgetReusedFrameKeys();
        clearMemos();
        const cold = JSON.stringify(keysOf(createContext(bDir).project.compiled({ composition: 'film' }), bDir));
        assert.equal(warm, cold, `${label}: the second copy's kept keys differ from a cold project's`);
        const coldA = JSON.stringify(keysOf(createContext(a.dir).project.compiled({ composition: 'film' }), a.dir));
        assert.equal(warmA, coldA, `${label}: the first copy's kept keys differ from a cold project's`);
      }
      // the short log: the second copy came back past it at least once (the whole project, its own changes on top)
      if (seed % 2 === 0) assert.ok(room.joins.filter((j) => j === 'state').length > 1, `came back past the log: ${room.joins.join(' ')}`);
    } finally {
      one.stop();
      two.stop();
      a.remove();
      fs.rmSync(bDir, { recursive: true, force: true });
    }
  });
}
