import { execFileSync } from 'node:child_process';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function run(cmd, args) {
  execFileSync(cmd, args, { cwd: import.meta.dirname, stdio: 'inherit' });
}

for (const dir of ['shader', 'spatial', 'input', 'music', 'feedback', 'gesture', 'fork', 'compare', 'merge']) {
  console.log(dir);
  run(process.execPath, [join(dir, 'check.mjs')]);
}
const build = mkdtempDisposableSync(join(tmpdir(), 'moga-study-'));
try {
  const exe = join(build.path, process.platform === 'win32' ? 'solver.exe' : 'solver');
  for (const flags of [[], ['-O']]) {
    run('rustc', ['--edition', '2021', '-D', 'warnings', '--test', ...flags, 'solver/solver.rs', '-o', exe]);
    run(exe, []);
  }
} finally {
  build.remove();
}
