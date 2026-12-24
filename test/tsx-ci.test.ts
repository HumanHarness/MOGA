// Project CI on a project whose films are in TSX: they are checked and compared with goldens like any other, in every
// language. It listed only JSON compositions, so a converted project passed with nothing looked at (issue #2737).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { PNG } from 'pngjs';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import type { ci } from '../ops/verify.ts';

type Report = Awaited<ReturnType<typeof ci>>;

/** A project, with frames painted one flat colour in place of the engine's. */
function project(t: TestContext, files: Record<string, string>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tsx-ci-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  const ctx = createContext(dir);
  const paint = { grey: 40 };
  ctx.renderer.stills = async (_target, frames, o) => {
    fs.mkdirSync(o.outDir!, { recursive: true });
    return frames.map((frame) => {
      const png = new PNG({ width: 64, height: 36 });
      for (let i = 0; i < png.data.length; i += 4) png.data.set([paint.grey, paint.grey, paint.grey, 255], i);
      const file = path.join(o.outDir!, `f${String(frame).padStart(5, '0')}.png`);
      fs.writeFileSync(file, PNG.sync.write(png));
      return { frame, t: frame / 30, file };
    });
  };
  return { dir, paint, ci: (i: object = {}) => registry.run('ci', i, ctx) as Promise<Report> };
}
const film = (duration: number, inside = '<Text id="hi" text="Hi" size={80} color="#fff" x={960} y={540} />') =>
  `export default (\n  <Composition id="film" width={1920} height={1080} fps={30} duration={${duration}} background="#000">\n    ${inside}\n  </Composition>\n);\n`;
const config = JSON.stringify({ name: 'films', lang: 'en', format: '3.0' });

test('a TSX film is compared with its goldens: written once, then a changed picture fails', async (t) => {
  const p = project(t, { 'moga.json': config, 'compositions/film.tsx': film(6), 'locales/zh.json': '{"Hi":"你好"}' });
  const first = await p.ci();
  assert.deepEqual(
    first.summary.map((s) => s.target),
    ['film', 'film (zh)'],
  );
  assert.equal(first.verdict, 'pass');
  assert.ok(first.summary.every((s) => s.goldensWritten! > 0));
  assert.ok((await p.ci()).summary.every((s) => !s.goldensWritten && !s.visualDiffs));
  p.paint.grey = 200;
  const changed = await p.ci();
  assert.equal(changed.verdict, 'fail');
  assert.ok(changed.summary.every((s) => s.visualDiffs > 0));
});

test('goldens a film no longer draws are said, and update clears them', async (t) => {
  const p = project(t, { 'moga.json': config, 'compositions/film.tsx': film(6), 'golden/film/f99999-dark.webp': '' });
  assert.equal((await p.ci()).summary[0]!.goldensUnused, 1);
  assert.equal((await p.ci({ update: true })).summary[0]!.goldensUnused, undefined);
});

test('a film that does not compile fails, and a project with nothing to check is refused', async (t) => {
  const broken = project(t, { 'moga.json': config, 'compositions/film.tsx': film(6, '<Nothing id="x" />') });
  assert.equal((await broken.ci()).verdict, 'fail');
  await assert.rejects(project(t, { 'moga.json': config }).ci(), /nothing to check/);
});
