// Node's per-process summary names the actual entry file even when a helper registered the test.
import fs from 'node:fs';
import path from 'node:path';
import type { TestEvent } from 'node:test/reporters';

export default async function* report(events: AsyncIterable<TestEvent>) {
  for await (const event of events) {
    if (event.type !== 'test:summary') continue;
    const { file, success } = event.data;
    // Stream one record for each completed file. The final summary closes the report.
    yield JSON.stringify(file ? [path.relative(process.cwd(), file).split(path.sep).join('/'), success] : null) + '\n';
  }
}

/** A slow suite gets more time only while files finish, and at most three windows in all. */
export function remaining(start: number, now: number, lastFile: number, limit: number) {
  return Math.min(start + 3 * limit, lastFile + limit) - now;
}

// --test-force-exit can truncate a child's events even on exit 0. Require a successful
// summary for each entry. On a failed process with incomplete evidence retry the entire list.
export function retryFiles(report: string, entries: string[], code: number): string[] {
  try {
    const lines = fs.readFileSync(report, 'utf8').trimEnd().split('\n');
    if (lines.pop() !== 'null') return entries;
    const files = new Map<string, boolean>();
    for (const line of lines) {
      const row = JSON.parse(line);
      if (!Array.isArray(row) || row.length !== 2 || !entries.includes(row[0]) || files.has(row[0]) || typeof row[1] !== 'boolean') return entries;
      files.set(row[0], row[1]);
    }
    const pending = entries.filter((f) => !files.get(f));
    if (code !== 0 && (!pending.length || files.size !== entries.length)) return entries;
    return pending;
  } catch {
    return entries;
  }
}
