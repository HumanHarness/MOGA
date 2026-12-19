// One operation, the same through every way in (issue 1805): on a copy of Kiko's depth composition (engine/fixture/
// projects/kiko: orbit films from 0 s, nothing at 1.5 s, where explicit 3D layers take the default 50 mm lens, detail
// from 2 s), the operations themselves (what the CLI and the HTTP API run), a real `moga mcp` over stdio as an outside
// agent connects, and MOGA's own Design, Compose and Edit agents through their MCP server. Each finds the camera tools
// (listed, or found on demand with load_tools without a schema of its own being added), reads the cuts and each layer's
// projection, edits the camera that is not filming by its id (the frame in front stays as it was; where that camera
// films, it films moved), and has a batch with one bad step refused before its first step runs, nothing written. The
// file each one leaves is the same, byte for byte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { head } from '../ops/history.ts';
import { registry } from '../ops/registry.ts';
import { createMcpServer } from '../mcp/server.ts';
import type { CameraPlan } from '../core/parent-space.ts';

const composition = 'depth';
const FILE = 'compositions/depth.tsx';
const ENTRIES = ['operation', 'stdio', 'design', 'compose', 'edit'] as const;
type Entry = (typeof ENTRIES)[number];
/** The camera that is not filming at 0.5 s (orbit films then), moved by its id; it films from 2 s. */
const MOVE = { composition, camera: 'detail', at: 2.5, dolly: 120 };
/** Each entry's file afterwards, to compare. */
const results = new Map<Entry, string>();

/** A copy of Kiko with a way in: `call` runs one operation (directly when listed, else through run), `batch` several. */
async function open(entry: Entry) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'entries-'));
  fs.cpSync(path.join(REPO, 'engine/fixture/projects/kiko'), dir, { recursive: true });
  const ctx = createContext(dir);
  if (entry === 'operation') {
    const call = async (name: string, input: Record<string, unknown>) => registry.run(name, input, ctx) as Promise<any>;
    return { dir, ctx, call, batch: null, tools: null, close: () => ctx.renderer.close() };
  }
  const client = new Client({ name: 'entries-test', version: '1' });
  let server: ReturnType<typeof createMcpServer>['server'] | undefined;
  if (entry === 'stdio')
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
        env: { PATH: process.env.PATH!, HOME: process.env.HOME!, MOGA_HOME: process.env.MOGA_HOME!, MOGA_ANALYTICS: '0', TMPDIR: os.tmpdir() },
      }),
    );
  else {
    const chat = ctx.chats.create({ engine: 'api', ...(entry === 'design' ? {} : { mode: entry }) }, composition);
    server = createMcpServer(ctx, { by: { chat: chat.id, message: 'qa' } }).server;
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    await client.connect(b);
  }
  const tools = async () => (await client.listTools()).tools.map((t) => t.name);
  const listed = await tools();
  const answer = (r: Awaited<ReturnType<typeof client.callTool>>) => {
    const text = (r.content as { text: string }[]).map((c) => c.text).join('\n');
    if (r.isError) throw new Error(text);
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };
  const call = async (name: string, input: Record<string, unknown>) =>
    answer(await client.callTool(listed.includes(name) ? { name, arguments: input } : { name: 'run', arguments: { name, input } }));
  const batch = async (calls: { name: string; input: Record<string, unknown> }[]) => answer(await client.callTool({ name: 'run', arguments: { calls } }));
  return {
    dir,
    ctx,
    call,
    batch,
    tools,
    close: async () => {
      await client.close();
      await server?.close();
      await ctx.renderer.close();
    },
  };
}

for (const entry of ENTRIES)
  test(`${entry}: camera tools found, cuts and projections read, the idle camera moved by id, a bad batch refused whole`, async () => {
    const w = await open(entry);
    const file = path.join(w.dir, FILE);
    const snapshot = () => ({ text: fs.readFileSync(file, 'utf8'), head: head(w.ctx.project)?.id ?? null });
    try {
      // the camera tools: listed, or found on demand (load_tools gives their inputs; the list of tools stays as it was)
      if (w.tools) {
        const before = await w.tools();
        const missing = ['camera_rig', 'move_camera'].filter((n) => !before.includes(n));
        if (missing.length) {
          assert.ok(before.includes('load_tools') && before.includes('run'), `${entry}: no way to find ${missing}`);
          const found = String(await w.call('load_tools', { names: missing }));
          for (const n of missing) assert.match(found, new RegExp(`${n}: [\\s\\S]*input`), `${entry}: load_tools does not give ${n}'s input`);
        }
        assert.deepEqual(await w.tools(), before, `${entry}: finding tools on demand added a tool`);
        console.log(`${entry}: ${before.length} tools listed; camera tools ${missing.length ? `found with load_tools (${missing})` : 'listed'}`);
      }
      // which camera films: orbit at 0, nothing at 1.5 s, detail from 2 s
      const plan = async (at: number) => (await w.call('camera_rig', { composition, cuts: true, at })) as CameraPlan;
      const [p0, p15, p2] = [await plan(0), await plan(1.5), await plan(2)];
      assert.deepEqual([p0.active, p15.active, p2.active], ['orbit', null, 'detail'], `${entry}: the cuts`);
      assert.ok(
        p15.gaps.some(([a, b]) => a <= 45 && 45 < b),
        `${entry}: 1.5 s is not in a gap`,
      );
      // each layer's projection: the card through the filming camera, the default 50 mm lens in the gap; the caption flat
      for (const [element, t, projection] of [
        ['card', 0, 'camera'],
        ['card', 1.5, 'default-50mm'],
        ['card', 2, 'camera'],
        ['caption', 1.5, 'flat'],
      ] as const) {
        const p = await w.call('element_params', { composition, element, t });
        assert.equal(p.depth?.projection, projection, `${entry}: ${element} at ${t} s`);
      }
      // the camera not filming, moved by its id: 0.5 s stays as it was, at 2.5 s detail stands elsewhere
      const was = { half: await plan(0.5), there: await plan(2.5) };
      assert.equal(was.half.active, 'orbit');
      const before = snapshot();
      await w.call('move_camera', MOVE);
      const now = { half: await plan(0.5), there: await plan(2.5) };
      assert.notEqual(snapshot().head, before.head, `${entry}: the move made no version`);
      assert.equal(now.half.active, 'orbit', `${entry}: another camera films 0.5 s`);
      assert.deepEqual(
        now.half.cameras.find((c) => c.id === 'orbit'),
        was.half.cameras.find((c) => c.id === 'orbit'),
        `${entry}: the frame in front changed`,
      );
      assert.deepEqual(now.half.gaps, was.half.gaps);
      const eye = (p: CameraPlan) => p.cameras.find((c) => c.id === 'detail')!.world.eye;
      assert.equal(now.there.active, 'detail');
      assert.notDeepEqual(eye(now.there), eye(was.there), `${entry}: detail did not move where it films`);
      // a batch with a bad step is refused before its first step: the file and its history as they were
      if (w.batch) {
        const kept = snapshot();
        await assert.rejects(
          w.batch([
            { name: 'move_camera', input: MOVE },
            { name: 'move_camera', input: { ...MOVE, dolly: undefined, pan: { x: 'bad', y: 0 } } },
          ]),
          /pan|x|number|invalid/i,
        );
        assert.deepEqual(snapshot(), kept, `${entry}: a refused batch wrote`);
        await assert.rejects(
          w.batch([
            { name: 'move_camera', input: MOVE },
            { name: 'no_such_tool', input: {} },
          ]),
        );
        assert.deepEqual(snapshot(), kept, `${entry}: a batch naming no tool wrote`);
      }
      console.log(`${entry}: orbit at 0.5 s unchanged; detail at 2.5 s ${JSON.stringify(eye(was.there))} → ${JSON.stringify(eye(now.there))}`);
      results.set(entry, snapshot().text);
    } finally {
      await w.close();
    }
  });

test('every way in leaves the same file', () => {
  const [first, ...rest] = ENTRIES.filter((e) => results.has(e));
  assert.equal(results.size, ENTRIES.length, `only ${[...results.keys()].join(', ')} finished`);
  for (const e of rest) assert.equal(results.get(e), results.get(first!), `${e} wrote otherwise than ${first}`);
});
