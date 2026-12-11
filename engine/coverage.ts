// How much of a set of projects the engine draws today: every composition of each project, sampled at a few frames,
// each element counted once with the first reason the engine gave for leaving it out (engine/display-list.ts).
//
//   node engine/coverage.ts examples/*
//
// Each project is read from a copy: opening a project writes back what it reads (media ids, the library).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Project } from '../ops/project.ts';
import { displayList } from './display-list.ts';

const why = new Map<string, number>();
let drawn = 0,
  left = 0;
for (const dir of process.argv.slice(2)) {
  const comps = path.join(dir, 'compositions');
  if (!fs.existsSync(path.join(dir, 'moga.json')) || !fs.existsSync(comps)) continue;
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-coverage-'));
  fs.cpSync(dir, copy, { recursive: true });
  const project = new Project(copy);
  for (const f of fs.readdirSync(comps).filter((f) => f.endsWith('.json'))) {
    const composition = f.slice(0, -5);
    let c;
    try {
      c = project.compiled({ composition });
    } catch {
      continue;
    }
    const seen = new Map<string, string | null>();
    for (let k = 0; k < 8; k++) {
      const frame = displayList(c, Math.floor(((c.frames - 1) * k) / 7));
      const out = new Map(frame.unsupported.map((u) => [u.id, u.why]));
      for (const it of frame.items) if ('id' in it && !seen.has(it.id)) seen.set(it.id, out.get(it.id) ?? null);
      for (const [id, w] of out) if (!seen.has(id) || seen.get(id) === null) seen.set(id, w);
    }
    for (const w of seen.values()) {
      if (w === null) drawn++;
      else {
        left++;
        const key = w.replace(/^(transition|font) .*/, '$1');
        why.set(key, (why.get(key) ?? 0) + 1);
      }
    }
  }
}
console.log(
  JSON.stringify(
    {
      drawn,
      left,
      why: Object.fromEntries([...why].sort((a, b) => b[1] - a[1])),
    },
    null,
    2,
  ),
);
