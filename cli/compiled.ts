// The code V8 compiled of a packaged MOGA, kept between starts by Node's own compile cache in <home>/compiled/<build>
// (#2788). Compiling it was about a third of a start.
// A build is known by its first file, which names its other files by their content, and by where it is, since Node finds
// its entries by path. Each build has a folder of its own (about 4 MB), and a new one leaves the KEEP made last.
// All of it can go at any time: Node checks each entry against the code and compiles what it does not find.
import crypto from 'node:crypto';
import fs from 'node:fs';
import module from 'node:module';
import path from 'node:path';
import { home } from '../ops/home.ts';

/** Builds whose compiled code stays: the app's, one from npm, and the one an update replaced. */
const KEEP = 3;
/** A serve writes what it compiled this long after it starts, with a project opened by then, and not only as it ends:
 * it lives for days, and may be stopped without a word. */
const WRITE_AFTER_MS = 20_000;

/** Keeps the compiled code of the build that `program` starts. A home that cannot be written keeps none. */
export function keepCompiled(program: string): void {
  const all = path.join(home(), 'compiled');
  const build = crypto.createHash('sha256').update(program).update('\0').update(fs.readFileSync(program)).digest('hex').slice(0, 16);
  const dir = path.join(all, build);
  const fresh = !fs.existsSync(dir);
  module.enableCompileCache(dir);
  if (!fresh) return;
  prune(all, build);
  setTimeout(() => module.flushCompileCache(), WRITE_AFTER_MS).unref();
}

function prune(all: string, but: string) {
  try {
    const others = fs
      .readdirSync(all)
      .filter((name) => name !== but)
      .map((name) => ({ dir: path.join(all, name), made: fs.statSync(path.join(all, name)).birthtimeMs }))
      .sort((a, b) => b.made - a.made);
    for (const { dir } of others.slice(KEEP - 1)) fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // another MOGA prunes too, or has a file open: the next new build tries again
  }
}
