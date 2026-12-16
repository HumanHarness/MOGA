// Run from the repository root with the pinned nsh on PATH. Use --dark for dark captures.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { tsxElementParams } from '../ops/registry/tsx-read.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx, tsxProps } from '../ops/tsx-compile.ts';
import { createHandler, listen } from '../server/http.ts';

const repo = path.resolve(import.meta.dirname, '..');
const run = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-kiko-'));
const dir = path.join(run, 'project');
const file = 'compositions/acceptance.tsx';
const fanout = process.argv.includes('--fanout');
const trace = fanout || process.argv.includes('--trace');
const check = trace ? 'checkTrace' : process.argv.includes('--mapping') ? 'checkMapping' : 'checkKiko';
const mapping = process.argv.includes('--mapping');
const theme = process.argv.includes('--dark') ? 'dark' : 'light';
process.env.MOGA_HOME = path.join(run, 'home');
process.env.MOGA_ANALYTICS = '0';
fs.cpSync(path.join(repo, 'engine/fixture/projects/kiko'), dir, { recursive: true });
const entryFile = path.join(dir, file);
const driver = `export const meta = {"controls":[{"id":"wind","element":"drift","attr":"value","type":"slider","scope":"composition","min":0,"max":1,"step":0.01}]};`;
fs.writeFileSync(
  entryFile,
  mapping || trace
    ? `import Kiko from '../components/kiko.tsx';
${driver.replace('"id":"wind"', '"id":"wind","label":"风力"')}
export default (
  <Composition id="acceptance" background="#eceef5" duration={4} fps={30} height={540} width={1080}>
    <Null id="drift" value={[{at:0,value:0},{at:1,value:1}]} />
    <Kiko id="kiko" scale={1.12} glasses={1} glassesColor="#5669c8" x={287} y={280} yaw={-8} blink={false} alive={0} />
    <Kiko id="twin" scale={0.84} glasses={1} glassesColor="#14867d" x={787} y={286} blink={false} yaw={0} alive={0} />
  </Composition>
);
`
    : fs
        .readFileSync(entryFile, 'utf8')
        .replace('export default', driver + '\nexport default')
        .replace('<Null id="drift"', '<Null id="drift" value={[{at:0,value:0},{at:1,value:1}]}')
        .replace('<Row id="line"', '<Kiko id="twin" yaw={0} slotOf={ref("end")} scale={0.32} y={102} x={540} />\n    <Row id="line"'),
);
const ctx = createContext(dir);
if (trace) {
  const change = async (element: string, mapping: Record<string, unknown>) =>
    registry.run('edit_elements', { composition: 'acceptance', elements: [{ element, mapping }] }, ctx);
  await change('kiko', { attr: 'yaw', driver: 'drift', high: 28 });
  if (fanout) await change('kiko', { attr: 'pitch', driver: 'drift', high: 12 });
  await change('twin', {
    attr: 'yaw',
    ...(fanout ? { driver: 'drift' } : { driver: 'kiko', driverAttr: 'yaw', min: 0, max: 28, low: 0 }),
    high: -32,
    curve: 'quad',
  });
} else if (mapping) {
  await registry.run('edit_elements', { composition: 'acceptance', elements: [{ element: 'twin', mapping: { attr: 'yaw', driver: 'drift', high: 28 } }] }, ctx);
  // Replay a completed proposal in an isolated chat, without account access.
  const info = await tsxElementParams(ctx, file, { element: 'twin' });
  const input = {
    composition: 'acceptance',
    element: 'twin',
    proposeMapping: { attr: 'yaw', high: 31, expected: info.params.find((p) => p.name === 'yaw')!.expected },
  };
  await registry.run('element_params', input, ctx);
  const chat = ctx.chats.create('api', 'acceptance', 'Kiko');
  chat.messages.push(
    { id: 'question', role: 'user', text: '把小 Kiko 的最大转角调到 31°，先看效果。', at: chat.createdAt },
    {
      id: 'reply',
      role: 'agent',
      status: 'done',
      text: '只调整右侧 Kiko 的转头幅度，保留风力的两个关键帧。',
      at: chat.createdAt,
      tools: [{ name: 'element_params', input, ok: true, at: 0 }],
    },
  );
  fs.writeFileSync(path.join(dir, 'chats', chat.id + '.json'), JSON.stringify(chat));
}
const out = path.join(repo, 'out/studio-nsh');
fs.mkdirSync(out, { recursive: true });
try {
  const server = await listen(createHandler(ctx.project, { registry, ctx }));
  try {
    const address = server.address();
    assert(address && typeof address === 'object');
    // The NSH test sandbox cannot read arbitrary environment variables. Give each launch
    // only this ephemeral loopback URL. Never fall back to a person's running Studio.
    const entry = path.join(repo, 'studio/test', path.basename(run) + '.test.tsx');
    for (const reopen of [false, true]) {
      fs.writeFileSync(
        entry,
        `import { ${check} } from './kiko-case';\n${check}('http://127.0.0.1:${address.port}', '${theme}', ${reopen}${trace ? ', ' + fanout : ''});\n`,
        {
          flag: 'wx',
        },
      );
      try {
        const app = spawn('nsh', ['test', '--target', 'macos', path.relative(path.join(repo, 'studio'), entry)], {
          cwd: path.join(repo, 'studio'),
          stdio: 'inherit',
        });
        const [code] = await once(app, 'exit');
        assert.equal(code, 0);
      } finally {
        fs.unlinkSync(entry);
      }
      const result = await compileTsx(dir, file);
      assert(result.composition, JSON.stringify(result.diagnostics));
      if (trace) {
        for (const [t, wind] of [
          [0, 0],
          [0.5, 0.75],
          [1, 1],
        ] as const) {
          const left = await tsxProps(dir, file, 'kiko', t),
            right = await tsxProps(dir, file, 'twin', t),
            source = await tsxProps(dir, file, 'drift', t);
          assert(Array.isArray(left) && Array.isArray(right) && Array.isArray(source));
          assert.equal(left.find((x) => x.name === 'yaw')?.value, 28 * wind);
          if (fanout) assert.equal(left.find((x) => x.name === 'pitch')?.value, 12 * wind);
          assert.equal(right.find((x) => x.name === 'yaw')?.value, -32 * wind || 0);
          assert.deepEqual(source.find((x) => x.name === 'value')?.keys, [
            [0, 0],
            [0.5, 0.75],
            [1, 1],
          ]);
        }
        continue;
      }
      if (mapping) {
        for (const t of [0, 0.5, 1]) {
          const items = await tsxProps(dir, file, 'twin', t);
          assert(Array.isArray(items));
          const yaw = items.find((p) => p.name === 'yaw');
          assert.equal(yaw?.value, 31 * t);
          assert.equal(yaw?.kind, 'expression');
          const left = await tsxProps(dir, file, 'kiko', t);
          assert(Array.isArray(left));
          assert.equal(left.find((p) => p.name === 'yaw')?.value, -8);
        }
        continue;
      }
      const args = await tsxProps(dir, file, 'kiko', 1);
      assert(Array.isArray(args));
      const get = (key: string) => args.find((a) => a.name === key);
      assert.deepEqual(get('blink')?.stops, [
        [0, true],
        [1, false],
      ]);
      assert.equal(get('glassesColor')?.stops?.length, 2);
      assert.notEqual(get('glassesColor')?.value, 'rgba(86, 105, 200, 1)');
      const twin = await tsxProps(dir, file, 'twin', 1);
      assert(Array.isArray(twin));
      assert.equal(twin.find((p) => p.name === 'yaw')?.value, 28);
      assert.match(fs.readFileSync(path.join(dir, 'components/kiko.tsx'), 'utf8'), /y=\{50\}/);
      assert.equal(get('blink')?.value, false);
      assert.deepEqual(get('yaw')?.keys, [
        [0, 0],
        [1, 32],
      ]);
      assert.equal(get('yaw')?.value, 32);
      assert.equal(get('parent')?.value, 'drift');
      assert.match(fs.readFileSync(path.join(dir, file), 'utf8'), /slotOf=\{ref\(['"]seat['"]\)\}/);
    }
    const capture = path.join(out, trace ? (fanout ? 'fanout-kiko' : 'chain-kiko') : mapping ? 'mapped-kiko' : 'kiko');
    fs.cpSync(path.join(repo, 'engine/fixture/projects/kiko'), capture, { recursive: true });
    fs.cpSync(path.join(dir, 'components'), path.join(capture, 'components'), { recursive: true });
    fs.copyFileSync(path.join(dir, file), path.join(capture, file));
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await ctx.renderer.close();
  fs.rmSync(run, { recursive: true, force: true });
}
