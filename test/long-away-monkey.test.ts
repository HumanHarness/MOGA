// A copy away for days, weeks or months comes back (docs/decisions/sync.md#offline, #2048): while its process is ended
// (or its link let go), two other people make more changes than the room keeps in its log, the room starts again and,
// past 30 days, lets go of the copy's id. The copy works offline meanwhile, one change may have been on its way when it
// went, it may lose the link again while it catches up, and its person may be out of the team for part of the time.
// Once it is back, every copy, one that joins from an empty folder too, has the project a record of the edits says:
// nothing deleted comes back, every branch version a chat may name opens, no landed change goes over a later one, and an edit with no place is counted and kept.
//   AWAY_SEEDS=60 AWAY_STEPS=120 node --import ./test/home.ts --test test/long-away-monkey.test.ts
//   AWAY_SEED=7 node --import ./test/home.ts --test test/long-away-monkey.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { SEEN_FOR } from '../hub/room-store.ts';
import { formatFile } from '../core/sync-patch.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { file, member, type Member } from './collaboration-member.ts';
import { memoryRoom, rng, settle, tick, ticking, virtualClock } from './live-room.ts';

virtualClock();

const DAY = 24 * 3600 * 1000;
/** How far the date is ahead of the file's clock: the days that passed. The timers are left where they are, since those
 * who are there would only look at their files and say they are alive some hundred thousand times. */
let ahead = 0;
const Clock = Date;
globalThis.Date = class extends Clock {
  constructor(...at: [] | [number | string | Date]) {
    if (at.length) super(at[0]);
    else super(Clock.now() + ahead);
  }
  static override now() {
    return Clock.now() + ahead;
  }
} as DateConstructor;
const one = process.env.AWAY_SEED;
const seeds = one ? [Number(one)] : Array.from({ length: Number(process.env.AWAY_SEEDS ?? 4) }, (_, i) => i + Number(process.env.AWAY_FROM ?? 1));
const steps = Number(process.env.AWAY_STEPS ?? 60);

/** An element as the record has it: born tells one from another made later under its id. */
type El = { born: number; x: number; y: number };
/** What the copy away did to an element of the project it left with. */
type Mine = { born: number; gone?: true; x?: number; y?: number };

for (const seed of seeds)
  test(`a copy away for long comes back to the project everyone has, AWAY_SEED=${seed}`, async (t) => {
    const random = rng(seed);
    const int = (n: number) => Math.floor(random() * n);
    const pick = <T>(list: readonly T[]): T | undefined => list[int(list.length)];
    const trace: string[] = [];
    // the room's log is shorter here than its 1000 changes, so that a trip goes past it, up to it or not
    const keep = 20 + int(40);
    const room = memoryRoom('owner', keep, 'org_team');
    const live = (who: Member[]) => who.every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev && !m.sync.status().pending);
    const until = async (what: string, f: () => boolean) => {
      for (let i = 0; !f(); i++) {
        assert.ok(i < 4000, `${what}: ${JSON.stringify(all.map((m) => m.sync.status()))}`);
        await tick();
      }
    };
    const all: Member[] = [];
    const join = async (name: string) => {
      const m = member(t, room, name, !all.length, { device: true });
      all.push(m);
      await until('joined', () => room.saved.rev === 1 && live(all));
      return m;
    };
    const [a, b, c] = [await join('A'), await join('B'), await join('C')];

    let n = 0;
    const model = new Map<string, El>();
    const add = async (m: Member, into: Map<string, El>, id: string) => {
      const v = { born: ++n, x: ++n, y: 0 };
      await ticking(
        m.run('edit_tsx', {
          path: file,
          edit: { edit: 'add', parent: 'main', element: { tag: 'Layer', id, attrs: { x: `{${v.x}}`, y: '{0}' } } },
        }) as Promise<unknown>,
      );
      into.set(id, v);
    };
    const del = (m: Member, id: string) => ticking(m.run('edit_tsx', { path: file, edit: { edit: 'delete', elements: [id] } }) as Promise<unknown>);
    const set = (m: Member, id: string, attr: 'x' | 'y', v: number) =>
      ticking(m.run('set_tsx_attrs', { path: file, sets: [{ element: id, attr, value: `{${v}}` }] }) as Promise<unknown>);

    const versions: { branch: string; version: string; opacity: string }[] = [];
    const fork = async (m: Member, branch: string) => {
      const base = ((await ticking(m.run('snapshot', { name: branch }) as Promise<unknown>)) as { id: string }).id;
      await ticking(m.run('fork_branch', { branch, base }) as Promise<unknown>);
      const opacity = `{0.${100 + ++n}}`;
      const edit = m.run('set_branch_attr', { branch, expected: base, path: file, element: 'layer', attr: 'opacity', value: opacity });
      versions.push({ branch, version: ((await ticking(edit as Promise<unknown>)) as { head: string }).head, opacity });
    };

    /** One change by a person who is there, once the room has it. */
    const theirs = async () => {
      const m = pick([a, c])!;
      const rev = room.saved.rev;
      const id = pick([...model.keys()]);
      const x = random();
      if (id === undefined || x < 0.12) await add(m, model, pick(['p', 'q', 'r', 's', 't'].filter((id) => !model.has(id))) ?? `n${++n}`);
      else if (x < 0.2) {
        await del(m, id);
        model.delete(id);
      } else {
        const attr = pick(['x', 'y'] as const)!;
        const v = ++n;
        await set(m, id, attr, v);
        model.get(id)![attr] = v;
      }
      await until('a change of theirs', () => room.saved.rev > rev && live([a, c]));
    };

    try {
      for (let k = 0; k < 6; k++) await theirs();
      for (let trip = 1; trip <= 2; trip++) {
        await until('all here', () => live([a, b, c]));
        // what a chat or a note names: a branch's version made before the trip, and below one made here while away
        await fork(a, `t${trip}`);
        await until('the branch is everywhere', () => live([a, b, c]));
        const mine = new Map<string, Mine>();
        const made = new Map<string, El>();
        // values that may or may not be in the project once it is back: said and kept aside when they are not
        const unsure = new Set<string>();
        const work = async () => {
          const here = [...model0.keys()].filter((id) => !mine.get(id)?.gone);
          const id = pick(here);
          const x = random();
          if (id === undefined || x < 0.15) return add(b, made, `b${++n}`);
          const e = model0.get(id)!;
          if (x < 0.25) {
            await del(b, id);
            mine.set(id, { born: e.born, gone: true });
            return;
          }
          const attr = pick(['x', 'y'] as const)!;
          const v = ++n;
          await set(b, id, attr, v);
          mine.set(id, { ...mine.get(id), born: e.born, [attr]: v });
        };
        /** The project it left with. */
        const model0 = new Map([...model].map(([id, e]) => [id, { ...e }]));

        const from = room.saved.rev;
        let lost = 0;
        let late = 0;
        const values: number[] = [];
        const nowhere = (m: Mine) => (values.push(...[m.x, m.y].filter((v) => v !== undefined)), 1);
        /** This copy's edit in the record; 1 when it has no place: what it was made to is deleted, or another was made
         * under its id since. */
        const land = (id: string, m: Mine) => {
          const e = model.get(id);
          if (e?.born !== m.born) return m.gone ? 0 : nowhere(m);
          if (m.gone) model.delete(id);
          else for (const attr of ['x', 'y'] as const) if (m[attr] !== undefined) e[attr] = m[attr];
          return 0;
        };

        // a change on its way as it goes: the room takes it and its answer is lost, or it is lost itself
        const onWay = pick(['none', 'landed', 'lost'] as const)!;
        if (onWay !== 'none') {
          b.hold(true);
          await work();
          await until('sent', () => b.up.length > 0);
          if (onWay === 'landed') {
            // others may have written since, so it may land on nothing: what it was made to is gone
            late = int(6);
            for (let k = 0; k < late; k++) await theirs();
            const rev = room.saved.rev;
            for (const send of b.up.splice(0)) send();
            await until('landed', () => room.saved.rev > rev && live([a, c]));
            for (const [id, m] of mine) lost += land(id, m);
            for (const [id, e] of made) model.set(id, { ...e });
            mine.clear();
            made.clear();
            for (const [id] of model0) if (!model.has(id)) mine.set(id, { born: -1, gone: true });
          }
        }
        b.sync.stop();
        const days = pick([3, 20, 45, 120])!;
        const revs = int(steps);
        const out = random() < 0.3;
        trace.push(
          `trip ${trip}: ${days} days, ${revs} changes meanwhile, log ${keep}, change on its way ${onWay}${late ? ` ${late} later` : ''}${out ? ', out of the team for a time' : ''}`,
        );
        if (out) room.remove('B');
        await fork(b, `away${trip}`);
        const jumps = 5;
        for (let j = 0; j < jumps; j++) {
          ahead += (days / jumps) * DAY;
          await until('they are still here', () => live([a, c]));
          for (let k = int(4); k > 0; k--) await work();
          for (let k = 0; k < revs / jumps; k++) await theirs();
        }
        // the room starts again, letting go of the ids it has not heard of for 30 days (hub/room-store.ts load)
        let forgot = false;
        for (const [id, s] of Object.entries(room.saved.seen))
          if (Date.now() - s.at > SEEN_FOR) {
            delete room.saved.seen[id];
            forgot = true;
          }
        room.restart();
        room.drop();
        if (forgot && onWay === 'lost') for (const id of [...mine.keys(), ...made.keys()]) unsure.add(id);

        b.restart();
        b.hold(false);
        if (out) {
          await until('refused', () => b.sync.state === 'error');
          room.admit('B');
          b.sync.rejoin();
        }
        for (let cut = int(3); cut > 0; cut--) {
          for (let k = int(30); k > 0; k--) await tick();
          b.restart();
          trace.push('  cut while it catches up');
        }
        const joins = room.joins.length;
        await until('back', () => live([a, b, c]));
        await settle();
        await until('quiet', () => live([a, b, c]));
        trace.push(
          `  back: ${room.joins.slice(joins - 1).join(', ')}; ${room.saved.rev - from} revisions; dropped ${b.sync.status().dropped ?? 0}${forgot ? '; forgotten' : ''}`,
        );

        const text = formatFile(file, room.saved.files[file]);
        const cold = member(t, room, `D${trip}`, false);
        await until('a new copy joins', () => live([cold]));
        for (const m of [a, b, c, cold]) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), text, `${m.name} has the room's project`);
        for (const m of [a, b, c, cold])
          for (const { branch, version, opacity } of versions) {
            const read = (await ticking(m.run('read_branch', { branch, version, path: file }) as Promise<unknown>)) as { files: Record<string, string> };
            const layer = parseTsx(read.files[file]!).root[0]!.children.find((e) => e.id === 'layer');
            assert.equal(layer?.attrs.opacity, opacity, `${m.name} opens the version of ${branch} a chat may name`);
          }
        cold.sync.stop();

        const now = new Map<string, { x: number; y: number }>();
        for (const e of parseTsx(text).root[0]!.children)
          if (e.id !== 'layer') now.set(e.id, { x: Number(e.attrs.x!.slice(1, -1)), y: Number(e.attrs.y!.slice(1, -1)) });
        for (const [id, m] of mine)
          if (!unsure.has(id)) lost += land(id, m);
          else if (model.get(id)?.born !== m.born && !m.gone) lost += nowhere(m);
        for (const [id, e] of made) if (!unsure.has(id)) model.set(id, e);
        for (const id of new Set([...model.keys(), ...now.keys()])) {
          if (unsure.has(id)) {
            const e = now.get(id);
            if (e) model.set(id, { ...(model.get(id) ?? made.get(id)!), ...e });
            else model.delete(id);
            continue;
          }
          const e = model.get(id);
          assert.deepEqual(now.get(id), e && { x: e.x, y: e.y }, `${id} after trip ${trip}`);
        }
        // the count is of this run of the copy, which may have ended as it caught up: the files kept aside outlive it
        const aside = b.sync.status().aside?.filter((k) => k.rev > from) ?? [];
        assert.ok(
          !lost || aside.length,
          `${lost} edits had no place, and the files they were in are kept aside: ${JSON.stringify([b.sync.status(), [...mine], [...model]])}`,
        );
        const texts = aside.flatMap((k) => k.files.map((f) => fs.readFileSync(path.join(b.dir, k.dir, f), 'utf8')));
        for (const v of values)
          assert.ok(
            texts.some((t) => t.includes(`{${v}}`)),
            `${v}, set by this copy with no place left, is in a file kept aside`,
          );
      }
    } catch (e) {
      console.error(`replay: AWAY_SEED=${seed} AWAY_STEPS=${steps} node --import ./test/home.ts --test test/long-away-monkey.test.ts\n${trace.join('\n')}`);
      throw e;
    }
    t.diagnostic(trace.join('\n'));
  });
