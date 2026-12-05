// The frame cache's keys: a frame renders again when something that decides its pixels changed, and only then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createContext } from '../ops/context.ts';
import { frameKeys } from '../ops/frame-keys.ts';
import { tmpProject } from './helpers.ts';
import * as MG from '../core/core.ts';

const keysOf = (dir: string, composition: string) => {
  const ctx = createContext(dir);
  return () => {
    const c = ctx.project.compiled({ composition });
    return frameKeys(
      c,
      Array.from({ length: c.frames }, (_, n) => n),
      { scale: 1, quality: 90, dir },
    );
  };
};
const changed = (a: string[], b: string[]) => a.filter((k, n) => k !== b[n]).length;

test('a picture replaced under the same name renders again where it shows, and nowhere else', () => {
  const dir = tmpProject('sample');
  const keys = keysOf(dir, 'promo');
  const before = keys();
  fs.writeFileSync(path.join(dir, 'media/unused.webp'), 'not in the film');
  assert.equal(changed(before, keys()), 0);
  fs.copyFileSync(path.join(dir, 'media/coffee.webp'), path.join(dir, 'media/postcard.webp'));
  const n = changed(before, keys());
  assert.ok(n > 0 && n < before.length, `${n} of ${before.length} frames`);
});

test("a component's schema default renders again; a comment in its code does not", () => {
  const dir = tmpProject('tobs');
  const keys = keysOf(dir, 'teaser-slash');
  const before = keys();
  // the search field the film shows (m3e-button is in the project's assets, not on screen)
  const cdir = path.join(dir, 'components/m3e-text-field');
  fs.appendFileSync(path.join(cdir, 'component.ts'), '\n// a note\n');
  assert.equal(changed(before, keys()), 0);
  const file = path.join(cdir, 'schema.json');
  const schema = JSON.parse(fs.readFileSync(file, 'utf8'));
  const [name, prop] = Object.entries<any>(schema.properties).find(([, p]) => typeof p.default === 'string')!;
  prop.default += ' changed';
  assert.ok(name);
  fs.writeFileSync(file, JSON.stringify(schema));
  const n = changed(before, keys());
  assert.ok(n > 0 && n < before.length, `${n} of ${before.length} frames`);
});

test('an edit inside a nested composition renders again only the frames that show it', () => {
  const dir = tmpProject('sample');
  const ctx = createContext(dir);
  const keys = () => {
    const c = ctx.project.compiled({ composition: 'moga-promo' });
    return frameKeys(
      c,
      Array.from({ length: c.frames }, (_, n) => n),
      { scale: 1, quality: 90, dir },
    );
  };
  const before = keys();
  // where the film shows el-ch1: its composition element is drawn at an opacity above 0
  const c = ctx.project.compiled({ composition: 'moga-promo' });
  const holder = c.groups.flatMap((g) => g.layers.map((l) => ({ g, l }))).find((x) => x.l.id === 's4-el-ch1')!;
  const shows = new Set(
    before
      .map((_, n) => n)
      .filter((n) => {
        const t = n / c.meta.fps;
        return MG.layerLive(holder.l, holder.g, t) && Number(MG.layerProps(holder.l, t - holder.l.start, c).opacity ?? 1) > 0;
      }),
  );
  const file = path.join(dir, 'compositions/el-ch1.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.elements.find((e: { id: string }) => e.id === 'sub').props.text += '!';
  fs.writeFileSync(file, JSON.stringify(doc));
  const after = keys();
  const moved = before.map((_, n) => n).filter((n) => before[n] !== after[n]);
  assert.ok(moved.length > 0, 'the frames that show it render again');
  assert.deepEqual(
    moved.filter((n) => !shows.has(n)),
    [],
    `only frames that show el-ch1 (${shows.size} of ${before.length}) render again`,
  );
});
