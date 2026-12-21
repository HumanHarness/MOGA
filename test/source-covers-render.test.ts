import assert from 'node:assert/strict';
import path from 'node:path';
import { PNG } from 'pngjs';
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
