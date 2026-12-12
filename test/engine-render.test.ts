// Which renders may go through the engine (ops/engine-render.ts, docs/decisions/media.md#export): the rest keep Chromium.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { engineRefusal, type EngineAsk } from '../ops/engine-render.ts';

const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-')), 'moga-gpu');
fs.writeFileSync(bin, '');
const ask = (o: Partial<EngineAsk> = {}): EngineAsk =>
  ({ dir: '/p', target: { composition: 'film' }, compiled: {}, range: {}, out: '/p/out/film.mp4', ...o }) as EngineAsk;
const withEnv = (env: Record<string, string | undefined>, f: () => void) => {
  const old = { MOGA_ENGINE_RENDER: process.env.MOGA_ENGINE_RENDER, MOGA_GPU: process.env.MOGA_GPU };
  Object.assign(process.env, env);
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k];
  try {
    f();
  } finally {
    for (const [k, v] of Object.entries(old))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
  }
};

test('the engine route is opt-in and needs the binary', () => {
  withEnv({ MOGA_ENGINE_RENDER: undefined, MOGA_GPU: bin }, () => assert.match(engineRefusal(ask())!, /MOGA_ENGINE_RENDER/));
  withEnv({ MOGA_ENGINE_RENDER: '1', MOGA_GPU: bin + '-gone' }, () => assert.match(engineRefusal(ask())!, /no moga-gpu/));
  withEnv({ MOGA_ENGINE_RENDER: '1', MOGA_GPU: bin }, () => assert.equal(engineRefusal(ask()), undefined));
});

test('only an H.264 or H.265 MP4 of a whole composition goes through the engine', () => {
  withEnv({ MOGA_ENGINE_RENDER: '1', MOGA_GPU: bin }, () => {
    assert.equal(engineRefusal(ask({ encode: { codec: 'h265' } })), undefined);
    assert.ok(engineRefusal(ask({ target: { asset: 'a.png' } })));
    assert.ok(engineRefusal(ask({ target: { composition: 'film', lang: 'ja' } })));
    assert.ok(engineRefusal(ask({ alpha: true })));
    assert.ok(engineRefusal(ask({ crop: { x: 0, y: 0, w: 10, h: 10 } })));
    assert.ok(engineRefusal(ask({ scale: 0.5 })));
    assert.ok(engineRefusal(ask({ encode: { codec: 'prores' } })));
    assert.ok(engineRefusal(ask({ out: '/p/out/film.mov' })));
  });
});
