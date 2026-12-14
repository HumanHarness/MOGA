// Run from the repository root after building engine/pkg. A busy port must fail before launching the Studio.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { createHandler, listen } from '../server/http.ts';
import { tmpProject, REPO } from '../test/helpers.ts';

const dir = tmpProject(),
  file = 'compositions/layers.tsx';
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tool-test-'));
process.env.MOGA_HOME = home;
const ctx = createContext(dir);
const original = fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8');
const read = () => fs.readFileSync(path.join(dir, file), 'utf8');
const shot = 'compositions/shot.tsx';
const camera = fs.readFileSync(path.join(REPO, 'examples/camera-pad/shot.tsx'), 'utf8');
const handler = createHandler(ctx.project, { registry, ctx });
let writes = 0;
try {
  fs.writeFileSync(path.join(dir, file), original);
  fs.writeFileSync(path.join(dir, shot), camera);
  fs.mkdirSync(path.join(REPO, 'out/studio-nsh'), { recursive: true });
  await registry.run('put_tool_panel', { toolSource: 'function panel(){return <GesturePad version={1} title="Orbit" mapping="position" />}' }, ctx);
  const server = await listen((req, res) => {
    if (req.url === '/api/ops/apply_tool_gesture') writes++;
    return handler(req, res);
  }, 8790);
  try {
    const app = spawn('nsh', ['test', '--target', process.env.NSH_TARGET ?? 'macos', '-v', 'test/tool-panel.test.tsx'], {
      cwd: path.join(REPO, 'studio'),
      stdio: 'inherit',
      env: { ...process.env, MOGA_SERVER: 'http://127.0.0.1:8790' },
    });
    const [code] = await once(app, 'exit');
    assert.equal(code, 0);
    assert.equal(writes, 3);
    assert.equal(((await registry.run('tool_panel', {}, ctx)) as { mapping: string }).mapping, 'orbit');
    const dolly = await compileTsx(dir, shot);
    assert.ok(dolly.composition, JSON.stringify(dolly.diagnostics));
    assert.notEqual(fs.readFileSync(path.join(dir, shot), 'utf8'), camera);
    await registry.run('undo', {}, ctx);
    assert.equal(fs.readFileSync(path.join(dir, shot), 'utf8'), camera);
    const check = await compileTsx(dir, file);
    assert.ok(check.composition, JSON.stringify(check.diagnostics));
    const after = read();
    await registry.run('undo', {}, ctx);
    assert.notEqual(read(), after);
    assert.notEqual(read(), original);
    await registry.run('undo', {}, ctx);
    assert.equal(read(), original);
    console.log('Three applied gestures, two live replacements, three undos. Original TSX restored.');
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await ctx.renderer.close();
  for (const folder of [home, dir]) fs.rmSync(folder, { recursive: true, force: true });
}
