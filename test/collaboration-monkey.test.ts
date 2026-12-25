// #1566. Replay with COLLAB_SEED=7, stress with COLLAB_SEEDS=50 COLLAB_STEPS=60.
// Each batch starts after the previous one was acknowledged. When authors race on the
// same field we use the order of accepted messages, never the resulting value, as input.
import { FORMAT } from '../core/format-version.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { formatFile } from '../core/sync-patch.ts';
import { createContext } from '../ops/context.ts';
import * as history from '../ops/history.ts';
import { commitOf, LiveSync, writes } from '../ops/live-sync.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { memoryRoom, project, rng, tick, virtualClock } from './live-room.ts';

virtualClock();

const file = 'compositions/main.tsx';
const source = `export default (
  <Composition id="main" width={1280} height={720} fps={30} duration={3}>
    <Layer id="layer">
      <Rect id="bar" h={180} radius={30} w={60} x={0} y={0} />
    </Layer>
  </Composition>
);
`;
type Values = Record<string, number>;
type Move = { who: number; op: 'edit' | 'undo' | 'redo'; values: Values };
const names = ['alice', 'bob', 'carol'];
const first = Number(process.env.COLLAB_SEED ?? 1);
const seeds = process.env.COLLAB_SEED ? 1 : Number(process.env.COLLAB_SEEDS ?? 3);
const steps = Number(process.env.COLLAB_STEPS ?? 12);

for (const n of [first, seeds, steps]) assert.ok(Number.isSafeInteger(n) && n > 0, 'positive collaboration seed, count and steps required');

for (let seed = first; seed < first + seeds; seed++) {
  test(`collaboration seed ${seed}: after concurrent writes and reconnect, undo and redo respect later authors`, async (t) => {
    const room = memoryRoom('owner', undefined, 'org_team');
    const trace: string[] = [];
    const copies: LiveSync[] = [];
    const expected: Values = { h: 180, radius: 30, w: 60, x: 0, y: 0 };
    const random = rng(seed);
    const pick = <T>(xs: T[]) => xs[Math.floor(random() * xs.length)];
    const join = (name: string, initial = false) => {
      const dir = project(initial ? { 'moga.json': { name: 'Test', format: FORMAT }, [file]: source } : { 'moga.json': { name: 'Empty' } });
      const ctx = createContext(dir);
      const p = ctx.project;
      const token = 'person:' + name;
      const sync = new LiveSync(dir, 'room-collaboration', {
        token: () => token,
        connect: () => room.connect(token),
        gather: 0,
        origin: () => ({ device: { id: name, name }, commits: [] }),
        lock: (fn) => history.exclusiveAfter(dir, fn),
        commit: (from) => {
          if (history.head(p)) history.record(p, { ...commitOf(from), synced: true });
          else history.checkpoint(p);
        },
      });
      const stop = writes.watch(dir, (abs) => sync.noteWrite(abs));
      t.after(async () => {
        stop();
        sync.stop();
        await ctx.renderer.close();
        fs.rmSync(dir, { recursive: true, force: true });
      });
      copies.push(sync.start());
      return ctx;
    };
    const check = async (rev: number, moves: Move[] = []) => {
      const deadline = Date.now() + 10000;
      while (room.saved.rev < rev || copies.some((c) => c.status().state !== 'live' || c.status().rev !== room.saved.rev)) {
        const states = copies.map((c) => c.status());
        assert.ok(Date.now() < deadline && !states.some((s) => s.error || s.read || s.held), JSON.stringify({ rev, states }));
        await tick();
      }
      await Promise.all(copies.map((c) => c.idle()));
      assert.equal(room.saved.rev, rev);
      if (moves.length) {
        const order = room.applied.slice(-moves.length).map((m) => m.from?.device.id);
        trace.push('accepted ' + order.join(','));
        assert.deepEqual([...order].sort(), moves.map((m) => names[m.who]).sort());
        for (const id of order) record(moves.find((m) => names[m.who] === id)!);
      }
      const text = formatFile(file, room.saved.files[file]);
      const attrs = parseTsx(text).root[0].children[0].children[0].attrs;
      for (const [attr, n] of Object.entries(expected)) assert.equal(attrs[attr], '{' + n + '}', attr);
      for (const copy of copies) {
        assert.equal(copy.status().dropped, undefined);
        assert.equal(fs.readFileSync(path.join(copy.dir, file), 'utf8'), text);
      }
    };
    // The oracle keeps only the values each person can still restore. A write erases that field
    // from every other person's past and future, even if the value later returns to what it was.
    const stacks = names.map(() => ({ undo: [] as Values[], redo: [] as Values[] }));
    const record = ({ who, op, values }: Move) => {
      const mine = stacks[who];
      if (op === 'edit') mine.redo.length = 0;
      else {
        mine[op].pop();
        assert.ok(Object.keys(values).length);
      }
      const inverse: Values = {};
      for (const [key, n] of Object.entries(values)) {
        inverse[key] = expected[key];
        expected[key] = n;
        for (const other of stacks) {
          for (const list of [other.undo, other.redo]) {
            if (other !== mine) for (const step of list) delete step[key];
            while (list.length && !Object.keys(list.at(-1)!).length) list.pop();
          }
        }
      }
      (op === 'undo' ? mine.redo : mine.undo).push(inverse);
    };
    const people = [join(names[0], true)];
    try {
      await check(1);
      people.push(...names.slice(1).map((name) => join(name)));
      await check(1);
      const batch = async (moves: Move[], drop = false) => {
        trace.push((drop ? 'drop ' : '') + JSON.stringify(moves));
        const rev = room.saved.rev + moves.length;
        if (drop) room.drop();
        await Promise.all(
          moves.map(({ who, op, values }) => {
            if (op !== 'edit') return registry.run(op, {}, people[who]);
            const sets = Object.entries(values).map(([attr, n]) => ({ element: 'bar', attr, value: '{' + n + '}' }));
            return registry.run('set_tsx_attrs', { path: file, sets }, people[who]);
          }),
        );
        await check(rev, moves);
      };
      let n = 200;
      const edit = (who: number, ...keys: string[]): Move => ({
        who,
        op: 'edit',
        values: Object.fromEntries(keys.map((k) => [k, ++n])),
      });
      const take = (who: number, op: 'undo' | 'redo'): Move => ({ who, op, values: stacks[who][op].at(-1)! });
      const actors = [0, 1, 2];
      const a = pick(actors);
      const b = pick(actors.filter((i) => i !== a));
      const c = 3 - a - b;
      await batch([edit(a, 'w', 'h', 'radius')]);
      await batch([edit(b, 'w'), edit(c, 'x')], seed % 2 === 1);
      await batch([take(b, 'undo')]);
      await batch([take(a, 'undo')]); // w looks like a's own value again, but b now owns it
      await batch([edit(c, 'h')]);
      await batch([take(a, 'redo')]); // only radius is left
      const dropAt = Math.floor(random() * steps);
      for (let i = 0; i < steps; i++) {
        const moves: Move[] = [];
        const free = new Set(Object.keys(expected));
        const left = [...actors];
        do {
          const who = left.splice(Math.floor(random() * left.length), 1)[0];
          const choices: Move[] = [];
          for (const op of ['undo', 'redo'] as const) {
            const values = stacks[who][op].at(-1);
            if (values && Object.keys(values).every((k) => free.has(k))) choices.push(take(who, op));
          }
          const keys = [...free].filter(() => random() < 0.35);
          const move = choices.length && random() < 0.65 ? pick(choices) : edit(who, ...(keys.length ? keys : [pick([...free])]));
          moves.push(move);
          for (const key of Object.keys(move.values)) free.delete(key);
        } while (left.length && free.size && random() < 0.7);
        await batch(moves, i === dropAt && seed % 2 === 0);
      }
      // Both write w. The first to reach the room can still undo and redo the other field.
      await batch([edit(a, 'w', 'x'), edit(b, 'w', 'y')]);
      const earlier = names.indexOf(room.applied.at(-2)!.from!.device.id);
      await batch([take(earlier, 'undo')]);
      await batch([take(earlier, 'redo')]);
      join('newcomer');
      await check(room.saved.rev);
      if (process.env.COLLAB_TRACE) t.diagnostic(trace.join('\n'));
    } catch (cause) {
      throw new Error(`COLLAB_SEED=${seed} COLLAB_STEPS=${steps}\n${trace.join('\n')}`, { cause });
    }
  });
}
