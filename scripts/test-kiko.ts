// Run from the repository root with the pinned nsh on PATH. Use --dark for dark captures.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx, tsxProps } from '../ops/tsx-compile.ts';
import { createHandler, listen } from '../server/http.ts';

const repo = path.resolve(import.meta.dirname, '..');
const run = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-kiko-'));
const dir = path.join(run, 'project');
const file = 'compositions/acceptance.tsx';
const theme = process.argv.includes('--dark') ? 'dark' : 'light';
process.env.MOGA_HOME = path.join(run, 'home');
process.env.MOGA_ANALYTICS = '0';
fs.cpSync(path.join(repo, 'engine/fixture/projects/kiko'), dir, { recursive: true });
const entryFile = path.join(dir, file);
const driver = `export const meta = {"controls":[{"id":"wind","element":"drift","attr":"value","type":"slider","scope":"composition","min":0,"max":1,"step":0.01}]};`;
fs.writeFileSync(
  entryFile,
  fs
    .readFileSync(entryFile, 'utf8')
    .replace('export default', driver + '\nexport default')
    .replace('<Null id="drift"', '<Null id="drift" value={[{at:0,value:0},{at:1,value:1}]}')
    .replace('<Row id="line"', '<Kiko id="twin" yaw={0} slotOf={ref("end")} scale={0.32} y={102} x={540} />\n    <Row id="line"'),
);
const ctx = createContext(dir);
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
      fs.writeFileSync(entry, `import { checkKiko } from './kiko-case';\ncheckKiko('http://127.0.0.1:${address.port}', '${theme}', ${reopen});\n`, {
        flag: 'wx',
      });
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
    fs.cpSync(path.join(repo, 'engine/fixture/projects/kiko'), path.join(out, 'kiko'), { recursive: true });
    fs.cpSync(path.join(dir, 'components'), path.join(out, 'kiko/components'), { recursive: true });
    fs.copyFileSync(path.join(dir, file), path.join(out, 'kiko', file));
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await ctx.renderer.close();
  fs.rmSync(run, { recursive: true, force: true });
}
