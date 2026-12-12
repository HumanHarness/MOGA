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
const project = new Project(dir);
const c = project.compiled({ composition });
const lang = project.config.lang ?? 'zh';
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
const t0 = performance.now();
const lines = ns.map((n) => displayList(c, n, values.theme, lang));
// what sampling costs in JS per frame, the part of a frame the stage also spends before it draws
const sampleMs = (performance.now() - t0) / Math.max(1, lines.length);
// line by line: a long run of a big composition is more than one string can hold
const fd = fs.openSync(path.join(out, 'frames.jsonl'), 'w');
for (const f of lines) fs.writeSync(fd, JSON.stringify(f) + '\n');
fs.closeSync(fd);
// the characters the frames draw (groups nest their items), so only the subsets they use are written
const chars = new Set<string>();
const collect = (items: unknown[]) => {
  for (const it of items as { kind: string; text?: string; items?: unknown[] }[]) {
    if (it.text) for (const ch of it.text) chars.add(ch);
    if (it.items) collect(it.items);
  }
};
for (const f of lines) collect(f.items);
const text = [...chars].join('');
const faces = writeFaces(path.join(out, 'fonts'), text);
const missing = new Map<string, string>();
for (const f of lines) for (const u of f.unsupported) missing.set(`${u.id}: ${u.why}`, u.why);
console.log(
  JSON.stringify(
    {
      frames: lines.length,
      sampleMs: +sampleMs.toFixed(3),
      size: [c.meta.width, c.meta.height],
      list: path.join(out, 'frames.jsonl'),
      faces,
      unsupported: [...missing.keys()],
    },
    null,
    2,
  ),
);
