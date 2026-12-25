// Loaded with `node --import` into the MOGA processes a test starts: ends the home's serve in the middle of what it
// writes, as a crash does. The test arms it with a file, $MOGA_KILL_AT, that holds how many more writes the serve
// makes; it fires once, so the serve that comes next lives (fault-fs.ts fires in every process that loads it).
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { lockTiming } from '../ops/history-lock.ts';

// a dead serve's lock on the project is taken over after two missed beats, 10 s
lockTiming.beatMs = 100;

const armed = process.env.MOGA_KILL_AT;
if (armed && process.argv[2] === 'serve') {
  const { writeFileSync, renameSync, appendFileSync, rmSync, readFileSync } = fs;
  const step = () => {
    let left: number;
    try {
      left = Number(readFileSync(armed, 'utf8'));
    } catch {
      return; // not armed
    }
    if (left > 0) return writeFileSync(armed, String(left - 1));
    rmSync(armed);
    process.kill(process.pid, 'SIGKILL');
    // a signal is not delivered at once everywhere: never run on
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10_000);
  };
  const before = <A extends unknown[], R>(f: (...a: A) => R) =>
    function (this: unknown, ...a: A): R {
      step();
      return f.apply(this, a);
    };
  Object.assign(fs, { writeFileSync: before(writeFileSync), renameSync: before(renameSync), appendFileSync: before(appendFileSync), rmSync: before(rmSync) });
  syncBuiltinESMExports();
}
