import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compileTsx } from '../ops/tsx-compile.ts';
import { tsxMediaNamed } from '../ops/media-used.ts';

export const picture = 'media/grain.png';
export const grain = 'packages/@film/noise/grain.tsx';
export const plate = 'compositions/plate.tsx';
export const shaderFiles = {
  [plate]: `import /* the local name differs */ Texture from "@film/noise/grain.tsx";
export default <Composition id="plate" width={320} height={180} fps={30} duration={2}>
  <Layer id="l">
    <Rect id="r" w={50} h={50} fill="#ffffff" />
    <Draw id="draw" in={[ref("r")]} />
    <Texture id="g" in={ref("draw")} />
    <Output id="o" in={ref("g")} />
  </Layer>
</Composition>;`,
  [grain]: `export default () => <Shader id="s" uNoise="media/grain.png" frag="uniform sampler2D uNoise; void main() { gl_FragColor = texture2D(uNoise, gl_FragCoord.xy / uRes); }" />;`,
};
export async function checkGrain(dir: string, bytes: Buffer, name = 'plate') {
  assert.deepEqual(tsxMediaNamed(dir, name), [picture]);
  assert.deepEqual(fs.readFileSync(path.join(dir, picture)), bytes);
  const result = await compileTsx(dir, 'compositions/' + name + '.tsx');
  assert.deepEqual(
    result.diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  assert.ok(result.composition);
}
