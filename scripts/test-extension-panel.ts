// The wind controller in the real Studio on this computer's own GPU (studio/test/extension-panel.test.tsx), both themes:
//   node scripts/test-extension-panel.ts        pictures go to out/studio-nsh/wind-*.png
// Everything is in temporary folders: the project, the MOGA home and the extension's own folder.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { registry } from '../ops/registry.ts';
import { createHandler, listen } from '../server/http.ts';
import { REPO, tmpProject } from '../test/helpers.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-wind-test-'));
process.env.MOGA_HOME = home;
process.env.MOGA_FILE_MANAGER = 'off'; // opens no Finder or Explorer window (ops/reveal.ts)
const dir = tmpProject();
const ctx = createContext(dir);
const wind = path.join(home, 'wind');
const gust = path.join(dir, 'compositions/gust.tsx');
const example = path.join(REPO, 'examples/extensions/wind');
const original = fs.readFileSync(path.join(example, 'gust.tsx'), 'utf8');
const code = fs.readFileSync(path.join(example, 'panel.tsx'), 'utf8');
const read = () => fs.readFileSync(gust, 'utf8');
const save = (text: string) => fs.writeFileSync(path.join(wind, 'panel.tsx'), text);

/** What the test asks for between its steps. */
const steps: Record<string, () => Promise<void> | void> = {
  undo: async () => {
    if (read() !== original) await registry.run('undo', {}, ctx);
    assert.equal(read(), original);
  },
  unchanged: () => assert.equal(read(), original),
  written: async () => {
    assert.match(read(), /angle=\{\[/);
    assert.match(read(), /speed=\{\[/);
    const built = await compileTsx(dir, 'compositions/gust.tsx');
    assert.ok(built.composition, JSON.stringify(built.diagnostics));
    await registry.run('undo', {}, ctx);
    assert.equal(read(), original, 'one undo takes both channels back');
  },
  break: () => save(code.slice(0, code.length / 2)),
  fix: () => save(code.replace('<Text muted>', '<Text>Version 2</Text><Text muted>')),
  reset: () => save(code),
};

try {
  fs.mkdirSync(wind);
  for (const f of ['extension.json', 'panel.tsx']) fs.copyFileSync(path.join(example, f), path.join(wind, f));
  fs.writeFileSync(gust, original);
  fs.mkdirSync(path.join(REPO, 'out/studio-nsh'), { recursive: true });
  await registry.run('install_extension', { path: wind }, ctx);
  await registry.run('enable_extension', { id: '@local/wind', operations: ['read_tsx', 'performance_keys', 'set_tsx_attrs'] }, ctx);
  const handler = createHandler(ctx.project, { registry, ctx });
  const failures: string[] = [];
  const done: string[] = [];
  const server = await listen((req, res) => {
    const step = /^\/test\/(\w+)$/.exec(req.url ?? '')?.[1];
    if (!step) return handler(req, res);
    Promise.resolve(steps[step]!()).then(
      () => {
        done.push(step);
        res.end('ok');
      },
      (e: Error) => {
        failures.push(`${step}: ${e.message}`);
        res.writeHead(500).end();
      },
    );
  }, 8790);
  try {
    const app = spawn('nsh', ['test', '--target', process.env.NSH_TARGET ?? 'macos', '-v', 'test/extension-panel.test.tsx'], {
      cwd: path.join(REPO, 'studio'),
      stdio: 'inherit',
      env: { ...process.env, MOGA_SERVER: 'http://127.0.0.1:8790' },
    });
    const [status] = await once(app, 'exit');
    assert.deepEqual(failures, []);
    const theme = ['undo', 'unchanged', 'written', 'break', 'fix', 'reset'];
    assert.deepEqual(done, [...theme, ...theme], 'every step of both themes was asked for and passed');
    assert.equal(status, 0);
    assert.equal(read(), original);
    console.log('Steered, cancelled, written, undone, broken and replaced in both themes. Original TSX restored.');
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await ctx.renderer.close();
  for (const folder of [home, dir]) fs.rmSync(folder, { recursive: true, force: true });
}
