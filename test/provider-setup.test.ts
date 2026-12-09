// Setting up a model service (studio/features/provider-setup.ts): what it says is missing is what the service named, an
// answer counts only for the last ask of the service picked now, and every move is in the SETUP table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { providerSetup, SETUP, type Setup } from '../studio/features/provider-setup.ts';

test('a service that kept the key but has no model says a model is missing, not the key', () => {
  const seen: Setup[] = [];
  const s = providerSetup((st) => seen.push(st));
  const ask = s.check();
  assert.ok(s.answer(ask, { ready: false, model: null, need: 'model' }));
  assert.deepEqual(s.state, { s: 'missing', need: 'model' });
  // the address, and an answer that names nothing (an older MOGA) is a model
  const b = s.check();
  s.answer(b, { ready: false, model: null, need: 'url' });
  assert.deepEqual(s.state, { s: 'missing', need: 'url' });
  const c = s.check();
  s.answer(c, { ready: false, model: null });
  assert.deepEqual(s.state, { s: 'missing', need: 'model' });
  const d = s.check();
  s.answer(d, { ready: true, model: 'deepseek-v4.1' });
  assert.deepEqual(s.state, { s: 'ready', model: 'deepseek-v4.1' });
  assert.deepEqual(
    seen.map((x) => x.s),
    ['checking', 'missing', 'checking', 'missing', 'checking', 'missing', 'checking', 'ready'],
  );
});

test("an answer about the service before never lands on the one picked since, nor an older ask's over a newer one", () => {
  const s = providerSetup();
  const first = s.check();
  s.edit();
  assert.equal(s.answer(first, { ready: false, model: null, need: 'key' }), false);
  assert.deepEqual(s.state, { s: 'editing' });
  const a = s.check();
  const b = s.check();
  assert.equal(s.refuse(a, 'old'), false);
  assert.equal(s.answer(a, { ready: true, model: 'm' }), false);
  assert.ok(s.answer(b, { ready: false, model: null, need: 'model' }));
  assert.deepEqual(s.state, { s: 'missing', need: 'model' });
  // a late answer after a newer one landed changes nothing
  assert.equal(s.answer(a, { ready: true, model: 'm' }), false);
});

test('a refused key is said as the service said it', () => {
  const s = providerSetup();
  const a = s.check();
  assert.ok(s.refuse(a, '自定义（OpenAI 兼容） 不认这个 key（401）'));
  assert.deepEqual(s.state, { s: 'refused', error: '自定义（OpenAI 兼容） 不认这个 key（401）' });
  s.edit();
  assert.equal(s.state.s, 'editing');
});

test('SETUP: every state can be left, and nothing is decided before connect is pressed', () => {
  for (const [from, to] of Object.entries(SETUP)) assert.ok(to.length > 0, from);
  assert.deepEqual(SETUP.editing, ['checking']);
});
