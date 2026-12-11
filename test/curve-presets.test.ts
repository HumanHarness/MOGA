// A person's own curve presets (ops/curve-presets.ts, hub/curve-presets.ts): kept on this computer and working signed
// out; signed in, synced with the account, so a second computer signed in to it has them, a deletion reaches it, and of
// two changes to one preset the later wins. The Worker runs in this process on in-memory SQLite.
import { seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { personalAsk } from '../hub/space.ts';
import { createHandler, listen, withProjects } from '../server/http.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { head } from '../ops/history.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { checkPresetEase, merge } from '../ops/curve-preset-format.ts';
import { tmpProject } from './helpers.ts';

const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret' };
const { server, url } = await serve(env);
after(() => server.close());
process.env.MOGA_HUB_URL = url;
delete process.env.MOGA_HUB_TOKEN;

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
/** A computer of its own: a MOGA home, signed in as `user` or signed out. */
function computer(user?: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  if (user) fs.writeFileSync(path.join(dir, 'hub.json'), JSON.stringify({ hub: url, token: tokenOf(user), user: { id: user, name: user } }));
  return () => (process.env.MOGA_HOME = dir);
}
const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
async function person(id: string) {
  await seedSession(env, id, tokenOf(id));
}
await person('user_ana');
await person('user_bo');
const names = (r: { presets: { name: string }[] }) => r.presets.map((p) => p.name);

test('an ease kept as a preset is one a keyframe takes as it is; a token is not', () => {
  assert.deepEqual(checkPresetEase([0.2, 0, 0, 1]), [0.2, 0, 0, 1]);
  assert.equal(checkPresetEase('outBack(1.7)'), 'outBack(1.7)');
  assert.deepEqual(checkPresetEase({ bounce: 0.3, dur: 0.6, extra: 1 }), { bounce: 0.3, dur: 0.6 });
  assert.deepEqual(checkPresetEase({ stiffness: 380, damping: 0.8 }), { stiffness: 380, damping: 0.8 });
  for (const bad of ['{md.sys.motion.spring.standard.spatial.default}', 'notACurve', [0, 1], { bounce: 2, dur: 1 }, null])
    assert.throws(() => checkPresetEase(bad), /a curve preset is/);
  const a = { id: 'aaaaaaaa', name: 'A', ease: 'linear', updated: 1 };
  const merged = merge(
    [a, { ...a, id: 'bbbbbbbb', updated: 5 }],
    [
      { ...a, name: 'A2', updated: 3 },
      { ...a, id: 'bbbbbbbb', deleted: true, updated: 4 },
    ],
  );
  assert.deepEqual(
    merged.map((p) => [p.id, p.name, p.updated, !!p.deleted]),
    [
      ['bbbbbbbb', 'A', 5, false],
      ['aaaaaaaa', 'A2', 3, false],
    ],
    'the later copy of each wins, a deletion too',
  );
});

test('signed out, presets are kept on this computer', async () => {
  computer()();
  const r = await run('save_curve_preset', { name: 'Soft', ease: [0.3, 0, 0.2, 1] });
  assert.equal(r.synced, false);
  assert.equal(r.error, undefined, 'signed out is not an error');
  await run('save_curve_preset', { name: 'Bouncy', ease: { bounce: 0.4, dur: 0.5 } });
  assert.deepEqual(names(await run('curve_presets')), ['Bouncy', 'Soft']);
  await run('delete_curve_preset', { id: r.preset.id });
  assert.deepEqual(names(await run('curve_presets')), ['Bouncy']);
  await assert.rejects(run('save_curve_preset', { name: 'Theirs', ease: '{ease.soft}' }), /not a token/);
  await assert.rejects(run('save_curve_preset', { name: ' ', ease: 'linear' }), /name is 1 to 60/);
});

test('signed in, they go with the account: another computer has them, a deletion and a rename reach it', async () => {
  const one = computer('user_ana');
  const two = computer('user_ana');
  one();
  const made = await run('save_curve_preset', { name: 'Glide', ease: 'outCubic' });
  assert.equal(made.synced, true);
  await run('save_curve_preset', { name: 'Snap', ease: [0.5, 0, 0, 1] });
  two();
  assert.deepEqual(names(await run('curve_presets')), ['Snap', 'Glide'], 'the second computer has both');
  await run('save_curve_preset', { id: made.preset.id, name: 'Glide out', ease: 'outQuart' });
  one();
  const snap = (await run('curve_presets')).presets.find((p: { name: string }) => p.name === 'Snap');
  assert.deepEqual(names(await run('curve_presets')), ['Glide out', 'Snap'], 'the rename reached the first');
  await run('delete_curve_preset', { id: snap.id });
  two();
  assert.deepEqual(names(await run('curve_presets')), ['Glide out'], 'the deletion reached the second');
  // the Hub kept the deletion as a mark, so a computer that still has the old copy does not bring it back
  const kept = (await personalAsk(env, 'user_ana', { op: 'presets' })).presets!;
  assert.deepEqual(
    kept.map((p) => [p.name, !!p.deleted]).sort(),
    [
      ['Glide out', false],
      ['Snap', true],
    ],
    'kept in her space (space-personal.ts)',
  );
});

test('presets made signed out go to the account once signed in; another account never sees them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  process.env.MOGA_HOME = dir;
  await run('save_curve_preset', { name: 'Made offline', ease: 'linear' });
  fs.writeFileSync(path.join(dir, 'hub.json'), JSON.stringify({ hub: url, token: tokenOf('user_bo'), user: { id: 'user_bo', name: 'Bo' } }));
  assert.deepEqual(names(await run('curve_presets')), ['Made offline']);
  computer('user_bo')();
  assert.deepEqual(names(await run('curve_presets')), ['Made offline'], "it is on Bo's account");
  computer('user_ana')();
  assert.deepEqual(names(await run('curve_presets')), ['Glide out'], "Ana's account has only hers");
  // Ana signs in on Bo's computer: Bo's presets stay his, not shown and not sent to her account
  fs.writeFileSync(path.join(dir, 'hub.json'), JSON.stringify({ hub: url, token: tokenOf('user_ana'), user: { id: 'user_ana', name: 'Ana' } }));
  process.env.MOGA_HOME = dir;
  assert.deepEqual(names(await run('curve_presets')), ['Glide out']);
  const kept = (await personalAsk(env, 'user_ana', { op: 'presets' })).presets!;
  assert.equal(kept.filter((p) => p.name === 'Made offline').length, 0);
});

test('the Hub keeps the later copy, checks what it is sent, and keeps none for MOGA or nobody', async () => {
  const put = (token: string, presets: unknown) =>
    fetch(`${url}/v1/me/curve-presets`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ presets }),
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
  const id = 'cccccccc-1';
  assert.equal((await put(tokenOf('user_bo'), [{ id, name: 'New', ease: 'linear', updated: 2000 }])).status, 200);
  const older = await put(tokenOf('user_bo'), [{ id, name: 'Old', ease: 'linear', updated: 1000 }]);
  assert.equal(older.body.presets.find((p: { id: string }) => p.id === id).name, 'New', 'an older copy does not replace a newer one');
  assert.equal((await put(tokenOf('user_bo'), [{ id, name: 'X', ease: '{ease.soft}', updated: 3000 }])).status, 400);
  assert.equal((await put(tokenOf('user_bo'), [{ id: 'short', name: 'X', ease: 'linear', updated: 3000 }])).status, 400);
  assert.equal((await put('secret', [])).status, 400, 'MOGA keeps none');
  assert.equal((await fetch(`${url}/v1/me/curve-presets`)).status, 401);
});

test('Studio RPC shares personal curves across projects, including a save while the Hub is offline', async (t) => {
  const user = 'user_rpc';
  await person(user);
  computer(user)();
  const other = createContext(tmpProject());
  t.after(() => other.renderer.close());
  const otherHandler = createHandler(other.project, { registry, ctx: other });
  const server = await listen(withProjects(createHandler(ctx.project, { registry, ctx }), () => otherHandler));
  t.after(() => {
    server.close();
  });
  const root = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const second = root + '/p/p0000000002';
  const heads = () => [head(ctx.project)?.id, head(other.project)?.id];
  const before = heads();
  const liveFetch = globalThis.fetch;
  const outage = t.mock.method(globalThis, 'fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (String(input) === url + '/v1/me/curve-presets') throw new TypeError('Hub offline');
    return liveFetch(input, init);
  });
  const saved = await (await requestOperation(root, 'save_curve_preset', { name: ' Soft ', ease: { bounce: 0.2, dur: 1, extra: true } })).json();
  assert.ok(saved.ok);
  assert.equal(saved.result.synced, false);
  assert.match(saved.result.error!, /Hub offline/);
  const preset = saved.result.preset;
  assert.deepEqual(preset, { id: preset.id, name: 'Soft', ease: { bounce: 0.2, dur: 1 }, updated: preset.updated });
  assert.deepEqual(saved.result.presets, [preset]);
  outage.mock.restore();
  const list = () => requestOperation(second, 'curve_presets', {}).then((r) => r.json());
  assert.deepEqual(await list(), { ok: true, result: { synced: true, presets: [preset] } });
  assert.equal((await personalAsk(env, user, { op: 'presets' })).presets?.[0]?.id, preset.id);
  const bad = await (await requestOperation(second, 'save_curve_preset', { name: 'Token', ease: '{ease.soft}' })).json();
  assert.ok(!bad.ok && bad.ref && bad.error.includes('not a token'));
  assert.deepEqual(await (await requestOperation(second, 'delete_curve_preset', { id: preset.id })).json(), {
    ok: true,
    result: { deleted: preset.id, synced: true, presets: [] },
  });
  assert.deepEqual(heads(), before);

  const ref = '{ease.project-only}';
  const token = await (await requestOperation(second, 'put_token', { ref, type: 'cubicBezier', value: [0.3, 0, 0.2, 1] })).json();
  assert.ok(token.ok);
  for (const base of [root, second]) {
    const tokens = await (await requestOperation(base, 'list_tokens', {})).json();
    assert.ok(tokens.ok);
    assert.equal(
      tokens.result.some((row) => row.ref === ref),
      base === second,
    );
  }
  assert.deepEqual(await list(), { ok: true, result: { synced: true, presets: [] } });
});
