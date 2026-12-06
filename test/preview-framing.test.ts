// How a component is shown on its own (preview_component, the Hub's live preview and its cover): every official
// component says how (x-moga-preview), and what it says is valid for it, so the market never shows one cut off, swept
// off the frame or on an empty stage. Without one a component covers the whole 16:9 frame and plays on its own clock.
// No browser: scripts/preview-audit.ts renders them and measures what they show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MG, REPO } from '../ops/project.ts';
import { createContext } from '../ops/context.ts';
import { COMPONENT_ERRORS, lintDoc } from '../core/lint.ts';
import { PREVIEW_FRAME, previewDoc, previewHint } from '../ops/component-build.ts';
import type { ComponentSchema } from '../core/types.ts';

const PROJECTS = [
  'examples/callouts',
  'examples/backgrounds',
  'examples/launch',
  'examples/components',
  'examples/data-motion',
  'examples/kinetic-type',
  'examples/motion',
  'examples/product-ui',
  'examples/transitions',
];
const el = (doc: ReturnType<typeof previewDoc>) => (doc as unknown as { elements: { type: string; props: Record<string, number> }[] }).elements.at(-1)!;

test('every official component is framed for its preview, and the framing is valid for it', () => {
  for (const dir of PROJECTS) {
    const ctx = createContext(path.join(REPO, dir));
    const components = ctx.project.components();
    for (const [tag, schema] of Object.entries(components)) {
      const raw = JSON.parse(fs.readFileSync(path.join(REPO, dir, 'components', tag, 'schema.json'), 'utf8'))['x-moga-preview'];
      assert.ok(raw, `${dir}/${tag} has an x-moga-preview`);
      // nothing in it is dropped as the wrong kind
      assert.deepEqual(Object.keys(previewHint(schema)).sort(), Object.keys(raw).sort(), `${tag}: every field of its x-moga-preview is used`);
      const doc = previewDoc(tag, schema, {});
      const lint = lintDoc(MG.compile(doc, ctx.project.tokens()), { components }).filter((x) => COMPONENT_ERRORS.has(x.rule));
      assert.deepEqual(
        lint.map((x) => x.message),
        [],
        `${tag}: its preview's props are its own`,
      );
      const p = el(doc).props;
      // its box lies inside the frame
      assert.ok(p.x - p.w / 2 >= 0 && p.x + p.w / 2 <= PREVIEW_FRAME.width, `${tag} fits across`);
      assert.ok(p.y - p.h / 2 >= 0 && p.y + p.h / 2 <= PREVIEW_FRAME.height, `${tag} fits down`);
    }
  }
});

test('an unframed component covers the 16:9 frame on its own clock; a project one sweeps its animatable props', () => {
  const schema = {
    $id: 'x',
    title: 'Ring',
    description: '',
    properties: { progress: { type: 'number', default: -1, minimum: -1, maximum: 2, 'x-m3e-animatable': true } },
  } as ComponentSchema;
  const hub = previewDoc('a-ring', schema, { dur: 3 });
  assert.deepEqual(hub.meta!.width, 1920);
  assert.deepEqual(hub.meta!.height, 1080);
  assert.deepEqual([el(hub).props.w, el(hub).props.h], [1920, 1080]);
  assert.deepEqual((el(hub) as unknown as { anim: unknown[] }).anim, []);
  assert.equal((el(previewDoc('a-ring', schema, { animate: true })) as unknown as { anim: unknown[] }).anim.length, 1);
  // framed by its publisher: as they framed it, never swept
  const framed = { ...schema, 'x-moga-preview': { w: 600, h: 300, attrs: { progress: 0.5 }, dur: 4, under: 'cut' } } as ComponentSchema;
  const d = previewDoc('a-ring', framed, { animate: true });
  assert.equal(d.meta!.duration, 4);
  assert.deepEqual((el(d) as unknown as { anim: unknown[] }).anim, []);
  assert.deepEqual(
    (d as unknown as { elements: { id: string }[] }).elements.map((e) => e.id),
    ['shot-a', 'shot-b', 'a-ring'],
  );
  // a bad field falls back, never fails
  assert.deepEqual(previewHint({ ...schema, 'x-moga-preview': { w: 'wide', dur: -1, under: 'wipe' } } as unknown as ComponentSchema), {});
});
