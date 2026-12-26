import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createContext } from '../ops/context.ts';
import { REPO } from '../ops/project.ts';
import { head, madeBy } from '../ops/history.ts';
import { createMcpServer } from '../mcp/server.ts';
import { kikoCamera } from '../scripts/kiko-camera-agent.ts';
import { placesOf } from '../studio/features/call-touches.ts';

const composition = 'acceptance';
const camera = { composition, camera: 'orbit' };
const read = { name: 'camera_rig', input: { ...camera, at: 1 } };
const move = { name: 'move_camera', input: { ...camera, dolly: 2 } };
const aim = { name: 'look_at', input: { ...camera, elements: ['kiko'] } };
const bad = [
  { name: 'review_change' },
  { name: 'run', input: move },
  { name: 'load_tools', input: { names: ['camera_rig'] } },
  { name: '__proto__' },
  { name: 'constructor' },
  { name: 'no_such_tool' },
  { name: 'move_camera', input: { ...camera, pan: { x: 'bad', y: 0 } } },
  { name: 'move_camera', input: { ...camera, dolly: 2, orbit: { x: 0, y: 1 } } },
  { name: 'move_camera', input: { ...camera, about: [0, 0, 0], dolly: 2 } },
  { name: 'camera_rig', input: { ...camera, at: -1 } },
  { name: 'look_at', input: { ...camera, elements: [] } },
  { name: 'move_camera', input: [] },
  { name: 'move_camera', input: null },
  {},
  null,
];
const seed = Number(process.env.CAMERA_TOOL_SEED ?? 1747);
for (const mode of ['external', 'design', 'compose', 'edit'] as const)
  test('Kiko camera tools and preflight ' + mode + ' seed ' + seed, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'camera-tools-'));
    fs.cpSync(path.join(REPO, 'engine/fixture/projects/kiko'), dir, { recursive: true });
    const ctx = createContext(dir);
    const restricted = mode === 'compose' || mode === 'edit';
    const by = mode === 'external' ? undefined : { chat: ctx.chats.create({ engine: 'api', ...(restricted ? { mode } : {}) }, composition).id, message: 'qa' };
    const { server } = createMcpServer(ctx, { by });
    const client = new Client({ name: 'camera-tool-test', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const file = path.join(dir, 'compositions/acceptance.tsx');
    const snapshot = () => [fs.readFileSync(file, 'utf8'), head(ctx.project)?.id];
    let state = seed;
    const pick = (n: number) => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) % n;
    const history: string[] = [];
    try {
      const calls = await kikoCamera(ctx, mode);
      // an outside agent writes the file itself, and the shared serve records that on its own a moment later: were it
      // still to come, a call below that changes nothing would seem to have made it (#2933)
      const written = 'compositions/acceptance.tsx';
      for (const since = Date.now(); !madeBy(ctx.project, [written]).get(written); await new Promise((r) => setTimeout(r, 20)))
        assert.ok(Date.now() - since < 30_000, 'the edit of ' + written + ' was not recorded');
      assert.deepEqual(placesOf(calls), [
        { composition, element: 'orbit', attr: 'lens', t: 1 },
        { composition, element: 'pivot', attr: 'rotateY', t: 2 },
      ]);
      await server.connect(a);
      await client.connect(b);
      const invoke = (args: Record<string, unknown>, name = 'run') => client.callTool({ name, arguments: args });
      for (const [t, projection] of [
        [0, 'camera'],
        [1, 'default-50mm'],
        [2, 'camera'],
      ] as const) {
        const result = await invoke({ composition: 'depth', element: 'card', t }, 'element_params');
        const body = (result.content as { text: string }[])[0]!.text;
        assert.ok(!result.isError, body);
        assert.equal(JSON.parse(body).depth.projection, projection);
      }
      if (restricted) {
        const names = (await client.listTools()).tools.map((t) => t.name);
        assert.ok(names.includes('load_tools') && names.includes('run') && !names.includes('camera_rig'));
        for (const n of [
          'add_camera',
          'use_project',
          'undo',
          'search',
          'set_parent',
          'get_composition',
          'put_composition',
          'add_null',
          'link_value',
          'edit_elements',
          'read',
          'write',
          'bash',
        ]) {
          const before = snapshot();
          const denied = await invoke({ names: [n] }, 'load_tools');
          assert.ok(denied.isError);
          assert.doesNotMatch(JSON.stringify(denied.content), /input: \{/);
          assert.ok((await invoke({}, n)).isError);
          assert.ok((await invoke({ name: n, input: {} })).isError);
          assert.ok(
            (
              await invoke({
                calls: [move, { name: n, input: { composition, id: 'forbidden' } }],
              })
            ).isError,
          );
          assert.deepEqual(snapshot(), before);
        }
      }
      for (const invalid of [
        { calls: [] },
        { calls: [move], ...move },
        { calls: Array(21).fill(move) },
        { calls: [move], input: {} },
        { calls: 'bad' },
        { name: 'run', input: move },
      ]) {
        const before = snapshot();
        assert.ok((await invoke(invalid)).isError);
        assert.deepEqual(snapshot(), before);
      }
      // Shuffle a complete deck each round. Vary the failing position, prefix length and write/read mix.
      for (let round = 0; round < Number(process.env.CAMERA_TOOL_ROUNDS ?? 2); round++) {
        const deck = [...bad.map((step) => ({ ok: false, step })), ...[read, move, aim].map((step) => ({ ok: true, step }))];
        while (deck.length) {
          const { ok, step } = deck.splice(pick(deck.length), 1)[0]!;
          const calls: unknown[] = [move, ...Array.from({ length: pick(4) }, () => (pick(2) ? read : aim))];
          calls.splice(pick(calls.length + 1), 0, step);
          history.push(JSON.stringify(calls));
          const before = snapshot();
          const r = await invoke({ calls });
          assert.equal(!r.isError, ok, JSON.stringify(r.content).slice(0, 180));
          if (!ok) assert.deepEqual(snapshot(), before);
          else {
            assert.equal((r.content as unknown[]).length, calls.length);
            assert.notEqual(snapshot()[1], before[1]);
          }
        }
      }
    } catch (e) {
      throw new Error('CAMERA_TOOL_SEED=' + seed + ' ' + mode + ' step ' + history.length + ' ' + (history.at(-1) ?? ''), { cause: e });
    } finally {
      await client.close();
      await server.close();
      await ctx.renderer.close();
    }
  });
