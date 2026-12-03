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
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
type Tok = { ref: string; type: string; value: unknown; dark?: unknown; own?: boolean; uses?: number };

test('a token is made, used, changed, listed with its uses, and taken back by undo', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  const find = async (ref: string) => ((await run('list_tokens', {})) as Tok[]).find((t) => t.ref === ref);

  await run('put_token', { ref: '{brand.red}', type: 'color', value: '#d93025', dark: '#f28b82', description: 'The brand red' });
  assert.deepEqual(await find('{brand.red}'), {
    ref: '{brand.red}',
    type: 'color',
    value: '#d93025',
    dark: '#f28b82',
    own: true,
    set: 'tokens',
    uses: 0,
    description: 'The brand red',
  });
  // the file is the project's own, named in moga.json
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8')).tokens, 'tokens.json');

  await run('new_composition', { name: 'promo' });
  await run('patch_composition', {
    name: 'promo',
    patch: [{ op: 'add', path: '/elements/-', value: { id: 'title', type: 'text', props: { text: 'Hi', color: '{brand.red}' } } }],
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
  await run('patch_composition', { name: 'promo', patch: [{ op: 'replace', path: '/elements/0/props/color', value: '{md.sys.color.primary}' }] });
  await run('delete_token', { ref: '{md.sys.color.primary}' });
  assert.notEqual((await find('{md.sys.color.primary}'))!.value, '#123456');
  assert.equal((await find('{md.sys.color.primary}'))!.own, false);
  await run('patch_composition', { name: 'promo', patch: [{ op: 'replace', path: '/elements/0/props/color', value: '{brand.red}' }] });

  // changed, then undone
  await run('put_token', { ref: '{brand.red}', value: '#ff0000' });
  assert.equal((await find('{brand.red}'))!.value, '#ff0000');
  await run('undo', {});
  assert.equal((await find('{brand.red}'))!.value, '#d93025');
});

test('a token in use is deleted only with another put in its place; a kit token cannot be deleted', async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_token', { ref: '{brand.red}', type: 'color', value: '#d93025' });
  await run('put_token', { ref: '{brand.blue}', type: 'color', value: '#1a73e8' });
  await run('new_composition', { name: 'promo' });
  await run('patch_composition', {
    name: 'promo',
    patch: [{ op: 'add', path: '/elements/-', value: { id: 'title', type: 'text', props: { text: 'Hi', color: '{brand.red}' } } }],
  });

  await assert.rejects(run('delete_token', { ref: '{brand.red}' }), /used in 1 place.*promo/s);
  await assert.rejects(run('delete_token', { ref: '{md.sys.color.primary}' }), /not one of the project's own/);
  await assert.rejects(run('delete_token', { ref: '{brand.red}', replace: '{brand.nope}' }), /no token \{brand\.nope\}/);
  await run('delete_token', { ref: '{brand.red}', replace: '{brand.blue}' });
  const doc = JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'compositions', 'promo.json'), 'utf8'));
  assert.equal(doc.elements[0].props.color, '{brand.blue}');
  const all = (await run('list_tokens', {})) as Tok[];
  assert.ok(!all.some((t) => t.ref === '{brand.red}'));
  // an unused one goes at once, and a bad name is refused
  await run('delete_token', { ref: '{brand.blue}', replace: '{md.sys.color.primary}' });
  await assert.rejects(run('put_token', { ref: '{__proto__.x}', type: 'color', value: '#000000' }), /name/);
  await assert.rejects(run('put_token', { ref: '{brand.new}', value: '#000000' }), /type/);
});

test("undoing a project's first token takes back its file and moga.json naming it, and redo puts both back", async () => {
  const ctx = createContext(tmpProject());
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
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_token', { ref: '{size.title}', type: 'dimension', value: 96 });
  await run('new_composition', { name: 'promo' });
  const text = (id: string, fontSize: number) => ({ op: 'add', path: '/elements/-', value: { id, type: 'text', props: { text: 'Hi', fontSize } } });
  await run('patch_composition', { name: 'promo', patch: [text('a', 48), text('b', 96), text('c', 51)] });
  const raw = ((await run('lint', { composition: 'promo', render: false })).issues as { rule: string; message: string }[])
    .filter((x) => x.rule === 'token/raw-size')
    .map((x) => x.message);
  assert.deepEqual(raw, ['fontSize: 48 is {video.type.headline}', 'fontSize: 96 is {size.title}']);
});

test('importSet copies a set, refusing until conflicts are settled', async () => {
  const { importSet, putToken, newSet, listSets } = await import('../ops/tokens.ts');
  const ctx = createContext(tmpProject());
  const a = ctx.project;
  const b = createContext(tmpProject()).project;
  newSet(b, 'brand');
  putToken(b, { ref: '{brand.red}', type: 'color', value: '#d93025', set: 'brand' });
  putToken(b, { ref: '{brand.ink}', type: 'color', value: '#202124', set: 'brand' });
  putToken(a, { ref: '{brand.red}', type: 'color', value: '#ff0000' });

  const first = importSet(a, b, { set: 'brand' });
  assert.equal(first.imported, '');
  assert.deepEqual(first.conflicts, [{ ref: '{brand.red}', mine: '#ff0000', theirs: '#d93025' }]);

  const kept = importSet(a, b, { set: 'brand', conflicts: 'skip' });
  assert.equal(kept.imported, 'brand');
  assert.deepEqual(
    listSets(a).map((x) => [x.name, x.count, x.own]),
    [
      ['brand', 1, false],
      ['tokens', 1, true],
    ],
  );
  const list = (await registry.run('list_tokens', { type: 'color' }, ctx)) as Tok[];
  assert.equal(list.find((t) => t.ref === '{brand.red}')!.value, '#ff0000');
  assert.equal(list.find((t) => t.ref === '{brand.ink}')!.value, '#202124');

  // again, theirs taking over: the copy gets its own name and this project's red leaves its own set
  const taken = importSet(a, b, { set: 'brand', conflicts: 'replace' });
  assert.equal(taken.imported, 'brand-2');
  const after = (await registry.run('list_tokens', { type: 'color' }, ctx)) as (Tok & { set?: string })[];
  assert.deepEqual([after.find((t) => t.ref === '{brand.red}')!.value, after.find((t) => t.ref === '{brand.red}')!.set], ['#d93025', 'brand-2']);
  // a set whose token is used is kept until it is replaced; an unused one goes
  await registry.run('new_composition', { name: 'promo' }, ctx);
  await registry.run(
    'patch_composition',
    { name: 'promo', patch: [{ op: 'add', path: '/elements/-', value: { id: 't', type: 'text', props: { text: 'Hi', color: '{brand.red}' } } }] },
    ctx,
  );
  await assert.rejects(registry.run('delete_token_set', { name: 'brand-2' }, ctx), /\{brand\.red\} from "brand-2" is still used/);
  await registry.run('delete_token_set', { name: 'brand' }, ctx);
  await assert.rejects(registry.run('delete_token_set', { name: 'tokens' }, ctx), /project's own/);
  // undo brings the set back
  await registry.run('undo', {}, ctx);
  assert.deepEqual(
    listSets(a).map((x) => x.name),
    ['brand', 'brand-2', 'tokens'],
  );
});
