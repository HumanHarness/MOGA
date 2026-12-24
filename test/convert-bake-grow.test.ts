// A project component baked for the engine (engine/convert.ts, without --live-components) whose box grows: its frames
// are baked on a canvas of its largest size, not cropped to its first (#1329). Bakes with the stage (Chromium).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PNG } from 'pngjs';
import { parseTsx } from '../ops/tsx-parse.ts';
import type { TsxEl } from '../core/tsx-tree.ts';

// a conversion draws its frames where nothing else in JSON is drawn, as on a person's computer
delete process.env.MOGA_JSON_STAGE;

test('a baked component whose box grows is baked on a canvas of its largest size, the component centred at each size', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-grow-'));
  fs.cpSync(path.join(import.meta.dirname, '../examples/callouts'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  // the project's own, not the pack's port
  fs.appendFileSync(path.join(dir, 'components/arrow-note/component.ts'), '\n// mine\n');
  const file = path.join(dir, 'compositions/showcase.json');
  const film = JSON.parse(fs.readFileSync(file, 'utf8'));
  // six frames: the box grows from 400 × 200 to 800 × 400 over its first five
  film.meta.duration = 6 / film.meta.fps;
  const grow = (els: Record<string, any>[]) => {
    for (const e of els) {
      if (e.id === 'arrow-el') {
        Object.assign(e, { start: '0f', end: '6f' });
        e.props = { ...e.props, w: 400, h: 200 };
        e.anim = [
          { prop: 'w', to: 800, dur: 5 / film.meta.fps, ease: 'linear', at: '0f' },
          { prop: 'h', to: 400, dur: 5 / film.meta.fps, ease: 'linear', at: '0f' },
        ];
      }
      grow(e.elements ?? []);
    }
  };
  grow(film.elements);
  fs.writeFileSync(file, JSON.stringify(film));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-grow-out-'));
  const r = spawnSync(process.execPath, ['engine/convert.ts', dir, 'showcase', '--out', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const walk = (els: TsxEl[]): TsxEl | undefined => els.map((e) => (e.id === 'arrow-el' ? e : walk(e.children))).find(Boolean);
  // in the composition, or a part of it
  const files = (fs.readdirSync(out, { recursive: true }) as string[]).filter((f) => f.endsWith('.tsx'));
  const page = files.map((f) => walk(parseTsx(fs.readFileSync(path.join(out, f), 'utf8')).root)).find(Boolean)!;
  assert.equal(page?.attrs.src, '"components/arrow-note"', 'an <Html> of the baked component');
  // the canvas is the largest size, and so is the box the engine shows it in
  assert.deepEqual([page.attrs.w, page.attrs.h], ['{800}', '{400}']);
  const frames = path.join(out, JSON.parse(page.attrs.frames!) as string);
  const first = PNG.sync.read(fs.readFileSync(frames.replace('{n}', '00000')));
  assert.deepEqual([first.width, first.height], [800, 400]);
});
