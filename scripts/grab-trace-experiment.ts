// Diagnostic only (#1536), not for merge: renders motion, transitions and tobs N times each from a fresh copy (no frame
// cache), with the frame grabber's trace on. Run: DEBUG=pw:browser node scratch-grab-trace.ts [rounds] 2> out/grab-trace/chromium.log
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const rounds = Number(process.argv[2] || 5);
const out = path.resolve('out/grab-trace');
fs.mkdirSync(out, { recursive: true });
const films = (process.env.FILMS || 'motion/showcase,transitions/showcase,tobs/teaser').split(',').map((f) => f.split('/'));
for (let r = 0; r < rounds; r++)
  for (const [ex, comp] of films) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `grab-${ex}-`));
    fs.cpSync(path.resolve(import.meta.dirname, '../examples', ex), dir, { recursive: true });
    const t = Date.now();
    const p = spawnSync(
      process.execPath,
      [path.resolve(import.meta.dirname, '../cli/moga.ts'), '--project', dir, 'render', '--composition', comp, '--out', path.join(dir, 'out.mp4')],
      {
        env: { ...process.env, MOGA_GRAB_TRACE: out, MOGA_GRAB_ANSWER_MS: process.env.MOGA_GRAB_ANSWER_MS || '30000' },
        stdio: ['ignore', 'pipe', 'inherit'],
      },
    );
    const line = `${new Date(t).toISOString()} round ${r} ${ex}/${comp}: exit ${p.status} in ${((Date.now() - t) / 1000).toFixed(1)} s`;
    console.log(line);
    fs.appendFileSync(path.join(out, 'runs.txt'), line + '\n');
    fs.rmSync(dir, { recursive: true, force: true });
  }
