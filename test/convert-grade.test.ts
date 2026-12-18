// An adjustment's master curve converts to the native <Grade curve> (issue #2039), which used to be left out with a note.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { tmpProject } from './helpers.ts';

const REPO = path.join(import.meta.dirname, '..');

test("an adjustment's curve converts to the native grade's curve", (t) => {
  const dir = tmpProject();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(dir, 'compositions', 'graded.json'),
    JSON.stringify({
      version: 2,
      meta: {
        width: 400,
        height: 300,
        fps: 30,
        duration: 2,
        background: '#ffffff',
      },
      elements: [
        {
          id: 'card',
          type: 'shape',
          props: { x: 200, y: 150, w: 160, h: 120, fill: '#3ddc84' },
        },
        {
          id: 'look',
          type: 'adjustment',
          props: {
            contrast: 0.2,
            curve: [
              [0, 0.04],
              [0.5, 0.5],
              [1, 0.96],
            ],
          },
        },
      ],
    }),
  );
  const out = path.join(dir, 'out', 'graded');
  const log = execFileSync(process.execPath, [path.join(REPO, 'engine/convert.ts'), dir, 'graded', '--out', out], {
    cwd: REPO,
    encoding: 'utf8',
    stdio: 'pipe',
  });
  const tsx = fs
    .readdirSync(out)
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => fs.readFileSync(path.join(out, f), 'utf8'))
    .join('\n');
  assert.match(tsx, /<Grade id="look" [^>]*curve=\{\[\[0,0\.04\],\[0\.5,0\.5\],\[1,0\.96\]\]\}/);
  assert.doesNotMatch(log, /adjustment curve/);
});
