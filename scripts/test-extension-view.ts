// A view an extension draws itself, in the real Studio on this computer (studio/test/extension-view.test.tsx), both themes:
//   node scripts/test-extension-view.ts        pictures go to out/studio-nsh/view-*.png
// Everything is in temporary folders: the project, the MOGA home and the extension's own folder. macOS only so far.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { createHandler, listen } from '../server/http.ts';
import { REPO, tmpProject } from '../test/helpers.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-view-test-'));
process.env.MOGA_HOME = home;
process.env.MOGA_FILE_MANAGER = 'off'; // opens no Finder or Explorer window (ops/reveal.ts)
const dir = tmpProject();
const ctx = createContext(dir);
const folder = path.join(home, 'tester');
const gust = path.join(dir, 'compositions/gust.tsx');
const original = fs.readFileSync(path.join(REPO, 'examples/extensions/wind/gust.tsx'), 'utf8');

/** Rows of 40 points: what it is, an edit, a field, an endless loop, all the memory; then a drawing of its own. */
const code = (version: string, angle: number) => `
import { Canvas, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { call, moga } from '@moga/extension';

const set = (attr: string, value: string) =>
  call('set_tsx_attrs', { path: moga().path, sets: [{ element: moga().element, attr, value }] });
const kept: string[] = [];

export default function Tester() {
  const note = signal('');
  const say = (p: Promise<unknown>) => void p.then(() => note.set('ok'), (e: Error) => note.set(e.message));
  const row = { height: 40, justifyContent: 'center' } as const;
  return (
    <View style={{ flex: 1 }}>
      <View style={row}><Text class="text-foreground">{${JSON.stringify(version)} + ' ' + (moga().element ?? '-') + ' ' + note()}</Text></View>
      <View style={row} class="bg-primary rounded-lg" onPress={() => say(set('angle', '{${angle}}'))}><Text class="text-primary-foreground">Set the angle</Text></View>
      <View style={row}><Input onChange={(e) => say(set('seed', '{' + e.value.length + (e.value.includes(' ') ? '1' : '0') + '}'))} /></View>
      <View style={row} class="bg-secondary rounded-lg" onPress={() => { for (;;); }}><Text class="text-foreground">Loop forever</Text></View>
      <View style={row} class="bg-secondary rounded-lg" onPress={() => { for (;;) kept.push('x'.repeat(16 << 20) + kept.length); }}><Text class="text-foreground">Fill the memory</Text></View>
      <Canvas
        style={{ flex: 1 }}
        draw={(c, size) => {
          for (let k = 0; k < 24; k++) {
            c.fillStyle = 'hsl(' + k * 15 + ' 80% 60%)';
            c.beginPath();
            c.arc(size.width / 2 + Math.cos(k / 3.82) * 70, 110 + Math.sin(k / 3.82) * 70, 12, 0, 7);
            c.fill();
          }
        }}
      />
    </View>
  );
}
`;
const save = (text: string) => fs.writeFileSync(path.join(folder, 'view.tsx'), text);
const read = () => fs.readFileSync(gust, 'utf8');
const wrote = (attr: string, value: string) => {
  assert.match(read(), new RegExp(`<Emitter id="gust"[^>]*\\b${attr}=\\{${value}\\}`), `${attr} was set to ${value}`);
  fs.writeFileSync(gust, original);
};
const steps: Record<string, () => void> = {
  drew: () => wrote('angle', '41'),
  typed: () => wrote('seed', '31'),
  start_fails: () => save("import { Text } from 'nsh';\nthrow new Error('boom');\nexport default () => <Text>never</Text>;\n"),
  second: () => save(code('Second', 42)),
  alive: () => wrote('angle', '42'),
  reset: () => save(code('First', 41)),
};

try {
  fs.mkdirSync(folder);
  save(code('First', 41));
  fs.writeFileSync(
    path.join(folder, 'extension.json'),
    JSON.stringify({
      manifest: 1,
      id: '@local/tester',
      version: '1.0.0',
      title: 'Tester',
      moga: '>=0.3.0 <1.0.0',
      sdk: 1,
      contributes: { views: [{ id: 'view', title: 'Tester', entry: 'view.tsx' }] },
      grants: { operations: ['set_tsx_attrs'] },
    }),
  );
  fs.writeFileSync(gust, original);
  fs.mkdirSync(path.join(REPO, 'out/studio-nsh'), { recursive: true });
  await registry.run('install_extension', { path: folder }, ctx);
  await registry.run('enable_extension', { id: '@local/tester', operations: ['set_tsx_attrs'] }, ctx);
  const handler = createHandler(ctx.project, { registry, ctx });
  const failures: string[] = [];
  const done: string[] = [];
  const server = await listen((req, res) => {
    const step = /^\/test\/(\w+)$/.exec(req.url ?? '')?.[1];
    if (!step) return handler(req, res);
    try {
      steps[step]!();
      done.push(step);
      res.end('ok');
    } catch (e) {
      failures.push(`${step}: ${(e as Error).message}; the file has ${/<Emitter.*/.exec(read())?.[0]}`);
      res.writeHead(500).end();
    }
  }, 8790);
  try {
    const app = spawn('nsh', ['test', '--target', 'macos', '-v', 'test/extension-view.test.tsx'], {
      cwd: path.join(REPO, 'studio'),
      stdio: 'inherit',
      env: { ...process.env, MOGA_SERVER: 'http://127.0.0.1:8790' },
    });
    const [status] = await once(app, 'exit');
    assert.deepEqual(failures, []);
    const theme = ['drew', 'typed', 'start_fails', 'drew', 'second', 'alive', 'alive', 'alive', 'reset'];
    assert.deepEqual(done, [...theme, ...theme], 'every step of both themes was asked for and passed');
    assert.equal(status, 0);
    console.log('Drawn, edited, typed in, replaced, cut short, reopened and zoomed in both themes.');
  } finally {
    server.closeAllConnections();
    server.close();
  }
} finally {
  await ctx.renderer.close();
  for (const f of [home, dir]) fs.rmSync(f, { recursive: true, force: true });
}
