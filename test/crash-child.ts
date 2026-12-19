// A child process for test/crash-recovery.test.ts: one MOGA process on a project, as the Studio's server or an agent's
// MCP server is. `run <dir> <op> <input.json>` runs one operation and prints its answer; `look <dir>` is a process
// starting again on the project and printing what a person or a sync copy would read from it.
import fs from 'node:fs';
import path from 'node:path';

const [mode, dir, op, inputFile] = process.argv.slice(2);
const { createContext } = await import('../ops/context.ts');
const { registry } = await import('../ops/registry.ts');
const history = await import('../ops/history.ts');
const out = (v: unknown) => process.stdout.write(JSON.stringify(v) + '\n');

if (mode === 'run') {
  const ctx = createContext(dir!);
  try {
    const r = await registry.run(op!, JSON.parse(fs.readFileSync(inputFile!, 'utf8')), ctx);
    out({ ok: true, result: r && typeof r === 'object' ? Object.keys(r) : r });
  } catch (e) {
    out({ ok: false, error: (e as Error).message, code: (e as { code?: string }).code });
  }
} else if (mode === 'look') {
  // a test that is not measuring the wait for a crashed process's lock takes it as left at once
  if (process.env.MOGA_LOCK_STALE_MS) history.lockTiming.staleMs = Number(process.env.MOGA_LOCK_STALE_MS);
  if (process.env.MOGA_LOCK_BEAT_MS) history.lockTiming.beatMs = Number(process.env.MOGA_LOCK_BEAT_MS);
  const t0 = Date.now();
  // the first operation after a start: any recovery runs under the project's lock first
  await history.recoverIfPending(dir!);
  const ctx = createContext(dir!);
  const left: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tmp$|\.moga-tmp$/.test(e.name)) left.push(path.relative(dir!, p));
    }
  };
  walk(dir!);
  const before = history.commits(ctx.project).map((c) => ({ op: c.op, author: c.author.kind, files: c.changes.map((x) => x.path) }));
  const lockHeld = fs.existsSync(path.join(dir!, 'history', 'lock'));
  let undo: unknown;
  let undoError: string | undefined;
  try {
    undo = await history.exclusive(ctx.project, () => history.undoState(ctx.project));
  } catch (e) {
    undoError = (e as Error).message;
  }
  out({ left, commits: before, lockHeld, undo, undoError, ms: Date.now() - t0 });
}
