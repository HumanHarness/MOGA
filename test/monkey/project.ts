// The project the monkey acts on (test/monkey.test.ts keys, test/monkey-pixels.test.ts pixels): the documents in
// test/monkey/fixture.ts. Its operations run through the real registry, as the Studio and agents run them; they make,
// rename and delete compositions, so the project's compositions are read from its folder each time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Doc } from '../../core/types.ts';
import { createContext } from '../../ops/context.ts';
import * as commits from '../../ops/history.ts';
import { registry } from '../../ops/registry.ts';
import { child, film, other } from './fixture.ts';
import { kindOfFile, MEDIA, nextStep, OUTSIDE, ROOT, type Operation, type Outside, type Rand, type State, type Step } from './catalogue.ts';
import type { Layer } from '../../core/types.ts';

export function random(seed: number): Rand {
  return () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
}

/** The media files the project starts with, by name under media/: two videos and two pictures, each pair different. */
export type Media = Record<(typeof MEDIA)[number], string | Buffer>;

/** A new project holding the fixture; `media` gives each file's bytes or the file to copy. */
export async function monkeyProject(media: Media) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'monkey' }));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.mkdirSync(path.join(dir, 'media'));
  const bytes = Object.fromEntries(MEDIA.map((n) => [n, typeof media[n] === 'string' ? fs.readFileSync(media[n]) : media[n]])) as Record<string, Buffer>;
  for (const n of MEDIA) fs.writeFileSync(path.join(dir, 'media', n), bytes[n]!);
  // What import and relink bring in: any file's bytes, by kind.
  const variants = {
    video: MEDIA.filter((n) => kindOfFile(n) === 'video').map((n) => bytes[n]!.toString('base64')),
    image: MEDIA.filter((n) => kindOfFile(n) === 'image').map((n) => bytes[n]!.toString('base64')),
  };
  const ctx = createContext(dir);
  await registry.run('put_composition', { name: 'child', composition: child }, ctx);
  await registry.run('put_composition', { name: 'other', composition: other }, ctx);
  await registry.run('put_composition', { name: ROOT, composition: film }, ctx);
  // the compositions as made are where the walk starts: never undone past (the film gone, nothing left to key)
  const made = commits.stacks(ctx.project).done.length;
  const read = (name: string) => fs.readFileSync(path.join(dir, 'compositions', name + '.json'), 'utf8');
  /** The project's compositions now, by name. */
  const names = () =>
    fs
      .readdirSync(path.join(dir, 'compositions'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .sort();
  /** The files under media/, as paths in the project (media/…), sorted. */
  const mediaFiles = () =>
    (fs.readdirSync(path.join(dir, 'media'), { recursive: true }) as string[])
      .map((f) => 'media/' + f.split(path.sep).join('/'))
      .filter((f) => fs.statSync(path.join(dir, f)).isFile())
      .sort();
  const table = () => {
    const f = path.join(dir, 'library', 'media.json');
    return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')) as State['table']) : {};
  };
  return {
    dir,
    ctx,
    read,
    names,
    mediaFiles,
    /** Every file the keys read, as one string: equal files, equal project. The compositions by name, the media table,
     * and each media file by its path, size and age, as a key reads it (ops/frame-keys.ts stamp). */
    files: () =>
      [
        ...names().map((n) => n + '\n' + read(n)),
        JSON.stringify(table()),
        ...mediaFiles().map((f) => {
          const st = fs.statSync(path.join(dir, f));
          return `${f}=${st.size}-${Math.round(st.mtimeMs)}`;
        }),
      ].join('\0'),
    /** Picks and runs one random enabled operation; a refused one throws, labelled. */
    async step(r: Rand, i: number): Promise<{ operation: Operation; element?: Layer; step: Step; label: string }> {
      // Read after the last step's keys were checked: listing what is missing finds a file moved by hand again, which
      // can rewrite a composition and so empty what there is to redo. So the history is read after it.
      const missing = ((await registry.run('missing_media', {}, ctx)) as { src: string }[]).map((m) => m.src);
      const history = (await registry.run('undo_state', {}, ctx)) as { undo: unknown; redo: unknown };
      const s: State = {
        docs: Object.fromEntries(names().map((n) => [n, JSON.parse(read(n)) as Doc])),
        table: table(),
        files: mediaFiles(),
        missing,
        variants,
        undoable: history.undo && commits.stacks(ctx.project).done.length > made ? 1 : 0,
        redoable: history.redo ? 1 : 0,
      };
      const next = nextStep(s, r);
      const { operation, element, step } = next;
      const label = `step ${i} ${operation.category}.${operation.name}${element ? ' on ' + element.id : ''}: ${JSON.stringify(step.input, (k, v) => (k === 'data' ? `<${String(v).length} base64>` : v))}`;
      try {
        if (step.op === OUTSIDE) outside(dir, step.input as Outside);
        else await registry.run(step.op, step.input, ctx);
      } catch (e) {
        throw new Error(`${label} was refused: ${(e as Error).message}`, { cause: e });
      }
      return { ...next, label };
    },
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

/** A change made to the project's files outside MOGA, as a person does in Finder or a sync tool does. */
function outside(dir: string, o: Outside) {
  const from = path.join(dir, o.from);
  if (o.to === null) fs.rmSync(from);
  else {
    fs.mkdirSync(path.dirname(path.join(dir, o.to)), { recursive: true });
    fs.renameSync(from, path.join(dir, o.to));
  }
}
