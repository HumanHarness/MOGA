// Writes src/m3e-shapes.json: every M3 Expressive shape's 120 outline points (packages/m3e/m3e-shape/shapes.ts), which
// the engine morphs and places itself (src/shapes.rs) so a poster of a thousand shapes costs no JS per shape. The
// points are computed here, by the component's own code, so the engine's shapes are the component's.
//   node engine/shapes-table.ts
import fs from 'node:fs';
import path from 'node:path';
import { SHAPES, shapePoints } from '../packages/m3e/m3e-shape/shapes.ts';

const table = Object.fromEntries(
  SHAPES.map((name) => [
    name,
    shapePoints(name)
      .flat()
      .map((v) => +v.toFixed(6)),
  ]),
);
fs.writeFileSync(path.join(import.meta.dirname, 'src', 'm3e-shapes.json'), JSON.stringify(table) + '\n');
console.log(`${SHAPES.length} shapes`);
