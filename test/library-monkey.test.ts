// Random work on the library of one project from three devices (#1812, #1802): files brought in, folders made, renamed
// and removed, items filed and tagged, while links hold, drop and restart. Files and folders share a few names, so two
// devices often put different ones at one path at once. What each device added and nobody took away must be on every
// device once they meet, every file with its own bytes, against a record kept apart from the project's files; so must
// a copy that joins cold. The operations are the real ones (ops/registry), the room is in memory.
//   LIBRARY_SEEDS=40 LIBRARY_STEPS=60 node --import ./test/home.ts --test test/library-monkey.test.ts
//   LIBRARY_SEED=7 LIBRARY_TRACE=1 node --import ./test/home.ts --test test/library-monkey.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { filed, folders, tagged } from '../ops/organize.ts';
import { mediaTable } from '../ops/media-ids.ts';
import { member, memoryMedia, ready, until } from './collaboration-member.ts';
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
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-library-'));
    t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
    const room = memoryRoom('owner', seed % 2 ? undefined : 4, 'org_team');
    const media = memoryMedia();
    const people = [member(t, room, 'A', true, { media })];
    await ready(room, people, 1);
    for (const name of ['B', 'C']) people.push(member(t, room, name, false, { media }));
    await ready(room, people, 1);

    // what must be there: each file's id and hash, each tag, each folder nobody renamed or removed
    const files = new Map<string, string>();
    const tags = new Map<string, string>();
    const made = new Set<string>();
    const held = new Set<number>();
    let n = 0;

    const work = async (k: number) => {
      const m = people[k]!;
      const p = m.ctx.project;
      const x = random();
      const table = mediaTable(m.dir);
      const id = pick([...files.keys()].filter((id) => table[id]));
      const item = id === undefined ? undefined : table[id];
      const here = pick(folders(p));
      if (x < 0.3) {
        const text = `file ${seed} ${++n}`;
        const name = random() < 0.6 ? pick(['logo', 'clip', 'logo-2'])! : `f${n}`;
        const folderToo = random() < 0.25;
        const place = path.join(p.dir, 'media', folderToo ? name : `${name}.glb`);
        if (fs.existsSync(place)) return `${m.name} nothing`; // refused: a person picks another name
        if (folderToo) {
          // a model with its texture: they stay together, whoever else brings in a folder of that name
          const from = path.join(outside, String(n), name);
          fs.mkdirSync(from, { recursive: true });
          for (const part of ['model.gltf', 'skin.png']) fs.writeFileSync(path.join(from, part), `${part} of ${text}`);
          await m.run('import_file', { path: from });
          const now = Object.entries(mediaTable(m.dir));
          for (const part of ['model.gltf', 'skin.png']) files.set(now.find(([, e]) => e.path === `media/${name}/${part}`)![0], `${part} of ${text}`);
          return `${m.name} import folder ${name}: ${text}`;
        }
        const folder = random() < 0.6 ? (random() < 0.5 ? '反馈' : here) : undefined;
        const got = (await m.run('import_file', { name: `${name}.glb`, data: Buffer.from(text).toString('base64'), ...(folder ? { folder } : {}) })) as {
          id: string;
          path: string;
        };
        files.set(got.id, text);
        return `${m.name} import ${got.path} in ${folder ?? '-'}: ${text}`;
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
      if (x < 0.76) {
        // whoever files or tags it meanwhile, it is filed and tagged where it goes
        const to = `media/m${++n}/${path.basename(item.path)}`;
        if (item.path.endsWith('.gltf') || item.path.endsWith('skin.png')) return `${m.name} nothing`; // a model and its texture stay together
        await m.run('move_media', { media: `media:${id}`, to });
        return `${m.name} move ${id} to ${to}`;
      }
      if (x < 0.86) {
        await m.run('move_to_folder', { folder: here ?? '', items });
        return `${m.name} file ${item.path} in ${here ?? 'the top'}`;
      }
      const key = `media:${item.path}`;
      const mine = [...tags].filter(([, at]) => at === id).map(([tag]) => tag);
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
      tags.set(tag, id!);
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
        } else
          trace.push(
            // an operation may wait for the project's lock on the file's own clock, and another device's change come first
            await ticking(work(k)).catch((e: Error) => {
              assert.match(e.message, /^folder .* not found$|exists already|is not on this device/);
              return `${people[k]!.name} refused: ${e.message}`;
            }),
          );
        for (let i = Math.floor(random() * 6); i > 0; i--) await tick();
      }
      for (const m of people) m.hold(false);
      // quiet: every device live at the room's revision, with nothing of its own to send, for a while
      let still = 0;
      await until(people, () => {
        const calm = people.every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev && !m.sync.status().pending && !m.up.length);
        return (still = calm ? still + 1 : 0) > 60;
      });
      const cold = member(t, room, 'D', false, { media });
      const all = [...people, cold];
      await ready(room, all, room.saved.rev);
      await Promise.all(all.map((m) => ticking(m.sync.idle())));

      for (const m of all) {
        const p = m.ctx.project;
        for (const f of ['library/media.json', 'library/folders.json']) {
          const read = (d: string) => (fs.existsSync(path.join(d, f)) ? fs.readFileSync(path.join(d, f), 'utf8') : '');
          assert.equal(read(m.dir), read(cold.dir), `${m.name} ${f}`);
        }
        const table = mediaTable(m.dir);
        const at = (id: string) => table[id]?.path ?? '';
        for (const [id, text] of files) {
          const file = path.join(m.dir, at(id));
          assert.equal(at(id) && fs.existsSync(file) && fs.readFileSync(file, 'utf8'), text, `${m.name}: ${id} (${at(id)}) is the file brought in`);
          if (at(id).endsWith('/skin.png')) {
            const model = path.join(path.dirname(file), 'model.gltf');
            assert.equal(fs.readFileSync(model, 'utf8'), text.replace('skin.png', 'model.gltf'), `${m.name}: ${at(id)} is with its model`);
          }
        }
        const list = new Set(folders(p));
        for (const f of made) assert.ok(list.has(f), `${m.name}: folder ${f}, which nobody renamed or removed`);
        for (const [item, f] of Object.entries(filed(p))) assert.ok(list.has(f), `${m.name}: ${item} is filed in ${f}, which is listed`);
        for (const [tag, id] of tags) assert.ok(tagged(p)[`media:${at(id)}`]?.includes(tag), `${m.name}: ${id} (${at(id)}) keeps the tag ${tag}`);
      }
    } catch (e) {
      console.error(`replay: LIBRARY_SEED=${seed} LIBRARY_STEPS=${steps} node --import ./test/home.ts --test test/library-monkey.test.ts\n${trace.join('\n')}`);
      throw e;
    }
    if (process.env.LIBRARY_TRACE) t.diagnostic(trace.join('\n'));
  });
