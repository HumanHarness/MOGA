// A project's own component drawn on the stage (ops/components.ts, runtime/runtime.ts): its keyframed props reach
// renderAt, any frame draws the same in any order, a new version replaces the old on an open page, and a script error
// is a page error. Needs Chromium, so it runs with the render tests in local `pnpm check`.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { seedComponent, tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const { PNG } = await import('pngjs');
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
after(() => ctx.renderer.close());

// A ring that fills to `value`, its number in the middle: SVG in a shadow root, drawn only from t and props.
export const RING = `export default class ProgressRing extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    this.attachShadow({ mode: 'open' }).innerHTML = \`<style>
      :host { display: block; position: relative; }
      svg { width: 100%; height: 100%; transform: rotate(-90deg); }
      b { position: absolute; inset: 0; display: grid; place-items: center; font: 700 64px/1 var(--md-sys-typeface-brand, sans-serif); }
    </style><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="none" stroke-width="10" opacity=".2"/>
    <circle class="arc" cx="50" cy="50" r="42" fill="none" stroke-width="10" pathLength="1" stroke-linecap="round"/></svg><b></b>\`;
  }
  renderAt(t, props) {
    if (!this.shadowRoot) this.connectedCallback();
    const root = this.shadowRoot;
    for (const c of root.querySelectorAll('circle')) c.setAttribute('stroke', props.color);
    root.querySelector('.arc').setAttribute('stroke-dasharray', props.value + ' 2');
    root.querySelector('b').textContent = Math.round(props.value * 100) + '%';
    root.querySelector('b').style.color = props.color;
  }
}
`;
export const RING_SCHEMA = {
  title: 'Progress ring',
  description: 'A ring that fills to a value, its percentage in the middle',
  properties: {
    value: { type: 'number', default: 0, minimum: 0, maximum: 1, 'x-m3e-animatable': true },
    color: { type: 'string', default: '{md.sys.color.primary}' },
  },
};

seedComponent(ctx.project.dir, { tag: 'progress-ring', code: RING, schema: RING_SCHEMA });
await run('put_asset', {
  name: 'ring',
  asset: {
    description: 'A progress ring filling up',
    type: 'component',
    props: { tag: 'progress-ring', w: 360, h: 360 },
    anim: [{ prop: 'attr:value', at: 0.2, dur: 1, from: 0, to: 0.75, ease: '{video.motion.ease.shift}' }],
  },
});

const png = (f: string) => PNG.sync.read(fs.readFileSync(path.join(ctx.project.dir, f)));
const stills = async (t: number[], theme?: string) =>
  Object.fromEntries(
    (await run('still', { asset: 'ring', t, ...(theme ? { theme } : {}) })).map((x: any) => [x.t, fs.readFileSync(path.join(ctx.project.dir, x.file))]),
  );
// the share of pixels in the ring's box that differ between two frames
function differ(a: Buffer, b: Buffer) {
  const A = PNG.sync.read(a),
    B = PNG.sync.read(b);
  let n = 0;
  for (let i = 0; i < A.data.length; i += 4)
    if (Math.abs(A.data[i] - B.data[i]) + Math.abs(A.data[i + 1] - B.data[i + 1]) + Math.abs(A.data[i + 2] - B.data[i + 2]) > 48) n++;
  return n / (A.width * A.height);
}

test('the keyframed prop reaches renderAt, typed, with tokens resolved', async () => {
  const p = await ctx.renderer.page({ asset: 'ring' });
  try {
    const read = async (t: number) => {
      await p.evaluate((x) => window.renderFrame(x), t);
      return p.evaluate(() => {
        const el = document.querySelector('[data-layer="ring"] progress-ring') as HTMLElement;
        return { text: el.shadowRoot!.querySelector('b')!.textContent, stroke: el.shadowRoot!.querySelector('.arc')!.getAttribute('stroke') };
      });
    };
    assert.equal((await read(0)).text, '0%');
    const end = await read(1.9);
    assert.equal(end.text, '75%');
    assert.match(end.stroke!, /^#[0-9a-f]{6}$/i, 'the colour token is resolved');
    assert.deepEqual(p.errors, []);
  } finally {
    await p.close();
  }
});

test('any frame draws the same in any order, and light and dark differ', async () => {
  const a = await stills([0.2, 0.6, 1.9]);
  const b = await stills([1.9, 0.6, 0.2]);
  for (const t of [0.2, 0.6, 1.9]) assert.ok(differ(a[t], b[t]) < 0.0005, `frame at ${t} s differs by order`);
  assert.ok(differ(a[0.2], a[1.9]) > 0.002, 'the ring did not move');
  const dark = await stills([1.9], 'dark');
  assert.ok(differ(a[1.9], dark[1.9]) > 0.01, 'the theme did not reach it');
  assert.equal(png((await run('still', { asset: 'ring', t: [1] }))[0].file).width, 1920);
});

test('a new version of the code replaces the old one on an open page', async () => {
  const p = await ctx.renderer.page({ asset: 'ring' });
  try {
    seedComponent(ctx.project.dir, { tag: 'progress-ring', code: RING.replace("+ '%'", "+ ' pct'") });
    const doc = ctx.project.assetDoc('ring');
    await p.evaluate(([d, tk]) => window.MOGA.load(d as never, tk as never), [doc, ctx.project.tokens()] as const);
    await p.evaluate(() => window.renderFrame(1.9));
    const text = await p.evaluate(() => document.querySelector('[data-layer="ring"] > *')!.shadowRoot!.querySelector('b')!.textContent);
    assert.equal(text, '75 pct');
    assert.deepEqual(p.errors, []);
  } finally {
    seedComponent(ctx.project.dir, { tag: 'progress-ring', code: RING });
    await p.close();
  }
});

test('a component that throws is a page error, and the frame still renders', async () => {
  seedComponent(ctx.project.dir, {
    tag: 'bad-thing',
    code: 'export default class extends HTMLElement { renderAt(t) { throw new Error("boom at " + t) } }',
    schema: { properties: {} },
  });
  await run('put_asset', { name: 'bad', asset: { description: 'throws', type: 'component', props: { tag: 'bad-thing', w: 100, h: 100 } } });
  const p = await ctx.renderer.page({ asset: 'bad' });
  try {
    await p.evaluate(() => window.renderFrame(0.5));
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(p.errors.some((m) => m.includes('<bad-thing>: boom')));
  } finally {
    await p.close();
  }
});

test('standalone 0.x frames keep their animation, both themes and script diagnostics', async () => {
  for (const theme of ['light', 'dark']) {
    const frames = await run('still', { component: 'progress-ring', t: [0, 1.5], theme });
    const first = fs.readFileSync(path.join(ctx.project.dir, frames[0].file));
    const last = fs.readFileSync(path.join(ctx.project.dir, frames[1].file));
    assert.ok(differ(first, last) > 0.002, 'the default keyframes did not move it');
  }
  await assert.rejects(run('still', { component: 'bad-thing', t: [0] }), /<bad-thing>: boom/);
  await assert.rejects(run('look', { component: 'progress-ring', attrs: { nope: 1 } }), /no prop "nope"/);
});

test('an installed original and a local edit render through isolated TSX placements in caller order', async () => {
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

test('a TSX component draws on the stage like a plain one', async () => {
  const tsx = `export default class Bar extends HTMLElement {
  renderAt(t: number, props: { value: number; color: string }) {
    if (!this.firstChild) this.append(<div class="bar" style={{ height: '100%', transformOrigin: 'left' }} />);
    const bar = this.firstChild as HTMLElement;
    bar.style.background = props.color;
    bar.style.transform = \`scaleX(\${props.value})\`;
  }
}
`;
  seedComponent(ctx.project.dir, { tag: 'tsx-bar', file: 'component.tsx', code: tsx, schema: RING_SCHEMA });
  const frames = await run('still', { component: 'tsx-bar', t: [0, 1, 1.9], theme: 'light' });
  const a = fs.readFileSync(path.join(ctx.project.dir, frames[0].file));
  const b = fs.readFileSync(path.join(ctx.project.dir, frames[2].file));
  assert.ok(differ(a, b) > 0.01, 'the bar did not grow');
});

test('ctx gives a component M3E motion and tokens: ease, tween, token and a seeded random', async () => {
  const probe = `export default class extends HTMLElement {
  renderAt(t, props, ctx) {
    this.dataset.out = JSON.stringify({
      spring: [0, 0.2, 3].map((s) => ctx.ease('{md.sys.motion.spring.expressive.spatial.default}', s)),
      curve: ctx.ease('outQuart', 0.9, 1.8),
      mid: ctx.tween(0, 100, 'linear', 0.5, 1),
      colour: ctx.tween('#000000', '#ffffff', 'linear', 1, 1),
      primary: ctx.token('md.sys.color.primary'),
      braced: ctx.token('{md.sys.color.primary}'),
      random: [ctx.random(0), ctx.random(0), ctx.random(1)],
      theme: ctx.theme,
      kit: 'kit' in ctx,
    });
  }
}`;
  seedComponent(ctx.project.dir, { tag: 'ctx-probe', code: probe, schema: { properties: {} } });
  await run('put_asset', { name: 'probe', asset: { description: 'p', type: 'component', props: { tag: 'ctx-probe', w: 100, h: 100 } } });
  const p = await ctx.renderer.page({ asset: 'probe' });
  try {
    await p.evaluate(() => window.renderFrame(0.5));
    const o = JSON.parse(await p.evaluate(() => (document.querySelector('[data-layer="probe"] > *') as HTMLElement).dataset.out!));
    assert.equal(o.spring[0], 0);
    assert.ok(o.spring[1] > 0.3 && o.spring[1] < 1.3, `a spring is on its way at 0.2 s: ${o.spring[1]}`);
    assert.ok(Math.abs(o.spring[2] - 1) < 0.01, 'a spring settles');
    assert.ok(o.curve > 0.9 && o.curve < 1, 'outQuart is past nine tenths halfway');
    assert.equal(o.mid, 50);
    assert.match(o.colour, /^#ffffff$/i);
    assert.match(o.primary, /^#[0-9a-f]{6}$/i);
    assert.equal(o.braced, o.primary);
    assert.equal(o.random[0], o.random[1], 'the same i is the same number');
    assert.notEqual(o.random[0], o.random[2]);
    assert.equal(o.theme, 'light');
    assert.equal(o.kit, false, 'there is no kit');
    assert.deepEqual(p.errors, []);
  } finally {
    await p.close();
  }
});

test('ctx.wait holds the frame until what the component loads has settled; ctx.src finds a project file', async () => {
  const probe = `export default class extends HTMLElement {
  renderAt(t, props, ctx) {
    this.dataset.src = ctx.src('/media/x.png');
    if (this.dataset.done) return;
    ctx.wait(new Promise((r) => setTimeout(() => { this.dataset.done = '1'; r(); }, 300)));
  }
}`;
  seedComponent(ctx.project.dir, { tag: 'wait-probe', code: probe, schema: { properties: {} } });
  await run('put_asset', { name: 'waiter', asset: { description: 'w', type: 'component', props: { tag: 'wait-probe', w: 100, h: 100 } } });
  const p = await ctx.renderer.page({ asset: 'waiter' });
  try {
    await p.evaluate(() => window.renderFrame(0.1));
    const el = await p.evaluate(() => ({ ...(document.querySelector('[data-layer="waiter"] > *') as HTMLElement).dataset }));
    assert.equal(el.done, '1', 'renderFrame resolved before the load settled');
    assert.ok(String(el.src).endsWith('/media/x.png'));
  } finally {
    await p.close();
  }
});

test('text cut off or hanging out inside a component is layout/overflow; text that wraps, or is still moving, is not', async () => {
  // a card that clips (overflow: hidden) with one label, and a word that rises into view through a mask by `rise`
  seedComponent(ctx.project.dir, {
    tag: 'clip-card',
    code: `export default class extends HTMLElement {
  renderAt(t, p) {
    if (!this.firstChild) this.innerHTML = '<div style="width:100%;height:100%;overflow:hidden;padding:24px;box-sizing:border-box;background:#fff;color:#111;font:600 48px/1.2 sans-serif"><div class="l"></div><div style="overflow:hidden;height:1.2em"><div class="w">Rise</div></div></div>';
    this.querySelector('.l').textContent = p.label;
    this.querySelector('.w').style.transform = 'translateY(' + (1 - Math.min(1, t / 2)) * 120 + '%)';
  }
}`,
    schema: {
      properties: {
        label: { type: 'string', default: 'Users', 'x-m3e-text': true },
      },
    },
  });
  const spills = async (label: string, t: number, allow?: Record<string, string>) => {
    await run('put_composition', {
      name: 'clip',
      composition: {
        version: 2,
        meta: { width: 1920, height: 1080, fps: 30, duration: 3 },
        elements: [
          {
            id: 'card',
            type: 'component',
            ...(allow ? { allow } : {}),
            props: {
              tag: 'clip-card',
              x: 960,
              y: 540,
              w: 600,
              h: 300,
              attrs: { label },
            },
          },
        ],
      },
    });
    const r = await run('lint', { composition: 'clip', render: true });
    return r.issues.filter((x: any) => x.rule === 'layout/overflow' && x.element === 'card' && Math.abs(x.t - t) < 2);
  };
  assert.deepEqual(await spills('Monthly active users across every platform', 2.5), []);
  const cut = await spills('Monthlyactiveusersacrosseveryplatform', 2.5);
  assert.ok(cut.length, 'an unbreakable label wider than the card');
  assert.match(cut[0].message, /cut off by its box/);
  // a crop that is meant says so, and is not checked
  assert.deepEqual(await spills('Monthlyactiveusersacrosseveryplatform', 2.5, { overflow: 'the word slides behind the card' }), []);
  // the rising word is partly under its mask before t = 2, which is its move, not a spill
  assert.ok(!(await spills('Users', 1)).some((x: any) => x.t < 2 && /Rise/.test(x.message)));
});

test("a component's Hub cover is cut to what it draws, as the library's card is, and drawn again sharp, so a small one fills the market's card", async () => {
  const { coverOf } = await import('../ops/item-covers.ts');
  seedComponent(ctx.project.dir, { tag: 'small-ring', code: RING, schema: { ...RING_SCHEMA, 'x-moga-preview': { w: 240, h: 240 } } });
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
