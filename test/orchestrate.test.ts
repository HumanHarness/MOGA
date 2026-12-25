// Orchestration: an orchestrator hands the work to assignments that run at once, each reports back, and the
// orchestrator answers from the reports; an assignment may not change an element another open one owns. The model is
// a stub server speaking the OpenAI chat API; the assignments' MCP servers are the real ones.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { tmpProject } from './helpers.ts';
import { elementsNamed } from '../agent/claims.ts';
import { toolset } from '../agent/toolset.ts';
import { orchestratorTools } from '../agent/orchestrate.ts';

// a MOGA home of its own: tests running beside it write settings (models, providers) to theirs
process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

const seen: any[] = [];
let srv: http.Server;
let run: (name: string, input: Record<string, unknown>) => Promise<any>;
let chats: any;
let dir: string;
const call = (name: string, args: unknown, id = name) => ({
  role: 'assistant',
  content: null,
  tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
});

// Waits until what a test waits for has happened. Each turn of an assignment starts MOGA's MCP server as a process of its
// own, so a chain of them takes seconds on an idle machine and several times that on a busy one: the bound is for a
// chain that is stuck, not slow (a 30 s one failed under load, #628), and the failure says where it stopped.
async function until(done: () => boolean, where: () => unknown, ms = 180_000) {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) assert.fail(`still waiting after ${ms / 1000} s: ${JSON.stringify(where())}`);
    await new Promise((ok) => setTimeout(ok, 100));
  }
}

before(async () => {
  srv = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const b = JSON.parse(body);
    seen.push(b);
    const system: string = b.messages[0].content;
    const last = b.messages.at(-1);
    const user = [...b.messages].reverse().find((m: any) => m.role === 'user').content as string;
    let message: unknown;
    if (system.startsWith('You are the orchestrator')) {
      if (last.role === 'user' && user.includes('谢谢')) message = { role: 'assistant', content: '不客气。' };
      // a request in two steps: the export is handed out once the cut reports
      else if (last.role === 'user' && user.includes('title="做片子"'))
        message = call('create_assignment', { title: '导出', mode: 'design', text: 'move url down: y 1000', owns: ['url'], last: true });
      else if (last.role === 'user' && user.includes('title="导出"')) message = { role: 'assistant', content: '片子做好了，也导出了。' };
      else if (last.role === 'user' && user.includes('title="进度"')) message = { role: 'assistant', content: '进度收到了。' };
      else if (last.role === 'user' && user.includes('边做边报'))
        message = call('create_assignment', { title: '进度', mode: 'design', text: 'report progress then finish', owns: ['cta'] });
      else if (last.role === 'user' && user.includes('先做片子再导出'))
        message = call('create_assignment', { title: '做片子', mode: 'design', text: 'move cta up: y 600', owns: ['cta'] });
      else if (last.role === 'user' && user.includes('<assignment-report')) message = { role: 'assistant', content: '两件都做完了：按钮上移，标语改了位置。' };
      else if (last.role === 'user')
        message = {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'a1',
              type: 'function',
              function: {
                name: 'create_assignment',
                arguments: JSON.stringify({ title: '按钮上移', mode: 'design', text: 'move cta up: y 600', owns: ['cta'], last: true }),
              },
            },
            {
              id: 'a2',
              type: 'function',
              function: {
                name: 'create_assignment',
                arguments: JSON.stringify({ title: '标语下移', mode: 'design', text: 'move url down: y 1000', owns: ['url'], last: true }),
              },
            },
          ],
        };
      else message = { role: 'assistant', content: '分给了两个对话，同时在做。' };
    } else if (user.includes('report progress then finish')) {
      // an assignment that reports a milestone with the tool, then ends without a completed report
      message =
        last.role === 'user' ? call('report_to_orchestrator', { state: 'progress', summary: '做了一半' }) : { role: 'assistant', content: '全部做完了' };
      assert.ok(
        b.tools.some((t: any) => t.function.name === 'report_to_orchestrator'),
        'an assignment has the report tool',
      );
    } else {
      // an assignment: its first step edits what it was asked to; the url one also tries the cta, which is not its own
      const mine = user.includes('move cta') ? 'cta' : 'url';
      const tried = b.messages.filter((m: any) => m.role === 'tool').length;
      // it edits the file of the scene it is in: a label on the element marks whose change landed
      const mark = (id: string, by: string) => ({
        path: `compositions/teaser/${id === 'cta' ? 'action' : 'endcard'}-frame.tsx`,
        edits: [{ oldText: `id="${id}"\n`, newText: `id="${id}" label="${by}"\n` }],
      });
      if (last.role === 'user') message = call('edit', mark(mine, mine === 'cta' ? 'owner' : 'url'));
      else if (mine === 'url' && tried === 1) message = call('edit', mark('cta', 'steal'), 'steal');
      else message = { role: 'assistant', content: `${mine} 改好了` };
    }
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
  // a conversation edits a composition written in TSX, as a project opened in MOGA is
  await run('convert_project', {});
  chats = ctx.chats;
  dir = ctx.project.dir;
});
after(() => {
  srv?.closeAllConnections();
  srv?.close();
});

test('an operation names its elements: element, elements, layer, and the ids in a patch path', () => {
  assert.deepEqual(elementsNamed({ composition: 'm', elements: [{ element: 'a' }, { element: 'b' }] }).sort(), ['a', 'b']);
  assert.deepEqual(
    elementsNamed({
      name: 'm',
      patch: [
        { op: 'replace', path: '/elements/intro/elements/title/props/text' },
        { op: 'add', path: '/elements/-' },
      ],
    }).sort(),
    ['intro', 'title'],
  );
  assert.deepEqual(elementsNamed({ element: 'x', layers: ['y'] }).sort(), ['x', 'y']);
});

test("an orchestrator's toolset is its assignment tools and asking, with reads only in the reads arm: nothing that edits", () => {
  const all = [...orchestratorTools(true), ...['read', 'look', 'edit_elements', 'write', 'ask_person', 'search'].map((name) => ({ name, inputSchema: {} }))];
  const names = () =>
    toolset(all as never, '', undefined, 'orchestrate')
      .functions()
      .map((f) => f.function.name)
      .sort();
  const own = ['ask_person', 'create_assignment', 'read_assignment', 'resolve_assignment', 'send_to_assignment'];
  assert.deepEqual(names(), own);
  process.env.MOGA_ORCHESTRATOR_READS = '1';
  try {
    assert.deepEqual(names(), [...own, 'look', 'read', 'search'].sort());
  } finally {
    delete process.env.MOGA_ORCHESTRATOR_READS;
  }
  const create = orchestratorTools(true).find((t) => t.name === 'create_assignment')!.inputSchema.properties as any;
  assert.deepEqual(create.mode.enum, ['compose', 'edit', 'design']);
  assert.match(create.mode.description, /^compose: places and times/);
  assert.ok(create.owns && !(orchestratorTools(false).find((t) => t.name === 'create_assignment')!.inputSchema.properties as any).owns);
});

test('an orchestrator hands out, its assignments run at once and report back, and it answers from the reports', async () => {
  const o = await run('new_chat', { engine: 'deepseek', composition: 'teaser', mode: 'orchestrate' });
  assert.equal(o.orchestrator, true);
  const r = await run('chat_send', { chat: o.id, text: '按钮往上一点，标语往下一点' });
  assert.equal(r.reply.status, 'done', r.reply.error);
  assert.deepEqual(
    r.reply.tools.map((t: any) => [t.name, t.ok]),
    [
      ['create_assignment', true],
      ['create_assignment', true],
    ],
  );
  const settled = () => {
    const m = chats.get(o.id).messages;
    const got = m.filter((x: any) => x.from === 'report').flatMap((x: any) => x.reports);
    return got.length === 2 && m.at(-1).role === 'agent' && m.at(-1).status !== 'running';
  };
  await until(settled, () => chats.get(o.id).messages.map((m: any) => m.from ?? m.role));
  const msgs = chats.get(o.id).messages;
  const reports = msgs.filter((x: any) => x.from === 'report');
  assert.deepEqual(reports.flatMap((x: any) => x.reports.map((r: any) => [r.title, r.status])).sort(), [
    ['按钮上移', 'done'],
    ['标语下移', 'done'],
  ]);
  // the first one done waits for the other, still working; handed out as the last, both reach the person as they
  // are, without an orchestrator turn
  assert.equal(reports.length, 1);
  assert.equal(reports[0].quick, true);
  assert.match(msgs[msgs.indexOf(reports[0]) + 1].text, /^\*\*(按钮上移|标语下移)\*\*: .+\n\n\*\*(按钮上移|标语下移)\*\*: /);
  const count = msgs.length;
  const list = await run('list_assignments', { orchestrator: o.id });
  assert.deepEqual(list.map((a: any) => [a.title, a.mode, a.status, a.owns]).sort(), [
    ['按钮上移', 'design', 'idle', ['cta']],
    ['标语下移', 'design', 'idle', ['url']],
  ]);
  // the url assignment could not move the cta, which the other one owns
  const url = list.find((a: any) => a.title === '标语下移');
  const steal = chats
    .get(url.chat)
    .messages.at(-1)
    .tools.find((t: any) => t.id === 'steal' || (t.name === 'edit' && JSON.stringify(t.input).includes('steal')));
  assert.equal(steal.ok, false);
  const doc = fs.readFileSync(path.join(dir, 'compositions/teaser/action-frame.tsx'), 'utf8');
  const owner = list.find((a: any) => a.title === '按钮上移');
  assert.equal(
    doc.includes('id="cta" label="owner"') && !doc.includes('steal'),
    true,
    `the cta keeps its owner's change: ${JSON.stringify(doc)}; its owner did ${JSON.stringify(chats.get(owner.chat).messages.at(-1).tools)}, and was answered ${JSON.stringify(
      seen
        .filter((x) => JSON.stringify(x.messages).includes('move cta'))
        .flatMap((x) => x.messages.filter((m: any) => m.role === 'tool').map((m: any) => m.content)),
    )}`,
  );
  // read shows what it changed; resolve frees what it owned
  const read = await run('read_assignment', { orchestrator: o.id, chat: url.chat });
  assert.ok(
    read.changed.some((c: string) => c.includes('url')),
    JSON.stringify(read.changed),
  );
  await run('resolve_assignment', { orchestrator: o.id, chat: url.chat });
  assert.equal((await run('list_assignments', { orchestrator: o.id })).length, 1);
  assert.equal((await run('list_assignments', { orchestrator: o.id, status: 'resolved' }))[0].chat, url.chat);
  assert.equal((await run('list_assignments', { orchestrator: o.id, status: 'all', q: 'url down' }))[0].chat, url.chat);

  // the person talks to an assignment directly: the orchestrator is not woken, and hears of it on its next turn, once
  const cta = list.find((a: any) => a.title === '按钮上移');
  const direct = await run('chat_send', { chat: cta.chat, text: 'move cta a bit higher' });
  assert.equal(direct.reply.status, 'done');
  assert.equal(chats.get(o.id).messages.length, count, 'no turn for the orchestrator');
  await run('chat_send', { chat: o.id, text: '谢谢' });
  const told = seen.filter((b) => b.messages[0].content.startsWith('You are the orchestrator')).at(-1);
  const prompt = [...told.messages].reverse().find((m: any) => m.role === 'user').content;
  assert.match(prompt, new RegExp(`<person-to-assignment chat="${cta.chat}" title="按钮上移">\nperson: move cta a bit higher\nassignment: cta 改好了`));
  await run('chat_send', { chat: o.id, text: '谢谢' });
  const again = seen.filter((b) => b.messages[0].content.startsWith('You are the orchestrator')).at(-1);
  assert.doesNotMatch([...again.messages].reverse().find((m: any) => m.role === 'user').content, /person-to-assignment/);
  for (const a of await run('list_assignments', { orchestrator: o.id })) await run('resolve_assignment', { orchestrator: o.id, chat: a.chat });
});

test('work that does not finish the request wakes the orchestrator to hand out what is missing; the last handout reports to the person as it is', async () => {
  const o = await run('new_chat', { engine: 'deepseek', composition: 'teaser', mode: 'orchestrate' });
  await run('chat_send', { chat: o.id, text: '先做片子再导出' });
  const done = () => chats.get(o.id).messages.at(-1)?.text?.startsWith('**导出**: ');
  await until(done, () => chats.get(o.id).messages.map((m: any) => (m.from === 'report' ? `report ${m.reports[0]?.title}` : m.role)));
  const msgs = chats.get(o.id).messages;
  assert.deepEqual(
    msgs.map((m: any) => (m.from === 'report' ? `report ${m.reports[0].title}` : m.role)),
    ['user', 'agent', 'report 做片子', 'agent', 'report 导出', 'agent'],
  );
  assert.deepEqual(
    msgs[3].tools.map((t: any) => [t.name, t.ok]),
    [['create_assignment', true]],
    'the cut reported: the export is handed out',
  );
  assert.equal(msgs[2].quick, undefined, 'the cut woke the orchestrator for the export it named');
  assert.equal(msgs[4].quick, true, 'the export finished the request: no orchestrator turn');
  assert.equal(chats.get(o.id).more, undefined);
  assert.deepEqual((await run('list_assignments', { orchestrator: o.id })).map((a: any) => a.title).sort(), ['做片子', '导出'].sort(), 'both still open');
  // the person's message keeps where it went, the step handed out on a report too
  assert.deepEqual(
    msgs[0].to.map((r: any) => [r.title, r.how]),
    [
      ['做片子', 'started'],
      ['导出', 'started'],
    ],
  );
  // the owner of the element it reads with its instructions; the person's message as they wrote it, the note after it
  const kid = (await run('list_assignments', { orchestrator: o.id })).find((a: any) => a.title === '做片子');
  assert.deepEqual(chats.get(kid.chat).messages[0].refs, [{ kind: 'layer', id: 'cta', composition: 'teaser' }]);
  assert.equal(chats.get(kid.chat).messages[0].text, '先做片子再导出\n\nmove cta up: y 600');
  for (const a of await run('list_assignments', { orchestrator: o.id })) await run('resolve_assignment', { orchestrator: o.id, chat: a.chat });
});

test('a progress report does not wake the orchestrator; it comes with the turn-end report, which is the last reply', async () => {
  const o = await run('new_chat', { engine: 'deepseek', composition: 'teaser', mode: 'orchestrate' });
  await run('chat_send', { chat: o.id, text: '边做边报' });
  const done = () => chats.get(o.id).messages.at(-1)?.text === '进度收到了。';
  await until(done, () => chats.get(o.id).messages.map((m: any) => (m.from === 'report' ? `report ${m.reports[0]?.title}` : m.role)));
  const msgs = chats.get(o.id).messages;
  assert.deepEqual(
    msgs.map((m: any) => (m.from === 'report' ? 'report' : m.role)),
    ['user', 'agent', 'report', 'agent'],
    'one wake, with both',
  );
  assert.match(msgs[2].text, /status="progress">\n做了一半/);
  assert.match(msgs[2].text, /status="completed">\n全部做完了/);
  for (const a of await run('list_assignments', { orchestrator: o.id })) await run('resolve_assignment', { orchestrator: o.id, chat: a.chat });
});

test('an agent outside MOGA hands out work itself: assignments of its own orchestrator, reports when it waits for them', async () => {
  const turns = () => seen.filter((b) => b.messages[0].content.startsWith('You are the orchestrator')).length;
  const before = turns();
  const a = await run('create_assignment', { title: '按钮上移', mode: 'design', text: 'move cta up: y 600' });
  const b = await run('create_assignment', { title: '标语下移', mode: 'design', text: 'move url down: y 1000' });
  assert.equal(a.orchestrator, b.orchestrator, 'one orchestrator of its own');
  assert.equal(chats.get(a.orchestrator).outside, true);
  const r = await run('wait_assignments', { seconds: 60 });
  assert.deepEqual(r.working, []);
  assert.deepEqual(r.reports.map((x: any) => [x.title, x.status, x.text]).sort(), [
    ['按钮上移', 'done', 'cta 改好了'],
    ['标语下移', 'done', 'url 改好了'],
  ]);
  // a report is given once; the orchestrator of its own takes no turn and says nothing
  assert.deepEqual((await run('wait_assignments', { seconds: 1 })).reports, []);
  assert.equal(turns(), before);
  assert.equal(chats.get(a.orchestrator).messages.length, 0);
  await run('resolve_assignment', { chat: a.chat });
  await run('resolve_assignment', { chat: b.chat });
});

test('the questions an assignment waits on the person for show in the list, so its orchestrator can point to them', async () => {
  const c = await run('new_chat', { engine: 'deepseek', composition: 'teaser' });
  const saved = chats.get(c.id);
  saved.messages = [
    { id: 'u1', role: 'user', text: 'pick the music', at: new Date().toISOString() },
    {
      id: 'a1',
      role: 'agent',
      text: '',
      at: new Date().toISOString(),
      status: 'running',
      asks: [
        { id: 'q1', tool: 'ask_person', questions: [{ question: 'Which music?', options: ['calm', 'upbeat'] }] },
        { id: 'q0', tool: 'ask_person', questions: [{ question: 'How long?', options: ['10 s', '30 s'] }], allow: true },
      ],
    },
  ];
  chats.save(saved);
  const row = chats.list().find((x: any) => x.id === c.id);
  assert.deepEqual(row.asking, [{ id: 'q1', tool: 'ask_person', questions: [{ question: 'Which music?', options: ['calm', 'upbeat'] }] }]);
  // the agent went on without an answer: the question stays open until it is answered
  saved.messages[1].status = 'done';
  chats.save(saved);
  assert.equal(chats.list().find((x: any) => x.id === c.id).asking.length, 1);
  saved.messages[1].asks[0].allow = true;
  chats.save(saved);
  assert.equal(chats.list().find((x: any) => x.id === c.id).asking, undefined, 'none once answered');
});
