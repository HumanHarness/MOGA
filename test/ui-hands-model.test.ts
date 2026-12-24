// The hands' monkey (scripts/ui-fuzz.ts --hands, #1804) checked without a browser: its two compositions compile with no
// finding, and every part of the window it presses is one the Studio still draws, so a rename in a panel breaks this and
// not a nightly run that quietly presses nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compileTsx } from '../ops/tsx-compile.ts';
import { handsProject } from '../scripts/ui-perf/hands-project.ts';

const REPO = path.resolve(import.meta.dirname, '..');

test('both compositions compile with no finding', async (t) => {
  const dir = handsProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ['main', 'second']) assert.deepEqual((await compileTsx(dir, `compositions/${name}.tsx`)).diagnostics, [], name);
});

test('every part the hands press is drawn by the Studio', () => {
  const model = fs.readFileSync(path.join(REPO, 'scripts/ui-perf/hands-model.ts'), 'utf8');
  const studio = fs
    .readdirSync(path.join(REPO, 'studio'), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name) && !f.parentPath.includes(`${path.sep}test`) && !f.parentPath.includes('node_modules'))
    .map((f) => fs.readFileSync(path.join(f.parentPath, f.name), 'utf8'))
    .join('\n');
  // a pattern's alternatives written out, each up to where a name or a number goes in: timeline-(?:head|tail)-[a-z]+
  const spread = (s: string): string[] => {
    const m = /^(.*?)\(\?:([^)]*)\)(.*)$/.exec(s);
    return m ? m[2]!.split('|').flatMap((x) => spread(m[1]! + x + m[3]!)) : [s.replace(/(?:\[|\.\*|\\d).*$/, '')];
  };
  const named = [
    ...[...model.matchAll(/^ {2}\/\^(.*?)\$?\/,$/gm)].flatMap((m) => spread(m[1]!)),
    ...[...model.matchAll(/'((?:rail|stage|timeline|toolbar|text|open-composition|tab|composer)(?:-[a-z]+)*)'/g)].map((m) => m[1]!),
  ];
  assert.ok(named.length > 20, named.join(' '));
  const missing = [...new Set(named)].filter((id) => {
    if (['"', "'", '`'].some((q) => studio.includes(q + id + (id.endsWith('-') ? '' : q)))) return false;
    // built from a prefix: `rail-${id}`, `open-${kind}-${name}`
    const parts = id.replace(/-$/, '').split('-');
    return !parts.some((_, k) => studio.includes(`\`${parts.slice(0, k + 1).join('-')}-\${`));
  });
  assert.deepEqual(missing, []);
});
