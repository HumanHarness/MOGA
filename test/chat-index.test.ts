// The composition's index reaches an engine once per conversation, then only what changed since the agent's last turn:
// for a resumed Claude Code or Codex session as for an api transcript, in the form the first message asked for.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { filmProject, jsonProject } from './helpers.ts';

let run: (name: string, input: Record<string, unknown>) => Promise<any>;
before(async () => {
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const ctx = createContext(jsonProject());
  run = (name, input) => registry.run(name, input, ctx);
});

test('a session engine reads the composition once, then only what changed, and all of it again on a new session', async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const real = ENGINES.claude;
  const prompts: string[] = [];
  let session = 's1';
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i, on) {
      prompts.push(i.prompt);
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [], session };
    },
  };
  try {
    const chat = await run('new_chat', { engine: 'claude', composition: 'teaser' });
    await run('chat_send', { chat: chat.id, text: '看看' });
    assert.match(prompts[0], /<composition-now name="teaser"/);
    await run('chat_send', { chat: chat.id, text: '再看看' });
    assert.doesNotMatch(prompts[1], /<composition-now |<composition-changed /);
    await run('set_props', { composition: 'teaser', layer: 'cta', props: { y: 555 } });
    await run('chat_send', { chat: chat.id, text: '我挪了按钮' });
    assert.match(prompts[2], /<composition-changed name="teaser" since="your last turn">[\s\S]*"y":555/);
    assert.doesNotMatch(prompts[2], /<composition-now /);
    // the engine could not resume and started over: that session has only the change, so the next turn brings it all
    session = 's2';
    await run('chat_send', { chat: chat.id, text: '好' });
    await run('chat_send', { chat: chat.id, text: '再来' });
    assert.match(prompts[4], /<composition-now name="teaser"/);
  } finally {
    ENGINES.claude = real;
  }
});

test('with the index by message, a conversation keeps the form its first message got: no source sent later as a change', async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const { POINT_STYLE } = await import('../agent/tsx-pointed.ts');
  const real = ENGINES.claude;
  const was = POINT_STYLE.index;
  const prompts: string[] = [];
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i, on) {
      prompts.push(i.prompt);
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [], session: 's1' };
    },
  };
  POINT_STYLE.index = 'auto';
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const tsx = createContext(filmProject());
  const go = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, tsx);
  try {
    const chat = await go('new_chat', { engine: 'claude', composition: 'teaser' });
    await go('chat_send', { chat: chat.id, text: '看看这个', refs: [{ kind: 'layer', composition: 'teaser', id: 'url' }] });
    // pointed at something: the composition's header, no source
    assert.match(prompts[0], /<composition-now name="teaser" format="tsx" [^>]*\/>/);
    await go('chat_send', { chat: chat.id, text: '再改大一点' });
    assert.doesNotMatch(prompts[1], /<composition-now |<composition-changed /);
    // a conversation that starts with nothing pointed at gets the source
    const other = await go('new_chat', { engine: 'claude', composition: 'teaser' });
    await go('chat_send', { chat: other.id, text: '做个结尾' });
    assert.match(prompts[2], /<composition-now name="teaser" format="tsx" [^>]*">\nexport const meta/);
    // then only the lines that changed, with the element they are in: `x={960}` also stands in other elements
    await go('set_props', { composition: 'teaser', layer: 'cta', props: { x: 777 } });
    await go('chat_send', { chat: other.id, text: '我挪了按钮' });
    assert.match(
      prompts[3],
      /<composition-changed name="teaser" since="your last turn">\nin Rect id="cta":\n- x=\{960\}\n\+ x=\{777\}\n<\/composition-changed>/,
    );
  } finally {
    ENGINES.claude = real;
    POINT_STYLE.index = was;
  }
});
