// A project's own design tokens, kept in its tokens file and changed by the person or an agent through operations:
// listed with where they come from and how many places use them, made and changed (a colour light and dark, a size, a
// font), and deleted only once nothing uses them or with a token to put in their place. Each change is a step of the
// history, so undo takes it back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { filmProject, jsonProject } from './helpers.ts';

process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
type Tok = { ref: string; type: string; value: unknown; dark?: unknown; own?: boolean; uses?: number };

test('a token is made, used, changed, listed with its uses, and taken back by undo', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const find = async (ref: string) => ((await run('list_tokens', {})) as Tok[]).find((t) => t.ref === ref);

  await run('put_token', { ref: '{brand.red}', type: 'color', value: '#d93025', dark: '#f28b82', description: 'The brand red' });
  assert.deepEqual(await find('{brand.red}'), {
    ref: '{brand.red}',
    type: 'color',
    value: '#d93025',
    dark: '#f28b82',
    own: true,
    uses: 0,
    description: 'The brand red',
  });
  // the file is the project's own, named in moga.json
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8')).tokens, 'tokens.json');

  await run('put_composition', {
    name: 'promo',
    tsx: `export default <Composition id="promo" width={400} height={400} fps={30} duration={2}><Text id="title" text="Hi" color="{brand.red}" /></Composition>;`,
  });
  assert.equal((await find('{brand.red}'))!.uses, 1);

  // a size, and a kit token overridden by the project
  await run('put_token', { ref: '{size.title}', type: 'dimension', value: 96 });
  assert.equal((await find('{size.title}'))!.value, 96);
  await run('put_token', { ref: '{md.sys.color.primary}', value: '#123456' });
  const primary = (await find('{md.sys.color.primary}'))!;
  assert.equal(primary.value, '#123456');
  assert.equal(primary.own, true);

  // the project's value of a kit token, used, goes back to the kit's and the use keeps it
  await run('set_tsx_attr', { path: 'compositions/promo.tsx', element: 'title', attr: 'color', value: '"{md.sys.color.primary}"' });
  await run('delete_token', { ref: '{md.sys.color.primary}' });
  assert.notEqual((await find('{md.sys.color.primary}'))!.value, '#123456');
  assert.equal((await find('{md.sys.color.primary}'))!.own, false);
  await run('set_tsx_attr', { path: 'compositions/promo.tsx', element: 'title', attr: 'color', value: '"{brand.red}"' });

  // the film draws with it
  const lint = await run('lint', { composition: 'promo' });
  assert.deepEqual([lint.errors, lint.warnings], [0, 0]);

  // changed, then undone
  await run('put_token', { ref: '{brand.red}', value: '#ff0000' });
  assert.equal((await find('{brand.red}'))!.value, '#ff0000');
  await run('undo', {});
  assert.equal((await find('{brand.red}'))!.value, '#d93025');
});

test('a token in use is deleted only with another put in its place; a kit token cannot be deleted', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_token', { ref: '{brand.red}', type: 'color', value: '#d93025' });
  await run('put_token', { ref: '{brand.blue}', type: 'color', value: '#1a73e8' });
  await run('put_composition', {
    name: 'promo',
    tsx: `export default <Composition id="promo" width={400} height={400} fps={30} duration={2}><Text id="title" text="Hi" color="{brand.red}" /></Composition>;`,
  });

  await assert.rejects(run('delete_token', { ref: '{brand.red}' }), /used in 1 place.*promo/s);
  await assert.rejects(run('delete_token', { ref: '{md.sys.color.primary}' }), /not one of the project's own/);
  await assert.rejects(run('delete_token', { ref: '{brand.red}', replace: '{brand.nope}' }), /no token \{brand\.nope\}/);
  await run('delete_token', { ref: '{brand.red}', replace: '{brand.blue}' });
  assert.match(fs.readFileSync(path.join(ctx.project.dir, 'compositions', 'promo.tsx'), 'utf8'), /color="\{brand\.blue\}"/);
  const all = (await run('list_tokens', {})) as Tok[];
  assert.ok(!all.some((t) => t.ref === '{brand.red}'));
  // an unused one goes at once, and a bad name is refused
  await run('delete_token', { ref: '{brand.blue}', replace: '{md.sys.color.primary}' });
  await assert.rejects(run('put_token', { ref: '{__proto__.x}', type: 'color', value: '#000000' }), /name/);
  await assert.rejects(run('put_token', { ref: '{brand.new}', value: '#000000' }), /type/);
});

test("undoing a project's first token takes back its file and moga.json naming it, and redo puts both back", async () => {
  const ctx = createContext(filmProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const has = async () => ((await run('list_tokens', {})) as Tok[]).some((t) => t.ref === '{brand.red}');
  await run('put_token', { ref: '{brand.red}', type: 'color', value: '#d93025' });
  await run('undo', {});
  assert.equal(await has(), false);
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8')).tokens, undefined);
  await run('redo', {});
  assert.equal(await has(), true);
});

test('lint names the token a raw size already is, the project’s own first', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_token', { ref: '{size.title}', type: 'dimension', value: 96 });
  const text = (id: string, size: number) => `<Text id="${id}" text="Hi" size={${size}} />`;
  await run('put_composition', {
    name: 'promo',
    tsx: `export default <Composition id="promo" width={400} height={400} fps={30} duration={2}>${text('a', 48)}${text('b', 96)}${text('c', 51)}</Composition>;`,
  });
  const raw = ((await run('lint', { composition: 'promo', render: false })).issues as { rule: string; message: string }[])
    .filter((x) => x.rule === 'token/raw-size')
    .map((x) => x.message);
  assert.deepEqual(raw, ['size: 48 is {video.type.headline}', 'size: 96 is {size.title}']);
});

test("tokens of another project's are copied in like files: the same one shared, a different one replaced or kept as a copy", async () => {
  const { openProject } = await import('../ops/projects.ts');
  const from = createContext(filmProject());
  await registry.run('put_token', { ref: '{brand.red}', type: 'color', value: '#d93025' }, from);
  await registry.run('put_token', { ref: '{brand.ink}', type: 'color', value: '#1f1f1f' }, from);
  await registry.run('put_token', { ref: '{size.display}', type: 'dimension', value: 160 }, from);
  const id = openProject(from.project.dir).id;
  const ctx = createContext(filmProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const value = async (ref: string) => ((await run('list_tokens', {})) as Tok[]).find((t) => t.ref === ref)?.value;
  await run('put_token', { ref: '{brand.red}', type: 'color', value: '#ff0000' });
  await run('put_token', { ref: '{brand.ink}', type: 'color', value: '#1f1f1f' });

  // brand.red differs here: asked about first, nothing copied
  const asked = await run('import_tokens', { project: id });
  assert.deepEqual(asked, { imported: [], shared: [], conflicts: [{ ref: '{brand.red}', mine: '#ff0000', theirs: '#d93025' }] });
  assert.equal(await value('{size.display}'), undefined);

  // kept both: theirs as brand.red-2; brand.ink is the same, so shared
  const both = await run('import_tokens', { project: id, conflicts: 'copy' });
  assert.deepEqual(both.imported, [{ ref: '{brand.red}', as: '{brand.red-2}' }, { ref: '{size.display}' }]);
  assert.deepEqual(both.shared, ['{brand.ink}']);
  assert.equal(await value('{brand.red}'), '#ff0000');
  assert.equal(await value('{brand.red-2}'), '#d93025');
  assert.equal(await value('{size.display}'), 160);

  // copied in again: the copy taken before is shared
  const again = await run('import_tokens', { project: id, refs: ['{brand.red}'], conflicts: 'copy' });
  assert.deepEqual([again.imported, again.shared], [[], ['{brand.red-2}']]);

  // one picked, theirs in place of this project's
  await run('import_tokens', { project: id, refs: ['{brand.red}'], conflicts: 'replace' });
  assert.equal(await value('{brand.red}'), '#d93025');

  // each is a row of the library, filed in folders like any 素材
  await run('move_to_folder', { folder: '品牌', items: [{ kind: 'token', name: 'brand.red' }] });
  const top = await run('browse', { kind: ['token'] });
  assert.deepEqual(
    top.items.map((r: { name: string }) => r.name),
    ['brand.ink', 'brand.red-2', 'size.display'],
  );
  const inside = await run('browse', { folder: '品牌', kind: ['token'] });
  assert.deepEqual(
    inside.items.map((r: { name: string; swatches?: string[] }) => [r.name, r.swatches]),
    [['brand.red', ['#d93025']]],
  );
  // a name people read beside the id, as a Figma variable has: the library shows it, the id stays what layers use
  await run('put_token', { ref: '{brand.red}', name: '品牌红' });
  assert.equal(((await run('list_tokens', {})) as (Tok & { name?: string })[]).find((t) => t.ref === '{brand.red}')?.name, '品牌红');
  assert.equal(await value('{brand.red}'), '#d93025');
  const named = (await run('browse', { folder: '品牌', kind: ['token'] })).items[0];
  assert.deepEqual([named.name, named.title], ['brand.red', '品牌红']);
  await run('undo', {});

  // a copy in is a step of the history: undo puts this project's back
  await run('undo', {});
  assert.equal(await value('{brand.red}'), '#ff0000');
});

test('a search without kind finds a token by its id, name, pinyin, value and folder, and lookup opens it', async () => {
  const ctx = createContext(filmProject());
  const run = (n: string, i: Record<string, unknown>) => registry.run(n, i, ctx) as Promise<any>;
  await run('put_token', { ref: '{brand.primary}', type: 'color', value: '#d93025', name: '品牌主色' });
  await run('move_to_folder', { folder: '品牌色', items: [{ kind: 'token', name: 'brand.primary' }] });
  const refs = async (q: string) => ((await run('search', { q })) as { ref: string }[]).map((h) => h.ref);
  for (const q of ['brand.primary', '品牌主色', 'pinpai zhuse', 'd93025', '品牌色']) assert.ok((await refs(q)).includes('token:brand.primary'), q);
  // the rest of the library too: a skill by its name
  assert.ok((await refs('brief')).includes('skill:brief'));
  const open = await run('lookup', { ref: 'token:brand.primary' });
  assert.deepEqual([open.title, open.detail.$value, open.detail.name], ['品牌主色', '#d93025', '品牌主色']);
});

test('an ease is a token too: a curve or a transition that a keyframe names, refused when it would not ease', async () => {
  const ctx = createContext(jsonProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_token', { ref: '{poster.ease.breathe}', type: 'curve', value: { curve: 'inOutSine', dur: 1.4 }, description: 'Half a breath' });
  await run('put_token', { ref: '{poster.ease.shift}', type: 'transition', value: { duration: '930ms', timingFunction: [0.85, 0.1, 0.05, 0.9] } });
  const { easeSpec, flattenTokens } = await import('../core/core.ts');
  const flat = flattenTokens(ctx.project.tokens());
  assert.deepEqual(easeSpec({ ease: '{poster.ease.breathe}' }, flat), { kind: 'curve', name: 'inOutSine', d: 1.4, settle: 1.4 });
  assert.deepEqual(easeSpec({ ease: '{poster.ease.shift}' }, flat), { kind: 'bezier', p: [0.85, 0.1, 0.05, 0.9], d: 0.93, settle: 0.93 });
  // a hand-keyed segment that names one moves on it, and lint takes it as a token, not a raw ease
  await run('put_composition', {
    name: 'breath',
    tsx: `export default (<Composition id="breath" width={400} height={400} fps={10} duration={3}>
      <Rect id="dot" fill="{md.sys.color.primary}" x={200} y={200} w={40} h={40}
        scale={[{ at: 0, value: 1 }, { at: 1.4, value: 1.2, ease: '{poster.ease.breathe}' }]} />
    </Composition>);`,
  });
  const lint = await run('lint', { composition: 'breath', render: false });
  assert.ok(!lint.issues.some((x: any) => x.rule === 'token/raw-ease' || x.rule === 'token/unknown'), JSON.stringify(lint.issues));
  // a value that would not ease is refused, naming its shape
  await assert.rejects(run('put_token', { ref: '{poster.ease.bad}', type: 'curve', value: { curve: 'wobble', dur: 1 } }), /named curve/);
  await assert.rejects(run('put_token', { ref: '{poster.ease.bad}', type: 'curve', value: { curve: 'outQuart', dur: 0 } }), /seconds above 0/);
  await assert.rejects(run('put_token', { ref: '{poster.ease.bad}', type: 'cubicBezier', value: [0, 0, 1] }), /\[x1, y1, x2, y2\]/);
  // a curve or a speed curve with no time of its own spans its keyframe's, as one written inline does (the curve area
  // saves a keyframe's curve to the project this way)
  await run('put_token', { ref: '{poster.ease.out}', type: 'curve', value: { curve: 'outQuart' } });
  await run('put_token', { ref: '{poster.ease.soft}', type: 'cubicBezier', value: [0.2, 0, 0, 1] });
  const flat2 = flattenTokens(ctx.project.tokens());
  assert.deepEqual(easeSpec({ ease: '{poster.ease.out}', dur: 0.8 }, flat2), { kind: 'curve', name: 'outQuart', d: 0.8, settle: 0.8 });
  assert.deepEqual(easeSpec({ ease: '{poster.ease.soft}', dur: 0.8 }, flat2), { kind: 'bezier', p: [0.2, 0, 0, 1], d: 0.8, settle: 0.8 });
  await assert.rejects(
    run('put_token', { ref: '{poster.ease.bad}', type: 'transition', value: { duration: '1s', timingFunction: [0, 0, 1] } }),
    /cubic Bézier/,
  );
  // another ease token's ref is followed as it is
  await run('put_token', { ref: '{poster.ease.calm}', type: 'curve', value: '{poster.ease.breathe}' });
});
