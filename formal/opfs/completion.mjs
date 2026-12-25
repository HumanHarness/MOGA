import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { parse } from 'yaml';
import { backgroundSave, confirmOpening, saveBackground } from '../../web/src/background-save.ts';
import { acknowledgement, captureEdits, outerRun } from '../../web/src/acknowledge.ts';
import { clientLog } from '../../studio/log.ts';

// Load whole modules with the tab's platform imports replaced. No stage, NSH or browser.
async function load(path, replacements) {
  const url = new URL('../../' + path, import.meta.url).href;
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (context.parentURL !== url || !Object.hasOwn(replacements, id)) return next(id, context);
      const source = replacements[id];
      return { shortCircuit: true, url: source.startsWith('file:') ? source : 'data:text/javascript,' + encodeURIComponent(source) };
    },
  });
  try {
    return await import(url);
  } finally {
    hooks.deregister();
  }
}

let active;
backgroundSave.capture = (changes) => {
  const previous = active;
  active = changes;
  return () => {
    active = previous;
  };
};
function record(path) {
  active.set(path, { revision: 1, progress: { through: 0 } });
}

const api = await load('studio/api.ts', {
  './log': new URL('../../studio/log.ts', import.meta.url).href,
  './scope': 'export const here=()=>({}), retainForSave=w=>w.retainForSave(), scoped=x=>()=>x, scopedComputed=f=>Object.assign(f,{of:w=>()=>w.at})',
  './file-url': 'export let outPath,urlPath',
  './in-app': 'export const inApp=()=>false, inAppFetch=f=>f, enginePage=()=>false;export let IN_APP_ORIGIN,inAppStage,viewable',
  './query': 'export const afterOp=()=>{}',
  nsh: 'export const signal=x=>()=>x, Storage={getItem:async()=>null}, platform={os:"web"}',
  'nsh/updater': 'export const shellInfo=()=>null',
});

const { Renderer } = await load('web/src/render.ts', {
  './media.ts': 'export let mediaStill; export const probe=async()=>{}',
});

test('Studio keeps the applied result once, warns and refreshes its project for both RPC paths', async (t) => {
  const refreshed = [];
  api.localStatus.refresh = (at) => refreshed.push(at);
  t.after(() => delete api.localStatus.refresh);
  let body;
  const calls = t.mock.method(globalThis, 'fetch', async () => Response.json(body));
  const at = api.server() + '/p/a';
  for (const run of [() => api.rpc('set_format', {}, { at }), () => api.rpcIn('a', 'set_format', {})]) {
    body = { ok: false, applied: true, result: { commit: 'c' }, error: 'unconfirmed', ref: 'E-1234' };
    assert.deepEqual(await run(), body.result);
    const last = clientLog().at(-1);
    assert.equal(last.ok, false);
    assert.equal(last.ref, body.ref);
    assert.deepEqual(last.data, { applied: true, saved: false });
    for (const applied of [false, null, 1, 'true', undefined]) {
      body.applied = applied;
      await assert.rejects(run(), /unconfirmed/);
    }
  }
  assert.equal(calls.mock.callCount(), 12);
  assert.deepEqual(refreshed, [at, at]);
});

test('a guarded save settles close once, distinguishing an applied edit from a confirmed save', async (t) => {
  const scope = await load('studio/scope.ts', {
    nsh: 'export const signal=x=>Object.assign(()=>x,{set:v=>x=v}),context=signal,computed=f=>f,untracked=f=>f(); export let effect,linkedSignal',
    'nsh/desktop': 'export const focusedWindow=()=>null',
  });
  const releases = [];
  const w = scope.newScope('edit');
  w.at = api.server() + '/p/a';
  w.retainForSave = () => {
    const release = scope.retainForSave(w);
    return (saved) => {
      releases.push(saved);
      release(saved);
    };
  };
  t.after(() => {
    if (!w.closed) scope.closeScope(w);
  });
  let gate;
  const requests = t.mock.method(globalThis, 'fetch', () => gate.promise);
  const decisions = [];
  const decide = (answer) => decisions.push(answer);
  const start = () => {
    gate = Promise.withResolvers();
    return api.rpc('move_elements', { composition: 'a', ifOrigin: 'first' }, w);
  };
  const failed = start();
  scope.finishSaves(w, decide);
  assert.deepEqual(decisions, []);
  gate.resolve(Response.json({ ok: false, error: 'identity refused', code: 'timeline/changed' }));
  await assert.rejects(failed, { code: 'timeline/changed' });
  assert.deepEqual(decisions, ['failed']);
  const applied = start();
  scope.finishSaves(w, decide);
  gate.resolve(Response.json({ ok: false, applied: true, result: { commit: 'once' }, error: 'full' }));
  assert.deepEqual(await applied, { commit: 'once' });
  assert.deepEqual(decisions, ['failed', 'failed']);
  assert.equal(requests.mock.callCount(), 2);
  const pending = start();
  scope.closeScope(w);
  await new Promise((resolve) =>
    scope.finishSaves(
      null,
      (answer) => {
        decide(answer);
        resolve();
      },
      5,
    ),
  );
  assert.deepEqual(decisions, ['failed', 'failed', 'timeout']);
  scope.finishSaves(null, decide);
  assert.equal(decisions.length, 3);
  gate.resolve(Response.json({ ok: true, result: { commit: 'next' } }));
  assert.deepEqual(await pending, { commit: 'next' });
  assert.deepEqual(releases, [false, false, true]);
  assert.deepEqual(decisions, ['failed', 'failed', 'timeout', 'saved']);
  assert.equal(requests.mock.callCount(), 3);
  assert.throws(() => scope.retainForSave(w), /closed/);
  assert.equal(scope.scopes().includes(w), false);
});

test('pending has a panel line in every Studio language', async () => {
  const { localLine, localWord } = await load('studio/features/local-copy.ts', {
    'nsh/i18n': 'export const t=k=>k',
    '../store': 'export let uiLangTag',
  });
  const s = { local: { state: 'pending' } };
  assert.equal(localWord(s).bad, false);
  const words = parse(readFileSync(new URL('../../studio/locales/cloud.yml', import.meta.url), 'utf8'));
  assert.equal(localLine(s), 'cloud.local_pending');
  for (const lang of Object.keys(words['cloud.local_memory'])) assert.ok(words[localLine(s)][lang].trim());
});

test('web jobs keep their claim and publish completion once after acknowledgement', async () => {
  const renderer = new Renderer({});
  for (const saved of [true, false]) {
    const gate = Promise.withResolvers();
    const entered = Promise.withResolvers();
    let runs = 0,
      releases = 0,
      stored = false;
    backgroundSave.confirm = acknowledgement({
      async confirm(changes) {
        entered.resolve([...changes.keys()]);
        await gate.promise;
        return stored;
      },
    });
    const ends = [];
    const listen = (j) => {
      if (j.status !== 'running') ends.push(j);
    };
    renderer.on('job', listen);
    const { id } = renderer.work(
      'transcribe',
      {},
      async (_, __, write) => {
        write(() => record('transcript'));
        return ++runs;
      },
      { end: () => releases++ },
    );
    assert.deepEqual(await entered.promise, ['transcript']);
    assert.equal(releases, 0);
    assert.equal(renderer.follow(renderer, id).status, 'running');
    assert.equal(renderer.describe(id).status, 'running');
    assert.equal(ends.length, 0);
    const result = renderer.wait(id);
    stored = saved;
    gate.resolve();
    const job = await result;
    assert.equal(job.status, 'done');
    assert.equal(job.result, 1);
    assert.equal(job.saved, saved ? undefined : false);
    assert.equal(ends.length, 1);
    assert.equal(runs, 1);
    assert.equal(releases, 1);
    renderer.off('job', listen);
    assert.equal(renderer.listenerCount('job'), 0);
  }
});

test('cancelling a web job with a stalled save still releases the claim exactly once', async (t) => {
  const renderer = new Renderer({});
  const entered = Promise.withResolvers();
  const gate = Promise.withResolvers();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  backgroundSave.confirm = acknowledgement(
    {
      confirm() {
        entered.resolve();
        return gate.promise;
      },
    },
    100,
  );
  let released = 0;
  const { id } = renderer.work(
    'transcribe',
    {},
    (signal, _, write) =>
      new Promise((_, reject) => {
        write(() => record('partial'));
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      }),
    { end: () => released++ },
  );
  const result = renderer.cancel(id);
  await entered.promise;
  t.mock.timers.tick(100);
  assert.equal((await result).status, 'cancelled');
  assert.equal((await renderer.cancel(id)).saved, false);
  gate.resolve();
  assert.equal(released, 1);
});

test('registered writers confirm once and reads bypass confirmation', async () => {
  const { registry } = await import('../../ops/registry.ts');
  const confirmed = [];
  const run = outerRun(
    registry.operations,
    async (name) => name,
    async (name) => confirmed.push(name),
    captureEdits(backgroundSave.capture),
  );
  for (const op of registry.operations) await run(op.name);
  assert.deepEqual(
    confirmed,
    registry.operations.filter((o) => o.mutates || o.writes).map((o) => o.name),
  );
  for (const { name } of JSON.parse(readFileSync(new URL('ack-ops.json', import.meta.url)))) {
    assert.ok(registry.operations.some((o) => o.name === name));
    assert.equal(confirmed.includes(name), ['new_composition', 'set_format', 'new_project'].includes(name), name);
  }
});

test('one turn saves once, even without a stream, and only finish waits for the mirror', async (t) => {
  const { createContext } = await import('../../ops/context.ts');
  const { tmpProject } = await import('../../test/helpers.ts');
  const { ENGINES } = await import('../../agent/engines.ts');
  const { registry, UIStream } = await import('../../ops/registry.ts');
  const ctx = createContext(tmpProject());
  ctx.surface = 'http';
  const chat = ctx.chats.create('claude');
  let runs = 0;
  const answer = Promise.withResolvers();
  t.mock.method(ENGINES.claude, 'available', () => ({ ok: true, detail: 'stub' }));
  t.mock.method(ENGINES.claude, 'turn', async (_, on) => {
    runs++;
    on({ kind: 'text', text: 'hello' });
    await answer.promise;
    return { text: 'hello', tools: [] };
  });
  ctx.chats.beginTurnSave = saveBackground;
  const { atomicWrites } = await import('../../ops/write-atomic.ts');
  const observe = (file) => {
    if (active) record(file);
  };
  atomicWrites.add(observe);
  t.after(() => atomicWrites.delete(observe));
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers();
  let saves = 0;
  backgroundSave.confirm = async (_, changes) => {
    saves++;
    started.resolve([...changes.keys()]);
    await gate.promise;
    throw new Error('refused');
  };
  const input = { chat: chat.id, text: 'hello' };
  const result = await registry.run('chat_send', { ...input, stream: true }, ctx);
  assert.ok(result instanceof UIStream);
  const seen = [];
  const reading = (async () => {
    for await (const chunk of result.stream) seen.push(chunk.type);
  })();
  answer.resolve();
  assert.ok((await started.promise).some((p) => p.endsWith(chat.id + '.json')));
  const read = await registry.run('get_chat', { id: chat.id }, ctx);
  assert.equal(read.messages.at(-1).status, 'done');
  assert.ok(seen.includes('text-delta'));
  assert.ok(!seen.includes('finish'));
  gate.resolve();
  await reading;
  assert.deepEqual(seen.slice(-2), ['data-unconfirmed', 'finish']);
  assert.equal(saves, 1);
  const saved = Promise.withResolvers();
  backgroundSave.confirm = async (_, changes) => {
    saves++;
    saved.resolve([...changes.keys()]);
  };
  await registry.run('chat_send', { ...input, background: true }, ctx);
  assert.ok((await saved.promise).some((p) => p.endsWith(chat.id + '.json')));
  assert.equal(saves, 2);
  assert.equal(runs, 2);
});

test('the Studio SDK keeps streamed text and reports an unconfirmed save without retrying', async (t) => {
  const { createUIMessageStream, createUIMessageStreamResponse } = await import('ai');
  const { streamTurn } = await load('studio/chat-stream.ts', {
    './api': new URL('../../studio/api.ts', import.meta.url).href,
  });
  const calls = t.mock.method(globalThis, 'fetch', async () =>
    createUIMessageStreamResponse({
      stream: createUIMessageStream({
        execute({ writer }) {
          writer.write({ type: 'start', messageId: 'm' });
          writer.write({ type: 'text-start', id: 'text' });
          writer.write({ type: 'text-delta', id: 'text', delta: 'hello' });
          writer.write({ type: 'text-end', id: 'text' });
          writer.write({ type: 'data-unconfirmed', data: { applied: true, saved: false }, transient: true });
          writer.write({ type: 'finish' });
        },
      }),
    }),
  );
  let reply;
  assert.deepEqual(await streamTurn({ chat: 'c', text: 'ask' }, (m) => (reply = m)), {});
  assert.equal(reply.text, 'hello');
  assert.equal(calls.mock.callCount(), 1);
  assert.equal(clientLog().at(-1).ev, 'studio.op.chat_send');
  assert.equal(clientLog().at(-1).ok, false);
});

// The engine's drawing replaced: what a render does with the film it gets is the renderer's own.
class Drawing extends Renderer {
  async film({ options }) {
    return { bytes: Buffer.from('film'), result: { out: options.out } };
  }
}

test('overlapping renders confirm only their own output', async (t) => {
  const fs = (await import('node:fs')).default;
  t.mock.method(fs, 'mkdirSync', () => {});
  t.mock.method(fs, 'writeFileSync', (file) => record(file));
  const renderer = new Drawing({});
  const a = Promise.withResolvers();
  const seen = [];
  backgroundSave.confirm = async (_, changes) => {
    seen.push([...changes.keys()]);
    if (changes.has('a.mp4')) await a.promise;
  };
  const start = (out) => renderer.start('render', {}, () => renderer.videosE([{ options: { out, range: { fromFrame: 0, toFrame: 1 } } }])).id;
  const first = start('a.mp4');
  const second = start('b.mp4');
  assert.equal((await renderer.wait(second)).status, 'done');
  assert.equal(renderer.describe(first).status, 'running');
  assert.deepEqual(seen, [['a.mp4'], ['b.mp4']]);
  a.resolve();
  assert.equal((await renderer.wait(first)).status, 'done');
});

test('a streaming operation reports its own refused opening writes before finish', async () => {
  const gate = Promise.withResolvers();
  const stream = confirmOpening(ReadableStream.from([{ type: 'start' }, { type: 'finish' }]), gate.promise);
  const reader = stream.getReader();
  assert.equal((await reader.read()).value.type, 'start');
  gate.reject(new Error('quota'));
  assert.equal((await reader.read()).value.type, 'data-unconfirmed');
  assert.equal((await reader.read()).value.type, 'finish');
  assert.ok((await reader.read()).done);
});

test('a missing background write cannot produce a saved receipt', async () => {
  let calls = 0;
  backgroundSave.confirm = async () => calls++;
  assert.equal(await saveBackground().finish(), false);
  assert.equal(calls, 0);
});
