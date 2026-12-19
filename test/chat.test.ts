// Conversations: quotes, mentions and skills reach the agent as data, and the agent works through MOGA's own tools.
// The model is a stub server speaking the OpenAI chat API; the MCP server is the real one.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { REPO, tmpProject } from './helpers.ts';

const seen: any[] = [];
let srv: http.Server;
let run: (name: string, input: Record<string, unknown>) => Promise<any>;
let ctxRef: any;

before(async () => {
  srv = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const b = JSON.parse(body);
    seen.push({ headers: req.headers, body: b });
    const last = b.messages.at(-1);
    // first call: record the judgement through the tool; second call: answer
    const message =
      last.role === 'user'
        ? {
            role: 'assistant',
            content: null,
            tool_calls: [
              {
                id: 'call1',
                type: 'function',
                function: {
                  name: 'note',
                  arguments: JSON.stringify({
                    composition: 'teaser',
                    t: 6.2,
                    region: { x: 760, y: 620, w: 400, h: 160 },
                    elements: ['cta'],
                    text: '按下时形状来回变形',
                  }),
                },
              },
            ],
          }
        : { role: 'assistant', content: '已记录为反馈。' };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message }] }));
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  process.env.MOGA_AGENT_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/v1`;
  process.env.OPENCODE_GO_API_KEY ||= 'test';
  delete process.env.NODE_USE_ENV_PROXY;
  const { registry } = await import('../ops/registry.ts');
  const { createContext } = await import('../ops/context.ts');
  const ctx = createContext(tmpProject());
  run = (name, input) => registry.run(name, input, ctx);
  ctxRef = ctx;
});
after(() => srv?.close());

test('skills are listed from skills/', async () => {
  const names = (await run('list_skills', {})).map((s: any) => s.name);
  for (const n of ['mark', 'fix-notes', 'reuse', 'lesson']) assert.ok(names.includes(n), n);
});

test('a running chat sees built-in skill edits, project overrides and removals', async (t) => {
  const { Chats } = await import('../agent/chat.ts');
  const { Project } = await import('../ops/project.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-skill-edits-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const project = path.join(dir, 'project');
  const shipped = path.join(dir, 'skills', 'cards', 'SKILL.md');
  const local = path.join(project, 'skills', 'cards', 'SKILL.md');
  fs.mkdirSync(path.dirname(shipped), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'README.md'), 'Index');
  fs.mkdirSync(path.dirname(local), { recursive: true });
  fs.writeFileSync(path.join(project, 'moga.json'), '{}');
  const chats = new Chats(new Project(project), dir);
  fs.writeFileSync(shipped, 'Original');
  assert.equal(chats.skills()[0].body, 'Original');
  fs.writeFileSync(shipped, 'Updated instructions');
  assert.equal(chats.skills()[0].body, 'Updated instructions');
  fs.writeFileSync(local, 'Local');
  assert.deepEqual(
    chats.skills().map((s) => s.body),
    ['Local'],
  );
  fs.unlinkSync(local);
  assert.equal(chats.skills()[0].body, 'Updated instructions');
  fs.unlinkSync(shipped);
  assert.deepEqual(chats.skills(), []);
});

test('every project has the guides: the agent is told them on every turn and reads one whole by ref', async () => {
  const chats = ctxRef.chats;
  const guides = chats
    .skills()
    .filter((s: any) => s.kind === 'guide')
    .map((s: any) => s.name);
  for (const n of ['brief', 'three-d', 'explainer', 'promo']) assert.ok(guides.includes(n), n);
  // a skill that is not a guide is still only /name
  assert.equal(chats.skills().find((s: any) => s.name === 'mark').kind, undefined);
  const system = chats.system(chats.create('deepseek'));
  assert.match(system, /search \{ ref: \["skill:<name>"/);
  assert.match(system, /^- three-d: Any 3D in a film/m);
  assert.doesNotMatch(system, /^- mark:/m);
  const r = await run('search', { ref: 'skill:three-d' });
  const body = (Array.isArray(r) ? r[0] : r).detail.body as string;
  assert.ok(body.length > 4000 && !body.includes('more characters)'), 'a guide is read whole');
  assert.match(body, /import \* as THREE from 'three'/);
});

test('extract-taste is a guide, and {skill_dir} in a skill names its own folder so it runs the scripts beside it', () => {
  const s = ctxRef.chats.skills().find((x: any) => x.name === 'extract-taste');
  assert.equal(s.kind, 'guide');
  const dir = path.join(REPO, 'skills', 'extract-taste');
  assert.ok(s.body.includes(`node ${dir}/measure.mjs`) && !s.body.includes('{skill_dir}'));
  assert.ok(fs.existsSync(path.join(dir, 'measure.mjs')) && fs.existsSync(path.join(dir, 'canvas', 'canvas.js')));
  assert.match(s.body, /## 7\. Write into MOGA/);
});

test('filming-software is a guide; its companions are skills it reads', () => {
  const all = ctxRef.chats.skills();
  assert.equal(all.find((x: any) => x.name === 'filming-software').kind, 'guide');
  for (const n of ['photographing-software', 'device-frames']) {
    const s = all.find((x: any) => x.name === n);
    assert.ok(s && s.kind === undefined && s.description.length > 40, n);
  }
});

test('a message with a circled moment, a mention and /mark reaches the model as data, and the agent records the feedback through MOGA', async () => {
  const chat = await run('new_chat', { engine: 'deepseek', composition: 'teaser' });
  const r = await run('chat_send', {
    chat: chat.id,
    skill: 'mark',
    text: '这里按钮按下时形状来回变形',
    quotes: [
      {
        kind: 'moment',
        composition: 'teaser',
        t: 6.2,
        region: { x: 760, y: 620, w: 400, h: 160 },
        layers: ['cta'],
        keys: [{ keys: 'teaser/cta', value: 'scale', at: [0.5, 1.4] }],
      },
    ],
    refs: [
      { kind: 'composition', id: 'teaser', focus: true },
      { kind: 'layer', id: 'cta', scene: 'action' },
      { kind: 'asset', id: 'ctaButton' },
      { kind: 'component', id: 'm3e-button', label: 'Button' },
    ],
  });
  assert.equal(r.reply.status, 'done', r.reply.error);
  assert.equal(r.reply.text, '已记录为反馈。');
  assert.deepEqual(
    r.reply.tools.map((t: any) => [t.name, t.ok]),
    [['note', true]],
  );
  const first = seen[0];
  assert.equal(first.headers['x-opencode-session'], `moga-chat-${chat.id}`);
  assert.equal(first.body.model, 'deepseek-v4.1-flash');
  assert.ok(
    first.body.tools.some((t: any) => t.function.name === 'load_tools' && /\bnote\b/.test(t.function.description)),
    'MOGA operations are the tools',
  );
  const prompt = first.body.messages[1].content;
  assert.match(prompt, /<skill name="mark">/);
  // the keyframes quoted with the moment, by the element's path and value (docs/decisions/feedback.md §11)
  assert.match(prompt, /<\/moment>\n<keys element="teaser\/cta" value="scale" at="0\.5, 1\.4"\/>/);
  // the composition comes as a tree of what is in it now, front to back as an editor's timeline shows it, each line
  // with when it shows on the composition's clock; then the assets and token values it uses
  assert.match(
    prompt,
    /<composition-now name="teaser" size="1920x1080" fps="30"[^>]*>\n  \(front to back[^\n]*\n  endcard \(composition\) \/elements\/3 8–10\.667s[^\n]*\n    url \(subtitle\) \/elements\/3\/elements\/1 8–10\.667s /,
  );
  assert.match(prompt, /\n    kicker \(shape\) \/elements\/0\/elements\/0 0–2\.667s [^\n]*\n<\/composition-now>/);
  assert.match(prompt, /\n    cta \(ctaButton\) \/elements\/2\/elements\/1 5\.333–8s \{"y":620\} motion:pop@0\.5,press@1\.4\n/);
  assert.match(prompt, /<assets-used>\n[\s\S]*ctaButton \(component\): /);
  assert.match(prompt, /<tokens-used>\n[\s\S]*\{video\.type\.display-large\} 112\n/);
  // a pointed moment says where it is and brings each pointed layer as it is now, with its patch path and asset
  assert.match(
    prompt,
    /<moment composition="teaser" t="6.200" region="x 760, y 620, w 400, h 160 \(composition pixels\)" in="action" time-in-it="0.867" frame="186" trail="none">/,
  );
  assert.match(
    prompt,
    /<element id="cta" path="\/elements\/2\/elements\/1" nesting="action" time="5\.333–8s" own="0\.867s">\{"use":"ctaButton","props":\{"y":620\}/,
  );
  assert.match(prompt, /<asset name="ctaButton" type="component">\{"props":\{"tag":"m3e-button"/);
  // the open tab and each mention arrive with what is known about them
  assert.match(prompt, /<looking-at kind="composition" name="teaser" title="[^"]+" open-notes="\d+"\/>/);
  assert.match(prompt, /<mention kind="element" composition="teaser">\n  <element id="cta" path="\/elements\/2\/elements\/1">/);
  assert.match(prompt, /<mention kind="asset" name="ctaButton" type="component" description="[^"]*">/);
  assert.match(prompt, /<mention kind="component" id="m3e-button" ref="component:m3e-button" title="Button">/);
  assert.match(prompt, /"type":"component","props":\{"tag":"m3e-button"\}/);
  const bad = await run('list_notes', { composition: 'teaser' });
  assert.deepEqual(
    bad.map((e: any) => [e.text, e.t, e.layers]),
    [['按下时形状来回变形', 6.2, ['cta']]],
  );
  const saved = await run('get_chat', { id: chat.id });
  assert.equal(saved.title, '这里按钮按下时形状来回变形');
  assert.deepEqual(
    saved.messages.map((m: any) => m.role),
    ['user', 'agent'],
  );
});

test('a second message goes on from the conversation as the model read it: same prefix, the index only when it changed', async () => {
  const [chat] = await run('list_chats', {});
  const before = await run('get_chat', { id: chat.id });
  const last = seen.at(-1)!.body;
  seen.length = 0;
  await run('chat_send', { chat: chat.id, text: '对，就是这个', quotes: [{ kind: 'message', message: before.messages[1].id }] });
  const body = seen[0].body;
  // everything the model read before comes again byte for byte, with the same functions: the provider's cache holds
  assert.deepEqual(body.messages.slice(0, last.messages.length), last.messages);
  assert.deepEqual(body.tools, last.tools);
  // then its own answer, and the new message
  assert.equal(body.messages[last.messages.length].content, '已记录为反馈。');
  const prompt = body.messages.at(-1).content;
  assert.match(prompt, /<quote from="agent">已记录为反馈。<\/quote>/);
  // the composition did not change but for what the agent did itself: no index again
  assert.doesNotMatch(prompt, /<composition-now |<composition-changed /);
  assert.equal(body.messages.filter((m: any) => m.role === 'system').length, 1);
});

test('a change the person made between turns reaches the agent as the lines that changed', async () => {
  const [chat] = await run('list_chats', {});
  await run('set_props', { composition: 'teaser', layer: 'cta', props: { y: 777 } });
  seen.length = 0;
  await run('chat_send', { chat: chat.id, text: '再看看' });
  const prompt = seen[0].body.messages.at(-1).content;
  assert.match(prompt, /<composition-changed name="teaser" since="your last turn">\n- cta [^\n]*\n\+ cta [^\n]*"y":777/);
  assert.doesNotMatch(prompt, /<composition-now /);
});

test('a conversation grown past the limit is compacted: earlier turns as a summary, the last one kept, the index again', async () => {
  const [chat] = await run('list_chats', {});
  const file = path.join(ctxRef.project.dir, 'chats', chat.id + '.context');
  const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...kept, tokens: 1e9 }));
  seen.length = 0;
  await run('chat_send', { chat: chat.id, text: '好了' });
  const msgs = seen[0].body.messages;
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[1].content, /^<earlier-in-this-chat compacted="true">\n- asked: 这里按钮按下时形状来回变形\n  you called: note \{/);
  // the last turn is kept as it was, after the summary
  assert.match(msgs[1].content, /<\/earlier-in-this-chat>\n\n[\s\S]*再看看/);
  assert.match(msgs.at(-1).content, /<composition-now name="teaser"/);
  assert.ok(msgs.length < kept.transcript.messages.length);
});

test('switching the model mid-conversation drops the old session and hands the new one the conversation so far', async () => {
  const chat = await run('new_chat', { engine: 'claude' });
  // a conversation another engine held, with a session only it could resume
  const c = ctxRef.chats.get(chat.id);
  c.session = 'claude-session';
  c.messages.push(
    { id: 'm1', role: 'user', text: '标题出现太慢', at: new Date().toISOString() },
    { id: 'm2', role: 'agent', text: '把淡入改成 0.3 秒了。', at: new Date().toISOString(), engine: 'claude' },
  );
  ctxRef.chats.save(c);
  seen.length = 0;
  await run('chat_send', { chat: chat.id, text: '还是慢', engine: 'deepseek' });
  const after = await run('get_chat', { id: chat.id });
  assert.equal(after.engine, 'deepseek');
  assert.notEqual(after.session, 'claude-session');
  const prompt = seen[0].body.messages[1].content;
  assert.match(prompt, /<user>[\s\S]*标题出现太慢[\s\S]*<\/user>/);
  assert.match(prompt, /<agent>\n把淡入改成 0\.3 秒了。\n<\/agent>/);
});

test('an unknown skill or an engine that is not set up is refused before anything is saved', async () => {
  const chat = await run('new_chat', { engine: 'deepseek' });
  await assert.rejects(run('chat_send', { chat: chat.id, text: 'x', skill: 'no-such' }), /unknown skill/);
  assert.equal((await run('get_chat', { id: chat.id })).messages.length, 0);
});

test('over HTTP, chat_send with stream answers as an AI SDK UI message stream: the tool part, then the text', async () => {
  const { createHandler } = await import('../server/http.ts');
  const { registry } = await import('../ops/registry.ts');
  const { readUIMessageStream, parseJsonEventStream, uiMessageChunkSchema } = (await import('ai')) as any;
  const server = http.createServer(createHandler(ctxRef.project, { registry, ctx: ctxRef }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const chat = await run('new_chat', { engine: 'deepseek', composition: 'teaser' });
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ops/chat_send`, {
      method: 'POST',
      body: JSON.stringify({ chat: chat.id, text: '这里按钮按下时形状来回变形', stream: true }),
    });
    assert.equal(res.headers.get('x-vercel-ai-ui-message-stream'), 'v1');
    const chunks = parseJsonEventStream({ stream: res.body, schema: uiMessageChunkSchema }).pipeThrough(
      new TransformStream({ transform: (c: any, ctl) => (c.success ? ctl.enqueue(c.value) : ctl.error(c.error)) }),
    );
    let last: any;
    for await (const m of readUIMessageStream({ stream: chunks })) last = m;
    assert.deepEqual(
      last.parts.map((p: any) => [p.type, p.toolName ?? p.text, p.state]),
      [
        ['dynamic-tool', 'note', 'output-available'],
        ['text', '已记录为反馈。', 'done'],
      ],
    );
    // the reply is saved as it always was
    const saved = await run('get_chat', { id: chat.id });
    assert.equal(saved.messages.at(-1).id, last.id);
    assert.equal(saved.messages.at(-1).status, 'done');
  } finally {
    server.close();
  }
});

test('a turn that goes quiet (a long render) keeps its stream alive with transient heartbeats', async () => {
  const { createHandler } = await import('../server/http.ts');
  const { registry } = await import('../ops/registry.ts');
  const { ENGINES } = await import('../agent/engines.ts');
  const { HEARTBEAT } = await import('../agent/chat.ts');
  const real = ENGINES.claude;
  const was = HEARTBEAT.ms;
  HEARTBEAT.ms = 30;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(_i, on) {
      await new Promise((r) => setTimeout(r, 200));
      on({ kind: 'text', text: 'rendered' });
      return { text: 'rendered', tools: [] };
    },
  };
  const server = http.createServer(createHandler(ctxRef.project, { registry, ctx: ctxRef }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ops/chat_send`, {
      method: 'POST',
      body: JSON.stringify({ chat: chat.id, text: '渲染一下', stream: true }),
    });
    const body = await res.text();
    const alive = body.split('\n').filter((l) => l.includes('"data-alive"'));
    assert.ok(alive.length >= 2, 'heartbeats while the turn says nothing');
    assert.ok(
      alive.every((l) => l.includes('"transient":true')),
      'a heartbeat never becomes part of the message',
    );
    assert.match(body, /"type":"finish"/);
  } finally {
    server.close();
    HEARTBEAT.ms = was;
    ENGINES.claude = real;
  }
});

test('the agent asks the person questions with options before it goes on, and reads back their picks', async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const { askTools, answersText } = await import('../agent/ask.ts');
  const real = ENGINES.claude;
  let read = '';
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i, on) {
      // as an API engine asks: the ask_person tool beside MOGA's operations
      const tools = askTools(i);
      assert.deepEqual(
        (await tools.list()).map((t) => t.name),
        ['ask_person'],
      );
      const bad = await tools.call('ask_person', { questions: [{ question: '多长？', options: [{ label: '30 秒' }] }] });
      assert.equal(bad.ok, false, 'one option is not a choice');
      const r = await tools.call('ask_person', {
        questions: [
          { question: '片子多长？', header: '时长', options: [{ label: '30 秒', description: '推荐' }, { label: '60 秒' }] },
          { question: '要哪些元素？', options: [{ label: '配音' }, { label: '音乐' }, { label: '字幕' }], multiSelect: true },
          { question: '什么风格？', options: [{ label: '极简' }, { label: '胶片' }] },
        ],
      });
      read = r.text;
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [] };
    },
  };
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    const sent = run('chat_send', { chat: chat.id, text: '做个咖啡店的宣传片' });
    let asked: any;
    for (let k = 0; k < 50 && !asked; k++) {
      await new Promise((r) => setTimeout(r, 20));
      asked = ctxRef.chats.get(chat.id).messages.at(-1).asks?.[0];
    }
    assert.equal(asked.tool, 'ask_person');
    assert.equal(asked.questions.length, 3);
    assert.equal(asked.questions[1].multiSelect, true);
    await run('answer_agent', { chat: chat.id, ask: asked.id, allow: true, answers: { '片子多长？': '30 秒', '要哪些元素？': '配音, 音乐' } });
    await sent;
    assert.match(read, /片子多长？\n→ 30 秒/);
    assert.match(read, /要哪些元素？\n→ 配音, 音乐/);
    assert.match(read, /什么风格？\n→ \(skipped: decide yourself\)/, "a question left out is the agent's to decide");
    const after = await run('get_chat', { id: chat.id });
    assert.deepEqual(after.messages.at(-1).asks[0].answers, { '片子多长？': '30 秒', '要哪些元素？': '配音, 音乐' });
    assert.match(answersText([], {}), /skipped the questions/);
  } finally {
    ENGINES.claude = real;
  }
});

test('stopping a turn after its question was answered stops it, and nothing throws', async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const real = ENGINES.claude;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i) {
      await i.question!([{ question: 'Which look?', options: [{ label: 'Paper' }, { label: 'Film' }] }]);
      // building, until it is stopped
      await new Promise((_, fail) => i.signal!.addEventListener('abort', () => fail(new Error('stopped')), { once: true }));
      return { text: '', tools: [] };
    },
  };
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    const sent = run('chat_send', { chat: chat.id, text: 'make a promo' }).catch(() => {});
    let asked: any;
    for (let k = 0; k < 50 && !asked; k++) {
      await new Promise((r) => setTimeout(r, 20));
      asked = ctxRef.chats.get(chat.id).messages.at(-1).asks?.[0];
    }
    await run('answer_agent', { chat: chat.id, ask: asked.id, allow: true, answers: { 'Which look?': 'Film' } });
    assert.deepEqual(await run('stop_chat', { id: chat.id }), { stopped: true });
    await sent;
    assert.equal(ctxRef.chats.get(chat.id).messages.at(-1).asks[0].answers['Which look?'], 'Film');
  } finally {
    ENGINES.claude = real;
  }
});

test('the person can leave every question to the agent', async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const real = ENGINES.claude;
  let got: unknown;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i, on) {
      got = await i.question!([{ question: 'Which look?', options: [{ label: 'Paper' }, { label: 'Film' }] }]);
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [] };
    },
  };
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    const sent = run('chat_send', { chat: chat.id, text: 'make a promo' });
    let asked: any;
    for (let k = 0; k < 50 && !asked; k++) {
      await new Promise((r) => setTimeout(r, 20));
      asked = ctxRef.chats.get(chat.id).messages.at(-1).asks?.[0];
    }
    await run('answer_agent', { chat: chat.id, ask: asked.id, allow: false, answers: { 'Which look?': 'Paper' } });
    await sent;
    assert.deepEqual(got, {}, 'skipping drops any picks');
    const after = await run('get_chat', { id: chat.id });
    assert.equal(after.messages.at(-1).asks[0].allow, false);
    assert.equal(after.messages.at(-1).asks[0].answers, undefined);
  } finally {
    ENGINES.claude = real;
  }
});

test('a reply keeps its thoughts and tool calls where they came in the text, streams them in order, and says what it took', async () => {
  const { createHandler } = await import('../server/http.ts');
  const { registry } = await import('../ops/registry.ts');
  const { ENGINES } = await import('../agent/engines.ts');
  const real = ENGINES.claude;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(_i, on) {
      on({ kind: 'thinking', text: 'look first' });
      const a = { name: 'still', input: { composition: 'teaser' }, ok: true };
      on({ kind: 'tool', call: a });
      on({ kind: 'text', text: 'found it' });
      const b = { name: 'set_props', ok: true };
      on({ kind: 'tool', call: b });
      on({ kind: 'text', text: 'fixed' });
      const used = { provider: 'anthropic', model: 'claude-haiku-5-5', input: 20, output: 30, cacheRead: 100, cacheWrite: 0 };
      on({ kind: 'usage', usage: used, billing: 'subscription' });
      return { text: 'found it\n\nfixed', tools: [a, b] };
    },
  };
  const server = http.createServer(createHandler(ctxRef.project, { registry, ctx: ctxRef }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/ops/chat_send`, {
      method: 'POST',
      body: JSON.stringify({ chat: chat.id, text: '看看', stream: true }),
    });
    const kinds = (await res.text())
      .split('\n')
      .map((l) => /"type":"(reasoning-start|text-start|tool-input-available)"/.exec(l)?.[1])
      .filter(Boolean);
    assert.deepEqual(
      kinds,
      ['reasoning-start', 'tool-input-available', 'text-start', 'tool-input-available', 'text-start'],
      'streamed in the order it happened',
    );
    const saved = (await run('get_chat', { id: chat.id })).messages.at(-1);
    assert.deepEqual(
      saved.tools.map((t: any) => [t.name, t.at]),
      [
        ['still', 0],
        ['set_props', 'found it'.length],
      ],
    );
    assert.deepEqual(saved.thinking, [{ text: 'look first', at: 0, tools: 0 }]);
    assert.equal(saved.usage.input, 120);
    assert.equal(saved.usage.output, 30);
    assert.ok(saved.usage.ms >= 0, 'how long it took');
    // at Haiku's official price: 20 in, 100 read from the cache, 30 out
    assert.ok(Math.abs(saved.usage.cost - (20 * 0.1 + 100 * 0.01 + 30 * 0.5) / 1e6) < 1e-12, 'what it cost');
    assert.equal(saved.usage.costSource, 'price');
  } finally {
    server.close();
    ENGINES.claude = real;
  }
});

test('a note that names a skill hands the agent that skill, and its pictures as references to look at', async () => {
  const c = ctxRef.chats.create('deepseek', 'teaser');
  const n = await run('add_note', {
    composition: 'teaser',
    t: 1,
    text: '照这张图的感觉 /brief',
    mentions: ['skill:brief', 'media:media/look.png', 'media:media/hum.mp3'],
  });
  const said = (skill?: string) =>
    ctxRef.chats.compose(c, {
      id: 'm',
      role: 'user',
      text: '改',
      at: new Date().toISOString(),
      skill,
      quotes: [{ kind: 'note', composition: 'teaser', id: n.id }],
    });
  const words = said();
  assert.match(words, /^<skill name="brief">\n/);
  // a picture is a reference to look at; a sound is not one
  assert.match(words, /Reference pictures the person attached to the notes \(media:media\/look\.png\): look \{ media \}/);
  assert.doesNotMatch(words, /attached to the notes \([^)]*hum\.mp3/);
  // a follow-up names a picture the same way, and keeps it on its reply
  await run('reply_note', { composition: 'teaser', id: n.id, text: '再参考这张', mentions: ['media:media/more.webp'] });
  assert.deepEqual((await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === n.id).thread.at(-1).mentions, ['media:media/more.webp']);
  assert.match(said(), /\(media:media\/look\.png, media:media\/more\.webp\)/);
  // the message's own skill wins over the note's
  assert.match(said('mark'), /^<skill name="mark">/);
  assert.doesNotMatch(said('mark'), /<skill name="brief">/);
});

test('a note brings everything it is about as it is now: several picked elements, a track, or what is on screen over its stretch, and their trail', async () => {
  const c = ctxRef.chats.create('deepseek', 'teaser');
  const prompt = async (note: Record<string, unknown>) => {
    const n = await run('add_note', { composition: 'teaser', text: '再调一下', ...note });
    return ctxRef.chats.compose(c, {
      id: 'm',
      role: 'user',
      text: '再调一下',
      at: new Date().toISOString(),
      quotes: [{ kind: 'note', composition: 'teaser', id: n.id }],
    });
  };
  // each with its JSON Pointer, the nested compositions it sits in, and its time in the film (ops/where.ts, as list_notes gives it)
  const block = (id: string) =>
    new RegExp(
      `<element id="${id}" path="/elements/\\d+/elements/\\d+" nesting="\\w+" time="[\\d.]+–[\\d.]+s"( in-range="[\\d.]+–[\\d.]+s" own="[\\d.]+–[\\d.]+s")?>`,
    );
  // several elements picked together: each in full, not only the first
  const many = await prompt({ t: 2.667, to: 5.333, element: 'card1', elements: ['card1', 'card2', 'card3'], mentions: ['component:m3e-button'] });
  assert.match(many, /mentions="component:m3e-button"/);
  assert.match(many, /<note [^>]*elements="card1, card2, card3"[^>]*trail="none">/);
  for (const id of ['card1', 'card2', 'card3']) assert.match(many, block(id));
  assert.doesNotMatch(many.split('<composition-now')[0], /<element id="label1"/);
  // with the motion they use measured, so a change to their timing needs no list_motion first
  assert.match(many, /<motion-used>\n    grow \(enter\): \[\{"prop":"scale","from":0\.6,[^\n]*"settle":/);
  // a track: every element showing its asset
  const track = await prompt({ t: 2.667, to: 5.333, track: 'cardLabel' });
  for (const id of ['label1', 'label2', 'label3']) assert.match(track, block(id));
  assert.doesNotMatch(track.split('<composition-now')[0], /<element id="card1"/);
  // a stretch with nothing picked: what is on screen in it, on whole frames (5.333 is where action starts)
  const range = await prompt({ t: 5.333, to: 8 });
  assert.match(range, /<note [^>]*in="action" time-in-it="0.000" frame="160" to-frame="240" elements-here="cta, ask" trail="none">/);
  assert.match(range, block('ask'));
  assert.match(range, block('cta'));
  // each with its part of the stretch, on the film's clock and on its own (cta starts at 5.333 too)
  assert.match(range, /<element id="cta" [^>]*time="5\.333–8s" in-range="5\.333–8\.000s" own="0\.000–2\.667s">/);
  // 批注 in a nested composition's tab: about it whole, and where the moment falls on its own clock (team starts at 2.667)
  const nested = await prompt({ t: 4, element: 'team' });
  assert.match(nested, /<note [^>]*element="team"[^>]*time-in-element="1.333"/);
  // 批注 on the composition itself: no element, and none is made one; what is on screen comes as what is here
  const whole = await prompt({ t: 1.2 });
  assert.doesNotMatch(whole, /<note [^>]*(element=|elements=|time-in-element=)/);
  assert.match(whole, /<note [^>]*elements-here="/);
  // earlier feedback on what it points at comes with it, so the agent need not read the trail
  const first = (await run('list_notes', { composition: 'teaser' })).find((n: any) => n.layers?.includes('card1'));
  const mentioned = ctxRef.chats.compose(c, { refs: [{ kind: 'note', id: first.id, composition: 'teaser' }], text: '改这一条' });
  assert.match(mentioned, /<mention kind="note"[^>]*mentions="component:m3e-button"/);
  assert.match(mentioned, block('card2'));
  await run('reply_note', { composition: 'teaser', id: first.id, text: '还是慢' });
  const again = await prompt({ t: 2.667, to: 5.333, elements: ['card2'] });
  assert.match(
    again,
    /<trail>\[\{"id":"[^"]+","text":"再调一下","status":"open","layer":"card1","thread":\[\{"author":"[^"]+","text":"还是慢"\}\]\}\]<\/trail>/,
  );
  await assert.rejects(run('add_note', { composition: 'teaser', t: 1, text: 'x', elements: ['nope'] }), /element "nope" is not in teaser/);
  await assert.rejects(run('add_note', { composition: 'teaser', t: 1, text: 'x', track: 'nope' }), /no element in teaser is on track "nope"/);
});

test('prompt_preview gives each quote and mention of an unsent message the words chat_send puts in its prompt', async () => {
  const c = ctxRef.chats.create('deepseek', 'teaser');
  const quotes = [{ kind: 'moment', composition: 'teaser', t: 5.333, to: 8 }];
  const refs = [{ kind: 'composition', id: 'teaser' }];
  const shown = await run('prompt_preview', { chat: c.id, quotes, refs });
  assert.equal(shown.quotes.length, 1);
  assert.equal(shown.refs.length, 1);
  assert.match(shown.quotes[0], /^<moment composition="teaser" t="5\.333" to="8\.000"[^>]*>/);
  assert.match(shown.quotes[0], /<element id="cta" /);
  const prompt = ctxRef.chats.compose(c, { id: 'm', role: 'user', text: '看看', at: new Date().toISOString(), quotes, refs } as never);
  for (const part of [...shown.quotes, ...shown.refs]) assert.ok(prompt.includes(part), part.slice(0, 80));
  // with no conversation yet: the composition the message is about
  const fresh = await run('prompt_preview', { composition: 'teaser', refs });
  assert.deepEqual(fresh, { quotes: [], refs: shown.refs });
});

test('while a turn runs, list_projects and working_projects mark its project; once it ends, no longer', async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const real = ENGINES.claude;
  let finish = () => {};
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn() {
      await new Promise<void>((r) => (finish = r));
      return { text: '好了', tools: [] };
    },
  };
  try {
    await run('open_project', { dir: ctxRef.project.dir });
    const mine = async () => ((await run('list_projects', {})) as any[]).find((p) => p.dir === ctxRef.project.dir);
    assert.equal((await mine()).working, undefined);
    const chat = await run('new_chat', { engine: 'claude' });
    const sent = run('chat_send', { chat: chat.id, text: '做个片子' });
    for (let k = 0; k < 50 && !(await mine()).working; k++) await new Promise((r) => setTimeout(r, 20));
    assert.equal((await mine()).working, true);
    // the Studio asks this one every few seconds: from memory, with the project's id
    assert.deepEqual(await run('working_projects', {}), [{ id: (await mine()).id, dir: ctxRef.project.dir }]);
    finish();
    await sent;
    assert.equal((await mine()).working, undefined);
    assert.deepEqual(await run('working_projects', {}), []);
  } finally {
    ENGINES.claude = real;
  }
});

test('a question no one answers does not hold the turn: it goes on with the recommendation, and a later answer comes as a message', async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const real = ENGINES.claude;
  const was = process.env.MOGA_QUESTION_MS;
  process.env.MOGA_QUESTION_MS = '50';
  const heard: string[] = [];
  let got: Record<string, string> | undefined;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i, on) {
      heard.push(i.prompt);
      if (heard.length === 1) got = await i.question!([{ question: 'Which look?', options: [{ label: 'Paper' }, { label: 'Film' }] }]);
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [] };
    },
  };
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    await run('chat_send', { chat: chat.id, text: 'make a promo' });
    assert.match(got!['Which look?']!, /^Paper \(your recommendation/);
    // the card stays open after the turn, and an answer to it is the person's next message
    const asked = ctxRef.chats.get(chat.id).messages.at(-1).asks[0];
    assert.equal(asked.allow, undefined);
    assert.equal(ctxRef.chats.list().find((c: any) => c.id === chat.id).asking[0].id, asked.id);
    await run('answer_agent', { chat: chat.id, ask: asked.id, allow: true, answers: { 'Which look?': 'Film' } });
    for (let k = 0; k < 100 && heard.length < 2; k++) await new Promise((r) => setTimeout(r, 20));
    assert.match(heard[1]!, /earlier question[\s\S]*Which look\?\n→ Film/);
    const msgs = ctxRef.chats.get(chat.id).messages;
    assert.equal(msgs[1].asks[0].answers['Which look?'], 'Film');
  } finally {
    ENGINES.claude = real;
    if (was === undefined) delete process.env.MOGA_QUESTION_MS;
    else process.env.MOGA_QUESTION_MS = was;
  }
});

test('a conversation file cut short (a crash mid-save) leaves the others listed, and a save replaces a file whole', () => {
  const chats = ctxRef.chats;
  const ok = chats.create('deepseek');
  const dir = path.join(ctxRef.project.dir, 'chats');
  fs.writeFileSync(path.join(dir, 'ctorn.json'), '{"id":"ctorn","messages":[{"ro');
  assert.ok(chats.list().some((c: any) => c.id === ok.id));
  assert.ok(!chats.list().some((c: any) => c.id === 'ctorn'));
  fs.rmSync(path.join(dir, 'ctorn.json'));
  // nothing is left beside the conversation once it is saved
  assert.deepEqual(
    fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')),
    [],
  );
});

test("another device's ask keeps its id: sent again it runs no second turn, and a refusing gate stops the turn at its tool", async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const { turnGates } = await import('../ops/live-sync.ts');
  const real = ENGINES.claude;
  const realGate = turnGates.of;
  let turns = 0;
  let refused: string | null = null;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i, on) {
      turns++;
      // as the engines do before each tool (engines.ts PreToolUse, api-chat.ts)
      refused = (await i.gate?.('note')) ?? null;
      if (refused) throw new Error(refused);
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [] };
    },
  };
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    const first = await run('chat_send', { chat: chat.id, text: 'once', message: 'ask-1' });
    assert.equal(ctxRef.chats.get(chat.id).messages[0].id, 'ask-1');
    const again = await run('chat_send', { chat: chat.id, text: 'once', message: 'ask-1' });
    assert.equal(turns, 1, 'the conversation had the message: no second turn');
    assert.equal(again.reply.id, first.reply.id);
    turnGates.of = () => async () => 'stopped: the person who sent this request may no longer edit this project';
    await run('chat_send', { chat: chat.id, text: 'twice', message: 'ask-2' });
    assert.match(String(refused), /may no longer edit/);
    assert.equal(ctxRef.chats.get(chat.id).messages.at(-1).status, 'error');
  } finally {
    ENGINES.claude = real;
    turnGates.of = realGate;
  }
});

test("a turn is gated by another device's ask only when it answers the ask's message, not a message of the person's", async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const { turnGates } = await import('../ops/live-sync.ts');
  const real = ENGINES.claude;
  const realGate = turnGates.of;
  const asked: string[] = [];
  let refused: string | null = null;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(i, on) {
      refused = (await i.gate?.('note')) ?? null;
      if (refused) throw new Error(refused);
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [] };
    },
  };
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    // as live sync answers: a gate only for the turn of the ask's own message (live-asks.ts gate)
    turnGates.of = (_dir, _chat, message) => (asked.push(message), message === 'ask-9' ? async () => 'stopped: this request was cancelled' : undefined);
    await run('chat_send', { chat: chat.id, text: 'mine' });
    assert.equal(refused, null, "the person's own message runs ungated");
    await run('chat_send', { chat: chat.id, text: 'theirs', message: 'ask-9' });
    assert.match(String(refused), /cancelled/);
    assert.equal(asked.length, 2);
    assert.notEqual(asked[0], 'ask-9');
    assert.equal(asked[1], 'ask-9', 'the gate is asked for by the message the turn answers');
  } finally {
    ENGINES.claude = real;
    turnGates.of = realGate;
  }
});

test("an ask queued behind a turn is waited for while it moves to its own turn, however long that takes", async () => {
  const { turnEnded } = await import('../agent/ask-turn.ts');
  // the message is out of the conversation while it moves to its own turn (Chats held.next, then send waiting for the
  // project's lock to take its checkpoint), longer than any fixed wait
  let messages: { id: string; role: string; status?: string }[] = [];
  let moving = true;
  let ended = false;
  const wait = turnEnded(() => ({ messages }), () => undefined, 'ask-q', () => moving).then(() => (ended = true));
  await new Promise((r) => setTimeout(r, 2_500));
  assert.equal(ended, false, 'still moving: its turn has not started');
  moving = false;
  messages = [
    { id: 'ask-q', role: 'user' },
    { id: 'r', role: 'agent', status: 'running' },
  ];
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(ended, false, 'its turn runs');
  messages[1]!.status = 'done';
  await wait;
  // withdrawn: out of the conversation and not moving, the wait ends at once
  await turnEnded(() => ({ messages: [] }), () => undefined, 'gone', () => false);
});

test('a queued message is told as moving for as long as it is out of the conversation on its way to its own turn', async () => {
  const { ENGINES } = await import('../agent/engines.ts');
  const real = ENGINES.claude;
  let release!: () => void;
  const first = new Promise<void>((r) => (release = r));
  let turns = 0;
  ENGINES.claude = {
    ...real,
    available: () => ({ ok: true, detail: 'stub' }),
    async turn(_i, on) {
      if (++turns === 1) await first;
      on({ kind: 'text', text: 'ok' });
      return { text: 'ok', tools: [] };
    },
  };
  const chats = ctxRef.chats;
  const save = chats.save;
  const missing: boolean[] = [];
  try {
    const chat = await run('new_chat', { engine: 'claude' });
    const running = run('chat_send', { chat: chat.id, text: 'mine' });
    await new Promise((r) => setTimeout(r, 50));
    await run('chat_send', { chat: chat.id, text: 'theirs', message: 'ask-q', queue: true });
    chats.save = function (c: { id: string; messages: { id: string }[] }) {
      if (c.id === chat.id && !c.messages.some((m) => m.id === 'ask-q')) missing.push(chats.moving(chat.id, 'ask-q'));
      return save.call(this, c);
    };
    release();
    await running;
    for (let i = 0; i < 100 && turns < 2; i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(turns, 2);
    assert.ok(missing.length, 'the message left the conversation on its way');
    assert.ok(
      missing.every((m) => m),
      'told as moving whenever it was out',
    );
    for (let i = 0; i < 100 && chats.moving(chat.id, 'ask-q'); i++) await new Promise((r) => setTimeout(r, 20));
    assert.equal(chats.moving(chat.id, 'ask-q'), false, 'no longer moving once in its own turn');
  } finally {
    ENGINES.claude = real;
    chats.save = save;
  }
});
