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
import { layerCovers } from '../scripts/source-covers.ts';
import { test } from './slow-test.ts';

for (const [folder, components] of Object.entries({
  'kinetic-type': ['keyword-captions', 'type-writer'],
  transitions: ['light-sweep', 'whip-blur'],
  'industrial-ui': ['shutter-wipe', 'outline-word'],
  'product-ui': ['toast-note'],
})) {
  test(folder + ' covers show the layer in both themes', () => {
    const { layers } = layerCovers(path.join(import.meta.dirname, '../engine/library', folder), components, '@moga/' + folder);
    for (const component of components) {
      for (const theme of ['light.png', 'dark.png']) {
        const { data, width, height } = PNG.sync.read(Buffer.from(layers[component]![theme]!));
        const distance = (a: number, b: number) =>
          Math.abs(data[a]! - data[b]!) + Math.abs(data[a + 1]! - data[b + 1]!) + Math.abs(data[a + 2]! - data[b + 2]!);
        // Count pixels apart from the ground. The whip's plain panel alone must not pass.
        const middle = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
        let visible = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (distance(i, 0) > 48 && (component !== 'whip-blur' || distance(i, middle) > 48)) visible++;
        }
        assert.ok(visible > width * height * 0.005, component + ' ' + theme + ' shows too little beyond its backdrop');
      }
    }
  });
}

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
