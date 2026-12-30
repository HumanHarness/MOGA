// One run of moga-gpu (ops/engine-run.ts): it is over once both outputs end with the done line, with the engine still on
// its way out (#3027) or a process it started still holding its pipes (CEF's, #2336); every other end waits for the
// pipes as before. The engine
// here is a Node script, so this runs on Windows too; the last test asks the real one for the line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { engineBinary } from '../ops/engine-render.ts';
import { DONE, runEngine } from '../ops/engine-run.ts';

const HELD_MS = 3000;
/** An engine that starts a process holding its pipes for HELD_MS, then runs `body`. */
const engine = (body: string) => [
  '-e',
  `const { spawn } = require('node:child_process');
const { writeSync } = require('node:fs');
const out = (s) => writeSync(1, s), err = (s) => writeSync(2, s);
spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${HELD_MS})'], { stdio: ['ignore', 'inherit', 'inherit'], detached: true, windowsHide: true }).unref();
${body}`,
];
const run = async (body: string, signal?: AbortSignal) => {
  const t = Date.now();
  const r = await runEngine(process.execPath, engine(body), process.env, signal);
  return { ...r, ms: Date.now() - t };
};

test('a run is over once both outputs end with the done line, whatever still holds its pipes', async () => {
  const r = await run(`out('film.mp4: 12 frames\\n'); err('moga-gpu: note\\n'); out('moga-gpu: done\\n'); err('moga-gpu: done\\n');`);
  assert.deepEqual([r.code, r.out, r.err], [0, 'film.mp4: 12 frames\n', 'moga-gpu: note\n']);
  assert.ok(r.ms < HELD_MS, `${r.ms} ms`);
});

// Windows can take minutes to end a process with the cores busy
test('a run is over with the engine still on its way out, however that ends', async () => {
  for (const code of [0, 1]) {
    const r = await run(`out('film\\n'); out('moga-gpu: done\\n'); err('moga-gpu: done\\n'); setTimeout(() => process.exit(${code}), ${HELD_MS});`);
    assert.deepEqual([r.code, r.out, r.err], [0, 'film\n', '']);
    assert.ok(r.ms < HELD_MS, `${r.ms} ms`);
  }
});

test('the done line may come in pieces', async () => {
  const r = await run(`out('film\\nmoga-gpu: d'); err('moga-g'); setTimeout(() => { out('one\\n'); err('pu: done\\n'); }, 200);`);
  assert.deepEqual([r.code, r.out, r.err], [0, 'film\n', '']);
  assert.ok(r.ms < HELD_MS, `${r.ms} ms`);
});

// it has no exit code then: taken for one that went well, the caller only finds its files missing (#2379)
test('an engine that crashes failed, and is said to have', { skip: process.platform === 'win32' }, async () => {
  const r = await run(`err('moga-gpu: drawing'); process.kill(process.pid, 'SIGSEGV');`);
  assert.notEqual(r.code, 0);
  assert.match(r.err, /^moga-gpu: drawing\n.*SIGSEGV$/);
});

for (const [what, body, code] of [
  ['an engine without the line', `out('film\\n');`, 0],
  ['the line on one output only', `out('film\\n'); err('moga-gpu: done\\n');`, 0],
  ['a failure before the line', `out('film\\n'); err('moga-gpu: lost\\n'); process.exitCode = 1;`, 1],
] as const)
  test(`${what} waits for the pipes`, async () => {
    const r = await run(body);
    assert.equal(r.code, code);
    assert.ok(r.ms >= HELD_MS - 100, `${r.ms} ms`);
  });

test('how far an encode is goes to the caller as it is said, and is not part of what it wrote', async () => {
  const seen: number[] = [];
  let left = 0;
  const body = `err('moga-gpu: note\\nmoga-gpu: enc'); setTimeout(() => { err('oded 7\\n'); setTimeout(() => { err('moga-gpu: encoded 12\\nmoga-gpu: lost\\n'); process.exitCode = 1; }, 300); }, 300);`;
  const r = await runEngine(process.execPath, engine(body), process.env, undefined, {
    frame: (done) => {
      seen.push(done);
      left ||= Date.now();
    },
  });
  assert.deepEqual([seen, r.err], [[7, 12], 'moga-gpu: note\nmoga-gpu: lost\n']);
  assert.ok(Date.now() - left >= 200, 'said only at the end');
});

test('a failure says what it wrote', async () => {
  const r = await run(`err('moga-gpu: no such film\\n'); process.exitCode = 1;`);
  assert.deepEqual([r.code, r.err], [1, 'moga-gpu: no such film\n']);
});

test('a cancelled run is refused with the reason once the engine is gone, whatever still holds its pipes', async () => {
  const stop = new AbortController();
  let cancelled = 0;
  setTimeout(() => {
    cancelled = Date.now();
    stop.abort(new Error('cancelled'));
  }, 300);
  await assert.rejects(run('setInterval(() => {}, 1000);', stop.signal), /cancelled/);
  assert.ok(Date.now() - cancelled < HELD_MS / 2, `${Date.now() - cancelled} ms after the cancel`);
});

test(
  'moga-gpu ends both outputs with the line when asked, and says nothing of it otherwise',
  { skip: !fs.existsSync(engineBinary()) && 'needs moga-gpu built' },
  (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-done-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const spec = path.join(dir, 'mix.json');
    fs.writeFileSync(spec, JSON.stringify({ sounds: [], from: 0, len: 1, master: {} }));
    const mix = (env: NodeJS.ProcessEnv) => {
      const r = spawnSync(engineBinary(), ['--mix', spec, path.join(dir, 'mix.f32')], { encoding: 'utf8', env: { ...process.env, ...env } });
      assert.equal(r.status, 0, r.stderr);
      return [r.stdout, r.stderr].map((s) => s.trimEnd().split('\n').at(-1));
    };
    assert.deepEqual(mix({ MOGA_DONE: '1' }), [DONE, DONE]);
    assert.ok(!mix({ MOGA_DONE: undefined }).includes(DONE));
  },
);
