// The project the monkey acts on (test/monkey.test.ts keys, test/monkey-pixels.test.ts pixels): a film with a shape, a
// text, a nested composition and a video, and the nested composition with a moving shape and a text. Its operations
// run through the real registry, as the Studio and agents run them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Doc } from '../../core/types.ts';
import { createContext } from '../../ops/context.ts';
import { registry } from '../../ops/registry.ts';
import { nextStep, type Operation, type Rand, type State, type Step } from './catalogue.ts';
import type { Layer } from '../../core/types.ts';

export function random(seed: number): Rand {
  return () => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
}

const meta = { width: 96, height: 64, fps: 4, duration: 3, background: '#ffffff' };
export const child: Doc = {
  version: 2,
  meta: { ...meta, duration: 4, background: 'transparent' },
  elements: [
    { id: 'dot', type: 'shape', props: { x: 20, y: 20, w: 8, h: 8, fill: '#ff0000' }, anim: [{ prop: 'x', at: 0, from: 10, to: 80, ease: 'linear', dur: 4 }] },
    { id: 'word', type: 'text', start: 1, end: 3, props: { x: 40, y: 40, text: 'A', fontSize: 10, color: '#000000' } },
  ],
};
export const film: Doc = {
  version: 2,
  meta,
  elements: [
    { id: 'box', type: 'shape', props: { x: 32, y: 32, w: 20, h: 12, fill: '#ffc600' } },
    { id: 'label', type: 'text', start: 0.5, end: 2.5, props: { x: 48, y: 50, text: 'Hi', fontSize: 12, color: '#000000' } },
    { id: 'inner', type: 'composition', start: 0, end: 2, props: { composition: 'child', x: 60, y: 30, w: 48, h: 32, in: 1 } },
    { id: 'clip', type: 'video', start: 1, end: 3, props: { src: '/media/clip.mp4', x: 20, y: 44, w: 32, h: 18, in: 0.5 } },
  ],
};
export const COMPOSITIONS = ['film', 'child'] as const;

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
  await registry.run('put_composition', { name: 'film', composition: film }, ctx);
  const read = (name: string) => fs.readFileSync(path.join(dir, 'compositions', name + '.json'), 'utf8');
  // Monkey changes on the undo stack, and undone ones that redo can put back.
  let undoable = 0,
    redoable = 0;
  return {
    dir,
    ctx,
    read,
    /** Every file the keys read (the compositions and the media table), as one string: equal files, equal project. */
    files: () => [...COMPOSITIONS.map(read), fs.readFileSync(path.join(dir, 'library', 'media.json'), 'utf8')].join('\0'),
    /** Picks and runs one random enabled operation; a refused one throws, labelled. */
    async step(r: Rand, i: number): Promise<{ operation: Operation; element?: Layer; step: Step; label: string }> {
      const s: State = { docs: { film: JSON.parse(read('film')), child: JSON.parse(read('child')) }, undoable, redoable };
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
