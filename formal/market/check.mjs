import { execFileSync } from 'node:child_process';
import { check } from '../tlc.mjs';

for (const seed of process.env.SEED ? [process.env.SEED] : ['2296', '2293']) {
  execFileSync(process.execPath, ['--test', 'formal/market/review.mjs'], {
    cwd: new URL('../../', import.meta.url),
    env: { ...process.env, SEED: seed, MOGA_FILE_MANAGER: 'off', MOGA_NSH_HOOK: 'off' },
    stdio: 'inherit',
  });
}
check(
  import.meta.dirname,
  'MarketStage',
  {
    Released: 'pass',
    Current: ['Current'],
    Stopped: ['Stopped'],
    LateHtml: ['NoLateWrite'],
    Guarded: 'pass',
  },
  [{ module: 'LayerOpen', expect: { Open: 'pass', ZeroVisible: ['ZeroVisible'], SameVersion: ['SameVersion'] } }],
);
