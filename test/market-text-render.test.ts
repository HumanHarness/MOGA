import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { engineBinary } from '../ops/engine-render.ts';
import { Project } from '../ops/project.ts';
import { importSource, packSource } from '../ops/source-packages.ts';
import { packageCompositions } from '../ops/registry/package-compositions.ts';
import { test } from './slow-test.ts';

test('Marketplace text grows beyond a caret in both themes', async (t) => {
  const { bytes, manifest } = packSource(path.resolve(import.meta.dirname, '../engine/library/kinetic-type'), {
    name: '@moga/kinetic-type',
    version: '2.0.0',
    title: 'Type',
    description: 'Type',
  });
  for (const theme of ['light', 'dark'] as const) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'market-text-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, 'compositions'));
    fs.writeFileSync(path.join(dir, 'moga.json'), '{"name":"Preview"}');
    const project = new Project(dir);
    importSource(project, bytes);
    for (const tag of ['keyword-captions', 'type-writer']) {
      await packageCompositions(project, manifest, { tag, theme });
      const source = path.join(dir, 'compositions', tag + '.tsx');
      const ink = (frame: number) => {
        const out = path.join(dir, tag, String(frame));
        execFileSync(engineBinary(), ['--source', source, '--from', String(frame), '--to', String(frame), '--out', out, '--json']);
        const { data } = PNG.sync.read(fs.readFileSync(path.join(out, String(frame).padStart(5, '0') + '.png')));
        let pixels = 0;
        for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i]! - data[0]!) > 48) pixels++;
        return pixels;
      };
      const early = ink(12);
      const settled = ink(45);
      // At 30 fps the first words are visible by 0.4 s. A blinking caret alone cannot add this much ink.
      assert.ok(early > 0 && settled > early + 2000, tag + ' ' + theme);
    }
  }
});
