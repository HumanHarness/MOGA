// MOGA Hub and source packages (docs/decisions/hub.md#source-packages): an official bundle's next version may be its
// source package under the same name, and a MOGA from before 1.0 never lists one.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { packSource } from '../ops/source-packages.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret', WORKOS_CLIENT_ID: 'client_test' } as Env;
const { server, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());

const admin = { authorization: 'Bearer secret' };
const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
const CALLOUTS = path.join(import.meta.dirname, '../engine/library/callouts');

function writeTile(dir: string) {
  const d = path.join(dir, 'components', 'price-tag');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(
    path.join(d, 'component.js'),
    `export default class extends HTMLElement {\n  renderAt(t, props) {\n    this.textContent = 'Kit ' + props.value;\n  }\n}\n`,
  );
  fs.writeFileSync(
    path.join(d, 'schema.json'),
    JSON.stringify({ title: 'Price tag', description: 'A price', properties: { value: { type: 'number', default: 9 } } }),
  );
}

test("an official bundle's next version may be a source package under the same name; no other kind changes", async () => {
  const kit = createContext(tmpProject());
  writeTile(kit.project.dir);
  await run(kit, 'move_to_folder', { folder: 'kit', items: [{ kind: 'component', name: 'price-tag' }] });
  const send = (body: Uint8Array) =>
    fetch(`${base}/v1/packages`, { method: 'POST', body: body as unknown as BodyInit, headers: { ...admin, 'content-type': 'application/zip' } });
  const bundle = new Uint8Array(
    fs.readFileSync((await run(kit, 'pack_folder', { folder: 'kit', version: '1.0.0', name: '@moga/kit-port', preview: false })).file),
  );
  assert.equal((await send(bundle)).status, 201);
  const source = packSource(CALLOUTS, {
    name: '@moga/kit-port',
    version: '2.0.0',
    title: 'Kit',
    description: 'The kit, in the engine format.',
  });
  assert.equal((await send(source.bytes)).status, 201);
  const found = (await (await fetch(`${base}/v1/packages?q=kit-port&kind=source`)).json()) as {
    packages: { name: string; kind: string; contents?: Record<string, number> }[];
  };
  // its card counts the components it brings, and the skill that says how to use them
  assert.deepEqual(found.packages[0]?.contents, { layer: 5, skill: 1 });
  assert.deepEqual(
    found.packages.map((p) => [p.name, p.kind]),
    [['@moga/kit-port', 'source']],
  );
  // with no kind (a MOGA from before 1.0), a source package is not listed
  const old = (await (await fetch(`${base}/v1/packages?q=kit-port`)).json()) as { packages: unknown[] };
  assert.equal(old.packages.length, 0);
  // imported whole, so none of its components is an item of its own, nor a shadcn item a web project installs
  const items = (await (await fetch(`${base}/v1/items?q=kit-port`)).json()) as { items: unknown[] };
  assert.equal(items.items.length, 0);
  const registry = (await (await fetch(`${base}/r/registry.json`)).json()) as { items: { name: string }[] };
  assert.ok(!JSON.stringify(registry).includes('kit-port'));
  // the older version is still the bundle it was
  const first = await fetch(`${base}/v1/packages/${encodeURIComponent('@moga/kit-port')}`).then(
    (r) => r.json() as Promise<{ versions: { version: string }[] }>,
  );
  assert.deepEqual(first.versions.map((v) => v.version).sort(), ['1.0.0', '2.0.0']);
  // a source package cannot take over a component's name
  const tile = new Uint8Array(
    fs.readFileSync((await run(kit, 'pack_component', { tag: 'price-tag', version: '1.0.0', name: '@moga/tile-only', preview: false })).file),
  );
  assert.equal((await send(tile)).status, 201);
  const over = packSource(CALLOUTS, {
    name: '@moga/tile-only',
    version: '2.0.0',
    title: 'T',
    description: 'T',
  });
  assert.equal((await send(over.bytes)).status, 409);
});

test('a package of presets alone is refused with what to do instead, and nothing is listed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-preset-'));
  fs.writeFileSync(path.join(dir, 'soft.layer.tsx'), 'export default <Layer id="soft" takes={{ in: "Pixel" }} />;\n');
  const { bytes, manifest } = packSource(dir, { name: '@moga/soft-preset', version: '1.0.0', title: 'Soft', description: 'A blur' });
  assert.deepEqual([manifest.components, manifest.presets], [[], ['soft']]);
  const said = await fetch(`${base}/v1/packages`, {
    method: 'POST',
    body: bytes as unknown as BodyInit,
    headers: { ...admin, 'content-type': 'application/zip' },
  });
  assert.equal(said.status, 400);
  assert.match(((await said.json()) as { error: string }).error, /only presets.*import_package/);
  assert.equal((await fetch(`${base}/v1/packages/${encodeURIComponent('@moga/soft-preset')}`)).status, 404);
});
