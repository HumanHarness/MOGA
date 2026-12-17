import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';

/** A local OpenRouter key for benchmarks shared across this checkout's worktrees.
 * Read only that setting. Do not add it to the environment inherited by agent tools. */
export function benchKey(name: string): string {
  if (process.env[name] || name !== 'OPENROUTER_API_KEY') return process.env[name] ?? '';
  let dir: string;
  try {
    dir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: import.meta.dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
  const file = path.join(dir, '.env');
  return fs.existsSync(file) ? (parseEnv(fs.readFileSync(file, 'utf8'))[name] ?? '') : '';
}
