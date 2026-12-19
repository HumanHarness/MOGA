// What the 3D handles wrote on Kiko's depth (#2000; scripts/test-kiko.ts --axis), checked as written and read back as
// the built-in Agent and an MCP client read it: the real chat loop with only the model's answers scripted (no model
// credentials), and `moga mcp` over stdio. Both call element_params on the card at each moment a drag was at; the
// values come back as they are in the file. Read back first, then undone and redone: the project is opened as `moga
// serve` opens it, so neither read moves its format, and a person's undo afterwards still reaches the drags.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { DEEPSEEK } from '../agent/engines.ts';
import type { Context } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { registry } from '../ops/registry.ts';
import { tsxElementParams } from '../ops/registry/tsx-read.ts';

const OWN = ['x', 'y', 'z', 'rotateX', 'rotateY', 'rotate'] as const;
type Own = Record<(typeof OWN)[number], number>;
const ownOf = (now: Record<string, unknown> = {}): Own => Object.fromEntries(OWN.map((k) => [k, Number(now[k] ?? 0)])) as Own;
const own = (text: string): Own => ownOf((JSON.parse(text) as { now?: Record<string, unknown> }).now);
const NAMES = { x: 'rotateX', y: 'rotateY', z: 'rotate' } as const;

/** One write of the handles: what went, whether it was written, and the card at its moment before and after. */
export type AxisWrite = { input: Record<string, unknown>; ok?: boolean; was?: Own; now?: Own };

/** Watches what the Studio writes through the server: transform_elements { shift } and { rotate: { x, y, z } }. */
export function axisWrites(ctx: Context, file: string) {
  const list: AxisWrite[] = [];
  const read = async (t: number) => ownOf((await tsxElementParams(ctx, file, { element: 'card', t })).now as Record<string, unknown>);
  return {
    list,
    watch(name: string, input: unknown, run: () => Promise<unknown>): Promise<unknown> | undefined {
      const i = input as Record<string, unknown>;
      if (name !== 'transform_elements' || !(i.shift || (i.rotate && typeof i.rotate === 'object'))) return undefined;
      const w: AxisWrite = { input: i };
      list.push(w);
      return (async () => {
        w.was = await read(Number(i.at));
        try {
          const r = await run();
          w.ok = true;
          w.now = await read(Number(i.at));
          return r;
        } catch (e) {
          w.ok = false;
          throw e;
        }
      })();
    },
  };
}

/** Each drag (studio/test/kiko-axis.tsx AXIS_DRAGS, then RING_DRAGS) wrote one transform_elements on the card alone,
 * at its moment, with the version it was pressed on: an arrow moving only the axis dragged (the card follows nothing,
 * so the world's axes are its own), a ring turning what it turned (about its own z, its rotate alone); at its moment
 * the card's values changed by what was written and nothing else did. */
export function checkAxisWrites(list: AxisWrite[]) {
  const want = [
    { at: 0, shift: ['y'] },
    { at: 1.5, shift: ['z'] },
    { at: 2, shift: ['x'] },
    { at: 0, rotate: null },
    { at: 1.5, rotate: ['z'] },
    { at: 2, rotate: null },
  ];
  assert.equal(list.length, want.length, JSON.stringify(list.map((w) => w.input)));
  list.forEach(({ input, ok, was, now }, i) => {
    const w = want[i]!;
    assert.equal(ok, true, JSON.stringify(input));
    assert.deepEqual(input.elements, ['card']);
    assert.match(String(input.composition), /^(compositions\/)?acceptance(\.tsx)?$/);
    assert.ok(Math.abs(Number(input.at) - w.at) < 0.02, JSON.stringify(input));
    assert.equal(typeof input.base, 'string', 'the drag carries the version it was pressed on');
    const by = (input.shift ?? input.rotate) as Record<string, number>;
    if ('shift' in w) assert.deepEqual(Object.keys(by), w.shift, JSON.stringify(input));
    else if (w.rotate) assert.deepEqual(Object.keys(by), w.rotate, JSON.stringify(input));
    assert.ok(Object.keys(by).length > 0 && !('shift' in input && 'rotate' in input), JSON.stringify(input));
    const moved = Object.entries(by).map(([a, v]) => ['shift' in w ? a : NAMES[a as 'x'], v] as const);
    for (const k of OWN) {
      const d = moved.find(([m]) => m === k)?.[1] ?? 0;
      assert.ok(Math.abs(now![k] - was![k] - d) < 1e-3, `${k} at ${w.at}: ${JSON.stringify({ input, was, now })}`);
    }
  });
  console.log('axis drags written:', JSON.stringify(list.map((s) => s.input)));
}

/** What the viewpoints pass wrote (#1769, studio/test/kiko-views.tsx): the card's Z arrow dragged in the top view at
 * 1.5 s, one transform_elements { shift: { z } } and nothing else; no move_camera (the orbit tool turned the free
 * viewpoint, not a camera). Read back by the Agent and an MCP client, undone and redone as the handles' drags are; one
 * undo leaves the composition byte for byte as it was opened, so no viewpoint was ever written into it. */
export async function checkViewWrites(
  ctx: Context,
  dir: string,
  file: string,
  entryFile: string,
  writes: { list: AxisWrite[] },
  cameraMoves: unknown[],
  original: string,
) {
  assert.deepEqual(cameraMoves, [], 'navigating a viewpoint writes no move_camera');
  assert.equal(writes.list.length, 1, JSON.stringify(writes.list.map((w) => w.input)));
  const { input, ok, was, now } = writes.list[0]!;
  assert.equal(ok, true, JSON.stringify(input));
  assert.deepEqual(input.elements, ['card']);
  assert.ok(Math.abs(Number(input.at) - 1.5) < 0.02, JSON.stringify(input));
  assert.deepEqual(Object.keys(input.shift as object), ['z'], 'the top view drags the card along z: ' + JSON.stringify(input));
  assert.equal(typeof input.base, 'string');
  for (const k of OWN) assert.ok(Math.abs(now![k] - was![k] - (k === 'z' ? Number((input.shift as { z: number }).z) : 0)) < 1e-3, k);
  console.log('viewpoint drag written:', JSON.stringify(input));
  const moved = fs.readFileSync(entryFile, 'utf8');
  const t = Number(input.at);
  const expected = ownOf((await tsxElementParams(ctx, file, { element: 'card', t })).now as Record<string, unknown>);
  const [agent] = await agentReads(ctx, 'acceptance', 'card', [t]);
  const [mcp] = await mcpReads(dir, 'acceptance', 'card', [t]);
  for (const said of [agent!, mcp!]) for (const k of OWN) assert.ok(Math.abs(said[k] - expected[k]) < 1e-3, JSON.stringify({ k, said, expected }));
  console.log('read back:', JSON.stringify({ expected, agent, mcp }));
  assert.equal(fs.readFileSync(entryFile, 'utf8'), moved, 'reading changes nothing');
  await registry.run('undo', {}, ctx);
  assert.equal(fs.readFileSync(entryFile, 'utf8'), original, 'one undo: the composition as opened, byte for byte');
  await registry.run('redo', {}, ctx);
  assert.equal(fs.readFileSync(entryFile, 'utf8'), moved, 'and redo puts the drag back');
}

/** What the drags wrote, read back by the Agent and an MCP client: the same values as the file says at each moment,
 * the rest of the card and the caption untouched. Then six undos take the six drags back, one each, to the card as it
 * was before the first, and six redos put them back, for the project reopened. */
export async function readAxisBack(ctx: Context, dir: string, file: string, entryFile: string, writes: { list: AxisWrite[] }) {
  const times = [0, 1.5, 2];
  const moved = fs.readFileSync(entryFile, 'utf8');
  const expected = await Promise.all(times.map(async (t) => ownOf((await tsxElementParams(ctx, file, { element: 'card', t })).now as Record<string, unknown>)));
  const agentSaid = await agentReads(ctx, 'acceptance', 'card', times);
  const mcpSaid = await mcpReads(dir, 'acceptance', 'card', times);
  for (const said of [agentSaid, mcpSaid])
    said.forEach((s, i) => {
      for (const k of OWN) assert.ok(Math.abs(s[k] - expected[i]![k]) < 1e-3, JSON.stringify({ k, said: s, expected: expected[i] }));
    });
  console.log('read back:', JSON.stringify({ expected, agent: agentSaid, mcp: mcpSaid }));
  assert.equal(fs.readFileSync(entryFile, 'utf8'), moved, 'reading changes nothing');
  const card = await tsxElementParams(ctx, file, { element: 'card', t: 1.5 });
  assert.ok((card.params.find((p) => p.name === 'rotateY')?.stops?.length ?? 0) >= 3, 'rotateY keeps its keys');
  assert.match(moved, /originZ=\{-76\}[\s\S]*scaleZ=\{1\.25\}|scaleZ=\{1\.25\}[\s\S]*originZ=\{-76\}/);
  assert.equal((await tsxElementParams(ctx, file, { element: 'caption' })).depth?.mode, '2d');
  // then a person's undo, after both reads, reaches every drag
  const n = writes.list.length;
  for (let i = 0; i < n; i++) await registry.run('undo', {}, ctx);
  const first = writes.list[0]!;
  const back = ownOf((await tsxElementParams(ctx, file, { element: 'card', t: Number(first.input.at) })).now as Record<string, unknown>);
  for (const k of OWN) assert.ok(Math.abs(back[k] - first.was![k]) < 1e-6, `${n} undos take the ${n} drags back: ${k}`);
  for (let i = 0; i < n; i++) await registry.run('redo', {}, ctx);
  assert.equal(fs.readFileSync(entryFile, 'utf8'), moved, 'and redo puts them back');
}

/** The card's own x, y, z, rotateX, rotateY and rotate at each of `times`, as the Agent read them. */
export async function agentReads(ctx: Context, composition: string, element: string, times: number[]): Promise<Own[]> {
  const steps = times.map((t) => ['element_params', { composition, element, t }] as const);
  const said: Own[] = [];
  let n = 0;
  const model = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    // the answer to the step before is the last message the loop sends
    if (n > 0 && n <= steps.length) said.push(own(String(JSON.parse(body).messages.at(-1).content)));
    const step = steps[n++];
    const message = step
      ? {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'call' + n, type: 'function', function: { name: step[0], arguments: JSON.stringify(step[1]) } }],
        }
      : { role: 'assistant', content: '卡片的位置已读出。' };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message }] }));
  });
  const url = DEEPSEEK.url,
    key = process.env.OPENCODE_GO_API_KEY;
  try {
    await new Promise<void>((ready, reject) => model.once('error', reject).listen(0, '127.0.0.1', ready));
    const addr = model.address();
    assert(addr && typeof addr !== 'string');
    DEEPSEEK.url = 'http://127.0.0.1:' + addr.port + '/v1';
    process.env.OPENCODE_GO_API_KEY = 'local-test';
    const chat = ctx.chats.create({ engine: 'deepseek' }, composition, 'Kiko');
    await registry.run('chat_send', { chat: chat.id, text: '卡片现在在哪里？读一下它在这几个时刻的 x、y、z。' }, ctx);
    const reply = ctx.chats.get(chat.id).messages.at(-1)!;
    assert.equal(reply.status, 'done');
    assert.deepEqual(
      reply.tools?.filter((t) => t.ok).map((t) => t.name),
      times.map(() => 'element_params'),
    );
    assert.equal(said.length, times.length);
    return said;
  } finally {
    DEEPSEEK.url = url;
    if (key === undefined) delete process.env.OPENCODE_GO_API_KEY;
    else process.env.OPENCODE_GO_API_KEY = key;
    model.closeAllConnections();
    model.close();
  }
}

/** The same, as an MCP client reads them (`moga mcp --project`, over stdio). */
export async function mcpReads(dir: string, composition: string, element: string, times: number[]): Promise<Own[]> {
  const c = new Client({ name: 'axis-qa', version: '1' });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: { PATH: process.env.PATH!, HOME: process.env.HOME!, MOGA_HOME: process.env.MOGA_HOME!, MOGA_ANALYTICS: '0' },
    }),
  );
  try {
    const names = (await c.listTools()).tools.map((t) => t.name);
    const out: Own[] = [];
    for (const t of times) {
      const input = { composition, element, t };
      const r = await c.callTool(
        names.includes('element_params') ? { name: 'element_params', arguments: input } : { name: 'run', arguments: { name: 'element_params', input } },
      );
      const text = (r.content as { text: string }[])[0]!.text;
      assert.ok(!r.isError, text.slice(0, 240));
      out.push(own(text));
    }
    return out;
  } finally {
    await c.close();
  }
}
