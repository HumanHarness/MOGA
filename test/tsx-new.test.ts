// new_composition and put_composition writing a TSX composition (ops/registry/tsx-new.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';

const film = `export default (
  <Composition id="film" width={1280} height={720} fps={30} duration={4}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />
  </Composition>
);
`;

function project(tsx = true) {
  const dir = tmpProject();
  const ctx = createContext(dir);
  for (const n of ctx.project.list('compositions')) fs.rmSync(path.join(dir, 'compositions', `${n}.json`));
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  if (tsx) fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), film);
  return { dir, ctx };
}
const read = (dir: string, name: string) => fs.readFileSync(path.join(dir, 'compositions', `${name}.tsx`), 'utf8');

test('new_composition writes an empty TSX composition in a project of TSX compositions', async () => {
  const { dir, ctx } = project();
  const r = await registry.run('new_composition', { name: 'intro', format: 'vertical', fps: 60, duration: 3, theme: 'dark' }, ctx);
  assert.deepEqual(r, {
    name: 'intro',
    path: 'compositions/intro.tsx',
    meta: { width: 1080, height: 1920, fps: 60, duration: 3 },
  });
  assert.equal(
    read(dir, 'intro'),
    'export default (\n  <Composition id="intro" background="transparent" duration={3} fps={60} height={1920} theme="dark" width={1080} />\n);\n',
  );
  assert.ok(!ctx.project.list('compositions').includes('intro'), 'no JSON one');
  await assert.rejects(registry.run('new_composition', { name: 'intro' }, ctx), /exists already/);
  await registry.run('new_composition', { name: 'logo', label: 'red', title: 'Logo' }, ctx);
  assert.match(read(dir, 'logo'), /^export const meta = \{"title":"Logo","label":"red"\};\n\nexport default \(/);
  await registry.run('undo', {}, ctx);
  await registry.run('undo', {}, ctx);
  assert.ok(!fs.existsSync(path.join(dir, 'compositions', 'intro.tsx')), 'undo takes it away');
});

test('new_composition writes TSX when asked, JSON by default in a project without TSX', async () => {
  const { dir, ctx } = project(false);
  await registry.run('new_composition', { name: 'old' }, ctx);
  assert.ok(ctx.project.list('compositions').includes('old'));
  await registry.run('new_composition', { name: 'fresh', tsx: true }, ctx);
  assert.match(
    read(dir, 'fresh'),
    /<Composition id="fresh" background="transparent" duration=\{5\} fps=\{30\} height=\{1080\} theme="light" width=\{1920\} \/>/,
  );
  await assert.rejects(registry.run('new_composition', { name: 'old', tsx: true }, ctx), /exists already, in JSON/);
});

test('new_composition with timeline: "tracks" writes a TSX track composition that passes lint, timeline_rows and add_elements', async () => {
  const { dir, ctx } = project();
  const r = await registry.run('new_composition', { name: 'edit', timeline: 'tracks', width: 1280, height: 720, fps: 30, duration: 6 }, ctx);
  assert.deepEqual(r, {
    name: 'edit',
    path: 'compositions/edit.tsx',
    meta: { width: 1280, height: 720, fps: 30, duration: 6 },
  });
  assert.equal(
    read(dir, 'edit'),
    [
      'export default (',
      '  <Composition',
      '    id="edit"',
      '    background="transparent"',
      '    duration={6}',
      '    fps={30}',
      '    height={720}',
      '    theme="light"',
      '    timeline="tracks"',
      '    width={1280}',
      '  >',
      '    <Track id="v1" />',
      '  </Composition>',
      ');',
      '',
    ].join('\n'),
  );
  const lint = (await registry.run('lint', { composition: 'edit' }, ctx)) as { errors: number };
  assert.equal(lint.errors, 0);
  const rows = (await registry.run('timeline_rows', { composition: 'edit' }, ctx)) as {
    layout: string;
    rows: { id: string; label: string; clips: unknown[] }[];
  };
  assert.equal(rows.layout, 'tracks');
  assert.deepEqual(
    rows.rows.map((row) => ({ id: row.id, label: row.label, clips: row.clips.length })),
    [{ id: 'v1', label: '1', clips: 0 }],
  );
  // Clips and tracks can be added right away on the new track composition
  await registry.run('add_elements', { composition: 'edit', items: [{ kind: 'text' }], start: 0, end: 2 }, ctx);
  const afterAdd = (await registry.run('timeline_rows', { composition: 'edit' }, ctx)) as {
    layout: string;
    rows: { id: string; clips: { element: string }[] }[];
  };
  assert.equal(afterAdd.layout, 'tracks');
  assert.equal(afterAdd.rows[0]!.clips.length, 1);
  assert.match(afterAdd.rows[0]!.clips[0]!.element, /^v1\//);
  const addedTrack = (await registry.run('add_track', { composition: 'edit' }, ctx)) as { track: string; tracks: string[] };
  assert.deepEqual(addedTrack.tracks, ['v1', 'v2']);

  // Explicit timeline: "layers" creates a standard layer composition
  await registry.run('new_composition', { name: 'layered', timeline: 'layers' }, ctx);
  assert.doesNotMatch(read(dir, 'layered'), /timeline="tracks"|<Track/);
  const layeredRows = (await registry.run('timeline_rows', { composition: 'layered' }, ctx)) as { layout: string };
  assert.equal(layeredRows.layout, 'layers');
});

test('put_composition writes a TSX composition whole, in canonical layout, refused when it would not compile', async () => {
  const { dir, ctx } = project();
  const text = `export default (<Composition id="card" width={640} height={360} fps={30} duration={2}><Rect id="plate" w={100} fill="#fff" h={50} /></Composition>);`;
  const r = (await registry.run('put_composition', { name: 'card', tsx: text }, ctx)) as { path: string; text: string };
  assert.equal(r.path, 'compositions/card.tsx');
  assert.equal(r.text, read(dir, 'card'));
  assert.match(r.text, /<Rect id="plate" fill="#fff" h=\{50\} w=\{100\} \/>/);
  // replaced whole
  await registry.run('put_composition', { name: 'film', tsx: text.replace('id="card"', 'id="film"') }, ctx);
  assert.match(read(dir, 'film'), /id="plate"/);
  assert.doesNotMatch(read(dir, 'film'), /ground/);
  await registry.run('undo', {}, ctx);
  assert.equal(read(dir, 'film'), film, 'undo gives the old file back');

  await assert.rejects(registry.run('put_composition', { name: 'film', composition: { elements: [] } }, ctx), /give tsx/);
  await assert.rejects(registry.run('put_composition', { name: 'other', tsx: text }, ctx), /give it id="other"/);
  await assert.rejects(registry.run('put_composition', { name: 'film', tsx: 'export default <Rect />' }, ctx));
  await assert.rejects(
    registry.run(
      'put_composition',
      {
        name: 'bad',
        tsx: text.replace('id="card"', 'id="bad"').replace('w={100}', 'w="wide"'),
      },
      ctx,
    ),
    /would not compile after this/,
  );
  assert.ok(!fs.existsSync(path.join(dir, 'compositions', 'bad.tsx')), 'a refused new file is not left behind');
  assert.equal(read(dir, 'film'), film);
});

test('separate_compositions leaves TSX compositions as they are', async () => {
  const { dir, ctx } = project();
  await registry.run('separate_compositions', {}, ctx);
  assert.equal(read(dir, 'film'), film);
});

test('use_template says why it cannot put a JSON template into a TSX composition', async () => {
  const { dir, ctx } = project();
  await assert.rejects(registry.run('use_template', { template: 'any', composition: 'film' }, ctx), /templates are in JSON.*library\/templates\/any\.json/);
  assert.equal(read(dir, 'film'), film);
});
