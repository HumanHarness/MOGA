// Where the processes of a computer say what they hold (ops/memory-folder.ts, #3272): whatever those that start together
// find, they end in one folder, and each sees what every other says. Real processes, as the races are between them; the
// engine's is tested in engine/src/memory/device/folder.rs.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const LEDGER = new URL('../ops/memory-ledger.ts', import.meta.url).href;
/** Says it holds something, then how many others it sees once told that all have said so, and leaves when told. */
const HOLDS = `
const { holdingNow, others } = await import(${JSON.stringify(LEDGER)});
process.stdin.setEncoding('utf8');
console.log('up');
process.stdin.on('data', (say) => {
  if (say === 'go') { holdingNow(64); console.log('said'); }
  if (say === 'look') console.log(String(others().length));
  if (say === 'end') process.exit(0);
});`;
const linux = process.platform === 'linux';

test('processes that start together find each other, whatever was there', { timeout: 120_000 }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-memory-folder-'));
  const memory = path.join(home, 'memory');
  const ended = spawnSync(process.execPath, ['-e', '']).pid;
  const before = {
    nothing: () => {},
    'an earlier version’s folder': () => {
      fs.rmSync(memory, { recursive: true, force: true });
      fs.mkdirSync(path.join(memory, 'gpu'), { recursive: true });
      for (const sub of ['', 'gpu']) fs.writeFileSync(path.join(memory, sub, `${ended}.json`), '{}');
    },
    // all of them have left, or the computer was restarted
    'a link to a folder that went': () => {},
  };
  for (const [what, set] of Object.entries(before)) {
    set();
    const all = Array.from({ length: 6 }, () => {
      const p = spawn(process.execPath, ['--input-type=module', '-e', HOLDS], { env: { ...process.env, MOGA_HOME: home }, stdio: ['pipe', 'pipe', 'inherit'] });
      return { p, next: () => new Promise<string>((got) => p.stdout.once('data', (d) => got(String(d).trim()))) };
    });
    const each = async (say: string) => {
      const answers = all.map((c) => c.next());
      for (const c of all) c.p.stdin.write(say);
      return Promise.all(answers);
    };
    await Promise.all(all.map((c) => c.next()));
    await each('go');
    assert.deepEqual(
      await each('look'),
      all.map(() => '5'),
      what,
    );
    const at = linux && fs.readlinkSync(memory);
    if (at) assert.match(at, /^\/dev\/shm\//, what);
    await Promise.all(
      all.map(({ p }) => {
        const left = new Promise((gone) => p.once('exit', gone));
        p.stdin.write('end');
        return left;
      }),
    );
    if (at) assert.ok(!fs.existsSync(at), what);
  }
  fs.rmSync(home, { recursive: true });
});
