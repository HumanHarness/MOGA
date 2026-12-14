// Input search only. Resource counters are meaningful even on a software adapter.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { MAX_SEED, type Slots } from './cases.ts';
import { check, integer } from './verify.ts';

const usage = `node engine/ax/search.ts [--seed N] [--budget N] [--out DIR]
Search equivalent 4K pairs for jumps in offscreen clear pixels. Defaults to seed 1 and at most
18 pairs including reduction. Exit 0 for matching pixels, 1 for mismatch and 2 for an incomplete run.
Replay a report's best.replay or reduced.replay via node engine/ax/verify.ts --replay FILE.`;

type Result = ReturnType<typeof check>;
type Trial = { input: Slots; result: Result; extraPixels: number | null; replay: string };

type Report = {
  status: Result['status'] | 'error';
  dir: string;
  seed: number;
  budget: number;
  trials: Trial[];
  best?: Trial;
  reduced?: Trial;
  failedCase?: string;
  error?: string;
};

export function search(seed: number, budget: number, dir: string, draw: (input: Slots, dir: string) => Result = check): Report {
  const trials: Trial[] = [];
  let best: Trial | undefined, reduced: Trial | undefined;
  let status: Result['status'] = 'pass';
  let failedCase: string | undefined;

  function probe(input: Slots): Trial {
    failedCase = path.join(dir, String(trials.length));
    const result = draw(input, failedCase);
    const adapter = trials[0]?.result.adapter;
    if (adapter && (adapter.name !== result.adapter.name || adapter.backend !== result.adapter.backend)) throw new Error('Adapter changed during search');
    const extraPixels = result.status === 'mismatch' ? null : result.clearPixels[1] - result.clearPixels[0];
    const trial = { input, result, extraPixels, replay: path.join(failedCase, 'case.json') };
    trials.push(trial);
    if (input.cards > 1 && extraPixels !== null && extraPixels > (best?.extraPixels ?? 0)) best = trial;
    if (result.status !== 'pass') status = result.status;
    return trial;
  }

  // The panel, bar and cards all have the same depth. When only the frame and one
  // offscreen texture remain, try smaller bars. Otherwise seek the transition above.
  function explore() {
    const room = () => trials.length < budget - (best?.result.status === 'warning' ? 2 : 0);
    for (let i = 0; i < 4 && room(); i++) {
      const height = 56 + 64 * ((seed + i + 1) % 4);
      let low = 4,
        high = 15;
      while (low <= high && room()) {
        // Leave room for the box fringe and transparent border at a 64 px boundary.
        const bucket = Math.ceil((low + high) / 2);
        const width = 64 * bucket - 4;
        let trial = probe({ family: 'slots', width, height, cards: 2 + ((seed >>> 2) % 7) });
        if (trial.result.status === 'mismatch') return;
        if (trial.result.status === 'warning') {
          // Keep growing a discovered jump only while the extra work increases.
          while (room() && trial.input.cards < 28) {
            const next = probe({ ...trial.input, cards: Math.min(28, trial.input.cards * 2) });
            if (next.result.status === 'mismatch') return;
            if (next.result.status !== 'warning' || next.extraPixels! <= trial.extraPixels!) break;
            trial = next;
          }
          break;
        }
        if (trial.result.textureCount[0] <= 2) high = bucket - 1;
        else low = bucket + 1;
      }
    }
    // Keep the maximum intact. A smaller witness must warn twice on fresh draws.
    if (best?.result.status === 'warning' && trials.length + 2 <= budget) {
      const input = { ...best.input, cards: 1 };
      const small = probe(input);
      if (small.result.status !== 'warning') return;
      const again = probe(input);
      if (again.result.status === 'mismatch') return;
      if (again.result.status !== 'warning' || again.extraPixels !== small.extraPixels) throw new Error('Reduced warning did not reproduce');
      reduced = again;
    }
  }

  try {
    explore();
    return { status, dir, seed, budget, trials, best, reduced };
  } catch (error) {
    return { status: 'error', dir, seed, budget, trials, best, failedCase, error: error instanceof Error ? error.message : String(error) };
  }
}

export function runSearch(args: string[]) {
  const { values } = parseArgs({
    args,
    options: { seed: { type: 'string' }, budget: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (values.help) {
    console.log(usage);
    return 0;
  }
  const seed = integer(values.seed, 1, MAX_SEED);
  const budget = integer(values.budget, 18, 40, 1);
  const base = path.resolve(values.out ?? path.join(import.meta.dirname, '../../out/gpu-search'));
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, 'run-'));
  const report = search(seed, budget, dir);
  fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
  return report.status === 'error' ? 2 : report.status === 'mismatch' ? 1 : 0;
}

if (import.meta.main) {
  try {
    process.exitCode = runSearch(process.argv.slice(2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'error', error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 2;
  }
}
