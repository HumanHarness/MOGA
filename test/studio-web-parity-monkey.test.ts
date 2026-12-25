// pnpm web:build && node --import ./test/home.ts --test test/studio-web-parity-monkey.test.ts   (MONKEY_SEED, MONKEY_STEPS)
// The built web Studio in Chromium, walked at random between what the desktop opens and the web once refused: two
// branches side by side (issue #2522), a version beside the one before it, a layer opened from the search palette
// (issue #2506), an edit made outside the Studio (issue #2531), a reference video, and a version from when its
// composition was still in JSON (issue #2236), each drawn by the engine. After each step the picture is the composition, branch or version it says it is, a searched layer is
// picked with the playhead in its stretch, and nothing failed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { launch, openStudio, serve } from '../scripts/ui-perf/studio.ts';

type RGB = [number, number, number];
const FILL = { main: '#fa8072', other: '#20b060', Warm: '#ff9900', Cool: '#0080ff', json: '#d02080', page: '#e8c020', clip: '#2060c0' } as const;
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const film = (id: string, fill: string, text: string) => `export default (
  <Composition id="${id}" width={640} height={360} fps={30} duration={4} background="#204060">
    <Rect id="${id}-box" x={320} y={140} w={160} h={120} fill="${fill}" />
    <Group id="${id}-group">
      <Text id="${id}-text" start={1} duration={3} text="${text}" x={320} y={300} size={40} color="#ffffff" />
    </Group>
  </Composition>
);
`;
/** A code layer's page: it fills itself with its colour, frame after frame. */
const code =
  '<canvas id="c" width="120" height="60"></canvas><script>const g = document.getElementById("c").getContext("2d");' +
  `window.seek = () => { g.fillStyle = "${FILL.page}"; g.fillRect(0, 0, 120, 60); };</script>`;
/** A composition as MOGA 0.x kept it, which opening the project converts to TSX. */
const inJson = {
  version: 2,
  meta: { width: 640, height: 360, fps: 30, duration: 2, background: '#204060' },
  elements: [
    { id: 'old-box', type: 'shape', start: 0, end: 2, props: { shape: 'rect', x: 320, y: 140, w: 160, h: 120, fill: FILL.json } },
    { id: 'old-page', type: 'code', start: 0, end: 2, props: { html: code, x: 80, y: 320, w: 120, h: 60 } },
  ],
};
const LAYERS = [
  { id: 'main-text', of: 'main', find: 'Salmon', from: 1 },
  { id: 'main-box', of: 'main', find: 'main-box', from: 0 },
  { id: 'other-text', of: 'other', find: 'Meadow', from: 1 },
  { id: 'other-box', of: 'other', find: 'other-box', from: 0 },
  { id: 'old-box', of: 'old', find: 'old-box', from: 0 },
] as const;

test('comparing branches and versions and opening searched layers, at random', { timeout: 300_000 }, async (t) => {
  const seed = Number(process.env.MONKEY_SEED ?? 1);
  let state = seed;
  const pick = (n: number) => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16) % n;
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-parity-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  fs.mkdirSync(path.join(project, 'compositions'));
  fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'Parity', lang: 'en', format: '3.0', compositionFiles: true }));
  fs.writeFileSync(path.join(project, 'compositions/main.tsx'), film('main', FILL.main, 'Salmon words'));
  fs.writeFileSync(path.join(project, 'compositions/other.tsx'), film('other', FILL.other, 'Meadow words'));
  fs.writeFileSync(path.join(project, 'compositions/old.json'), JSON.stringify(inJson));
  fs.mkdirSync(path.join(project, 'media'));
  const clip = ['-f', 'lavfi', '-i', `color=${FILL.clip.replace('#', '0x')}:s=640x360:r=30:d=2`, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p'];
  execFileSync('ffmpeg', ['-v', 'error', ...clip, path.join(project, 'media/clip.webm')]);
  const { base, server } = await serve(process.env.MOGA_WEB_DIST);
  t.after(() => server.close());
  const browser = await launch('chromium');
  t.after(() => browser.close());
  const { page, errors } = await openStudio(browser, base, { engine: 'chromium', project });
  const at = (id: string) => page.getByTestId(id).first();
  const op = async (name: string, input: object) => {
    const r = await page.evaluate(
      async ([n, i]) => (await fetch('/api/ops/' + n, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(i) })).json(),
      [name, input] as const,
    );
    assert.ok(r.ok, `${name}: ${JSON.stringify(r).slice(0, 400)}`);
    return r.result;
  };
  /** Waits until the box, on the frame `stage` shows, is this colour (beside its middle, where a picked layer has its
   * anchor mark), or another point of the frame. */
  const shows = async (stage: string, colour: string, what: string, [x, y] = [350, 115]) => {
    const want = rgb(colour);
    let got: number[] = [];
    for (const until = Date.now() + 25_000; Date.now() < until; await page.waitForTimeout(120)) {
      const box = await at(stage)
        .boundingBox()
        .catch(() => null);
      if (!box) continue;
      const clip = { x: Math.round(box.x + (box.width * x!) / 640), y: Math.round(box.y + (box.height * y!) / 360), width: 1, height: 1 };
      got = [...PNG.sync.read(await page.screenshot({ clip })).data].slice(0, 3);
      if (got.every((v, i) => Math.abs(v - want[i]!) < 12)) return;
    }
    assert.fail(`${what}: ${stage} shows ${got}, not ${want}`);
  };

  /** Waits until a layer that starts later in its still group is drawn (issue #2530): white letters under the box. */
  const words = async (what: string) => {
    for (const until = Date.now() + 15_000; Date.now() < until; await page.waitForTimeout(120)) {
      const box = await at('stage-zoomed').boundingBox();
      if (!box) continue;
      const clip = { x: Math.round(box.x + (box.width * 260) / 640), y: Math.round(box.y + (box.height * 292) / 360), width: 120, height: 14 };
      const { data } = PNG.sync.read(await page.screenshot({ clip }));
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) if (Math.min(data[i]!, data[i + 1]!, data[i + 2]!) > 235) ink++;
      if (ink > 60) return;
    }
    assert.fail(`${what}: its words are not drawn`);
  };

  const converted = (await op('history', { limit: 5 })).find((c: { op: string }) => c.op === 'convert_project');
  assert.ok(converted, 'the composition in JSON was converted when the project opened');
  await op('snapshot', { name: 'start' });
  const EDITED = '#8040c0';
  const read = await op('read_tsx', { path: 'compositions/main.tsx' });
  const recolour = { path: 'compositions/main.tsx', element: 'main-box', attr: 'fill', value: `"${EDITED}"`, ifOrigin: read.origin };
  await op('set_tsx_attr', { tsxEdit: recolour });
  const [edited] = await op('history', { limit: 1 });
  for (const branch of ['Warm', 'Cool'] as const) {
    const { head } = await op('fork_branch', { branch, base: edited.id });
    await op('set_branch_attr', { branch, expected: head, path: 'compositions/main.tsx', element: 'main-box', attr: 'fill', value: `"${FILL[branch]}"` });
  }
  const live: Record<'main' | 'other' | 'old', string> = { main: EDITED, other: FILL.other, old: FILL.json };

  let front: 'main' | 'other' | 'old' = 'main';
  let comparing = false;
  let lost = false;
  /** The stages of the comparison open, with the colour each shows. */
  let compared: [string, string][] = [];
  const search = async (l: (typeof LAYERS)[number]) => {
    await at('rail-search').click();
    await at('palette-input').waitFor();
    await page.keyboard.type(l.find);
    await page.getByTestId(`palette-row-element:${l.of}#${l.id}`).waitFor({ timeout: 15_000 });
    await page.getByTestId(`palette-row-element:${l.of}#${l.id}`).click();
    front = l.of;
    comparing = false;
  };
  const history = async () => {
    await page.keyboard.press('Escape');
    if (
      !(await at('history-open')
        .isVisible()
        .catch(() => false))
    )
      await at('header-more-preview').click();
    await at('history-open').click();
    await at('history-popup').waitFor();
  };
  const steps: Record<'search' | 'twice' | 'branches' | 'versions' | 'json' | 'reference' | 'outside' | 'lose' | 'leave' | 'use', () => Promise<string>> = {
    search: async () => {
      const l = LAYERS[pick(LAYERS.length)]!;
      await search(l);
      await at('picked-box-' + l.id).waitFor({ timeout: 20_000 });
      await shows('stage-zoomed', live[l.of], `${l.id} opened`);
      if (l.from) await words(l.id);
      return l.id;
    },
    // another opened before the first is in: only the last lands
    twice: async () => {
      await search(LAYERS[pick(LAYERS.length)]!);
      const l = LAYERS[pick(LAYERS.length)]!;
      await search(l);
      await at('picked-box-' + l.id).waitFor({ timeout: 20_000 });
      assert.equal(await page.locator('[data-testid^="picked-box-"]:not([data-testid$="-tab"])').count(), 1);
      await shows('stage-zoomed', live[l.of], `${l.id} opened after another`);
      return l.id;
    },
    branches: async () => {
      if (front !== 'main') await search(LAYERS[1]);
      await history();
      await at('branch-pick').click({ timeout: 15_000 });
      const order = pick(2) ? [0, 1] : [1, 0];
      const names: ('Warm' | 'Cool')[] = [];
      for (const i of order) {
        names.push(((await at('branch-pick-' + i).innerText()).match(/Warm|Cool/) ?? [])[0] as 'Warm' | 'Cool');
        await at('branch-pick-' + i).click();
      }
      await at('branch-open').click();
      comparing = true;
      compared = names.map((n, i) => ['stage-grid-' + i, FILL[n]]);
      for (const [i, n] of names.entries()) await shows('stage-grid-' + i, FILL[n], `branch ${n}`);
      return names.join();
    },
    versions: async () => {
      if (front !== 'main') await search(LAYERS[1]);
      await history();
      await at('version-' + edited.id).click({ timeout: 15_000 });
      comparing = true;
      compared = [
        ['stage-before', FILL.main],
        ['stage-after', EDITED],
      ];
      await shows('stage-before', FILL.main, 'the version before');
      await shows('stage-after', EDITED, 'the version');
      return 'edit';
    },
    // the version before the project was converted, still in JSON, beside the converted one
    json: async () => {
      if (front !== 'old') await search(LAYERS[4]);
      await history();
      await at('version-' + converted.id).click({ timeout: 15_000 });
      comparing = true;
      compared = [
        ['stage-before', FILL.json],
        ['stage-after', FILL.json],
      ];
      await shows('stage-before', FILL.json, 'the version in JSON');
      await shows('stage-after', FILL.json, 'the version converted');
      for (const [stage] of compared) await shows(stage, FILL.page, 'its code layer', [80, 320]);
      return 'converted';
    },
    // a video of the project by itself, then back to a composition
    reference: async () => {
      await at('rail-search').click();
      await at('palette-input').waitFor();
      await page.keyboard.type('clip');
      await page.getByTestId('palette-row-reference:media/clip.webm').click({ timeout: 15_000 });
      await shows('stage-zoomed', FILL.clip, 'the reference video');
      return `then ${await steps.search()}`;
    },
    // as an agent or another tab does: the open preview follows (issue #2531)
    outside: async () => {
      if (comparing) await steps.leave();
      const of = front;
      const file = `compositions/${of}.tsx`;
      const colour = ['#c03060', '#30a0c0', '#a0b030', '#7050e0'].filter((c) => c !== live[of])[pick(3)]!;
      const { origin } = await op('read_tsx', { path: file });
      await op('set_tsx_attr', { tsxEdit: { path: file, element: `${of}-box`, attr: 'fill', value: `"${colour}"`, ifOrigin: origin } });
      live[of] = colour;
      await shows('stage-zoomed', colour, `${of} edited from outside`);
      return `${of} ${colour}`;
    },
    // the browser's graphics process ends: every stage shown comes back with its picture, and still follows an edit.
    // Once a walk: Chromium gives a page no graphics after a second time within minutes, and the preview then says so
    lose: async () => {
      if (lost) return 'nothing';
      lost = true;
      if (!comparing && seed % 2) await steps.branches();
      const cdp = await page.context().browser()!.newBrowserCDPSession();
      await cdp.send('Browser.crashGpuProcess').catch(() => {});
      await cdp.detach().catch(() => {});
      // the pictures drawn before it ended are gone from the screen by then
      await page.waitForTimeout(1500);
      if (comparing) {
        for (const [stage, fill] of compared) await shows(stage, fill, `${stage} after the graphics process ended`);
        return 'comparing';
      }
      await steps.outside();
      return front;
    },
    // one of two branches taken: the comparison closes and the composition is that branch
    use: async () => {
      if (comparing) await steps.leave();
      const both = (await steps.branches()).split(',') as ('Warm' | 'Cool')[];
      const slot = pick(2);
      // pressing a branch's letter looks at it alone, as large as there is room, and its button is the one shown
      await at('grid-focus-' + slot).click({ timeout: 15_000 });
      await shows('stage-grid-' + slot, FILL[both[slot]!], `${both[slot]} alone`);
      await at('branch-use').click({ timeout: 15_000 });
      await at('branch-confirm').click({ timeout: 15_000 });
      const file = async () => JSON.stringify(await op('read_tsx', { path: 'compositions/main.tsx' }));
      if (live.main !== EDITED) {
        // the composition was edited since the branches began: said so, and nothing is overwritten
        await at('notice-text').waitFor({ timeout: 15_000 });
        assert.ok(await at('diff-close').isVisible(), 'still comparing');
        assert.ok((await file()).includes(live.main), 'the edit is kept');
        return `${both[slot]} refused`;
      }
      await at('diff-close').waitFor({ state: 'hidden', timeout: 15_000 });
      await shows('stage-zoomed', FILL[both[slot]!], `${both[slot]} used`);
      assert.ok((await file()).includes(FILL[both[slot]!]), 'the composition file is the branch');
      live.main = FILL[both[slot]!];
      comparing = false;
      return both[slot]!;
    },
    leave: async () => {
      if (!comparing) return 'nothing';
      await page.keyboard.press('Escape');
      await at('diff-close').click();
      comparing = false;
      await shows('stage-zoomed', live[front], 'back from the comparison');
      return front;
    },
  };
  const names = (Object.keys(steps) as (keyof typeof steps)[]).filter((n) => n !== 'use');
  const walked: string[] = [];
  const count = Number(process.env.MONKEY_STEPS ?? 14);
  await search(LAYERS[1]);
  for (let i = 0; i <= count; i++) {
    // each kind once, then at random; a branch is used last, as the branches are gone then
    const name = i === count ? 'use' : i < names.length ? names[i]! : names[pick(names.length)]!;
    try {
      walked.push(`${name}(${await steps[name]()})`);
    } catch (e) {
      if (process.env.MONKEY_SHOT) await page.screenshot({ path: process.env.MONKEY_SHOT });
      throw new Error(`seed ${seed}, after ${walked.join(' ')}: ${name}: ${String(e)}`, { cause: e });
    }
    assert.equal(await page.getByTestId('stage-failed').count(), 0, `the preview failed after ${walked.join(' ')}`);
  }
  assert.deepEqual(errors, []);
  t.diagnostic(walked.join(' '));
});
