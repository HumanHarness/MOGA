// Node's per-process summary names the actual entry file even when a helper registered the test.
import fs from 'node:fs';
import path from 'node:path';
import type { TestEvent } from 'node:test/reporters';

const TICK = '1';

export default async function* report(events: AsyncIterable<TestEvent>) {
  for await (const event of events) {
    // A test that finished, in whichever file: it only moves the report's time on (remaining, below). Said as it
    // happens, where a file's summary waits for the whole file: the key walk is one file of many minutes.
    if (event.type === 'test:complete') yield TICK + '\n';
    if (event.type !== 'test:summary') continue;
    const { file, success } = event.data;
    // Stream one record for each completed file. The final summary closes the report.
    yield JSON.stringify(file ? [path.relative(process.cwd(), file).split(path.sep).join('/'), success] : null) + '\n';
  }
}

/** A slow suite gets more time only while its tests finish, and at most three windows in all. */
export function remaining(start: number, now: number, lastTest: number, limit: number) {
  return Math.min(start + 3 * limit, lastTest + limit) - now;
}

// --test-force-exit can truncate a child's events even on exit 0. Require a successful
// summary for each entry. A file that failed explains a failed process: run it and those without a summary again, and
// keep what passed. With no such file any of them may have failed it, so retry the entire list.
export function retryPlan(report: string, entries: string[], code: number) {
  const fallback = { pending: entries, drain: code === 0 ? entries : [] };
  try {
    const lines = fs
      .readFileSync(report, 'utf8')
      .trimEnd()
      .split('\n')
      .filter((line) => line !== TICK);
    if (lines.pop() !== 'null') return fallback;
    const files = new Map<string, boolean>();
    for (const line of lines) {
      const row = JSON.parse(line);
      if (!Array.isArray(row) || row.length !== 2 || !entries.includes(row[0]) || files.has(row[0]) || typeof row[1] !== 'boolean') return fallback;
      files.set(row[0], row[1]);
    }
    const pending = entries.filter((f) => !files.get(f));
    if (code === 0) return { pending, drain: pending };
    if (!pending.length) return fallback;
    const drain = entries.filter((f) => !files.has(f));
    return { pending: drain.length === pending.length ? entries : pending, drain };
  } catch {
    return fallback;
  }
}

export function retryBatches(plan: ReturnType<typeof retryPlan>, flags: string[]) {
  const { pending, drain } = plan;
  return [
    { files: pending.filter((f) => !drain.includes(f)), flags },
    { files: drain, flags: flags.filter((flag) => flag !== '--test-force-exit') },
  ].filter((batch) => batch.files.length);
}
