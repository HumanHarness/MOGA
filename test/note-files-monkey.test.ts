// Files attached to notes, from three devices of one project (#1802): added in a note (filed in the feedback folder,
// named in either language), the same file added again, moved in the library or on disk, deleted on disk, folders
// renamed and removed, notes deleted, the frame a note was written on kept later, a model folder whose copy was cut.
// Once the devices meet, against a record kept apart from the project's files: each file a note names is where its id
// says with its own bytes, or was deleted by a person; a deleted note is gone and leaves no frame; nothing half copied
// went to the others; a file is on disk once.
//   NOTE_SEEDS=60 NOTE_STEPS=50 node --import ./test/home.ts --test test/note-files-monkey.test.ts
//   NOTE_SEED=7 NOTE_TRACE=1 node --import ./test/home.ts --test test/note-files-monkey.test.ts
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Library } from '../ops/library.ts';
import { mediaTable, pathOf } from '../ops/media-ids.ts';
import { framesOf } from '../ops/note-frame-files.ts';
import { filed, folders } from '../ops/organize.ts';
import { member, memoryMedia, ready, until, type Member } from './collaboration-member.ts';
import { memoryRoom, rng, tick, ticking, virtualClock } from './live-room.ts';

virtualClock();

const one = process.env.NOTE_SEED;
const from = Number(process.env.NOTE_FROM ?? 1);
const seeds = one ? [Number(one)] : Array.from({ length: Number(process.env.NOTE_SEEDS ?? 6) }, (_, i) => i + from);
const steps = Number(process.env.NOTE_STEPS ?? 30);

for (const seed of seeds)
  test(`files attached to notes on three devices, NOTE_SEED=${seed}`, async (t) => {
    const random = rng(seed);
    const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(random() * list.length)];
    const trace: string[] = [];
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-notes-'));
    t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
    const room = memoryRoom('owner', undefined, 'org_team');
    const media = memoryMedia();
    const people = [member(t, room, 'A', true, { media })];
    await ready(room, people, 1);
    for (const name of ['B', 'C']) people.push(member(t, room, name, false, { media }));
    await ready(room, people, 1);

    /** each file brought in, by its id: its bytes, those of a file it named before that a person
     * deleted (another brought in under that name takes its id), whether it was brought in again, and whether a person deleted it since */
    const files = new Map<string, { text: string; before?: string[]; again?: true; deleted?: true }>();
    /** each note, the file it names, and whether it was deleted */
    const notes = new Map<string, { file: string; deleted?: true }>();
    const held = new Set<number>();
    let n = 0;

    const attach = async (m: Member, text: string, name: string) => {
      const before = filed(m.ctx.project);
      const known = new Set(Object.keys(mediaTable(m.dir)));
      const folder = random() < 0.5 ? '反馈' : 'Feedback';
      const got = (await m.run('import_file', { name, data: Buffer.from(text).toString('base64'), folder })) as { id: string; path: string };
      const at = filed(m.ctx.project)[`media:${got.path}`];
      // only what the library did not have goes in the feedback folder
      if (known.has(got.id))
        assert.ok(at !== folder || before[`media:${got.path}`] === folder, `${m.name}: ${got.path} was here already and stays where it was filed`);
      else assert.equal(at, folder, `${m.name}: ${got.path} is new`);
      // the same bytes added again are the file that is there: a person who deleted that deleted it
      const was = files.get(got.id);
      files.set(got.id, { ...was, text, ...(was ? { again: true } : {}), before: [...(was?.before ?? []), ...(was && was.text !== text ? [was.text] : [])] });
      const note = (await m.run('add_note', { on: `media:${got.path}`, text: `看 media:${got.id}`, mentions: [`media:${got.id}`] })) as { id: string };
      notes.set(note.id, { file: got.id });
      return `${m.name} note ${note.id} with ${got.path}: ${text}`;
    };

    const work = async (k: number): Promise<string> => {
      const m = people[k]!;
      const lib = new Library(m.ctx.project);
      const x = random();
      const table = mediaTable(m.dir);
      const at = (id: string) => path.join(m.dir, table[id]!.path);
      const id = pick([...files.keys()].filter((id) => table[id] && fs.existsSync(at(id))));
      const note = pick([...notes.keys()].filter((id) => fs.existsSync(path.join(m.dir, `library/examples/${id}.json`))));
      if (x < 0.28) {
        const name = pick(['shot.glb', 'logo.glb', `f${n}.glb`])!;
        if (fs.existsSync(path.join(m.dir, 'media', name))) return `${m.name} nothing`;
        return attach(m, `file ${seed} ${++n}`, name);
      }
      if (x < 0.36 && id) return attach(m, files.get(id)!.text, path.basename(at(id)));
      if (x < 0.5 && id) {
        const to = `media/m${++n}/${path.basename(at(id))}`;
        if (random() < 0.5) {
          await m.run('move_media', { media: `media:${id}`, to });
          return `${m.name} move ${id} to ${to}`;
        }
        // moved in the Finder: found again by its bytes when its id is next asked for
        fs.mkdirSync(path.dirname(path.join(m.dir, to)), { recursive: true });
        fs.renameSync(at(id), path.join(m.dir, to));
        assert.equal(pathOf(m.dir, id), to);
        return `${m.name} move on disk ${id} to ${to}`;
      }
      if (x < 0.55 && id) {
        fs.rmSync(at(id));
        files.get(id)!.deleted = true;
        return `${m.name} delete on disk ${id}`;
      }
      if (x < 0.65) {
        const folder = pick(folders(m.ctx.project));
        if (!folder) return `${m.name} nothing`;
        if (random() < 0.5) await m.run('rename_folder', { folder, to: `r${++n}` });
        else await m.run('remove_folder', { folder });
        return `${m.name} rename or remove folder ${folder}`;
      }
      if (x < 0.78 && note) {
        await m.run('remove', { kind: 'example', id: note });
        notes.get(note)!.deleted = true;
        return `${m.name} delete note ${note}`;
      }
      if (x < 0.92 && note) {
        // the frame it was written on, rendered behind it (ops/registry/note-frames.ts keepNoteFrames)
        const [still] = framesOf(path.join(m.dir, 'library/examples'), note);
        fs.writeFileSync(still!, `frame of ${note}`);
        lib.save({ ...lib.example(note), still: `library/examples/${note}.webp` });
        return `${m.name} keep the frame of ${note}`;
      }
      // a model folder's copy cut half way, then brought in again
      const name = `robot${++n}`;
      fs.mkdirSync(path.join(m.dir, `media/${name}.part-1`), { recursive: true });
      fs.writeFileSync(path.join(m.dir, `media/${name}.part-1/model.gltf`), 'half');
      const from = path.join(outside, String(n), name);
      fs.mkdirSync(from, { recursive: true });
      fs.writeFileSync(path.join(from, 'model.gltf'), `model ${seed} ${n}`);
      const got = (await m.run('import_file', { path: from })) as { id: string };
      files.set(got.id, { text: `model ${seed} ${n}` });
      return `${m.name} import folder ${name}`;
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
        } else
          trace.push(
            await ticking(work(k)).catch((e: Error) => {
              // another device's change came first
              assert.match(e.message, /^folder .* not found$|exists already|already at|^example .* not found$|^media\/.* is not on this device/);
              return `${people[k]!.name} refused: ${e.message}`;
            }),
          );
        for (let i = 1 + Math.floor(random() * 6); i > 0; i--) await tick();
      }
      for (const m of people) m.hold(false);
      let still = 0;
      await until(people, () => {
        const calm = people.every((m) => m.sync.state === 'live' && m.sync.status().rev === room.saved.rev && !m.sync.status().pending && !m.up.length);
        return (still = calm ? still + 1 : 0) > 60;
      });
      const all = [...people, member(t, room, 'D', false, { media })];
      await ready(room, all, room.saved.rev);
      await Promise.all(all.map((m) => ticking(m.sync.idle())));

      for (const m of all) {
        const table = mediaTable(m.dir);
        const examples = fs.existsSync(path.join(m.dir, 'library/examples')) ? fs.readdirSync(path.join(m.dir, 'library/examples')) : [];
        for (const [id, f] of files) {
          assert.ok(table[id], `${m.name}: ${id} still names something`);
          const file = path.join(m.dir, table[id]!.path);
          const there = fs.existsSync(file);
          assert.ok(there || f.deleted, `${m.name}: ${id} (${table[id]!.path}) is there: nobody deleted it`);
          if (there)
            assert.ok([f.text, ...(f.before ?? [])].includes(fs.readFileSync(file, 'utf8')), `${m.name}: ${id} (${table[id]!.path}) is the file brought in`);
        }
        for (const [id, note] of notes) assert.equal(examples.includes(`${id}.json`), !note.deleted, `${m.name}: note ${id}`);
        for (const f of examples.filter((f) => f.endsWith('.webp')))
          assert.ok(examples.includes(f.replace(/(-end)?\.webp$/, '.json')), `${m.name}: ${f} has its note`);
        for (const e of new Library(m.ctx.project).examples({ all: true })) {
          const f = table[notes.get(e.id)!.file]!.path;
          if (fs.existsSync(path.join(m.dir, f))) assert.equal(e.on, `media:${f}`, `${m.name}: note ${e.id} is on its file`);
        }
        const named = new Set(Object.values(table).map((e) => e.path));
        const media = (fs.readdirSync(path.join(m.dir, 'media'), { recursive: true }) as string[])
          .map((f) => 'media/' + String(f).split(path.sep).join('/'))
          .filter((f) => fs.statSync(path.join(m.dir, f)).isFile() && !/\.part-\d+\//.test(f));
        // one deleted or brought in again on one device while another moved it: the file stays where one of them put it,
        // and the library finds it by its bytes, or gives it an id of its own, when it lists it
        const loose = new Set([...files.values()].flatMap((f) => (f.again || f.deleted ? [f.text, ...(f.before ?? [])] : [])));
        for (const f of media) assert.ok(named.has(f) || loose.has(fs.readFileSync(path.join(m.dir, f), 'utf8')), `${m.name}: ${f} is a file an id names`);
      }
      for (const f of Object.keys(room.saved.files)) assert.doesNotMatch(f, /\.(part|old)-\d+/, 'nothing half copied went to the room');
    } catch (e) {
      console.error(`replay: NOTE_SEED=${seed} NOTE_STEPS=${steps} node --import ./test/home.ts --test test/note-files-monkey.test.ts\n${trace.join('\n')}`);
      throw e;
    }
    if (process.env.NOTE_TRACE) t.diagnostic(trace.join('\n'));
  });
