// get_composition, set_format and delete_composition on a TSX composition (ops/registry/tsx-compositions.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './helpers.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { parseTsx } from '../ops/tsx-parse.ts';

const comp = (id: string, body = '') => `${body ? 'import EndCard from "./end-card.tsx";\n\n' : ''}export default (
  <Composition id="${id}" width={1280} height={720} fps={30} duration={4}>
    <Rect id="ground" w={1280} h={720} x={640} y={360} fill="#101820" />${body}
  </Composition>
);
`;

function project() {
  const dir = tmpProject();
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'compositions', 'film.tsx'), comp('film', '\n    <EndCard id="end" start={3} duration={1} />'));
  fs.writeFileSync(path.join(dir, 'compositions', 'end-card.tsx'), comp('end-card'));
  return { dir, ctx: createContext(dir) };
}

test('get_composition reads a TSX composition as written, or one element', async () => {
  const { ctx } = project();
  const all = (await registry.run('get_composition', { name: 'film' }, ctx)) as { path: string; text: string };
  assert.equal(all.path, 'compositions/film.tsx');
  assert.match(all.text, /<EndCard id="end"/);
  assert.deepEqual(await registry.run('get_composition', { name: 'film', element: 'ground' }, ctx), {
    path: 'film/ground',
    tsx: { id: 'ground', tag: 'Rect', attrs: { w: '{1280}', h: '{720}', x: '{640}', y: '{360}', fill: '"#101820"' }, children: [] },
  });
});

test('set_format changes the size and frame rate', async () => {
  const { dir, ctx } = project();
  const r = await registry.run('set_format', { composition: 'film', width: 1080, height: 1920, fps: 60 }, ctx);
  assert.deepEqual(r, { composition: 'film', meta: { width: 1080, height: 1920, fps: 60, duration: 4 } });
  const root = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8')).root[0]!;
  assert.deepEqual([root.attrs.width, root.attrs.height, root.attrs.fps], ['{1080}', '{1920}', '{60}']);
});

test('delete_composition removes a TSX composition, refused while another draws it', async () => {
  const { dir, ctx } = project();
  await assert.rejects(registry.run('delete_composition', { name: 'end-card' }, ctx), /drawn in compositions\/film\.tsx/);
  assert.deepEqual(await registry.run('delete_composition', { name: 'film' }, ctx), { deleted: 'film' });
  assert.ok(!fs.existsSync(path.join(dir, 'compositions', 'film.tsx')));
  await registry.run('delete_composition', { name: 'end-card' }, ctx);
  await registry.run('undo', {}, ctx);
  assert.ok(fs.existsSync(path.join(dir, 'compositions', 'end-card.tsx')), 'undo brings it back');
});

test('rename moves a TSX composition to its new name, and what imports it follows', async () => {
  const { dir, ctx } = project();
  const r = await registry.run('rename', { kind: 'composition', from: 'end-card', to: 'outro' }, ctx);
  assert.deepEqual(r, { kind: 'composition', from: 'end-card', to: 'outro', updated: ['compositions/film.tsx'] });
  assert.ok(!fs.existsSync(path.join(dir, 'compositions', 'end-card.tsx')));
  const outro = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'outro.tsx'), 'utf8'));
  assert.equal(outro.root[0]!.id, 'outro');
  const film = parseTsx(fs.readFileSync(path.join(dir, 'compositions', 'film.tsx'), 'utf8'));
  assert.deepEqual(
    film.tops.map((t) => t.src),
    ['import EndCard from "./outro.tsx";'],
  );
  const lint = (await registry.run('lint', { composition: 'film' }, ctx)) as { errors: number };
  assert.equal(lint.errors, 0);
  await assert.rejects(registry.run('rename', { kind: 'composition', from: 'outro', to: 'film' }, ctx), /already/);
});
