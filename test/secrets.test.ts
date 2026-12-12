// A model service's key goes into the system's store for secrets where there is one (agent/secrets.ts): the file keeps
// a marker, the key comes back from the store, a plain key from before is moved in, and a key forgotten leaves it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readProviders, writeProviders, forgetCustom } from '../agent/providers.ts';
import { KEPT, useSecretStore, type SecretStore } from '../agent/secrets.ts';
import { home } from '../ops/projects.ts';

const file = () => path.join(home(), 'providers.json');
const onDisk = () => JSON.parse(fs.readFileSync(file(), 'utf8'));

function fakeStore() {
  const kept = new Map<string, string>();
  let reads = 0;
  const store: SecretStore = {
    name: 'keychain',
    put: (a, k) => (kept.set(a, k), KEPT),
    get: (a) => (reads++, kept.get(a)),
    remove: (a) => void kept.delete(a),
  };
  return { store, kept, reads: () => reads };
}

test('a key goes into the store and the file keeps only a marker; it reads back from the store once', () => {
  const f = fakeStore();
  useSecretStore(f.store);
  writeProviders({ active: 'deepseek', keys: { deepseek: 'sk-secret' }, models: {} });
  assert.deepEqual(onDisk().keys, { deepseek: KEPT });
  assert.ok(!fs.readFileSync(file(), 'utf8').includes('sk-secret'));
  useSecretStore(f.store); // a new process: nothing read yet
  assert.equal(readProviders().keys.deepseek, 'sk-secret');
  assert.equal(readProviders().keys.deepseek, 'sk-secret');
  assert.equal(f.reads(), 1);
});

test('a plain key from before is moved into the store when read', () => {
  const f = fakeStore();
  useSecretStore(null);
  writeProviders({ keys: { openai: 'sk-old' }, models: {} });
  assert.equal(onDisk().keys.openai, 'sk-old');
  useSecretStore(f.store);
  assert.equal(readProviders().keys.openai, 'sk-old');
  assert.equal(onDisk().keys.openai, KEPT);
  assert.equal([...f.kept.values()].includes('sk-old'), true);
});

test('a forgotten custom service takes its key out of the store; a key the store lost is asked for again', () => {
  const f = fakeStore();
  useSecretStore(f.store);
  const s = readProviders();
  s.url = 'https://llm.example/v1';
  s.keys.custom = 'sk-custom';
  writeProviders(s);
  assert.equal(f.kept.size >= 1, true);
  const t = readProviders();
  forgetCustom(t, 'custom');
  writeProviders(t);
  assert.equal([...f.kept.values()].includes('sk-custom'), false);
  // a marker whose key is gone from the store (deleted in Keychain Access) reads as no key
  writeProviders({ keys: { groq: 'gsk-1' }, models: {} });
  f.kept.clear();
  useSecretStore(f.store);
  assert.equal(readProviders().keys.groq, undefined);
});

test('with no store the key stays in the file, as before', () => {
  useSecretStore(null);
  writeProviders({ keys: { mistral: 'm-1' }, models: {} });
  assert.equal(onDisk().keys.mistral, 'm-1');
  assert.equal(readProviders().keys.mistral, 'm-1');
});
