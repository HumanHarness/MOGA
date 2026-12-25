// What an agent turn sends the model: the operations editing needs, the rest one line each until loaded, the app's
// own operations never; and tool answers as small as they can say the same thing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { FILE_TOOLS } from '../agent/files.ts';
import { AGENT_OPS, CORE, LOAD, RUN, lean, toolset } from '../agent/toolset.ts';
import { modeOf, modeSystem } from '../agent/modes.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compactResult } from '../agent/results.ts';
import { apiTurn } from '../agent/api-chat.ts';
import { lintedTurn } from '../agent/engines.ts';
import { touch, type Touched } from '../agent/endlint.ts';
import type { TurnInput } from '../agent/turn.ts';

const all = [...registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input })), ...FILE_TOOLS];
const names = (s: ReturnType<typeof toolset>) => s.functions().map((f) => f.function.name);

test('a turn starts with the core operations, the file tools that edit a composition and load_tools; only the operations pinned for agents are there', () => {
  const s = toolset(all);
  const sent = names(s);
  for (const n of CORE) assert.ok(sent.includes(n), n);
  for (const n of ['read', 'edit', 'write', 'grep', 'ls']) assert.ok(sent.includes(n), n);
  assert.ok(!sent.includes('find') && !sent.includes('bash'));
  for (const n of [
    'edit_elements',
    'edit_tsx',
    'set_props',
    'put_composition',
    'get_composition',
    'new_composition',
    'add_null',
    'nest_composition',
    'use_template',
  ])
    assert.ok(!sent.includes(n) && !s.has(n), n);
  // A mention and a saved conversation cannot bring an unlisted tool back.
  const code = names(toolset(all, '<mention kind="code" codebase="web" path="/src/Button.tsx" role="component"/>'));
  assert.deepEqual(code, sent);
  const resumed = toolset([...all, { name: 'bash', inputSchema: {} }], '', ['find', 'bash', 'read']);
  for (const n of ['find', 'bash']) assert.ok(!resumed.has(n) && !names(resumed).includes(n));
  assert.deepEqual(sent.slice(-2), [LOAD, RUN]);
  for (const o of registry.operations) assert.equal(s.has(o.name), AGENT_OPS.has(o.name), o.name);
  // a fraction of every schema
  assert.ok(JSON.stringify(s.functions()).length < JSON.stringify(all).length / 4);
  // every operation that is not sent is listed in load_tools by name, under its area
  const loader = s.functions().at(-2)!.function.description!;
  for (const o of registry.operations) if (!sent.includes(o.name)) assert.equal(new RegExp(`\\b${o.name}\\b`).test(loader), AGENT_OPS.has(o.name), o.name);
  assert.doesNotMatch(s.load(['nest_elements', 'describe']), /\b(?:nest_composition|use_template)\b/);
  assert.match(loader, /Versions: history, link/);
  assert.match(loader, /Output: render, export_frame/);
  assert.doesNotMatch(loader, /Other:/);
  // what only the person does (signing in to the Hub, translations) is no agent's
  for (const n of ['chat_send', 'beta_redeem', 'hub_sign_in', 'hub_publish', 'list_strings']) assert.doesNotMatch(loader, new RegExp(`\\b${n}\\b`));
});

test('the first message cannot grow the schema; tools are read with load_tools and called with run, and the functions never change', () => {
  const s = toolset(all, '<skill name="rule">… split_element, then undo; list_features is search now …</skill>');
  // what is no agent's tool (undo: the person's) is not sent even when named
  assert.ok(!names(s).includes('split_element') && !names(s).includes('undo'));
  // an operation another covers is not sent even when named: the one that covers it is
  assert.ok(!names(s).includes('list_features') && names(s).includes('search'));
  assert.ok(!names(s).includes('describe'));
  const before = JSON.stringify(s.functions());
  const said = s.load(['describe', 'nope', 'edit_elements', 'list_features', 'look']);
  assert.match(said, /^describe: /);
  assert.match(said, /input: \{"type":"object"/);
  assert.match(said, /look \(one of your functions: call it directly\)/);
  assert.match(said, /edit_elements is the person's, in the Studio or on the command line: change the composition's file instead/);
  assert.match(said, /list_features is not an agent's tool: use search/);
  assert.match(said, /no such operation: nope/);
  // loading sends nothing new: the request's prefix, tools first, stays the same and the provider's cache holds
  assert.equal(JSON.stringify(s.functions()), before);
  assert.ok(s.has('render') && !s.has('chat_send'));
  // the next turn of the conversation sends exactly what the first one did, whatever its message names
  const next = toolset(all, 'now describe', s.loaded());
  assert.equal(JSON.stringify(next.functions()), before);
});

test('tool answers go in as compact JSON, and a long one is cut with how to ask for less', () => {
  assert.equal(compactResult('get_asset', JSON.stringify({ a: [1, 2], b: 'x' }, null, 2)), '{"a":[1,2],"b":"x"}');
  assert.equal(compactResult('read', '  1\thello'), '  1\thello');
  const long = compactResult('timeline', JSON.stringify({ x: 'y'.repeat(50) }), 20);
  assert.deepEqual(JSON.parse(long), { truncated: true });
  const large = compactResult('timeline', JSON.stringify({ text: '"\n'.repeat(10000) }));
  assert.ok(large.length <= 12000);
  assert.equal(JSON.parse(large).truncated, true);
});

test("an edit's answer leaves out the document it saved and keeps what lint found and the reminder", () => {
  const answer = { version: 2, meta: { title: 't' }, elements: [{ id: 'a', type: 'text' }], lint: { errors: 0, warnings: 1, issues: [] }, reminder: 'r' };
  assert.deepEqual(JSON.parse(compactResult('set_props', JSON.stringify(answer, null, 2))), {
    saved: '1 elements (read its file)',
    lint: { errors: 0, warnings: 1, issues: [] },
    reminder: 'r',
  });
  // reading a composition keeps it whole
  const doc = { version: 2, elements: [{ id: 'a' }] };
  assert.deepEqual(JSON.parse(compactResult('get_composition', JSON.stringify(doc))), doc);
});

test('the agent reads lean schemas: no patterns, shared words said once, a batch names the fields it repeats', () => {
  const sent = toolset(all).functions();
  const edit = sent.find((f) => f.function.name === 'edit')!.function.parameters as any;
  // (grep's and find's own pattern parameter stays: it is an argument, not a JSON Schema pattern)
  assert.doesNotMatch(JSON.stringify(sent), /"pattern":"/);
  assert.equal(edit.properties.feedback.description, 'Ids of the feedback this change answers');
  // a file edit can finish the request with its reply, as an edit operation can
  assert.ok(edit.properties.reply);
  // a batch still names the fields the single form describes, instead of repeating them
  const motion = { type: 'array', items: { type: 'object', properties: { use: { type: 'string' }, at: { type: 'number' } } } };
  const batch = {
    type: 'object',
    properties: { motion, elements: { type: 'array', items: { type: 'object', properties: { element: { type: 'string' }, motion } } } },
  };
  assert.deepEqual((lean(batch) as any).properties.elements.items.properties.motion, { description: 'as motion above' });
  // the schema itself is left whole: the operation still checks it all
  assert.ok(batch.properties.elements.items.properties.motion.items);
});

test('a turn that changed a composition is linted once at its end, and errors on what it touched send it back', async (t) => {
  const asked: any[] = [];
  const replies = [
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'a', type: 'function', function: { name: 'move_camera', arguments: '{"composition":"teaser","camera":"orbit","dolly":400}' } }],
    },
    { role: 'assistant', content: '推进了' },
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'b', type: 'function', function: { name: 'move_camera', arguments: '{"composition":"teaser","camera":"orbit","dolly":-240}' } }],
    },
    { role: 'assistant', content: '调整到 160' },
  ];
  t.mock.method(globalThis, 'fetch', async (_u: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return Response.json({ choices: [{ message: replies[asked.length - 1] }] });
  });
  const ran: [string, any][] = [];
  let lints = 0;
  const tools = {
    list: async () => [
      { name: 'move_camera', inputSchema: { type: 'object' } },
      { name: 'lint', inputSchema: { type: 'object' } },
    ],
    call: async (name: string, input: any) => {
      ran.push([name, input]);
      if (name !== 'lint') return { ok: true, text: '{"saved":"1 elements"}' };
      // the first lint finds a camera error, and an older error on another layer it leaves alone
      const issues =
        lints++ === 0
          ? [
              { rule: 'depth/subject-lost', severity: 'error', element: 'orbit', message: 'too close', fix: 'Pull back' },
              { rule: 'layout/overflow', severity: 'error', layer: 'cta', message: 'old' },
            ]
          : [];
      return { ok: true, text: JSON.stringify({ errors: issues.length, issues }) };
    },
    close() {},
  };
  const r = await apiTurn(
    { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
    tools,
    { system: 's', prompt: 'p', conversation: 'c', projectDir: '', repo: '' },
    () => {},
  );
  assert.equal(r.text, '推进了\n\n调整到 160');
  assert.deepEqual(
    ran.filter(([n]) => n === 'lint').map(([, i]) => i),
    [
      { composition: 'teaser', render: true },
      { composition: 'teaser', render: true },
    ],
  );
  const back = asked[2].messages.at(-1);
  assert.equal(back.role, 'user');
  assert.match(back.content, /<lint composition="teaser" errors="1">\n- depth\/subject-lost on orbit: too close \(Pull back\)/);
  assert.doesNotMatch(back.content, /cta/);
  assert.equal(asked.length, 4);
});

test('an edit that already says its reply ends the turn when lint is clean, and goes on when it is not', async (t) => {
  const asked: any[] = [];
  // the reply comes with the call: as the call's reply, or as text beside it
  const edit = (id: string, size: number, reply: string) => ({
    role: 'assistant',
    content: id === 'a' ? reply : null,
    tool_calls: [
      {
        id,
        type: 'function',
        function: {
          name: 'edit',
          arguments: JSON.stringify({
            path: 'compositions/teaser.tsx',
            edits: [{ oldText: id === 'a' ? 'size={100}' : 'size={400}', newText: `size={${size}}` }],
            ...(id === 'b' ? { reply } : {}),
          }),
        },
      },
    ],
  });
  // the first edit overflows: the model sees why and edits again, saying its reply with that edit too
  const replies = [edit('a', 400, '放大了'), edit('b', 160, '放大到 160')];
  t.mock.method(globalThis, 'fetch', async (_u: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return Response.json({ choices: [{ message: replies[asked.length - 1] }] });
  });
  let lints = 0;
  const tools = {
    list: async () => [
      { name: 'edit', inputSchema: { type: 'object' } },
      { name: 'lint', inputSchema: { type: 'object' } },
    ],
    call: async (name: string) => {
      if (name !== 'lint') return { ok: true, text: '{"saved":"1 elements"}' };
      const issues = lints++ === 0 ? [{ rule: 'layout/overflow', severity: 'error', layer: 'headline', message: 'runs off' }] : [];
      return { ok: true, text: JSON.stringify({ errors: issues.length, issues }) };
    },
    close() {},
  };
  const r = await apiTurn(
    { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
    tools,
    { system: 's', prompt: 'p', conversation: 'c', projectDir: '', repo: '' },
    () => {},
  );
  assert.equal(asked.length, 2, 'no request only to say what the edit did');
  assert.match(asked[1].messages.at(-1).content, /layout\/overflow on headline/);
  assert.equal(r.text, '放大了\n\n放大到 160');
  // the transcript ends on the reply, as if said after the answers
  assert.equal((r.transcript!.messages.at(-1) as { role: string }).role, 'assistant');
});

test('a lint slower than the wait does not hold the reply: its errors come with the next message', async (t) => {
  process.env.MOGA_LINT_WAIT_MS = '20';
  t.after(() => delete process.env.MOGA_LINT_WAIT_MS);
  const asked: any[] = [];
  const replies = [
    {
      role: 'assistant',
      content: '放大了',
      tool_calls: [
        {
          id: 'a',
          type: 'function',
          function: { name: 'edit', arguments: '{"path":"compositions/teaser.tsx","edits":[{"oldText":"size={100}","newText":"size={400}"}]}' },
        },
      ],
    },
    { role: 'assistant', content: '改小了' },
  ];
  t.mock.method(globalThis, 'fetch', async (_u: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return Response.json({ choices: [{ message: replies[asked.length - 1] }] });
  });
  const tools = {
    list: async () => [
      { name: 'edit', inputSchema: { type: 'object' } },
      { name: 'lint', inputSchema: { type: 'object' } },
    ],
    call: async (name: string) => {
      if (name !== 'lint') return { ok: true, text: '{"saved":"1 elements"}' };
      await new Promise((r) => setTimeout(r, 100));
      return {
        ok: true,
        text: JSON.stringify({ errors: 1, issues: [{ rule: 'layout/overflow', severity: 'error', layer: 'headline', message: 'runs off' }] }),
      };
    },
    close() {},
  };
  const api = { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' as const };
  const first = await apiTurn(api, tools, { system: 's', prompt: 'p', conversation: 'slow', projectDir: '', repo: '' }, () => {});
  assert.equal(asked.length, 1);
  assert.equal(first.text, '放大了');
  await apiTurn(api, tools, { system: 's', prompt: '再看看', conversation: 'slow', projectDir: '', repo: '', transcript: first.transcript }, () => {});
  const sent = asked[1].messages.at(-1).content;
  assert.match(sent, /layout\/overflow on headline[\s\S]*from your last turn[\s\S]*再看看$/);
});

test('a Claude Code or Codex turn is linted at its end, and errors on what it touched go back in the same session', async () => {
  const prompts: [string, string | undefined][] = [];
  const turns = [
    { text: '放大了', session: 's1', tools: [{ name: 'edit', input: { path: 'compositions/teaser.tsx' } }] },
    { text: '挪开了', session: 's1', tools: [{ name: 'edit', input: { path: 'compositions/teaser.tsx' }, ok: true }] },
  ];
  const run = async (i: TurnInput) => {
    prompts.push([i.prompt, i.session]);
    return turns[prompts.length - 1];
  };
  let lints = 0;
  const lintTools = () => ({
    list: async () => [],
    call: async () => {
      const issues = lints++ === 0 ? [{ rule: 'layout/collision', severity: 'error', layer: 'headline', message: 'overlaps "sub"' }] : [];
      return { ok: true, text: JSON.stringify({ issues }) };
    },
    close() {},
  });
  const r = await lintedTurn(run, { system: 's', prompt: 'p', conversation: 'c', projectDir: '', repo: '' }, () => {}, lintTools);
  assert.equal(lints, 2);
  assert.equal(prompts.length, 2);
  assert.match(prompts[1][0], /<lint composition="teaser" errors="1">\n- layout\/collision on headline/);
  assert.equal(prompts[1][1], 's1');
  assert.equal(r.text, '放大了\n\n挪开了');
  assert.equal(r.tools.length, 2);
});

test("a file tool that wrote a TSX composition, ours or Claude Code's, has it linted at the end of the turn", () => {
  const touched: Touched = new Map();
  assert.equal(touch(touched, 'edit', { path: 'compositions/teaser.tsx', edits: [] }), true);
  assert.equal(touch(touched, 'Edit', { file_path: '/p/demo/compositions/intro.tsx' }), true);
  assert.equal(touch(touched, 'write', { path: 'notes/a.md' }), false);
  assert.equal(touch(touched, 'read', { path: 'compositions/teaser.tsx' }), false);
  assert.deepEqual(
    [...touched],
    [
      ['teaser', null],
      ['intro', null],
    ],
  );
});

test("a tool's picture is shown to the model after the step's answers, and becomes one line once the turn ends", async (t) => {
  const asked: any[] = [];
  const replies = [
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'a', type: 'function', function: { name: 'look', arguments: '{"composition":"teaser","t":2}' } }],
    },
    { role: 'assistant', content: '标题在中间' },
  ];
  t.mock.method(globalThis, 'fetch', async (_u: string, init: RequestInit) => {
    asked.push(JSON.parse(String(init.body)));
    return Response.json({ choices: [{ message: replies[asked.length - 1] }] });
  });
  const tools = {
    list: async () => [{ name: 'look', inputSchema: { type: 'object' } }],
    call: async () => ({ ok: true, text: '{"file":"out/x.jpg"}', images: [{ mimeType: 'image/jpeg', data: 'AAAA' }] }),
    close() {},
  };
  const r = await apiTurn(
    { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
    tools,
    { system: 's', prompt: 'p', conversation: 'c', projectDir: '', repo: '' },
    () => {},
  );
  const [tool, shown] = asked[1].messages.slice(-2);
  assert.equal(tool.role, 'tool');
  assert.equal(shown.role, 'user');
  assert.deepEqual(shown.content[1], { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } });
  const kept = r.transcript!.messages as any[];
  assert.match(kept.find((m) => m.role === 'user' && /image from look/.test(m.content)).content, /seen in an earlier turn/);
  assert.ok(!JSON.stringify(kept).includes('AAAA'));
});

test('edit_elements is an edit: the end lint names its elements and keeps errors on them', async () => {
  const { touch, lintReport } = await import('../agent/endlint.ts');
  const touched = new Map();
  assert.equal(touch(touched, 'edit_elements', { composition: 'teaser', elements: [{ element: 'headline', props: { fontSize: 200 } }] }), true);
  assert.deepEqual([...touched.get('teaser')!], ['headline']);
  const lint = async () => ({
    text: JSON.stringify({
      issues: [
        { rule: 'layout/overflow', severity: 'error', element: 'headline', message: 'runs off' },
        { rule: 'layout/overflow', severity: 'error', element: 'cta', message: 'old' },
      ],
    }),
  });
  const said = await lintReport(lint, touched);
  assert.match(said, /layout\/overflow on headline: runs off/);
  assert.doesNotMatch(said, /cta/);
});

test('a lite conversation reads and edits the composition file, with compact schemas for what a file edit cannot do', () => {
  const s = toolset(all, '', undefined, 'compose');
  const mode = ['edit', 'element_params', 'link', 'load_tools', 'read', 'run', 'write'];
  assert.deepEqual(names(s).sort(), mode);
  assert.ok(!s.has('look') && !s.has(LOAD) && !s.has('edit_elements'));
  const edit = s.functions().find((f) => f.function.name === 'edit')!.function.parameters as { properties: Record<string, unknown> };
  assert.ok('reply' in edit.properties);
  assert.deepEqual(s.input('camera_rig', { composition: 'a', cuts: true }), { composition: 'a', cuts: true });
  // a later turn keeps lite whatever it was sent before
  assert.deepEqual(names(toolset(all, '', ['look', 'edit_elements'], 'compose')).sort(), mode);
});

test('a conversation saved as lite or cut reads as compose or edit', () => {
  assert.equal(modeOf('lite'), 'compose');
  assert.equal(modeOf('cut'), 'edit');
  assert.equal(modeOf('edit'), 'edit');
  assert.equal(modeOf(undefined), undefined);
});

test('a compose conversation lists the TSX components it can place, with the line that imports each and its params', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-modes-'));
  fs.mkdirSync(path.join(dir, 'packages/@moga/motion'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'packages/@moga/motion/title-card.tsx'),
    "// <title-card> (examples/motion): one idea, centred. More words.\nexport const params = {\n  title: { type: 'string', default: 'Make it move' },\n  delay: { type: 'number', default: 0.2, min: 0 },\n};\nexport default () => <Text id=\"t\" text={title} />;\n",
  );
  const s = modeSystem('compose', 'p', { dir, media: () => '' });
  assert.match(s, /\n- <TitleCard> from "@moga\/motion\/title-card\.tsx": one idea, centred\. params: title="Make it move", delay\*=0\.2\n/);
  assert.match(s, /Change it with edit: every change in one call/);
});

test('an edit conversation reads what footage says before it cuts, and marks what is transcribed; compose has no such tools', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-modes-'));
  const edit = modeSystem('edit', 'p', { dir, media: () => '- media/talk.mp4 (video 20 s, transcribed)' });
  assert.match(edit, /transcribe each such file/);
  assert.match(edit, /run add_captions after the cut is settled/);
  assert.doesNotMatch(modeSystem('compose', 'p', { dir, media: () => '' }), /add_captions/);
  const speech = ['transcribe', 'transcript', 'add_captions', 'camera_rig'];
  const of = (mode: 'edit' | 'compose') => speech.map((name) => toolset(all, '', undefined, mode).has(name));
  assert.deepEqual(of('edit'), [true, true, true, true]);
  assert.deepEqual(of('compose'), [false, false, false, true]);
});

test('a params object is read as the literal it is; an expression in it is not read', async () => {
  const { literalOf } = await import('../core/literal.ts');
  assert.deepEqual(literalOf('{ a: \'x\', "b": -0.05, c: [1, "two"], d: { e: true }, }'), { a: 'x', b: -0.05, c: [1, 'two'], d: { e: true } });
  assert.equal(literalOf('{ a: 1 + 2 }'), undefined);
  assert.deepEqual(literalOf(String.raw`['it\'s', "\u4e2d\n\\"]`), ["it's", '中\n\\']);
});

test('camera lint follows the edited camera, including when only the subject is named', () => {
  const touched: Touched = new Map();
  const input = { composition: 'film', elements: ['kiko'] };
  assert.equal(touch(touched, 'camera_rig', input), false);
  assert.ok(touch(touched, 'look_at', { ...input, camera: 'orbit' }));
  assert.deepEqual(touched.get('film'), new Set(['orbit']));
  assert.ok(touch(touched, 'look_at', input));
  assert.equal(touched.get('film'), null);
});

test('the API loop discovers poses on demand and never dispatches a hidden, nested or ambiguous call', async (t) => {
  const asked: string[] = [];
  const requests: [string, unknown][] = [
    ['load_tools', { names: ['camera_rig'] }],
    ['run', { name: 'camera_rig', input: { composition: 'film', camera: 'hero', at: 1 } }],
    ['load_tools', { names: ['undo'] }],
    ['run', { name: 'undo', input: {} }],
    ['run', { name: 'run', input: { name: 'move_camera', input: {} } }],
    ['run', { name: 'move_camera', input: {}, calls: [] }],
  ];
  const dispatch: string[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const { tools, messages } = JSON.parse(String(init.body));
    assert.deepEqual(tools.map((t: { function: { name: string } }) => t.function.name).sort(), [
      'edit',
      'element_params',
      'link',
      'load_tools',
      'read',
      'run',
      'write',
    ]);
    const i = asked.length;
    asked.push(messages.at(-1).content);
    const req = requests[i];
    return Response.json({
      choices: [
        {
          message: req
            ? {
                role: 'assistant',
                content: null,
                tool_calls: [{ id: 'turn' + i, type: 'function', function: { name: req[0], arguments: JSON.stringify(req[1]) } }],
              }
            : { role: 'assistant', content: 'done' },
        },
      ],
    });
  });
  await apiTurn(
    { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
    {
      list: async () => [...all.filter((t) => t.name !== 'camera_rig'), { name: 'run', inputSchema: {} }, { name: 'load_tools', inputSchema: {} }],
      call: async (name, input) => {
        dispatch.push(name);
        return { ok: true, text: name === 'load_tools' ? 'camera_rig: pose schema' : JSON.stringify(input) };
      },
      close() {},
    },
    { system: 's', prompt: 'p', conversation: 'restricted-camera', mode: 'compose', projectDir: '', repo: '' },
    () => {},
  );
  assert.deepEqual(dispatch, ['load_tools', 'camera_rig']);
  assert.match(asked[1]!, /pose schema/);
  assert.match(asked[2]!, /hero/);
});

test('local toolsets discover only available camera calculations and keep their schema list stable', () => {
  for (const mode of ['compose', 'edit'] as const) {
    const s = toolset(all, '', undefined, mode);
    const before = names(s);
    assert.ok(!before.includes('camera_rig') && !before.includes('move_camera'));
    assert.match(s.load(['camera_rig']), /input: .*camera/);
    assert.match(s.load(['undo']), /no such operation/);
    assert.ok(!s.has('add_camera') && !s.has('undo') && !s.has('bash'));
    assert.deepEqual(names(s), before);
  }
});

test('the API loop keeps a comparison link’s pinned versions with the call, and nothing of other answers', async (t) => {
  const pinned = [
    { composition: 'a', version: 'c1' },
    { composition: 'b', version: 'c1' },
  ];
  const requests: [string, unknown][] = [
    ['run', { name: 'link', input: { compare: [{ composition: 'a' }, { composition: 'b' }] } }],
    ['look', { composition: 'a' }],
  ];
  let k = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    const req = requests[k];
    const message = req
      ? { role: 'assistant', content: null, tool_calls: [{ id: 'c' + k, type: 'function', function: { name: req[0], arguments: JSON.stringify(req[1]) } }] }
      : { role: 'assistant', content: 'done' };
    k++;
    return Response.json({ choices: [{ message }] });
  });
  const r = await apiTurn(
    { url: 'https://x', key: 'k', model: 'm', provider: 'opencode-go' },
    {
      list: async () => all.filter((x) => AGENT_OPS.has(x.name)),
      call: async (name) => ({
        ok: true,
        text: JSON.stringify(name === 'link' ? { desktop: 'moga://x', compare: pinned, commit: 'c1' } : { file: 'out/a.png' }),
      }),
      close() {},
    },
    { system: 's', prompt: 'p', conversation: 'keeps-pins', projectDir: '', repo: '' },
    () => {},
  );
  assert.deepEqual(
    r.tools.map((c) => [c.name, c.result]),
    [
      ['link', { compare: pinned }],
      ['look', undefined],
    ],
  );
});
