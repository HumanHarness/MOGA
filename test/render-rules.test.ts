// Render tests, part 1: the render rules and what is on screen (lint, still, look, elements_at, timeline, align).
// They need Chromium and ffmpeg, so they run in local `pnpm check`, not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { REPO, tmpProject } from './helpers.ts';
import * as history from '../ops/history.ts';

const ctx = createContext(tmpProject());
// results are checked by value here, so they are typed loosely
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const probe = (f: string) => {
  const [w, h, n] = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-count_frames',
    '-show_entries',
    'stream=width,height,nb_read_frames',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, f),
  ])
    .toString()
    .trim()
    .split(',');
  return { w: +w, h: +h, frames: +n };
};
after(() => ctx.renderer.close());

test('render rules catch low contrast; the token fixes it', async () => {
  await run('set_props', { composition: 'teaser', layer: 'ask', props: { color: '#C9822B' } });
  const r = await run('lint', { composition: 'teaser' });
  assert.ok(r.issues.some((x: any) => x.rule === 'token/raw-color'));
  assert.ok(r.issues.some((x: any) => x.rule === 'a11y/contrast'));
  await run('set_props', { composition: 'teaser', layer: 'ask', props: { color: '{md.sys.color.on-surface}' } });
  assert.equal((await run('lint', { composition: 'teaser' })).issues.length, 0);
});

test('layers at rest may not collide; a stated reason opts out', async () => {
  const lint = async () => (await run('lint', { composition: 'teaser-slash' })).issues.filter((x: any) => x.rule === 'layout/collision');
  const menu = '/elements/1/elements/2';
  await run('patch_composition', {
    name: 'teaser-slash',
    patch: [
      { op: 'test', path: `${menu}/id`, value: 'menu' },
      { op: 'replace', path: `${menu}/props/y`, value: 560 },
    ],
  });
  const hit = await lint();
  assert.equal(hit.length, 1);
  assert.match(hit[0].message, /overlaps "field"/);
  await run('patch_composition', { name: 'teaser-slash', patch: [{ op: 'add', path: `${menu}/allow`, value: { overlap: 'the menu opens over the field' } }] });
  assert.equal((await lint()).length, 0);
  await run('patch_composition', {
    name: 'teaser-slash',
    patch: [
      { op: 'remove', path: `${menu}/allow` },
      { op: 'replace', path: `${menu}/props/y`, value: 690 },
    ],
  });
  assert.equal((await lint()).length, 0);
});

test('something new may not come in over something that has not left yet', async () => {
  const word = (id: string, text: string, start: number, end: number, x: number) => ({
    id,
    type: 'text',
    start,
    end,
    props: { text, x, y: 540, fontSize: 160, color: '{md.sys.color.on-surface}' },
    anim: [{ at: 0, prop: 'opacity', from: 0, to: 1, ease: '{md.sys.motion.spring.standard.effects.default}' }],
  });
  const doc = (nextAt: number, x: number) => ({
    version: 2,
    meta: { width: 1920, height: 1080, fps: 60, duration: 3 },
    elements: [word('old', 'Before', 0, 1.5, 960), word('new', 'After', nextAt, 3, x)],
  });
  const handoff = async () => (await run('lint', { composition: 'handoff' })).issues.filter((x: any) => x.rule === 'continuity/handoff');
  // the new word fades in where the old one still is, cut away a moment later
  await run('put_composition', { name: 'handoff', composition: doc(1.2, 980) });
  const hit = await handoff();
  assert.equal(hit.length, 1);
  assert.equal(hit[0].element, 'new');
  assert.equal(hit[0].over.element, 'old');
  assert.match(hit[0].message, /over "old"/);
  // once the old one has gone, the same place is free
  await run('put_composition', { name: 'handoff', composition: doc(1.5, 980) });
  assert.equal((await handoff()).length, 0);
  // or the new one comes in somewhere else
  await run('put_composition', { name: 'handoff', composition: doc(1.2, 1500) });
  assert.equal((await handoff()).length, 0);
});

test('component text is read too: size floor, text laid on a component, contrast inside it', async () => {
  const issues = async () => (await run('lint', { composition: 'teaser-slash' })).issues;
  const slash = '/elements/1';
  const original = structuredClone(await run('get_composition', { name: 'teaser-slash' }));
  // a text field at its native size: its 12 px label is unreadable in a 1080p frame
  await run('patch_composition', {
    name: 'teaser-slash',
    patch: [
      { op: 'test', path: `${slash}/elements/1/id`, value: 'field' },
      { op: 'replace', path: `${slash}/elements/1/props/scale`, value: 1 },
    ],
  });
  assert.ok((await issues()).some((x: any) => x.rule === 'text/too-small' && x.element === 'field' && x.severity === 'error'));
  await run('patch_composition', { name: 'teaser-slash', patch: [{ op: 'replace', path: `${slash}/elements/1/props/scale`, value: 2 }] });
  // a caption dropped inside the menu's box, on top of its rows
  await run('patch_composition', {
    name: 'teaser-slash',
    patch: [{ op: 'add', path: `${slash}/elements/-`, value: { id: 'caption', use: 'subtitle', props: { text: '挑一个', x: 700, y: 630 } } }],
  });
  assert.ok((await issues()).some((x: any) => x.rule === 'layout/collision' && x.element === 'caption' && /own text/.test(x.message)));
  // an assist chip has no surface of its own: on a dark ground its dark label disappears
  await run('patch_composition', {
    name: 'teaser-slash',
    patch: [
      { op: 'remove', path: `${slash}/elements/3` },
      {
        op: 'add',
        path: `${slash}/elements/-`,
        value: {
          id: 'assist',
          type: 'component',
          props: { tag: 'm3e-chip', x: 960, y: 960, scale: 2, attrs: { kind: 'assist', label: '锁屏', icon: 'lock' } },
        },
      },
      { op: 'add', path: `${slash}/background`, value: '#0d0e12' },
    ],
  });
  assert.ok((await issues()).some((x: any) => x.rule === 'a11y/contrast' && x.element === 'assist'));
  await run('put_composition', { name: 'teaser-slash', composition: original });
  assert.equal((await issues()).length, 0);
});

test('a pointer presses inside its target; a badge stays on its avatar; an empty frame is noticed', async () => {
  const original = structuredClone(await run('get_composition', { name: 'teaser' }));
  const issues = async (rule: string) => (await run('lint', { composition: 'teaser' })).issues.filter((x: any) => x.rule === rule);
  const action = '/elements/2';
  // the press lands 300 px left of the button
  await run('patch_composition', {
    name: 'teaser',
    patch: [
      { op: 'test', path: `${action}/elements/1/id`, value: 'cta' },
      {
        op: 'add',
        path: `${action}/elements/-`,
        value: { id: 'pointer', type: 'rect', props: { x: 672, y: 632, w: 24, h: 24, fill: '{md.sys.color.on-surface}' }, clicks: 'cta' },
      },
    ],
  });
  const miss = await issues('interaction/cursor-target');
  assert.equal(miss.length, 1);
  assert.match(miss[0].message, /outside "cta"/);
  // its tip on the button: no miss, and resting on the button is not a collision
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: `${action}/elements/2/props/x`, value: 972 }] });
  assert.equal((await issues('interaction/cursor-target')).length, 0);
  assert.equal((await issues('layout/collision')).length, 0);
  // a badge on the corner of a card is fine; one hanging well off it is not
  const team = '/elements/1';
  await run('patch_composition', {
    name: 'teaser',
    patch: [
      { op: 'test', path: `${team}/elements/0/id`, value: 'card1' },
      {
        op: 'add',
        path: `${team}/elements/-`,
        value: { id: 'badge', type: 'rect', props: { x: 0, y: 0, w: 40, h: 40, radius: 20, fill: '{md.sys.color.primary}' }, on: 'card1', idle: true },
      },
    ],
  });
  // botCard is 420 × 520; the badge drifts with the card (idle), as it would if it were part of it
  const c1 = original.elements[1].elements[0].props;
  const corner = { x: c1.x + 210, y: c1.y - 260 };
  await run('patch_composition', {
    name: 'teaser',
    patch: [
      { op: 'replace', path: `${team}/elements/6/props/x`, value: corner.x },
      { op: 'replace', path: `${team}/elements/6/props/y`, value: corner.y },
    ],
  });
  assert.equal((await issues('layout/badge')).length, 0);
  assert.equal((await issues('layout/collision')).length, 0);
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: `${team}/elements/6/props/x`, value: corner.x + 60 }] });
  assert.equal((await issues('layout/badge')).length, 1);
  await run('put_composition', { name: 'teaser', composition: original });
  // the intro with a small headline: a mostly empty frame that every other rule passes
  await run('set_props', { composition: 'teaser', layer: 'headline', props: { fontSize: 44 } });
  assert.ok((await issues('layout/frame-fill')).some((x: any) => x.element === 'intro'));
  await run('put_composition', { name: 'teaser', composition: original });
});

test('an ink transition burns the outgoing shot out to white, then the next one lands', async () => {
  const doc = await run('get_composition', { name: 'teaser' });
  const keep = structuredClone(doc);
  doc.elements.find((s: any) => s.id === 'team').transition = { type: 'ink', dur: 0.5 };
  const luma = (f: string) =>
    execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(ctx.project.dir, f), '-vf', 'format=gray,scale=1:1', '-f', 'rawvideo', '-'])[0];
  try {
    await run('put_composition', { name: 'teaser', composition: doc });
    // dark theme, so the burn-out shows against a dark ground: before, mid-window, after
    const [before, mid, landed] = await run('still', { composition: 'teaser', t: [2.6, 2.967, 3.4], theme: 'dark' });
    const [b, m, a] = [luma(before.file), luma(mid.file), luma(landed.file)];
    assert.ok(m > b + 80, `mid-window ${m} should be far brighter than before ${b}`);
    assert.ok(a < m - 80, `after ${a} should be back from white ${m}`);
  } finally {
    await run('put_composition', { name: 'teaser', composition: keep });
  }
});

test('still renders PNGs headlessly for compositions and assets', async () => {
  const s = await run('still', { composition: 'teaser', t: [4.4] });
  assert.match(s[0].file, /\.png$/);
  const a = await run('still', { asset: 'botCard', t: [1.5], theme: 'dark' });
  assert.match(a[0].file, /dark\.png$/);
});

test('look: one time is that frame; a stretch is a grid with a caption band under each tile, no wider than max_edge', async () => {
  const one = await run('look', { composition: 'teaser', t: 4.4 });
  assert.match(one.file, /\.jpg$/);
  assert.deepEqual(one.frames, [{ t: 4.4, frame: 132 }]);
  assert.equal(probe(one.file).w, 1280);
  const grid = await run('look', { composition: 'teaser', from: 1, to: 3, grid: '2x2', max_edge: 800, theme: 'dark' });
  assert.deepEqual(
    grid.frames.map((f: any) => f.frame),
    [30, 50, 69, 89],
  );
  const { w, h } = probe(grid.file);
  assert.ok(w <= 800 && h <= 800 && Math.max(w, h) > 760, `${w}x${h}`);
  // the bands add height: taller than two 16:9 frames
  assert.ok(h > (w / 2) * (9 / 16) * 2, `${w}x${h}`);
  const whole = await run('look', { asset: 'botCard', grid: '3x2' });
  assert.equal(whole.frames.length, 6);
  // a list of times: exactly those frames, in one sheet laid out for them
  const picked = await run('look', { composition: 'teaser', t: [0.5, '80f', 4.4, 6, 7.5] });
  assert.deepEqual(
    picked.frames.map((f: any) => f.frame),
    [15, 80, 132, 180, 225],
  );
  const sheet = probe(picked.file);
  assert.ok(sheet.w > sheet.h, `3 across, 2 down: ${sheet.w}x${sheet.h}`);
  await assert.rejects(run('look', { composition: 'teaser', t: [1, 2], from: 0, to: 3 }), /one of the two/);
  // through MCP the answer carries the picture (a project of its own: MOGA converts the one it opens to TSX)
  const client = new Client({ name: 't', version: '1' });
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', tmpProject()], env }));
  try {
    const r = (await client.callTool({ name: 'look', arguments: { asset: 'botCard', t: 2 } })) as { content: { type: string; mimeType?: string }[] };
    assert.deepEqual(
      r.content.map((c) => c.mimeType ?? c.type),
      ['text', 'image/jpeg'],
    );
    // several steps in one call: each answers in turn, pictures included
    const both = (await client.callTool({
      name: 'run',
      arguments: {
        calls: [
          { name: 'look', input: { asset: 'botCard', t: [1, 2] } },
          { name: 'info', input: {} },
        ],
      },
    })) as { content: { type: string; text?: string; mimeType?: string }[] };
    assert.deepEqual(
      both.content.map((c) => c.mimeType ?? c.text?.slice(0, 9)),
      ['1/2 look:', 'image/jpeg', '2/2 info:'],
    );
  } finally {
    await client.close();
  }
});

test('look against an earlier version: before, after and diff in a row per time, with the share that changed', async () => {
  await run('set_props', { composition: 'teaser', layer: 'ask', props: { color: '#ff0000' } });
  const commit = history.head(ctx.project)!.id;
  const r = await run('look', { composition: 'teaser', t: [0.5, 6.2], against: `${commit}^` });
  assert.match(r.file, /-against-.*\.jpg$/);
  // the layer recoloured shows at 6.2 s; nothing else changed at 0.5 s
  const [early, late] = r.frames;
  assert.equal(early.changed, 0, JSON.stringify(r.frames));
  assert.ok(late.changed > 0, JSON.stringify(r.frames));
  // three across (before, after, diff), two down
  const { w, h } = probe(r.file);
  assert.ok(w > h, `${w}x${h}`);
  // the same version on both sides: nothing changed
  const same = await run('look', { composition: 'teaser', t: 6.2, against: commit });
  assert.equal(same.frames[0].changed, 0);
  await assert.rejects(run('look', { asset: 'botCard', against: commit }), /composition/);
  await assert.rejects(run('look', { composition: 'teaser', t: [1, 2, 3, 4, 5, 6, 7], against: commit }), /up to 6/);
});

test('profile says what each element costs a frame and how much of the stretch the frame cache paints once', async () => {
  const r = await run('profile', { composition: 'teaser', from: 5, to: 6, frames: 30 });
  // a stretch as short as the frames asked for is painted whole
  assert.equal(r.painted, 30);
  const cta = r.elements.find((e: any) => e.element === 'cta');
  assert.equal(cta.type, 'component');
  assert.ok(cta.frames > 0 && cta.ms >= 0 && cta.still >= 0 && cta.still <= 1, JSON.stringify(cta));
  assert.ok(r.frame.screenMs.median > 0 && r.frame.captureMs.median > 0, JSON.stringify(r.frame));
  assert.equal(r.cache.frames, 30);
  // once rendered, the stretch is in the cache
  await run('render', { composition: 'teaser', from: 5, to: 6 });
  const again = await run('profile', { composition: 'teaser', from: 5, to: 6, frames: 2 });
  assert.equal(again.painted, 2);
  assert.equal(again.cache.cached, 30, JSON.stringify(again.cache));
});

test('elements_at says what is on screen at a time and where; a region narrows it; judged examples ride along', async () => {
  await run('mark_example', { verdict: 'bad', scope: 'frame', composition: 'teaser', t: 6.2, elements: ['cta'], note: '按钮抖', still: false });
  const all = await run('elements_at', { composition: 'teaser', t: 6.2 });
  const cta = all.elements.find((l: any) => l.element === 'cta');
  assert.equal(cta.in, 'action');
  assert.equal(cta.asset, 'ctaButton');
  assert.equal(cta.bad.length, 1);
  assert.ok(cta.box.w > 0 && cta.box.x >= 0 && cta.box.x + cta.box.w <= 1920);
  const near = await run('elements_at', { composition: 'teaser', t: 6.2, region: { x: cta.box.x, y: cta.box.y, w: 4, h: 4 } });
  assert.deepEqual(
    near.elements.map((l: any) => l.element),
    ['cta'],
  );
  const assets = await run('list_assets', {});
  assert.equal(assets.find((a: any) => a.name === 'ctaButton').bad.length, 1);
  // the old name still runs it
  assert.deepEqual(await run('layers_at', { composition: 'teaser', t: 6.2 }), all);
  // near: the others on that frame nearest to cta first, each with its gap, cta itself left out
  const around = await run('elements_at', { composition: 'teaser', t: 6.2, near: ['cta'], max: 3 });
  assert.ok(around.elements.length > 0 && around.elements.length <= 3);
  assert.ok(!around.elements.some((l: any) => l.element === 'cta'));
  const gaps = around.elements.map((l: any) => l.gap);
  assert.deepEqual(
    gaps,
    [...gaps].sort((a: number, b: number) => a - b),
  );
  // an agent reaches it through timeline (elements_at is not in its tools): the same ranking
  const viaTimeline = await run('timeline', { composition: 'teaser', t: 6.2, near: ['cta'], max: 3 });
  assert.deepEqual(
    viaTimeline.elements.map((l: any) => [l.element, l.gap]),
    around.elements.map((l: any) => [l.element, l.gap]),
  );
});

test('timeline at a time says where each element sits: center, corners, place in the frame, margins; element reads it in full', async () => {
  const at = await run('timeline', { composition: 'teaser', t: 4 });
  assert.deepEqual(at.size, { width: 1920, height: 1080 });
  const card1 = at.elements.find((e: any) => e.element === 'card1');
  const card3 = at.elements.find((e: any) => e.element === 'card3');
  assert.equal(card1.place, 'left');
  assert.equal(card3.place, 'right');
  assert.deepEqual(card1.center, [card1.box.x + card1.box.w / 2, card1.box.y + card1.box.h / 2].map(Math.round));
  assert.deepEqual(card1.corners.br, [card1.box.x + card1.box.w, card1.box.y + card1.box.h]);
  assert.equal(card1.margin.right, 1920 - card1.box.x - card1.box.w);
  // over a stretch, where it went; with element, that element in full
  const moved = await run('timeline', { composition: 'teaser', t: 2, to: 3.2, element: 'headline' });
  const headline = moved.at.elements.find((e: any) => e.element === 'headline');
  assert.ok(headline.boxTo && headline.placeTo);
  assert.equal(moved.element.element.id, 'headline');
  assert.match(moved.element.path, /^\/elements\//);
  // element alone: where it sits half-way through its time, in the same call
  const alone = await run('timeline', { composition: 'teaser', element: 'card3' });
  assert.equal(alone.at.elements.find((e: any) => e.element === 'card3').place, 'right');
  assert.equal(alone.element.element.id, 'card3');
});

test('edit_elements aligns and distributes by the boxes on screen, as Figma does', async () => {
  await run('edit_elements', { composition: 'teaser', align: { elements: ['card1', 'card2', 'card3'], edge: 'top', to: 'frame' } });
  // each card moves with its label, as one
  const cx = (b: any) => b.x + b.w / 2;
  const before = await run('timeline', { composition: 'teaser', t: 4 });
  const off = (at: any, n: number) =>
    cx(at.elements.find((e: any) => e.element === `label${n}`).box) - cx(at.elements.find((e: any) => e.element === `card${n}`).box);
  await run('edit_elements', {
    composition: 'teaser',
    distribute: [
      {
        elements: [
          ['card1', 'label1'],
          ['card2', 'label2'],
          ['card3', 'label3'],
        ],
        axis: 'horizontal',
        gap: 40,
      },
    ],
  });
  const at = await run('timeline', { composition: 'teaser', t: 4 });
  const box = (id: string) => at.elements.find((e: any) => e.element === id).box;
  for (const n of [2, 3]) assert.ok(Math.abs(off(at, n) - off(before, n)) <= 2, `label${n} moved with card${n}`);
  assert.deepEqual(
    ['card1', 'card2', 'card3'].map((id) => Math.abs(box(id).y) <= 2),
    [true, true, true],
  );
  assert.ok(Math.abs(box('card2').x - (box('card1').x + box('card1').w + 40)) <= 2);
  assert.ok(Math.abs(box('card3').x - (box('card2').x + box('card2').w + 40)) <= 2);
  // to a corner, inside the title-safe area
  await run('edit_elements', {
    composition: 'teaser',
    align: [
      { elements: [['card3', 'label3']], edge: 'right', to: 'safe' },
      { elements: [['card3', 'label3']], edge: 'top', to: 'safe' },
    ],
  });
  const corner = (await run('timeline', { composition: 'teaser', t: 4 })).elements.find((e: any) => e.element === 'card3').box;
  assert.ok(Math.abs(corner.x + corner.w - 1824) <= 2 && Math.abs(corner.y - 54) <= 2, JSON.stringify(corner));
  await assert.rejects(run('edit_elements', { composition: 'teaser', t: 0.5, align: { elements: ['card1'], edge: 'left' } }), /not on screen/);
});

test('elements_at takes a list of times, or a stretch, and leaves out what is pushed off the frame', async () => {
  const two = await run('elements_at', { composition: 'teaser', t: [1, '80f'] });
  assert.deepEqual(
    two.map((x: any) => x.compositions),
    // 80f is the first frame of the push into team: both show
    [['intro'], ['intro', 'team']],
  );
  // during the push from intro to team: both compositions' elements, each once, with when it shows and where it went
  const push = await run('elements_at', { composition: 'teaser', t: 2.3, to: 3.3 });
  assert.deepEqual(push.compositions, ['intro', 'team']);
  const headline = push.elements.find((l: any) => l.element === 'headline');
  assert.ok(headline.from <= 2.3 && headline.to < 3.3 && headline.boxTo.x < headline.box.x);
  for (const l of push.elements) assert.ok(l.box.x < 1920 && l.box.x + l.box.w > 0, `${l.element} is on the frame`);
  await assert.rejects(run('elements_at', { composition: 'teaser', t: [1, 2], to: 3 }), /with to, t is one time/);
});

test('a Chromium that went away is launched again on the next page', async () => {
  await run('elements_at', { composition: 'teaser', t: 1 });
  await (await ctx.renderer.browser()).close();
  const again = await run('elements_at', { composition: 'teaser', t: 1 });
  assert.deepEqual(again.compositions, ['intro']);
});
