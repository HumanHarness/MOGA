// A project's own component drawn by itself (still and look { component }, a package's cover): its page is an `<Html>`
// layer like any other, so CEF draws it (moga-gpu --outside cef) and no other browser is started. Needs moga-gpu built
// with CEF: MOGA_GPU_PAGES names it and MOGA_CEF_PATH its CEF, as CI's `cef` job sets them.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { registry } from '../ops/registry.ts';
import { createContext as open } from '../ops/context.ts';
import { cefFound } from '../ops/cef.ts';
import { seedComponent, tmpProject } from './helpers.ts';
import { differ, RING, RING_SCHEMA } from './ring-component.ts';

const skip = !(process.env.MOGA_GPU_PAGES && cefFound()) && 'needs moga-gpu built with CEF (MOGA_GPU_PAGES, MOGA_CEF_PATH)';
const drawn = (name: string, f: () => Promise<void>) => test(name, { skip }, f);
/** A project whose renderer may not start the headless Chromium. */
const createContext = (dir: string) => {
  const c = open(dir);
  c.renderer.browser = () => Promise.reject(new Error('a component started a browser of its own'));
  return c;
};
const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

seedComponent(ctx.project.dir, {
  tag: 'progress-ring',
  code: RING,
  schema: RING_SCHEMA,
});
seedComponent(ctx.project.dir, {
  tag: 'bad-thing',
  code: 'export default class extends HTMLElement { renderAt(t) { throw new Error("boom at " + t) } }',
  schema: { properties: {} },
});

drawn('standalone 0.x frames keep their animation, both themes and script diagnostics', async () => {
  for (const theme of ['light', 'dark']) {
    const frames = await run('still', {
      component: 'progress-ring',
      t: [0, 1.5],
      theme,
    });
    const first = fs.readFileSync(path.join(ctx.project.dir, frames[0].file));
    const last = fs.readFileSync(path.join(ctx.project.dir, frames[1].file));
    assert.ok(differ(first, last) > 0.002, 'the default keyframes did not move it');
  }
  await assert.rejects(run('still', { component: 'bad-thing', t: [0] }), /<bad-thing>: boom/);
  await assert.rejects(run('look', { component: 'progress-ring', attrs: { nope: 1 } }), /no prop "nope"/);
});

drawn('an installed original and a local edit render through isolated TSX placements in caller order', async () => {
  const dir = tmpProject('components');
  const local = createContext(dir);
  const schema = path.join(dir, 'components/stat-tile/schema.json');
  const manifest = fs.readFileSync(path.join(dir, 'moga.json'));
  const sources = () =>
    ['compositions', 'pages', 'packages', 'history'].map((folder) => {
      const root = path.join(dir, folder);
      return fs.existsSync(root) ? fs.readdirSync(root, { recursive: true }).sort() : null;
    });
  const before = sources();
  const placements: string[] = [];
  const draw = local.renderer.stills.bind(local.renderer);
  local.renderer.stills = (target, frames, options) => {
    assert.ok(target.composition?.endsWith('.tsx'));
    placements.push(fs.readFileSync(path.join(dir, target.composition!), 'utf8'));
    return draw(target, frames, options);
  };
  try {
    const preview = async () => {
      const frames = (await registry.run('still', { component: 'stat-tile', t: [1, 0, 1] }, local)) as { frame: number; file: string }[];
      assert.deepEqual(
        frames.map((f) => f.frame),
        [30, 0, 30],
      );
      assert.equal(frames[0]!.file, frames[2]!.file);
      assert.ok(fs.existsSync(path.join(dir, frames[1]!.file)));
    };
    await preview();
    assert.ok(placements[0]?.includes('@moga/components/stat-tile.tsx'));
    const edited = JSON.parse(fs.readFileSync(schema, 'utf8'));
    edited.properties.target.default = 533312;
    fs.writeFileSync(schema, JSON.stringify(edited));
    await preview();
    assert.match(placements[1]!, /<Html\s/);
    assert.deepEqual(sources(), before);
    assert.deepEqual(fs.readFileSync(path.join(dir, 'moga.json')), manifest);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'out/tmp')), []);
  } finally {
    await local.renderer.close();
  }
});

drawn('a TSX component draws on the stage like a plain one', async () => {
  const tsx = `export default class Bar extends HTMLElement {
  renderAt(t: number, props: { value: number; color: string }) {
    if (!this.firstChild) this.append(<div class="bar" style={{ height: '100%', transformOrigin: 'left' }} />);
    const bar = this.firstChild as HTMLElement;
    bar.style.background = props.color;
    bar.style.transform = \`scaleX(\${props.value})\`;
  }
}
`;
  seedComponent(ctx.project.dir, {
    tag: 'tsx-bar',
    file: 'component.tsx',
    code: tsx,
    schema: RING_SCHEMA,
  });
  const frames = await run('still', {
    component: 'tsx-bar',
    t: [0, 1, 1.9],
    theme: 'light',
  });
  const a = fs.readFileSync(path.join(ctx.project.dir, frames[0].file));
  const b = fs.readFileSync(path.join(ctx.project.dir, frames[2].file));
  assert.ok(differ(a, b) > 0.01, 'the bar did not grow');
});

drawn("a component's Hub cover is cut to what it draws, as the library's card is, and drawn again sharp, so a small one fills the market's card", async () => {
  const { coverOf } = await import('../ops/item-covers.ts');
  seedComponent(ctx.project.dir, {
    tag: 'small-ring',
    code: RING,
    schema: { ...RING_SCHEMA, 'x-moga-preview': { w: 240, h: 240 } },
  });
  const warnings: string[] = [];
  const covers = await coverOf(ctx, 'small-ring', warnings);
  assert.deepEqual(warnings, []);
  assert.deepEqual(Object.keys(covers ?? {}).sort(), ['dark.png', 'light.png']);
  for (const png of Object.values(covers!)) {
    const p = PNG.sync.read(Buffer.from(png));
    // its part of the frame is about 530 px wide: drawn at about 2.4 pixels a CSS pixel, not enlarged afterwards
    assert.ok(p.width >= 1200 && p.width <= 1300, `a 240 px ring's cover is ${p.width} wide, not cut and drawn sharp`);
    assert.ok(Math.abs(p.width / p.height - 16 / 9) < 0.02, `not 16:9: ${p.width}×${p.height}`);
  }
});

drawn("a converted project moved to another folder still draws its own component, in MOGA's faces", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-moved-'));
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'moga.json'), '{}');
  // green when the page has the face, red when it does not
  seedComponent(dir, {
    tag: 'has-face',
    code: `export default class extends HTMLElement {
  renderAt() {
    const has = [...document.fonts].some((f) => f.family.includes('Noto Serif'));
    this.style.display = 'block';
    this.style.background = has ? '#00ff00' : '#ff0000';
  }
}`,
    schema: { properties: {} },
  });
  const props = { tag: 'has-face', attrs: {}, x: 160, y: 90, w: 320, h: 180 };
  fs.writeFileSync(
    path.join(dir, 'compositions/faces.json'),
    JSON.stringify({ version: 2, meta: { width: 320, height: 180, fps: 30, duration: 1 }, elements: [{ id: 'face', type: 'component', props }] }),
  );
  await registry.run('convert_project', {}, open(dir));
  const moved = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'moga-moved-')), 'a', 'deeper', 'folder');
  fs.mkdirSync(path.dirname(moved), { recursive: true });
  fs.renameSync(dir, moved);
  const page = path.join(moved, 'pages/has-face/index.html');
  const written = fs.readFileSync(page, 'utf8');
  // and one converted earlier, whose links lead to the MOGA of another computer
  for (const html of [written, written.replaceAll('"../../', '"../../../../../../gone/moga/')]) {
    fs.writeFileSync(page, html);
    const local = createContext(moved);
    try {
      const [still] = (await registry.run('still', { composition: 'faces', t: [0] }, local)) as { file: string }[];
      const p = PNG.sync.read(fs.readFileSync(path.join(moved, still!.file)));
      const middle = (Math.floor(p.height / 2) * p.width + Math.floor(p.width / 2)) * 4;
      assert.deepEqual([...p.data.subarray(middle, middle + 3)], [0, 255, 0]);
    } finally {
      await local.renderer.close();
    }
  }
});
