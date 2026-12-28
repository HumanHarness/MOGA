// The Studio's expression bake (#2009) against a disposable project served on port 8790:
//   node scripts/test-bake-expression.ts       (NSH_TARGET=web by default; pictures in out/studio-nsh)
// Afterwards the file has keys for J.y (from its row) and J.scaleY (from the control), and two undos restore it.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { createHandler, listen } from '../server/http.ts';
import { tmpProject, REPO } from '../test/helpers.ts';
import { stopsOf } from '../core/tsx-values.ts';
import { findElement } from '../core/tsx-attr.ts';
import { readTsx } from '../ops/tsx-nodes.ts';

const dir = tmpProject();
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-test-'));
process.env.MOGA_HOME = home;
process.env.MOGA_FILE_MANAGER = 'off'; // opens no Finder or Explorer window (ops/reveal.ts)
const ctx = createContext(dir);
const file = 'compositions/jump.tsx';
const source = fs.readFileSync(path.join(REPO, 'examples/camera-pad/jump.tsx'), 'utf8');
const read = () => fs.readFileSync(path.join(dir, file), 'utf8');
try {
  fs.writeFileSync(path.join(dir, file), source);
  fs.mkdirSync(path.join(REPO, 'out/studio-nsh'), { recursive: true });
  const server = await listen(createHandler(ctx.project, { registry, ctx }), 8790);
  try {
    const app = spawn('nsh', ['test', '--target', process.env.NSH_TARGET ?? 'web', '-v', 'test/bake-expression.test.tsx'], {
      cwd: path.join(REPO, 'studio'),
      stdio: 'inherit',
      env: { ...process.env, MOGA_SERVER: 'http://127.0.0.1:8790' },
    });
    const [code] = await once(app, 'exit');
    assert.equal(code, 0);
    const J = findElement(readTsx(dir, file).tree, 'J');
    assert.ok('el' in J);
    assert.deepEqual(
      stopsOf(J.el.attrs.y!, 30)!.map((k) => k.at),
      [0.2, 0.7, 1.2],
    );
    assert.ok(stopsOf(J.el.attrs.scaleY!, 30)!.length <= 5);
    assert.match(read(), /id="height" value=\{160\}/);
    await registry.run('undo', {}, ctx);
    await registry.run('undo', {}, ctx);
    assert.equal(read(), source);
    console.log('J.y baked from its row to 3 keys, J.scaleY from the control; two undos restore the expressions.');
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await ctx.renderer.close();
  for (const folder of [home, dir]) fs.rmSync(folder, { recursive: true, force: true });
}
