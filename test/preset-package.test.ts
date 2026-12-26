// A preset as a file (ops/preset-package.ts; docs/decisions/tsx-format.md#presets): packed from a layer or from the
// project's presets with the shader files it uses, brought into another project, listed there with the layers it fits
// and applied, its shader imported into the composition; and what is refused, with nothing written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext, type Context } from '../ops/context.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { tmpProject } from './helpers.ts';

const run = (ctx: Context, name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const REPO = path.resolve(import.meta.dirname, '..');
const SHOT = 'compositions/shot.tsx';
const file = (ctx: Context, rel: string) => path.join(ctx.project.dir, rel);
const text = (ctx: Context, rel = SHOT) => fs.readFileSync(file(ctx, rel), 'utf8');

function project(body: string, imports = '', shaders: string[] = []) {
  const ctx = createContext(tmpProject());
  fs.writeFileSync(
    file(ctx, SHOT),
    `${imports}export default (\n<Composition id="shot" width={1920} height={1080} fps={24} duration={4}>${body}</Composition>);`,
  );
  if (shaders.length) fs.mkdirSync(file(ctx, 'components'), { recursive: true });
  for (const s of shaders) fs.copyFileSync(path.join(REPO, `engine/library/shaders/${s}.tsx`), file(ctx, `components/${s}.tsx`));
  return ctx;
}
const card = (id: string, effects = '', shows = 'draw') =>
  `<Layer id="${id}" x={960} y={540}><Rect id="box" w={300} h={200} fill="#ff8800" /><Draw id="draw" in={[ref("box")]} />${effects}<Output id="out" in={ref("${shows}")} /></Layer>`;
const LOOK = '<Blur id="soft" in={ref("draw")} radius={4} /><Duotone id="two" in={ref("soft")} amount={0.5} />';
/** A layer whose look is a blur and a shader file of the project's. */
const styled = () => project(card('look', LOOK, 'two'), 'import Duotone from "../components/duotone.tsx";\n', ['duotone', 'vignette']);
const errors = async (ctx: Context) => (await compileTsx(ctx.project.dir, SHOT)).diagnostics.filter((d) => d.severity === 'error');
const nothingLeft = (ctx: Context) => assert.ok(!fs.existsSync(path.join(ctx.outDir, 'packages')) || !fs.readdirSync(path.join(ctx.outDir, 'packages')).length);

test("a layer's effects, a shader file among them, go to another project as a file and onto its layer", async () => {
  const from = styled();
  const before = text(from);
  const packed = await run(from, 'pack_preset', { path: SHOT, layer: 'look', name: 'Two_tone', effects: true });
  assert.equal(text(from), before);
  assert.ok(!fs.existsSync(file(from, 'presets')), 'exported without being saved in the project');
  assert.deepEqual(packed.dependencies, ['components/duotone.tsx'], 'what it uses, and nothing else of the project');

  // the composition has another Duotone of its own
  const to = project(card('card', '<Duotone id="mine" in={ref("draw")} />', 'mine'), 'import Duotone from "../components/vignette.tsx";\n', ['vignette']);
  const got = await run(to, 'import_package', { path: packed.file });
  const [preset] = got.presets;
  const listed = (await run(to, 'list_presets', { path: SHOT, layer: 'card' })).presets;
  assert.deepEqual(
    listed.map((p: { path: string }) => p.path),
    [preset],
  );
  assert.deepEqual([listed[0].problems, listed[0].fits.fits], [[], true]);
  await run(to, 'apply_preset', { path: SHOT, layer: 'card', preset });
  assert.match(text(to), /import Duotone2 from "@local\/two-tone-preset\/deps\/components\/duotone\.tsx"/);
  assert.match(text(to), /<Duotone2 id="two" amount=\{0\.5\} in=\{ref\("soft"\)\}/);
  assert.match(text(to), /<Duotone id="mine"/);
  assert.deepEqual(await errors(to), []);
  // again: the import it wrote is used again
  await run(to, 'apply_preset', { path: SHOT, layer: 'card', preset });
  assert.equal(text(to).match(/^import /gm)!.length, 2);
  assert.deepEqual(await errors(to), []);
});

test('a preset saved in the project carries its shader to a composition that did not import it', async () => {
  const ctx = styled();
  await run(ctx, 'save_preset', { path: SHOT, layer: 'look', name: 'look', effects: true });
  const other = 'compositions/other.tsx';
  fs.writeFileSync(
    file(ctx, other),
    `export default (\n<Composition id="other" width={100} height={100} fps={24} duration={1}>${card('card')}</Composition>);`,
  );
  await run(ctx, 'apply_preset', { path: other, layer: 'card', preset: 'presets/look.layer.tsx' });
  assert.match(text(ctx, other), /import Duotone from "\.\.\/components\/duotone\.tsx"/);
  assert.deepEqual(
    (await compileTsx(ctx.project.dir, other)).diagnostics.filter((d) => d.severity === 'error'),
    [],
  );
  // one whose shader is gone is refused by the file's name, and the composition stays as it was
  fs.rmSync(file(ctx, 'components/duotone.tsx'));
  const before = text(ctx, other);
  await assert.rejects(run(ctx, 'apply_preset', { path: other, layer: 'card', preset: 'presets/look.layer.tsx' }), /components\/duotone\.tsx/);
  assert.equal(text(ctx, other), before);
  await assert.rejects(run(ctx, 'pack_preset', { preset: 'presets/look.layer.tsx' }), /components\/duotone\.tsx/);
  nothingLeft(ctx);
});

test('the same preset packs to the same package, from a layer or saved, and packed again where it was imported', async () => {
  const ctx = styled();
  const direct = await run(ctx, 'pack_preset', { path: SHOT, layer: 'look', name: 'look' });
  await run(ctx, 'save_preset', { path: SHOT, layer: 'look', name: 'look' });
  assert.equal((await run(ctx, 'pack_preset', { preset: 'presets/look.layer.tsx' })).hash, direct.hash);
  const to = project(card('card'));
  const { kind, path: preset } = await run(to, 'import_file', { path: direct.file });
  assert.equal(kind, 'preset');
  await run(to, 'pack_preset', { preset, package: '@demo/look' });
  // a whole graph draws by itself: it is stacked on the layer's own
  await run(to, 'apply_preset', { path: SHOT, layer: 'card', preset });
  assert.match(text(to), /id="box-2"/);
  assert.deepEqual(await errors(to), []);
});

test('a preset that could not draw, or a file opened as a project, is refused', async () => {
  const ctx = styled();
  fs.writeFileSync(file(ctx, 'components/duotone.tsx'), 'export const params = {};\nexport default () => <Shader id="s" frag={`void main() { nope }`} />;\n');
  await assert.rejects(run(ctx, 'pack_preset', { path: SHOT, layer: 'look', name: 'look', effects: true }));
  nothingLeft(ctx);
  await assert.rejects(run(ctx, 'pack_preset', { path: SHOT, layer: 'look', name: '标题' }), /not a preset's name/);
  await assert.rejects(
    run(ctx, 'list_presets', {}).then(() => run(ctx, 'apply_preset', { path: SHOT, layer: 'look', preset: 'packages/@a/../../x.layer.tsx' })),
    /not a preset/,
  );
  const ok = styled();
  const { file: packed } = await run(ok, 'pack_preset', { path: SHOT, layer: 'look', name: 'look' });
  await assert.rejects(run(ok, 'open_pack', { path: packed }), /import it into a project/);
});
