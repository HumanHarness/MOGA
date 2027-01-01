// An agent and the Marketplace (issues #3259, #3260): a sentence finds what fits it, in English or Chinese; a package is
// opened by ref; hub_import brings it in with the skill that teaches it; and a project package's compositions and media
// come into the open project one by one. Against the Hub running in this process (hub/local.ts).
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { asksNoProject } from '../ops/registry/no-project.ts';
import { createContext, type Context } from '../ops/context.ts';
import { publish } from '../ops/hub.ts';
import { packSource } from '../ops/source-packages.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { skillsFor } from '../agent/skills.ts';
import { PACKS } from '../scripts/official-package.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const asked: string[] = [];
const { server, url: base } = await serve(env);
server.on('request', (req) => asked.push(req.url ?? ''));
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());

const REPO = path.resolve(import.meta.dirname, '..');
const run = (ctx: Context, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
const fresh = () => createContext(tmpProject());
const skills = (ctx: Context) => skillsFor(ctx.project.dir, REPO);
const COMPOSITION = (id: string, body = '', imports = '') =>
  `${imports}export default <Composition id="${id}" width={640} height={360} fps={30} duration={2}>\n${body}</Composition>;\n`;

/** A film as someone publishes it: a composition that places another, a picture, a sound each uses, its own skill. */
function film(): Context {
  const ctx = fresh();
  const write = (rel: string, data: string | Uint8Array) => {
    const f = path.join(ctx.project.dir, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, data);
  };
  write('media/music/calm.mp3', new Uint8Array(4000).fill(1));
  write('media/music/loud.mp3', new Uint8Array(4000).fill(2));
  write('media/bean.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
  write('compositions/logo.tsx', COMPOSITION('logo', '  <Image id="bean" src="media/bean.svg" w={40} h={40} />\n'));
  write(
    'compositions/opening.tsx',
    COMPOSITION('opening', '  <Logo id="logo" />\n  <Audio id="calm" src="media/music/calm.mp3" />\n', 'import Logo from "./logo.tsx";\n\n'),
  );
  write('compositions/closing.tsx', COMPOSITION('closing', '  <Audio id="loud" src="media/music/loud.mp3" />\n'));
  write('skills/cafe-film/SKILL.md', '---\nname: cafe-film\ndescription: How a cafe film opens\n---\nOpen on the cup.\n');
  return ctx;
}

before(async () => {
  for (const id of ['launch', 'callouts', 'data-motion', 'product-ui'] as const) {
    const { name, title, description, tags } = PACKS[id]!;
    await publish(packSource(path.join(REPO, 'engine/library', id), { name, version: '2.0.0', title, description, tags }, { skip: ['generate'] }).bytes);
  }
  await run(film(), 'hub_publish', {
    whole_project: true,
    version: '1.0.0',
    name: 'cafe-film',
    title: 'Cafe film',
    description: 'A calm morning',
    preview: false,
  });
});

test('what a person asks for finds what fits it, most fitting first, in English or Chinese', async () => {
  const ctx = fresh();
  const found = async (q: string) => ((await run(ctx, 'search', { kind: 'hub_package', q })) as { ref: string }[]).map((r) => r.ref);
  assert.equal((await found('product launch film'))[0], 'hub_package:@moga/launch');
  assert.ok((await found('给我们的新 App 做一个产品发布短片')).includes('hub_package:@moga/launch'));
  assert.equal((await found('数据图表'))[0], 'hub_package:@moga/data-motion');
  assert.ok((await found('a screenshot on a phone')).includes('hub_package:@moga/product-ui'));
  assert.deepEqual(await found('zzzz'), []);
  // the skill a pack carries is found as one
  const [skill] = await run(ctx, 'search', { kind: 'hub_item', q: 'steps of a process', filter: { kind: 'skill' } });
  assert.deepEqual(skill.import, { name: '@moga/callouts' });
  // works before a project is picked
  assert.ok(
    asksNoProject(
      registry.operations.find((o) => o.name === 'search'),
      { ref: 'hub_package:@moga/launch' },
    ),
  );
});

test('a package opened by ref says what it holds; importing it brings its skill, which goes with the package', async () => {
  const ctx = fresh();
  const has = () => skills(ctx).some((s) => s.name === 'callouts');
  assert.ok(!has(), 'a new project has no such skill');
  const pack = await run(ctx, 'search', { ref: 'hub_package:@moga/callouts' });
  assert.ok(pack.items.some((i: { type: string; title: string }) => i.type === 'skill' && i.title === 'callouts'));
  const r = await run(ctx, 'hub_import', pack.import);
  assert.equal(r.skill, 'callouts');
  assert.match(JSON.stringify(await run(ctx, 'search', { ref: 'skill:callouts' })), /five components/);
  assert.equal(skills(ctx).find((s) => s.name === 'callouts')!.kind, 'guide', 'listed to the agent from now on');
  assert.ok((await run(ctx, 'search', { ref: 'hub_package:@moga/callouts' })).imported);
  // the project's own of that name stands over it
  fs.mkdirSync(path.join(ctx.project.dir, 'skills/callouts'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'skills/callouts/SKILL.md'), '---\nname: callouts\ndescription: Ours\n---\nOurs.\n');
  assert.equal(skills(ctx).find((s) => s.name === 'callouts')!.body, 'Ours.');
  fs.rmSync(path.join(ctx.project.dir, 'skills/callouts'), { recursive: true });
  fs.rmSync(path.join(ctx.project.dir, 'packages/@moga/callouts'), { recursive: true });
  assert.ok(!has());
});

test('a package whose skill has front matter that is no YAML is still read', () => {
  const ctx = fresh();
  const at = path.join(ctx.project.dir, 'packages/@someone/glow');
  fs.mkdirSync(at, { recursive: true });
  fs.writeFileSync(path.join(at, 'SKILL.md'), '---\nname: glow\ndescription: Glow: how to, and when: now\n---\nGlow.\n');
  assert.equal(skills(ctx).find((s) => s.name === 'glow')!.description, 'Glow: how to, and when: now');
  // one that takes the name of a manual of MOGA's does not stand in for it
  fs.writeFileSync(path.join(at, 'SKILL.md'), '---\nname: elements\ndescription: Another\n---\nAnother.\n');
  assert.equal(skills(ctx).find((s) => s.name === 'elements')!.source, 'moga');
});

test('one composition of a project package comes into the open project with what it uses, and nothing else', async () => {
  const ctx = fresh();
  const holds = (await run(ctx, 'search', { ref: 'hub_package:cafe-film' })).items.map((i: { import: string }) => i.import);
  for (const k of ['composition:opening', 'composition:closing', 'media:music/calm.mp3', 'media:bean.svg', 'skill:cafe-film']) assert.ok(holds.includes(k), k);
  asked.length = 0;
  const r = await run(ctx, 'hub_import', { name: 'cafe-film', items: ['composition:opening'] });
  assert.equal(r.opened, undefined);
  assert.deepEqual(r.added.sort(), ['composition:logo', 'composition:opening', 'media:bean.svg', 'media:music/calm.mp3']);
  const here = (rel: string) => fs.existsSync(path.join(ctx.project.dir, rel));
  assert.ok(!here('compositions/closing.tsx') && !here('media/music/loud.mp3') && !here('skills/cafe-film'));
  // the sound it does not use was not even downloaded
  assert.equal(asked.filter((u) => u.startsWith('/v1/chunks/')).length, 1);
  assert.equal(fs.readFileSync(path.join(ctx.project.dir, 'media/music/calm.mp3'))[0], 1, 'the real file');
  assert.ok((await compileTsx(ctx.project.dir, 'compositions/opening.tsx')).composition);
  // another item later joins the same record, which says what is here
  await run(ctx, 'hub_import', { name: 'cafe-film', items: ['skill:cafe-film', 'music/loud.mp3'] });
  const info = await run(ctx, 'hub_info', { name: 'cafe-film' });
  const has = info.items.filter((i: { imported?: boolean }) => i.imported).map((i: { kind: string; name: string }) => `${i.kind}:${i.name}`);
  assert.deepEqual(has.sort(), [
    'composition:logo',
    'composition:opening',
    'media:bean.svg',
    'media:music/calm.mp3',
    'media:music/loud.mp3',
    'skill:cafe-film',
  ]);
  await assert.rejects(run(ctx, 'hub_import', { name: 'cafe-film', items: ['composition:nope'] }), /no item composition:nope; it holds composition:/);
  // a newer version says which items to ask for, so updating them never opens the project instead
  await run(film(), 'hub_publish', { whole_project: true, version: '1.1.0', name: 'cafe-film', title: 'Cafe film', preview: false });
  const [newer] = await run(ctx, 'hub_outdated');
  assert.equal(newer.latest, '1.1.0');
  assert.deepEqual(newer.items.sort(), has.sort());
});
