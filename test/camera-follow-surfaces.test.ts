// One saved project, the same follow journey through each way in (issue 627): the command line, the Studio's HTTP API,
// a real stdio MCP server, and a built-in agent turn whose model answers are scripted (its tools go through the real
// chat loop and its own MCP server). Each makes a camera with a baked path follow a layer (the path parked), sets its
// spring and offset, is refused on an unknown layer with the file left as it was, reads the eye at several moments, and
// pans the following camera; then undo, redo, and the project reopened read the same. Every surface must end with the
// same file and the same reads. The native Studio walks the same journey in `node scripts/test-kiko.ts --follow`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { DEEPSEEK } from '../agent/engines.ts';
import { createContext, type Context } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { parseTsx, printTsx } from '../ops/tsx-parse.ts';
import { createHandler, listen } from '../server/http.ts';
import { tmpProject } from './helpers.ts';

const SOURCE = `export default (<Composition id="film" width={640} height={360} fps={30} duration={4}>
  <Null id="rig" x={[{at:0,value:300},{at:4,value:360}]} y={180} />
  <Rect id="kiko" x={[{at:0,value:100},{at:1,value:100},{at:2.5,value:520,ease:"inOut"}]} y={(t) => 180 + 30 * sin(t * 3)} z={[{at:0,value:0},{at:4,value:-150}]} w={60} h={60} fill="#ff957d" />
  <Rect id="card" x={420} y={160} z={150} w={80} h={120} fill="#9caeff" />
  <Camera id="a" lens={600} x={[{at:0,value:300},{at:0.05,value:301},{at:0.1,value:303},{at:0.15,value:306}]} y={180} z={600} duration={2.5} />
  <Camera id="b" lens={800} x={340} y={180} z={760} start={1} duration={1} />
</Composition>);`;
const FILE = 'compositions/film.tsx';
/** The journey: reads at a cut, an overlap and a gap, edits, one refused. */
const STEPS: [string, Record<string, unknown>][] = [
  ['move_camera', { composition: 'film', camera: 'a', follow: 'kiko', at: 0.5 }],
  ['move_camera', { composition: 'film', camera: 'a', follow: { on: 'kiko', bounce: 0.15, duration: 0.6, offset: [0, -20, 700] }, at: 0.5 }],
  ['move_camera', { composition: 'film', camera: 'b', follow: 'nope', at: 1.5 }],
  ['move_camera', { composition: 'film', camera: 'b', follow: 'card', at: 1.5 }],
  ...[15, 45, 70, 100].map((f): [string, Record<string, unknown>] => ['camera_rig', { composition: 'film', cuts: true, at: f / 30 }]),
  ['move_camera', { composition: 'film', camera: 'a', pan: { x: 24, y: 0 }, at: 1 }],
  ['camera_rig', { composition: 'film', camera: 'a', at: 1.2 }],
];
type Outcome = { ok: true; value: unknown } | { ok: false; code?: string };
type Surface = (dir: string, ctx: Context) => Promise<Outcome[]>;

function saved() {
  const dir = tmpProject();
  fs.writeFileSync(path.join(dir, FILE), printTsx(parseTsx(SOURCE)));
  return dir;
}
const env = () => ({
  PATH: process.env.PATH!,
  HOME: process.env.HOME!,
  MOGA_HOME: process.env.MOGA_HOME!,
  TMPDIR: process.env.TMPDIR ?? '',
  MOGA_ANALYTICS: '0',
  MOGA_FILE_MANAGER: 'off',
});
/** What a read says, without what differs by surface (a commit id). */
const reads = (o: Outcome[]) =>
  o.map((x) => {
    if (!x.ok) return x.code;
    const v = x.value as { follow?: unknown; changed?: unknown; cameras?: unknown; pose?: unknown };
    return v.cameras || v.pose ? v.follow : (v.changed ?? null);
  });

const cli: Surface = async (dir) => {
  const out: Outcome[] = [];
  for (const [name, input] of STEPS) {
    try {
      const r = await promisify(execFile)(
        process.execPath,
        [path.join(REPO, 'cli/moga.ts'), name, '--input', JSON.stringify(input), '--project', dir, '--json'],
        { env: env() },
      );
      out.push({ ok: true, value: JSON.parse(r.stdout) });
    } catch (e) {
      const text = String((e as { stderr?: string }).stderr ?? '') + String((e as { stdout?: string }).stdout ?? '');
      out.push({ ok: false, code: /camera\/follow_target|layer beside/.test(text) ? 'camera/follow_target' : text.slice(0, 200) });
    }
  }
  return out;
};

const httpApi: Surface = async (_dir, ctx) => {
  const server = await listen(createHandler(ctx.project, { registry, ctx }));
  try {
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    const out: Outcome[] = [];
    for (const [name, input] of STEPS) {
      const r = await fetch(`${base}/api/ops/${name}`, { method: 'POST', body: JSON.stringify(input) });
      const body = (await r.json()) as { ok?: boolean; code?: string; result?: unknown };
      out.push(r.ok && body.ok !== false ? { ok: true, value: body.result } : { ok: false, code: body.code });
    }
    return out;
  } finally {
    server.closeAllConnections();
    server.close();
  }
};

/** Calls through load_tools and run, as an outside agent discovers them; the edit's answer is compact. */
const mcp: Surface = async (dir) => {
  const c = new Client({ name: 'follow-qa', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir], env: env() }));
  try {
    const names = (await c.listTools()).tools.map((t) => t.name);
    assert.ok(!names.some((n) => /follow/.test(n)), 'no tool of its own');
    const schemas = (await c.callTool({ name: 'load_tools', arguments: { names: ['camera_rig', 'move_camera'] } })).content as { text: string }[];
    assert.match(schemas[0]!.text, /"follow"/);
    const out: Outcome[] = [];
    for (const [name, input] of STEPS) {
      const r = await c.callTool(names.includes(name) ? { name, arguments: input } : { name: 'run', arguments: { name, input } });
      const text = (r.content as { text: string }[])[0]!.text;
      if (r.isError) out.push({ ok: false, code: /camera\/follow_target|layer beside/.test(text) ? 'camera/follow_target' : text });
      else {
        const value = JSON.parse(text) as Record<string, unknown>;
        // an edit answers ok with what the agent needs next, never the composition
        if (name === 'move_camera') assert.ok(value.ok && !('tree' in value) && !('text' in value), text);
        out.push({ ok: true, value: name === 'move_camera' ? { changed: value.changed ?? (value.result as { changed?: boolean })?.changed } : value });
      }
    }
    return out;
  } finally {
    await c.close();
  }
};

/** The built-in agent: the real chat loop and its own MCP server, only the model's answers scripted. */
const agent: Surface = async (_dir, ctx) => {
  const calls = STEPS.map(([name, input]): [string, unknown] => ['run', { name, input }]);
  const steps: [string, unknown][] = [['load_tools', { names: ['camera_rig', 'move_camera'] }], ...calls];
  let n = 0;
  const answers: string[] = [];
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const last = JSON.parse(body).messages.at(-1) as { role: string; content: string };
    if (n > 1 && last.role === 'tool') answers.push(last.content);
    const step = steps[n++];
    const message = step
      ? {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'call' + n, type: 'function', function: { name: step[0], arguments: JSON.stringify(step[1]) } }],
        }
      : { role: 'assistant', content: '摄像机 a 用弹簧跟随 kiko，原来烘焙的路径保留在文件里；b 跟随 card。' };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message }] }));
  });
  const url = DEEPSEEK.url;
  const key = process.env.OPENCODE_GO_API_KEY;
  try {
    await new Promise<void>((ready) => model.listen(0, '127.0.0.1', ready));
    DEEPSEEK.url = 'http://127.0.0.1:' + (model.address() as { port: number }).port + '/v1';
    process.env.OPENCODE_GO_API_KEY = 'local-test';
    const chat = ctx.chats.create({ engine: 'deepseek', mode: 'compose' }, 'film', 'Follow');
    await registry.run('chat_send', { chat: chat.id, text: '让 a 跟随 kiko，不要烘焙关键帧；b 跟随 card。' }, ctx);
    const reply = ctx.chats.get(chat.id).messages.at(-1)!;
    assert.equal(reply.status, 'done');
    return answers.map((text): Outcome => {
      try {
        const value = JSON.parse(text) as Record<string, unknown>;
        if (value.error)
          return { ok: false, code: /camera\/follow_target|layer beside/.test(String(value.error)) ? 'camera/follow_target' : String(value.error) };
        return {
          ok: true,
          value: 'cameras' in value || 'pose' in value ? value : { changed: value.changed ?? (value.result as { changed?: boolean })?.changed },
        };
      } catch {
        return { ok: false, code: /camera\/follow_target|layer beside/.test(text) ? 'camera/follow_target' : text };
      }
    });
  } finally {
    DEEPSEEK.url = url;
    if (key === undefined) delete process.env.OPENCODE_GO_API_KEY;
    else process.env.OPENCODE_GO_API_KEY = key;
    model.closeAllConnections();
    model.close();
  }
};

test('the command line, HTTP, stdio MCP and the built-in agent follow a layer alike on one saved project', async () => {
  const results: Record<string, { reads: unknown[]; text: string; reopened: unknown }> = {};
  for (const [name, surface] of Object.entries({ cli, http: httpApi, mcp, agent })) {
    const dir = saved();
    const ctx = createContext(dir);
    try {
      const out = await surface(dir, ctx);
      assert.equal(out.length, STEPS.length, name + ' ' + JSON.stringify(out).slice(0, 400));
      // the refused edit: its code, and nothing written
      assert.deepEqual(out[2], { ok: false, code: 'camera/follow_target' }, name);
      const text = fs.readFileSync(path.join(dir, FILE), 'utf8');
      assert.match(text, /moga-parked follow place/);
      assert.match(text, /followSpring=\{\{bounce: 0\.15, duration: 0\.6\}\}/);
      // undo and redo of the last edit (the pan), then the project reopened from what was saved
      await registry.run('undo', {}, ctx);
      assert.notEqual(fs.readFileSync(path.join(dir, FILE), 'utf8'), text);
      await registry.run('redo', {}, ctx);
      assert.equal(fs.readFileSync(path.join(dir, FILE), 'utf8'), text);
      const again = createContext(dir);
      try {
        const reopened = await registry.run('camera_rig', { composition: 'film', cuts: true, at: 1.5 }, again);
        results[name] = { reads: reads(out), text, reopened: (reopened as { follow: unknown }).follow };
      } finally {
        await again.renderer.close();
      }
    } finally {
      await ctx.renderer.close();
    }
  }
  const [first, ...rest] = Object.entries(results);
  for (const [name, r] of rest) {
    assert.equal(r.text, first![1].text, `${name} wrote another file than ${first![0]}`);
    assert.deepEqual(r.reads, first![1].reads, `${name} read otherwise than ${first![0]}`);
    assert.deepEqual(r.reopened, first![1].reopened, name);
  }
  // a follows kiko with its baked path parked, b follows card; a films at 1.5 s, b does not
  const follow = first![1].reopened as { camera: string; on: string; parked: boolean; filming: boolean; spring: unknown }[];
  assert.deepEqual(
    follow.map((f) => [f.camera, f.on, f.parked, f.filming]),
    [
      ['a', 'kiko', true, false],
      ['b', 'card', true, true],
    ],
  );
  assert.deepEqual(follow[0]!.spring, { bounce: 0.15, duration: 0.6 });
});
