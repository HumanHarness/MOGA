// Real registry and live sync on one organisation member's copy. Tests can hold both
// directions of its socket independently. Only project changes enter the queues.
import { FORMAT } from '../core/format-version.ts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';
import { commitOf, LiveSync, reportRemote, writes, type Agreed, type CopyRecord, type MediaMover, type Socket } from '../ops/live-sync.ts';
import { registry } from '../ops/registry.ts';
import { memoryRoom, project, tick } from './live-room.ts';

export const file = 'compositions/main.tsx';
const source = `export default (
  <Composition id="main" width={1280} height={720} fps={30} duration={3}>
    <Layer id="layer">
      <Rect id="bar" h={180} w={60} x={0} y={0} />
    </Layer>
  </Composition>
);
`;
type Room = ReturnType<typeof memoryRoom>;

/** The cloud's files in memory, for the copies of one room: what one sent, by its hash, another fetches. slow: uploads
 * wait until it settles. */
export function memoryMedia(): MediaMover & { sent: string[]; slow?: Promise<void> } {
  const kept = new Map<string, Buffer>();
  const sent: string[] = [];
  return {
    sent,
    async upload(abs, rel, f) {
      await this.slow;
      const bytes = fs.readFileSync(abs);
      assert.equal('sha256-' + crypto.createHash('sha256').update(bytes).digest('hex'), f.sha256, `${rel} is the file it is said to be`);
      kept.set(f.sha256, bytes);
      sent.push(rel);
    },
    async fetch(rel, f, into) {
      const bytes = kept.get(f.sha256);
      if (!bytes) throw new Error(`the cloud has no ${rel}`);
      fs.mkdirSync(path.dirname(into), { recursive: true });
      fs.writeFileSync(into, bytes);
      return 'fetched';
    },
  };
}

/** device: the copy says which device it is, as the app's copies do, so it is told when its values are overwritten.
 * media: its files' bytes go to and come from this cloud (memoryMedia). initial: it holds the project the room is made
 * from, the one here or these files. */
export function member(
  t: TestContext,
  room: Room,
  name: string,
  initial: boolean | Record<string, unknown> = false,
  o: { device?: boolean; media?: MediaMover } = {},
) {
  const dir = project(
    typeof initial === 'object'
      ? initial
      : initial
        ? { 'moga.json': { name: 'Test', format: FORMAT, lang: 'zh' }, [file]: source }
        : { 'moga.json': { name: 'Empty' } },
  );
  const ctx = createContext(dir);
  const p = ctx.project;
  const token = 'person:' + name;
  const up: (() => void)[] = [],
    down: (() => void)[] = [];
  let holding = false;
  let wire: Socket;
  let last: string | undefined;
  const connect = () => {
    const inner = room.connect(token);
    wire = inner;
    const outer: Socket = {
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      close: () => inner.close(),
      send: (text) => {
        if (holding && JSON.parse(text).t === 'change')
          up.push(() => {
            last = text;
            inner.send(text);
          });
        else inner.send(text);
      },
    };
    inner.onopen = () => outer.onopen?.();
    inner.onclose = () => outer.onclose?.();
    inner.onmessage = (e) => {
      const t = JSON.parse(String(e.data)).t;
      // the room's answers on one socket arrive in order: the answer to a replay goes with the held one it follows
      const behind = down.length - 1;
      if (holding && t === 'ignored' && behind >= 0) {
        const before = down[behind]!;
        down[behind] = () => (before(), outer.onmessage?.(e));
      } else if (holding && t === 'applied') down.push(() => outer.onmessage?.(e));
      else outer.onmessage?.(e);
    };
    return outer;
  };
  let copy: CopyRecord | undefined, agreed: Agreed | undefined;
  let sent: string | null = null;
  const start = () =>
    new LiveSync(dir, 'room-schedule', {
      token: () => token,
      connect,
      gather: 0,
      ...(o.device ? { device: { id: name, name } } : {}),
      ...(o.media ? { media: o.media } : {}),
      copy,
      agreed,
      keep: async (c) => {
        copy = structuredClone(c);
      },
      onAgreed: (a) => {
        agreed = structuredClone(a);
      },
      onRemote: (files) => reportRemote(dir, files),
      lock: (fn) => history.exclusiveAfter(dir, fn),
      origin: () => {
        const commits = history.commitsAfter(p, sent).filter((c) => !c.synced && c.op !== 'start');
        sent = history.head(p)?.id ?? sent;
        return { device: { id: name, name }, commits: commits.map(({ op, message, author }) => ({ op, message, author })) };
      },
      commit: (from, superseded) => {
        if (!history.head(p)) history.checkpoint(p);
        else history.record(p, { ...commitOf(from), synced: true, superseded });
        sent = history.head(p)!.id;
      },
    }).start();
  let sync = start();
  const stop = writes.watch(dir, (abs) => sync.noteWrite(abs));
  t.after(async () => {
    stop();
    sync.stop();
    await ctx.renderer.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    name,
    dir,
    ctx,
    up,
    down,
    get sync() {
      return sync;
    },
    replay() {
      assert.ok(last);
      wire.send(last);
    },
    get pending() {
      return copy?.unsure?.seq;
    },
    hold(on: boolean) {
      holding = on;
      if (!on) for (const deliver of [...up.splice(0), ...down.splice(0)]) deliver();
    },
    restart() {
      sync.stop();
      up.length = down.length = 0;
      sync = start();
    },
    run: (op: string, args: Record<string, unknown> = {}) => registry.run(op, args, ctx),
  };
}
export type Member = ReturnType<typeof member>;

export const until = async (members: Member[], f: () => boolean) => {
  const deadline = Date.now() + 5000;
  while (!f()) {
    const states = members.map((m) => m.sync.status());
    assert.ok(
      Date.now() < deadline && !states.some((s) => s.error || s.read || s.held),
      JSON.stringify({ states, queues: members.map((m) => [m.up.length, m.down.length]) }),
    );
    await tick();
  }
};
export const ready = async (room: Room, members: Member[], rev: number) => {
  // A batch can involve several rounds of disk writes on every copy. Bound each expected
  // advance and the final catch-up separately. An extra revision still fails the exact count.
  while (room.saved.rev < rev) {
    const current = room.saved.rev;
    await until(members, () => room.saved.rev > current);
  }
  await until(members, () => members.every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev));
  await Promise.all(members.map((m) => m.sync.idle()));
  assert.equal(room.saved.rev, rev, 'every logical write was accepted once');
};
export const edit = (m: Member, x: number, y?: number) =>
  m.run('set_tsx_attrs', {
    path: file,
    sets: Object.entries(y === undefined ? { x } : { x, y }).map(([attr, n]) => ({ element: 'bar', attr, value: '{' + n + '}' })),
  });
