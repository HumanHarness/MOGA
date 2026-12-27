import { parseTsx } from '../ops/tsx-parse.ts';
import { tsxPreview } from '../ops/engine-preview.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../mcp/server.ts';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { endServe } from './serve-here.ts';
import { REPO } from './helpers.ts';
import { toolset } from '../agent/toolset.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import type { ElementParams } from '../core/params.ts';
import { tsxProps } from '../ops/tsx-compile.ts';
import { parsePlace } from '../core/place-link.ts';
import { planMapping, mappedValue, readMap } from '../core/tsx-mapping.ts';
import { readTsx } from '../ops/tsx-nodes.ts';

const file = 'compositions/acceptance.tsx';
const target = { composition: 'acceptance', element: 'twin' };
const bind = { attr: 'yaw', driver: 'drift', high: 28 };
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-control-'));
  fs.cpSync(path.join(REPO, 'engine/fixture/projects/kiko'), dir, { recursive: true });
  const f = path.join(dir, file);
  fs.writeFileSync(
    f,
    fs
      .readFileSync(f, 'utf8')
      .replace(
        'export default',
        'export const meta={"controls":[{"id":"wind","element":"drift","attr":"value","type":"slider","scope":"composition","min":0,"max":1,"step":0.01}]};\nexport default',
      )
      .replace('<Null id="drift"', '<Null id="drift" value={[{at:0,value:0},{at:1,value:1}]}')
      .replace('<Row id="line"', '<Kiko id="twin" yaw={0} scale={0.71} x={830} y={290} /><Row id="line"'),
  );
  return { dir, source: () => fs.readFileSync(f, 'utf8') };
}
test('Kiko on the real MCP server and built-in toolsets: propose, guard, apply to two instances, bake one and seek', async (t) => {
  const { dir, source } = project();
  const c = new Client({ name: 'moga-mapping', version: '1' });
  t.after(async () => {
    await c.close();
    endServe(path.join(dir, 'home'));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: { PATH: process.env.PATH!, HOME: os.homedir(), MOGA_HOME: path.join(dir, 'home'), MOGA_ANALYTICS: '0' },
    }),
  );
  const { tools } = await c.listTools();
  assert.ok(tools.some((t) => t.name === 'element_params'));
  assert.ok(!tools.some((t) => t.name === 'get_composition'));
  const ops = registry.operations.map((o) => ({ name: o.name, description: o.description, inputSchema: o.input }));
  for (const mode of [undefined, 'compose', 'edit'] as const) {
    const tools = toolset(ops, '', undefined, mode);
    const list = tools.functions();
    if (mode) assert.ok(JSON.stringify(list.find((x) => x.function.name === 'link')?.function.parameters).includes('"compare"'));
    // every conversation edits the file; a mode's compact schemas still read cameras and propose mappings
    assert.ok(!list.some((x) => x.function.name === 'edit_elements'));
    if (!mode) continue;
    assert.ok(!list.some((x) => x.function.name === 'camera_rig'));
    const rig = tools.load(['camera_rig']);
    for (const key of ['"cuts"', '"at"']) assert.ok(rig.includes(key));
    assert.ok(JSON.stringify(list.find((x) => x.function.name === 'element_params')?.function.parameters).includes('"proposeMapping"'));
  }
  async function call(name: string, args: Record<string, unknown>) {
    const r = await c.callTool({ name, arguments: args });
    const s = (r.content as { text: string }[])[0]!.text;
    if (r.isError) throw Error(s);
    return JSON.parse(s);
  }
  // the guards on a mapping are the Studio's: the person edits elements there, an agent writes the file
  const studio = createContext(dir);
  t.after(() => studio.renderer.close());
  const change = (...elements: object[]) => registry.run('edit_elements', { composition: target.composition, elements }, studio);
  const read = (args: object = {}) => call('element_params', { ...target, ...args }) as Promise<ElementParams>;
  const info = await read();
  assert.equal(info.drivers?.[0]?.element, 'drift');
  await change({ element: 'twin', mapping: bind }, { element: 'kiko', mapping: { ...bind, high: 12 } });
  const before = source();
  const yaw = (await read()).params.find((p) => p.name === 'yaw')!;
  assert.equal(yaw.mapping?.high, 28);
  assert.equal(yaw.keyable, false);
  const proposed = { attr: 'yaw', high: 31, expected: yaw.expected };
  const plan = (await read({ proposeMapping: proposed })).proposal!;
  assert.equal(plan.after?.high, 31);
  const preview = (expected: string | null) => {
    const result = tsxPreview(dir, file, parseTsx, { twin: { yaw: { $mapping: plan.after, expected } } });
    assert('files' in result);
    return result.files[result.entry]!;
  };
  assert(preview(plan.expected).includes(plan.value));
  assert(!preview(null).includes(plan.value));
  assert.equal(source(), before);
  const driver = (await read({ element: 'drift' })).params.find((p) => p.name === 'value');
  assert.deepEqual(driver?.drives?.map((d) => d.element).sort(), ['kiko', 'twin']);
  for (const refuse of [{ props: { yaw: 7 } }, { keyframes: { yaw: [{ t: 1, v: 16 }] } }, { mapping: { ...bind, driver: 'kiko' } }]) {
    await assert.rejects(change({ element: 'kiko', props: { x: 0 } }, { element: 'twin', ...refuse }), /driven|slider/);
    assert.equal(source(), before);
  }
  // an agent applies the proposal by writing its value over the text it replaces
  fs.writeFileSync(path.join(dir, file), before.replace(plan.expected!, plan.value));
  await assert.rejects(change({ element: 'twin', mapping: proposed }), /changed/);
  for (const t of [0, 0.5, 1]) {
    assert.equal((await read({ t })).now?.yaw, t * 31);
    assert.equal((await read({ t, element: 'kiko' })).now?.yaw, t * 12);
  }
  const follow = { attr: 'yaw', driver: 'twin', driverAttr: 'yaw', min: 0, max: 31, low: 0, high: -32 };
  for (const curve of ['quad', 'smooth', 'step', [0.3, 0.1, 0.5, 0.8], 'linear'] as const) {
    await change({ element: 'kiko', mapping: { ...follow, curve } });
    const p = (await read({ element: 'kiko' })).params.find((x) => x.name === 'yaw')!;
    assert.deepEqual(p.mapping?.curve ?? 'linear', curve);
    assert.deepEqual(readMap(p.expected!), p.mapping);
    for (const t of [0.25, 0.5, 1]) {
      const actual = Number((await read({ element: 'kiko', t })).now?.yaw);
      assert.ok(Math.abs(actual - mappedValue(p.mapping!, 31 * t)) < 0.005, String(curve) + ' at ' + t + ' got ' + actual);
      if (curve === 'quad' && t === 0.5) assert.equal(actual, -8);
    }
  }
  const url = await call('link', { composition: 'acceptance', element: 'kiko', attr: 'yaw', t: 0.5 });
  assert.equal(parsePlace(url.desktop).attr, 'yaw');
  await assert.rejects(call('link', { ...target, attr: 'bogus' }));
  const linked = source();
  await assert.rejects(change({ element: 'twin', mapping: { ...follow, driver: 'kiko' } }), /before|cycle/);
  await assert.rejects(change({ element: 'kiko', mapping: { attr: 'yaw', curve: 'quad', clamp: false } }), /clamp/);
  assert.equal(source(), linked);
  await change({ element: 'twin', mapping: { attr: 'yaw', action: 'keys' } });
  assert.deepEqual((await read()).params.find((p) => p.name === 'yaw')?.stops, [
    { t: 0, v: 0 },
    { t: 1, v: 31 },
  ]);
  await assert.rejects(change({ element: 'twin', mapping: bind }), /keys/);
  const sampled = await tsxProps(dir, file, 'twin', 0.5);
  assert(Array.isArray(sampled));
  assert.equal(sampled.find((p) => p.name === 'yaw')?.value, 15.5);
});
test('an MCP connection answering a compact conversation can link a Kiko attribute', async (t) => {
  const { dir } = project();
  const ctx = createContext(dir);
  t.after(async () => {
    await ctx.renderer.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (const mode of ['compose', 'edit'] as const) {
    const chat = ctx.chats.create({ engine: 'api', mode }, 'acceptance');
    const { server } = createMcpServer(ctx, { by: { chat: chat.id, message: 'test' } });
    const client = new Client({ name: 'mapping-links', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(a);
      await client.connect(b);
      const { tools } = await client.listTools();
      // the mode's prompt says how: a Null with controls before what it drives, and the attribute as an expression of it
      const element = 'rig_' + mode;
      const attr = mode === 'compose' ? 'pitch' : 'roll';
      const f = path.join(dir, file);
      const rig = `<Null id="${element}" controls={{"turn":{"type":"number","default":13}}} />`;
      fs.writeFileSync(
        f,
        fs
          .readFileSync(f, 'utf8')
          .replace(/(<Composition[^>]*>)/, `$1\n${rig}`)
          .replace('<Kiko id="twin"', `<Kiko id="twin" ${attr}={t => prop("${element}","turn")}`),
      );
      const read = await client.callTool({ name: 'element_params', arguments: { ...target, t: 0 } });
      assert.equal(JSON.parse((read.content as { text: string }[])[0]!.text).now[attr], 13);
      const values = await tsxProps(dir, file, 'twin', 0);
      assert.ok(Array.isArray(values));
      assert.equal(values.find((p) => p.name === attr)?.value, 13);
      const link = tools.find((tool) => tool.name === 'link');
      assert.ok(link?.inputSchema.properties?.compare);
      assert.ok(link?.inputSchema.properties?.attr);
      const result = await client.callTool({ name: 'link', arguments: { ...target, attr: 'yaw', t: 0.5 } });
      assert.ok(!result.isError);
      assert.match(JSON.stringify(result.content), /attr=yaw/);
    } finally {
      await client.close();
      await server.close();
    }
  }
});
test('Kiko guarded conversion rejects stale source keys and clipping without losing a formula', async (t) => {
  const { dir, source } = project();
  const ctx = createContext(dir);
  t.after(async () => {
    await ctx.renderer.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const write = (element: string, args: object) => registry.run('edit_elements', { composition: 'acceptance', elements: [{ element, ...args }] }, ctx);
  await write('twin', { mapping: bind });
  const make = () => planMapping(readTsx(dir, file).tree, 'twin', { attr: 'yaw', action: 'keys' });
  const plan = make();
  await write('drift', {
    keyframes: {
      value: [
        { t: 0, v: 0 },
        { t: 1, v: 0.5 },
      ],
    },
  });
  const before = source();
  await assert.rejects(
    registry.run('set_tsx_attr', { path: file, element: 'twin', attr: 'yaw', guard: 'independent', expected: plan.expected, value: plan.value }, ctx),
    /changed/,
  );
  assert.equal(source(), before);
  await write('twin', { mapping: { attr: 'yaw', max: 0.25 } });
  assert.throws(make, /clipping/);
  await assert.rejects(write('twin', { mapping: { attr: 'yaw', max: 0 } }), /Invalid range/);
});
test("Seven controls, a shared expression and a safe disconnect: the Studio's operations, read over MCP", async (t) => {
  const { dir, source } = project();
  const c = new Client({ name: 'rig', version: '1' });
  t.after(async () => {
    await c.close();
    endServe(path.join(dir, 'home'));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: { PATH: process.env.PATH!, HOME: os.homedir(), MOGA_HOME: path.join(dir, 'home'), MOGA_ANALYTICS: '0' },
    }),
  );
  const { tools } = await c.listTools();
  assert.ok(tools.some((t) => t.name === 'element_params'));
  assert.ok(!tools.some((t) => t.name === 'get_composition'));
  // the person adds the rig, links and keys its controls in the Studio; an agent writes the same into the file and reads
  // what it drives over MCP
  const studio = createContext(dir);
  t.after(() => studio.renderer.close());
  const key = (elements: object[]) => registry.run('edit_elements', { composition: 'acceptance', elements }, studio);
  const op = (name: string, args: object) => registry.run(name, { composition: 'acceptance', ...args }, studio) as Promise<Record<string, unknown>>;
  for (const mode of [undefined, 'compose', 'edit'] as const) {
    const s = toolset(tools, '', undefined, mode);
    for (const name of ['link_value', 'add_null']) assert.ok(!s.has(name), name);
  }
  async function call(name: string, args: object) {
    const r = await c.callTool({ name, arguments: { composition: 'acceptance', ...args } });
    const text = (r.content as { text: string }[])[0]!.text;
    if (r.isError) throw Error(text);
    return JSON.parse(text);
  }
  const controls = {
    turn: { type: 'number', default: 8, min: -60, max: 60, id: 'stable', group: 'Pose' },
    blinkOn: { type: 'boolean', default: false },
    accent: { type: 'color', default: '#ff6600' },
    gaze: { type: 'point2', default: [4, 5] },
    aim: { type: 'point3', default: [1, 2, 3] },
    pose: { type: 'choice', options: ['a', 'b'], default: 'b' },
    subject: { type: 'element', default: 'kiko' },
  };
  await op('add_null', { id: 'rig', controls });
  const read = (element: string, t = 0) => call('element_params', { element, t }) as Promise<ElementParams>;
  const rig = await read('rig');
  assert.equal(rig.params.filter((p) => p.control).length, 7);
  assert.deepEqual(rig.now!.aim, [1, 2, 3]);
  const link = (attr: string, name: string, element = 'twin') => op('link_value', { element, attr, source: { element: 'rig', attr: name } });
  await link('blink', 'blinkOn');
  await link('glassesColor', 'accent');
  await link('pitch', 'gaze.x');
  await link('yaw', 'turn', 'kiko');
  const sum = 'prop("rig","turn") + prop("rig","aim.z") * 2';
  const edit = { element: 'twin', attr: 'yaw', expression: sum };
  await op('link_value', edit);
  const info = await read('twin');
  assert.equal(info.now!.yaw, 14);
  assert.equal(info.now!.pitch, 4);
  assert.equal(info.now!.blink, false);
  assert.equal(info.now!.glassesColor, '#ff6600');
  const yaw = info.params.find((p) => p.name === 'yaw')!;
  assert.equal(yaw.sources?.length, 2);
  const kept = source();
  for (const change of [
    edit,
    { ...edit, expected: yaw.expected, expression: 'prop("twin","yaw")' },
    { ...edit, expected: yaw.expected, expression: 'prop("rig","blinkOn")*2' },
  ])
    await assert.rejects(op('link_value', change));
  assert.equal(source(), kept);
  await op('link_value', { element: 'twin', attr: 'yaw', expected: yaw.expected, detachAt: 0 });
  assert.equal((await read('twin')).now!.yaw, 14);
  await key([
    {
      element: 'rig',
      keyframes: {
        turn: [
          { t: 0, v: 10 },
          { t: 1, v: 25 },
        ],
      },
    },
  ]);
  assert.equal((await read('kiko', 1)).now!.yaw, 25);
  await key([
    {
      element: 'rig',
      keyframes: {
        blinkOn: [
          { t: 0, v: false },
          { t: 1, v: true },
        ],
        accent: [
          { t: 0, v: '#ff6600' },
          { t: 1, v: '#00ccff' },
        ],
      },
    },
  ]);
  const end = await read('twin', 1),
    start = await read('twin', 0);
  assert.equal(end.now!.blink, true);
  assert.equal(start.now!.blink, false);
  assert.notEqual(end.now!.glassesColor, start.now!.glassesColor);
  const driven = (await read('kiko')).params.find((p) => p.name === 'yaw')!;
  assert.equal(driven.mapping?.min, -60);
  assert.equal(driven.mapping?.max, 60);
  const narrow = (await call('element_params', { element: 'kiko', proposeMapping: { attr: 'yaw', expected: driven.expected, high: 30, low: -30 } }))
    .proposal as { expected: string; value: string };
  fs.writeFileSync(path.join(dir, file), source().replace(narrow.expected, narrow.value));
  assert.equal((await read('kiko', 1)).now!.yaw, 12.5);
  assert.equal((await read('twin', 1)).now!.yaw, 14);
  await assert.rejects(link('turn', 'turn', 'rig'));
  await assert.rejects(link('roll', 'accent'));
});
