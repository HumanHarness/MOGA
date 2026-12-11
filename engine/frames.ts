// Writes a composition's display lists (engine/display-list.ts), one JSON frame per line, and the faces the engine
// needs (faces.json), for engine/target/release/moga-gpu to draw.
//
//   node engine/frames.ts <project> <composition> --frames 0,30,60 | --from 0 --to 89 [--theme light] [--out dir]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { Project } from '../ops/project.ts';
import { displayList } from './display-list.ts';
import { writeFaces } from './fonts.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    frames: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    theme: { type: 'string' },
    out: { type: 'string', default: 'engine/out' },
  },
});
const [dir, composition] = positionals;
if (!dir || !composition) throw new Error('usage: node engine/frames.ts <project> <composition> --frames 0,30 | --from 0 --to 89');
const c = new Project(dir).compiled({ composition });
const ns = values.frames
  ? values.frames.split(',').map(Number)
  : Array.from(
      {
        length: Number(values.to ?? c.frames - 1) - Number(values.from ?? 0) + 1,
      },
      (_, i) => Number(values.from ?? 0) + i,
    );
const out = path.resolve(values.out!);
fs.mkdirSync(out, { recursive: true });
const lines = ns.map((n) => displayList(c, n, values.theme));
fs.writeFileSync(path.join(out, 'frames.jsonl'), lines.map((f) => JSON.stringify(f)).join('\n') + '\n');
const faces = writeFaces(path.join(out, 'fonts'));
const missing = new Map<string, string>();
for (const f of lines) for (const u of f.unsupported) missing.set(`${u.id}: ${u.why}`, u.why);
console.log(
  JSON.stringify(
    {
      frames: lines.length,
      size: [c.meta.width, c.meta.height],
      list: path.join(out, 'frames.jsonl'),
      faces,
      unsupported: [...missing.keys()],
    },
    null,
    2,
  ),
);
