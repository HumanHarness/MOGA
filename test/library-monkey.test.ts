// Random work on the library of one project from three devices (#1812, #1802): files brought in, folders made, renamed
// and removed, items filed and tagged, while links hold, drop and restart. What each device added and nobody took away
// must be on every device once they meet, against a record kept apart from the project's files; so must a copy that
// joins cold. The operations are the real ones (ops/registry), the room is in memory.
//   LIBRARY_SEEDS=40 LIBRARY_STEPS=60 node --import ./test/home.ts --test test/library-monkey.test.ts
//   LIBRARY_SEED=7 LIBRARY_TRACE=1 node --import ./test/home.ts --test test/library-monkey.test.ts
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { filed, folders, tagged } from '../ops/organize.ts';
import { mediaTable } from '../ops/media-ids.ts';
import { member, ready, until } from './collaboration-member.ts';
import { memoryRoom, rng, tick, ticking, virtualClock } from './live-room.ts';

virtualClock();

const one = process.env.LIBRARY_SEED;
const seeds = one ? [Number(one)] : Array.from({ length: Number(process.env.LIBRARY_SEEDS ?? 6) }, (_, i) => i + 1);
const steps = Number(process.env.LIBRARY_STEPS ?? 30);

for (const seed of seeds)
  test(`library work on three devices, LIBRARY_SEED=${seed}`, async (t) => {
    const random = rng(seed);
    const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(random() * list.length)];
    const trace: string[] = [];
    const room = memoryRoom('owner', seed % 2 ? undefined : 4, 'org_team');
    const people = [member(t, room, 'A', true)];
    await ready(room, people, 1);
    for (const name of ['B', 'C']) people.push(member(t, room, name));
    await ready(room, people, 1);

    // what must be there: each file's id and hash, each tag, each folder nobody renamed or removed
    const files = new Map<string, { path: string; sha: string }>();
    const tags = new Map<string, string>();
    const made = new Set<string>();
    const held = new Set<number>();
    let n = 0;

    const work = async (k: number) => {
      const m = people[k]!;
      const p = m.ctx.project;
      const x = random();
      const item = pick([...files.values()].filter((f) => Object.values(mediaTable(m.dir)).some((e) => e.path === f.path)));
      const here = pick(folders(p));
      if (x < 0.3) {
        const bytes = Buffer.from(`file ${seed} ${++n}`);
        const folder = random() < 0.6 ? (random() < 0.5 ? '反馈' : here) : undefined;
        const got = (await m.run('import_file', { name: `f${n}.glb`, data: bytes.toString('base64'), ...(folder ? { folder } : {}) })) as {
          id: string;
          path: string;
        };
        files.set(got.id, { path: got.path, sha: crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16) });
        return `${m.name} import ${got.path} in ${folder ?? '-'}`;
      }
      if (x < 0.5) {
        const folder = here && random() < 0.4 ? `${here}/d${++n}` : `d${++n}`;
        await m.run('make_folder', { folder });
        made.add(folder);
        return `${m.name} make ${folder}`;
      }
      const under = (folder: string) => [...made].filter((f) => f === folder || f.startsWith(folder + '/')).forEach((f) => made.delete(f));
      if (x < 0.6 && here) {
        const to = `r${++n}`;
        await m.run('rename_folder', { folder: here, to });
        under(here);
        return `${m.name} rename ${here} to ${to}`;
      }
      if (x < 0.68 && here) {
        await m.run('remove_folder', { folder: here });
        under(here);
        return `${m.name} remove ${here}`;
      }
      if (!item) return `${m.name} nothing`;
      const items = [{ kind: 'media', name: item.path }];
      if (x < 0.85) {
        await m.run('move_to_folder', { folder: here ?? '', items });
        return `${m.name} file ${item.path} in ${here ?? 'the top'}`;
      }
      const key = `media:${item.path}`;
      const mine = [...tags].filter(([, at]) => at === key).map(([tag]) => tag);
      if (mine.length >= 4 || (mine.length && random() < 0.4)) {
        // only one its own copy has: a tag is taken off by a person who sees it
        const tag = mine.find((x) => tagged(p)[key]?.includes(x));
        if (!tag) return `${m.name} nothing`;
        await m.run('tag', { items, remove: [tag] });
        tags.delete(tag);
        return `${m.name} untag ${tag}`;
      }
      const tag = `t${++n}`;
      await m.run('tag', { items, add: [tag] });
      tags.set(tag, key);
      return `${m.name} tag ${item.path} ${tag}`;
    };

    try {
      for (let step = 0; step < steps; step++) {
        const k = Math.floor(random() * people.length);
        const x = random();
        if (x < 0.15) {
          if (!held.delete(k)) held.add(k);
          people[k]!.hold(held.has(k));
          trace.push(`${people[k]!.name} ${held.has(k) ? 'held' : 'let go'}`);
        } else if (x < 0.2) {
          trace.push(`${people[k]!.name} starts again`);
          held.delete(k);
          people[k]!.hold(false);
          people[k]!.restart();
        } else if (x < 0.23) {
          trace.push('the room drops every link');
          for (const h of held) people[h]!.hold(false);
          held.clear();
          room.drop();
        } else trace.push(await ticking(work(k))); // an operation may wait for the project's lock on the file's own clock
        for (let i = Math.floor(random() * 6); i > 0; i--) await tick();
      }
      for (const m of people) m.hold(false);
      // quiet: every device live at the room's revision, with nothing of its own to send, for a while
      let still = 0;
      await until(people, () => {
        const calm = people.every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev && !m.sync.status().pending && !m.up.length);
        return (still = calm ? still + 1 : 0) > 60;
      });
      const cold = member(t, room, 'D');
      const all = [...people, cold];
      await ready(room, all, room.saved.rev);

      for (const m of all) {
        const p = m.ctx.project;
        for (const f of ['library/media.json', 'library/folders.json']) {
          const read = (d: string) => (fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'utf8') : '');
          assert.equal(read(m.dir), read(cold.dir), `${m.name} ${f}`);
        }
        const table = mediaTable(m.dir);
        for (const [id, f] of files) {
          assert.equal(table[id]?.path, f.path, `${m.name}: ${id} names its file`);
          assert.equal(table[id]?.hash, f.sha, `${m.name}: ${id} is the file brought in`);
        }
        const list = new Set(folders(p));
        for (const f of made) assert.ok(list.has(f), `${m.name}: folder ${f}, which nobody renamed or removed`);
        for (const [item, f] of Object.entries(filed(p))) assert.ok(list.has(f), `${m.name}: ${item} is filed in ${f}, which is listed`);
        for (const [tag, item] of tags) assert.ok(tagged(p)[item]?.includes(tag), `${m.name}: ${item} keeps the tag ${tag}`);
      }
    } catch (e) {
      console.error(`replay: LIBRARY_SEED=${seed} LIBRARY_STEPS=${steps} node --import ./test/home.ts --test test/library-monkey.test.ts\n${trace.join('\n')}`);
      throw e;
    }
    if (process.env.LIBRARY_TRACE) t.diagnostic(trace.join('\n'));
  });
