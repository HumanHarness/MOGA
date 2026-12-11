// The project the monkey acts on (test/monkey.test.ts keys, test/monkey-pixels.test.ts pixels): the documents in
// test/monkey/fixture.ts. Its operations run through the real registry, as the Studio and agents run them; they make,
// rename and delete compositions, so the project's compositions are read from its folder each time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Doc } from '../../core/types.ts';
import { createContext } from '../../ops/context.ts';
import { registry } from '../../ops/registry.ts';
import { child, film, other } from './fixture.ts';
import { nextStep, ROOT, type Operation, type Rand, type State, type Step } from './catalogue.ts';
import type { Layer } from '../../core/types.ts';

export function random(seed: number): Rand {
  return () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
}

/** A new project holding the fixture; `clip` is the video's bytes or the file to copy (once: a file replaced in place
 * renders again, ops/frame-keys.ts). */
export async function monkeyProject(clip: string | Buffer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-monkey-'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'monkey' }));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.mkdirSync(path.join(dir, 'media'));
  const to = path.join(dir, 'media', 'clip.mp4');
  if (typeof clip === 'string') fs.copyFileSync(clip, to);
  else fs.writeFileSync(to, clip);
  const ctx = createContext(dir);
  await registry.run('put_composition', { name: 'child', composition: child }, ctx);
  await registry.run('put_composition', { name: 'other', composition: other }, ctx);
  await registry.run('put_composition', { name: ROOT, composition: film }, ctx);
  const read = (name: string) => fs.readFileSync(path.join(dir, 'compositions', name + '.json'), 'utf8');
  /** The project's compositions now, by name. */
  const names = () =>
    fs
      .readdirSync(path.join(dir, 'compositions'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .sort();
  // Monkey changes on the undo stack, and undone ones that redo can put back.
  let undoable = 0,
    redoable = 0;
  return {
    dir,
    ctx,
    read,
    names,
    /** Every file the keys read (the compositions, by name, and the media table), as one string: equal files, equal
     * project. */
    files: () => [...names().map((n) => n + '\n' + read(n)), fs.readFileSync(path.join(dir, 'library', 'media.json'), 'utf8')].join('\0'),
    /** Picks and runs one random enabled operation; a refused one throws, labelled. */
    async step(r: Rand, i: number): Promise<{ operation: Operation; element?: Layer; step: Step; label: string }> {
      const s: State = { docs: Object.fromEntries(names().map((n) => [n, JSON.parse(read(n)) as Doc])), undoable, redoable };
      const next = nextStep(s, r);
      const { operation, element, step } = next;
      const label = `step ${i} ${operation.category}.${operation.name}${element ? ' on ' + element.id : ''}: ${JSON.stringify(step.input)}`;
      try {
        await registry.run(step.op, step.input, ctx);
      } catch (e) {
        throw new Error(`${label} was refused: ${(e as Error).message}`, { cause: e });
      }
      if (operation.name === 'undo') {
        undoable--;
        redoable++;
      } else if (operation.name === 'redo') {
        undoable++;
        redoable--;
      } else {
        undoable++;
        redoable = 0;
      }
      return { ...next, label };
    },
    remove: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}
