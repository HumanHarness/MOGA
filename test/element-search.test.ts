// Where something is used (ops/element-search.ts): search kind element finds every element with a text or a pattern in
// any field, its own or its asset's, with its path, where it is and when it shows, so no read follows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { hitNamed, ownId, type ElementHit } from '../core/element-search.ts';
import { matcher } from '../ops/element-search.ts';
import { jsonProject } from './helpers.ts';

const ctx = createContext(jsonProject());
const run = (input: Record<string, unknown>) => registry.run('search', { kind: 'element', ...input }, ctx) as Promise<any[]>;

test('a token finds every element that takes it, with its path, the group it is in and when it shows', async () => {
  const hits = await run({ q: 'primary' });
  const kicker = hits.find((h) => h.id === 'kicker');
  assert.deepEqual(kicker, {
    kind: 'element',
    composition: 'teaser',
    id: 'kicker',
    type: 'shape',
    path: '/elements/0/elements/0',
    in: 'intro',
    time: '0–2.667s',
    matched: ['props.fill: {md.sys.color.primary}'],
  });
  // one it takes from its asset says so; the asset's library preview is not what is on screen
  const label = hits.find((h) => h.id === 'label1');
  assert.ok(label.matched.every((m: string) => m.startsWith('asset cardLabel: ') && !m.includes('preview')));
  // a nested composition's own fields, and a composition's meta
  assert.ok(hits.some((h) => h.id === 'endcard' && h.matched.includes('background: {md.sys.color.primary}')));
  assert.ok((await run({ q: 'surface' })).some((h) => h.id === 'meta' && h.path === '/meta'));
});

test('a pattern, one composition, and a limit', async () => {
  const pop = await run({ q: '/^motion\\.\\d+\\.use: pop$/' });
  assert.deepEqual(
    pop.map((h) => `${h.composition}/${h.id}`),
    ['teaser/cta', 'teaser-slash/skill', 'teaser-slash/send'],
  );
  assert.deepEqual(
    (await run({ q: 'pop', composition: 'teaser-slash', limit: 1 })).map((h) => h.id),
    ['skill'],
  );
  assert.equal((await run({ q: 'ctaButton' }))[0].matched[0], 'use: ctaButton');
  // its words come with it
  assert.ok((await run({ q: 'Team of Bots' })).some((h) => h.id === 'headline' && h.text === 'Team of Bots'));
});

test('text is matched in any case; a broken pattern or no text says so', async () => {
  assert.ok(matcher('PRIMARY')('fill: {md.sys.color.primary}'));
  assert.ok(!matcher('/^PRIMARY/')('primary'));
  await assert.rejects(run({ q: '/(/' }), /is not a regular expression/);
  await assert.rejects(run({}), /needs q/);
});

test('an element on a track of a track composition is found as a clip; one in a layer composition is not', async () => {
  const meta = { name: 'Cut', fps: 30, duration: 4, width: 640, height: 360 };
  await registry.run(
    'put_composition',
    {
      name: 'cut',
      composition: {
        version: 2,
        meta,
        timeline: 'tracks',
        tracks: [{ id: 'v1' }],
        elements: [{ id: 'slate', type: 'text', track: 'v1', start: 0, end: 2, props: { text: 'Clapper' } }],
      },
    },
    ctx,
  );
  const [slate] = await run({ q: 'Clapper' });
  assert.equal(slate.clip, true);
  const [kicker] = await run({ q: 'primary' });
  assert.equal(kicker.clip, undefined);
});

test("a composition written in TSX is searched too: its layers by their attributes, not a layer's nodes; a track's are clips", async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = ctx.project.dir;
  fs.copyFileSync(new URL('../engine/fixture/source/layers.tsx', import.meta.url), path.join(dir, 'compositions', 'layers.tsx'));
  fs.writeFileSync(
    path.join(dir, 'compositions', 'reel.tsx'),
    'export default (\n  <Composition id="reel" duration={4} fps={30} width={640} height={360} timeline="tracks">\n    <Track id="v1">\n      <Text id="slate" duration={2} text="Clapboard" displayName="Opening card" label="violet" />\n    </Track>\n  </Composition>\n);\n',
  );
  const [title] = await run({ q: 'Layers and nodes', composition: 'layers' });
  // the words are a node's (words, a Text inside the title layer): the layer is not named for them, nor the node
  assert.equal(title, undefined);
  const [badge] = await run({ q: 'badge', composition: 'layers' });
  assert.deepEqual([badge.id, badge.type, badge.path, badge.clip], ['badge', 'layer', '/layers/badge', undefined]);
  const [slate] = await run({ q: 'Clapboard' });
  assert.deepEqual([slate.composition, slate.id, slate.text, slate.clip], ['reel', 'slate', 'Clapboard', true]);
  // found by what people call it, and named so; its label is a colour, not a name
  const [called] = await run({ q: 'opening card' });
  assert.deepEqual([called.id, called.name], ['slate', 'Opening card']);
});

test('an element of a TSX composition that places another names it; one that places a component does not', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = path.join(ctx.project.dir, 'compositions');
  const at = new URL('../engine/fixture/projects/kinds/compositions/', import.meta.url);
  fs.cpSync(at, dir, { recursive: true });
  const [placed] = await run({ q: 'id: intro-02', composition: 'kinds' });
  assert.deepEqual([placed.type, placed.shows], ['composition', 'intro']);
  const [badge] = await run({ q: 'id: nameplate', composition: 'kinds' });
  assert.deepEqual([badge.type, badge.shows], ['badge', undefined]);
});

test('an element of a component the composition places is found by the id it had before it was moved there', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = jsonProject();
  fs.mkdirSync(path.join(dir, 'compositions/film'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'compositions/film.tsx'),
    `import Shot from './film/shot.tsx';
export default (
  <Composition id="film" width={320} height={180} fps={30} duration={4}>
    <Shot id="shot" start={1} duration={2} opacity={0.5} />
    <Rect id="ground" w={320} h={180} fill="#202020" />
  </Composition>
);
`,
  );
  fs.writeFileSync(
    path.join(dir, 'compositions/film/shot.tsx'),
    `export default () => (
  <Group id="root">
    <Rect id="cta" w={40} h={20} fill="#ffffff" />
    <Rect id="ground" w={20} h={20} fill="#ffffff" />
  </Group>
);
`,
  );
  const hits = (await registry.run('search', { kind: 'element', q: '/^id: /', composition: 'film' }, createContext(dir))) as ElementHit[];
  const cta = hitNamed(hits, 'cta')!;
  assert.deepEqual([cta.file, ownId(cta)], ['compositions/film/shot.tsx', 'cta']);
  assert.equal(hitNamed(hits, cta.id), cta);
  // one of the composition itself comes first
  assert.equal(hitNamed(hits, 'ground')!.file, undefined);
  assert.equal(hitNamed(hits, 'gone'), undefined);
});
