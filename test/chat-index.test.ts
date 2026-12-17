// The composition's index reaches an engine once per conversation, then only what changed since the agent's last turn:
// for a resumed Claude Code or Codex session as for an api transcript, in the form the first message asked for.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { tmpProject } from './helpers.ts';

let run: (name: string, input: Record<string, unknown>) => Promise<any>;
before(async () => {
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const ctx = createContext(tmpProject());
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
  const tsx = createContext(tmpProject());
  await registry.run('convert_project', {}, tsx);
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
  } finally {
    ENGINES.claude = real;
    POINT_STYLE.index = was;
  }
});

test('on a composition written in TSX, a moment, a note and a mention cite the file, lines and times; only what was picked brings its lines', async () => {
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const tsx = createContext(tmpProject());
  await registry.run('convert_project', {}, tsx);
  const go = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, tsx);
  const n = await go('add_note', { composition: 'teaser', t: 1, element: 'intro/intro-look/intro-frame/intro-world/sub', text: '副标题换成 primary' });
  const shown = await go('prompt_preview', {
    composition: 'teaser',
    quotes: [
      { kind: 'moment', composition: 'teaser', t: 0.3, layers: ['kicker'] },
      { kind: 'moment', composition: 'teaser', t: 1, to: 2 },
      { kind: 'note', composition: 'teaser', id: n.id },
    ],
    refs: [
      { kind: 'layer', id: 'url', composition: 'teaser' },
      { kind: 'composition', id: 'teaser' },
    ],
  });
  const [picked, stretch, note] = shown.quotes;
  assert.match(picked, /^<moment composition="teaser" t="0\.300" frame="9" file="compositions\/teaser\.tsx" trail="none">/);
  assert.match(picked, /<element id="kicker" tag="Rect" lines="23-31" time="0–3\.167s" own="0\.300s">\n23\| +<Rect\n/);
  // the others on screen: one line each, no source
  assert.match(picked, /<also-here>\n {4}intro Group lines=14-63 time=0–3\.167s own=0\.300s\n/);
  assert.ok(!picked.includes('id="headline"'));
  assert.match(stretch, /<here>\n[^<]*headline Text "Team of Bots" lines=32-46 time=0–3\.167s in-range=1\.000–2\.000s own=1\.000–2\.000s\n/);
  assert.match(
    note,
    /^<note id="[^"]+" composition="teaser" t="1" element="intro\/intro-look\/intro-frame\/intro-world\/sub"[^>]*>副标题换成 primary\n {2}<element id="sub" tag="Text" lines="47-57"/,
  );
  assert.match(
    shown.refs[0],
    /^<mention kind="element" composition="teaser" file="compositions\/teaser\.tsx" id="url" tag="Text" lines="\d+-\d+" time="8–10\.667s">\n\d+\| +<Text\n/,
  );
  assert.match(
    shown.refs[1],
    /^<mention kind="composition" name="teaser" file="compositions\/teaser\.tsx" title="Tobs teaser" size="1920x1080" duration="10\.666667" elements="\d+" open-notes="1"\/>$/,
  );
  const { POINT_STYLE } = await import('../agent/tsx-pointed.ts');
  const c = tsx.chats.create('deepseek', 'teaser');
  const prompt = tsx.chats.compose(c, {
    id: 'm',
    role: 'user',
    text: '看看',
    at: new Date().toISOString(),
    quotes: [{ kind: 'moment', composition: 'teaser', t: 9.8, layers: ['kicker', 'url'] }],
  } as never);
  // a first message that points at something gets the composition's header, so each picked element brings its lines
  assert.match(prompt, /<composition-now name="teaser" format="tsx" [^>]*\/>/);
  assert.match(prompt, /<element id="kicker" tag="Rect" lines="23-31" time="0–3\.167s">\n23\| +<Rect/);
  assert.match(prompt, /<element id="url" tag="Text" lines="247-257" time="8–10\.667s" own="1\.800s">\n247\| +<Text/);
  // with the whole source in the prompt, lines it already carries are not given again; lines past its cut are
  POINT_STYLE.index = 'whole';
  try {
    const whole = tsx.chats.compose(c, {
      id: 'm',
      role: 'user',
      text: '看看',
      at: new Date().toISOString(),
      quotes: [{ kind: 'moment', composition: 'teaser', t: 9.8, layers: ['kicker', 'url'] }],
    } as never);
    assert.match(whole, /<element id="kicker" tag="Rect" lines="23-31" time="0–3\.167s" source="above"><\/element>/);
    assert.match(whole, /<element id="url" tag="Text" lines="247-257" time="8–10\.667s" own="1\.800s">\n247\| +<Text/);
  } finally {
    POINT_STYLE.index = 'auto';
  }
});
