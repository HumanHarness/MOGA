// Two differently sized pictures in a shader, through the actual TSX compiler and renderer.
//   MOGA_GPU=engine/target/debug/moga-gpu node engine/shader-map-check.ts
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { PNG } from 'pngjs';

const out = mkdtempSync(join(tmpdir(), 'moga-shader-map-'));
const gpu = process.env.MOGA_GPU ?? join(import.meta.dirname, 'target/release/moga-gpu');
const source = join(out, 'main.tsx');
const image = (file: string, width: number, height: number, top: number[], bottom: number[]) => {
  const pic = new PNG({ width, height });
  for (let i = 0; i < width * height; i++) pic.data.set(i < (width * height) / 2 ? top : bottom, i * 4);
  writeFileSync(join(out, file), PNG.sync.write(pic));
};
image('plate.png', 320, 180, [240, 0, 0, 255], [0, 0, 200, 255]);
image('map.png', 120, 120, [0, 255, 255, 128], [255, 0, 0, 128]);
for (const [name, w, h] of [
  ['plate', 320, 180],
  ['map', 120, 120],
] as const) {
  writeFileSync(join(out, `${name}.tsx`), `export default () => <Image id="picture" src="${name}.png" w={${w}} h={${h}} />;`);
}
writeFileSync(
  source,
  `import Plate from "./plate.tsx";
import Mark from "./map.tsx";
export default (
  <Composition id="test" width={480} height={270} fps={2} duration={2.5} background="#101018">
    <Layer id="card" x={220} y={140}>
      <Plate id="plate" />
      <Mark id="mark" x={(t) => (t - 1) * 160} opacity={(t) => t > 0 && t < 2 ? 1 : 0} />
      <Draw id="draw" in={[ref('plate')]} />
      <Shader id="over" in={ref('draw')} map={ref('mark')}
        frag={\`uniform sampler2D uIn, uMap;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 a = texture2D(uIn, uv);
  vec4 b = texture2D(uMap, uv + vec2(0.0, 0.5) / uRes);
  gl_FragColor = b + a * (1.0 - b.a);
}\`} />
      <Output id="out" in={ref('over')} />
    </Layer>
  </Composition>
);`,
);
execFileSync(gpu, ['--source', source, '--out', out, '--no-device-fonts', '--unexact'], { stdio: 'inherit' });
for (let n = 0; n < 5; n++) {
  const pic = PNG.sync.read(readFileSync(join(out, `0000${n}.png`)));
  const pixel = (x: number, y: number, expected: number[]) => {
    const i = (y * pic.width + x) * 4;
    const actual = [...pic.data.subarray(i, i + 4)];
    assert(
      expected.every((v, j) => Math.abs(v - actual[j]) <= 1),
      `frame ${n} (${x},${y}): ${actual}, expected ${expected}`,
    );
  };
  if (n === 0 || n === 4) {
    // A map with nothing to draw must not leave its previous texture on screen.
    for (const x of [140, 220, 300]) pixel(x, 100, [240, 0, 0, 255]);
    continue;
  }
  const x = 60 + n * 80;
  // Premultiplied sRGB over an opaque plate. Flipping the map swaps cyan and red.
  pixel(x, 100, [120, 128, 128, 255]);
  pixel(x, 180, [128, 0, 100, 255]);
  // Halfway between red and cyan in linear light is sRGB 188. Half opacity leaves 94 on black.
  pixel(x, 140, [94, 94, 194, 255]);
  pixel(n === 1 ? 300 : 140, 100, [240, 0, 0, 255]);
  pixel(350, 210, [0, 0, 200, 255]);
  pixel(40, 100, [16, 16, 24, 255]);
}
console.log(`24 RGBA probes and reverse playback passed in ${out}`);
