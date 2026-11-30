// Pull the M3 Expressive custom elements from an m3e-kit checkout into vendor/m3e-kit.
//   node scripts/sync-m3e.ts [path to m3e-kit, default ../m3e-kit]
// The bundle is committed so the stage, CI and every machine render the same component code
// without building m3e-kit; VERSION.json records which commit it came from.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const kit = path.resolve(process.argv[2] || path.join(repo, '..', 'm3e-kit'));
const out = path.join(repo, 'vendor', 'm3e-kit');
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { cwd: kit, encoding: 'utf8' }).trim();

fs.rmSync(out, { recursive: true, force: true });
sh('pnpm', ['m3e', 'elements', `--out=${out}`]);
fs.rmSync(path.join(out, 'tokens.json'), { force: true }); // MOGA keeps its own token set for now
const commit = sh('git', ['rev-parse', 'HEAD']);
const dirty = sh('git', ['status', '--porcelain', '--', 'src', 'cli', 'vite.elements.config.ts']) !== '';
const version = { repo: 'HumanHarness/m3e-kit', commit, dirty, files: fs.readdirSync(out).sort() };
fs.writeFileSync(path.join(out, 'VERSION.json'), JSON.stringify(version, null, 2) + '\n');
console.log(`vendor/m3e-kit ← ${kit} @ ${commit.slice(0, 7)}${dirty ? ' (uncommitted changes)' : ''}`);
