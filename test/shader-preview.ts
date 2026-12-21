import assert from 'node:assert/strict';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { PNG } from 'pngjs';
import { createContext } from '../ops/context.ts';
import { load } from '../ops/format-full.ts';
import type { TsxProp } from '../ops/tsx-compile.ts';
import { createHandler, listen } from '../server/http.ts';
import { grain, picture, plate } from './shader-files.ts';

export function grainPng(red: number) {
  const png = new PNG({ width: 1, height: 1 });
  png.data.set([red, 12, 34, 255]);
  return PNG.sync.write(png);
}

// Keep the same preview origin across edits. Read the sampler from the compiler's expansion of the
// HTTP response, without letting the compiler fill in missing imports from the working folder.
export async function grainPreview(t: TestContext, dir: string, nested = false) {
  const ctx = createContext(dir);
  t.after(() => ctx.renderer.close());
  const server = await listen(createHandler(ctx.project, { ctx }));
  t.after(() => server[Symbol.asyncDispose]());
  const origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const key = (rel: string) => path.resolve(dir, rel).split(path.sep).join('/');
  const tsx = nested ? 'compositions/copy.tsx' : plate;
  const compiler = await load();
  return async (expected: Buffer | null) => {
    const source = await fetch(origin + '/api/engine-source?' + new URLSearchParams({ tsx }));
    assert.equal(source.status, 200);
    const { entry, files } = (await source.json()) as { entry: string; files: Record<string, string> };
    assert.equal(entry, key(tsx));
    assert.ok(files[key(grain)], 'missing package shader in preview sources');
    if (nested) {
      assert.ok(files[key('compositions/plate-2.tsx')]);
      assert.ok(!files[key(plate)]);
    }
    const props = JSON.parse(compiler.props(entry, JSON.stringify(files), nested ? 'end/g' : 'g', nested ? 2 : 0)) as TsxProp[] | null;
    assert.ok(Array.isArray(props), JSON.stringify(props));
    const src = props.find((p) => p.name === 'moga:picture:uNoise')?.value;
    assert.equal(src, picture);
    const response = await fetch(new URL(src, origin));
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!expected) {
      assert.equal(response.status, 404);
      return;
    }
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    assert.deepEqual(bytes, expected);
    assert.deepEqual(PNG.sync.read(bytes).data, PNG.sync.read(expected).data);
  };
}
