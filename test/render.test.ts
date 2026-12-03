// Render tests: need Chromium and ffmpeg, so they run in local `pnpm check`, not on GitHub.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { REPO, tmpProject } from './helpers.ts';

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
  // through MCP the answer carries the picture
  const client = new Client({ name: 't', version: '1' });
  const env = Object.fromEntries(Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined));
  await client.connect(
    new StdioClientTransport({ command: process.execPath, args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', ctx.project.dir], env }),
  );
  try {
    const r = (await client.callTool({ name: 'look', arguments: { composition: 'teaser', t: 2 } })) as { content: { type: string; mimeType?: string }[] };
    assert.deepEqual(
      r.content.map((c) => c.mimeType ?? c.type),
      ['text', 'image/jpeg'],
    );
  } finally {
    await client.close();
  }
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

test('MCP returns rendered frames as images', async () => {
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', tmpProject()],
      env: process.env as Record<string, string>,
    }),
  );
  try {
    const still = await client.callTool({ name: 'still', arguments: { asset: 'ctaButton', t: [1] } });
    const content = still.content as { type: string; text?: string }[];
    assert.equal(content[1]?.type, 'image', content[0].text);
  } finally {
    await client.close();
  }
});

test('preview renders one nested composition small and fast, with a strip of frames', async () => {
  const p = await run('preview', { composition: 'teaser', element: 'team' });
  assert.deepEqual([p.fromFrame, p.toFrame, p.frames], [80, 160, 80]);
  assert.deepEqual(probe(p.video), { w: 960, h: 540, frames: 80 });
  assert.match(p.file, /strip\.png$/);
});

test('render of a range is frame-exact and full size', async () => {
  const r = await run('render', { composition: 'teaser', from: '4b', to: '100f' });
  assert.deepEqual(probe(r.out), { w: 1920, h: 1080, frames: 20 });
});

test('compare: a render matches its own composition; a shifted one is called late', async () => {
  // the teaser's opening rendered to footage stands in for the reference
  const r = await run('render', { composition: 'teaser', from: 0, to: 1.5 });
  const same = await run('compare', { composition: 'teaser', reference: r.out, t: 0, ref_t: 0, dur: 1.5 });
  assert.equal(same.lag, 0);
  assert.deepEqual(same.findings, []);
  // against footage 6 frames further on, the composition is 6 frames late
  const late = await run('compare', { composition: 'teaser', reference: r.out, t: 0, ref_t: 0.2, dur: 1.2 });
  assert.equal(late.lag, 6);
  assert.ok(late.findings.includes('the candidate is 6 frames (200 ms) late'));
  // a mark on the reference names the stretch and the circled part: compare takes it instead of times and fractions
  fs.mkdirSync(path.join(ctx.project.dir, 'media'), { recursive: true });
  fs.copyFileSync(path.join(ctx.project.dir, r.out), path.join(ctx.project.dir, 'media', 'opening.mp4'));
  const mark = await run('mark_example', {
    verdict: 'good',
    scope: 'reference',
    reference: 'media/opening.mp4',
    from: 0.2,
    to: 1.2,
    region: { x: 480, y: 270, w: 960, h: 540 },
    note: 'this entrance is worth copying',
    still: false,
  });
  const byMark = await run('compare', { composition: 'teaser', example: mark.id });
  assert.deepEqual([byMark.ref_t, byMark.dur, byMark.region], [0.2, 1, [0.25, 0.25, 0.5, 0.5]]);
  assert.equal(byMark.lag, 0);
  assert.deepEqual(byMark.findings, []);
});

test('stills name frames, and seconds, frames and beats hit the same frame', async () => {
  const s = await run('still', { composition: 'teaser', t: [2.667, '80f', '4b'] });
  assert.deepEqual(
    s.map((x: any) => x.frame),
    [80, 80, 80],
  );
  assert.match(s[0].file, /f00080\.png$/);
});

test('the frame cache: a second preview renders nothing; editing one nested composition re-renders only its frames', async () => {
  const first = await run('preview', { composition: 'teaser', strip: 0 });
  assert.ok(first.rendered > 0);
  const again = await run('preview', { composition: 'teaser', strip: 0 });
  assert.equal(again.rendered, 0);
  assert.equal(again.cached, again.frames);
  await run('set_props', { composition: 'teaser', layer: 'url', props: { text: 'tobs.ai' } });
  const edited = await run('preview', { composition: 'teaser', strip: 0 });
  const endcard = await run('preview', { composition: 'teaser', element: 'endcard', strip: 0, video: false });
  assert.ok(edited.rendered > 0, 'the edited composition re-renders');
  assert.ok(edited.rendered <= endcard.frames + 15, `only endcard frames (and its transition) re-render, got ${edited.rendered}`);
  assert.equal((await run('preview', { composition: 'teaser', element: 'intro', strip: 0 })).rendered, 0);
});

test('a nested composition renders inside its layer, and an edit to it renders the outer frames again', async () => {
  await run('new_composition', { name: 'nest-card', format: 'vertical', duration: 1 });
  await run('patch_composition', {
    name: 'nest-card',
    patch: [
      { op: 'add', path: '/meta/background', value: '{md.sys.color.primary}' },
      { op: 'add', path: '/elements/-', value: { id: 't', type: 'text', props: { text: '竖', x: 540, y: 960, fontSize: 200 } } },
    ],
  });
  await run('new_composition', { name: 'nest-film', format: '720p', duration: 1 });
  await run('nest_composition', { composition: 'nest-film', nested: 'nest-card', x: 640, y: 360, w: 360, h: 640, start: 0.5 });
  const page = await ctx.renderer.page({ composition: 'nest-film' });
  const at = (t: number) =>
    page.evaluate(async (x) => {
      await window.renderFrame(x);
      const inner = document.querySelector<HTMLElement>('[data-layer="nest-card"] .precomp')!;
      const b = inner.getBoundingClientRect();
      return {
        shown: inner.style.display !== 'none',
        w: Math.round(b.width),
        h: Math.round(b.height),
        groups: document.querySelectorAll('[data-group]').length,
      };
    }, t);
  // drawn at its own size, scaled into the box; a composition file shown in an element names no groups of its own on the outer stage
  assert.deepEqual(await at(0.2), { shown: true, w: 360, h: 640, groups: 0 });
  await page.close();
  const v = await run('render', { composition: 'nest-film' });
  assert.deepEqual(probe(v.out), { w: 1280, h: 720, frames: 30 });
  assert.equal((await run('render', { composition: 'nest-film' })).rendered, 0);
  await run('set_props', { composition: 'nest-card', layer: 't', props: { text: '横' } });
  assert.ok((await run('render', { composition: 'nest-film' })).rendered > 0, 'the nested edit renders the outer film again');
});

test('a background render reports progress and cancels cleanly: no pages or encoders left behind', async () => {
  const live = { ...ctx, surface: 'mcp' as const };
  // the clips earlier tests keep with feedback render in the background on stage pages of their own: let them finish
  const { clipsSettled } = await import('../ops/registry.ts');
  await clipsSettled();
  fs.rmSync(ctx.renderer.cacheDir(), { recursive: true, force: true });
  const job: any = await registry.run('render', { composition: 'teaser', background: true }, live);
  assert.equal(job.status, 'running');
  const seen: number[] = [];
  ctx.renderer.on('job', (j) => j.id === job.id && seen.push(j.done));
  while (!seen.some((d) => d >= 10)) await new Promise((r) => setTimeout(r, 50));
  const done: any = await registry.run('cancel', { job: job.id }, live);
  assert.equal(done.status, 'cancelled');
  const browser = await ctx.renderer.browser();
  // the render's pages show its pin (teaser@<n>); pages kept warm for the next still or lint may stay
  const open = browser.contexts().flatMap((c) => c.pages().map((p) => decodeURIComponent(p.url())));
  assert.deepEqual(
    open.filter((u) => u.includes('@')),
    [],
    'every stage page of the render closed',
  );
  // only this process's encoders: the other render test files run alongside and start ffmpeg of their own
  const ffmpeg = execFileSync('sh', ['-c', `pgrep -P ${process.pid} -x ffmpeg || true`])
    .toString()
    .trim();
  assert.equal(ffmpeg, '', 'no encoder left running');
  const list: any = await registry.run('jobs', {}, live);
  assert.equal(list.find((j: any) => j.id === job.id).status, 'cancelled');
});

test('a background preview finishes and its result is on the job', async () => {
  const live = { ...ctx, surface: 'http' as const };
  const job: any = await registry.run('preview', { composition: 'teaser', element: 'intro', background: true }, live);
  const done: any = await registry.run('jobs', { job: job.id, wait: true }, live);
  assert.equal(done.status, 'done');
  assert.equal(done.result.frames, 80);
});

test('lang "all" renders one video per language, one nested composition only', async () => {
  const rs = await run('render', { composition: 'teaser', element: 'action', lang: 'all', workers: 2 });
  assert.deepEqual(
    rs.map((r: any) => [r.lang, r.out]),
    [
      ['zh', 'out/teaser-zh-f160-240.mp4'],
      ['en', 'out/teaser-en-f160-240.mp4'],
    ],
  );
  for (const r of rs) assert.equal(probe(r.out).frames, 80);
  await assert.rejects(run('render', { composition: 'teaser', lang: 'all', out: 'x.mp4' }), /one file/);
});

test('a bad example is a regression case: its guard rule must catch it, and keeps catching it', async () => {
  const slash = '/elements/1';
  const original = structuredClone(await run('get_composition', { name: 'teaser-slash' }));
  // the field at native size: 12 px text, unreadable at 1080p
  await run('patch_composition', { name: 'teaser-slash', patch: [{ op: 'replace', path: `${slash}/elements/1/props/scale`, value: 1 }] });
  const e = await run('mark_example', {
    composition: 'teaser-slash',
    scope: 'frame',
    t: 3.5,
    region: { x: 560, y: 380, w: 800, h: 200 },
    layers: ['field'],
    verdict: 'bad',
    note: '输入框文字太小，720p 下读不清',
  });
  assert.ok(fs.existsSync(path.join(ctx.project.dir, e.still)), 'the judged frame is kept next to the example');
  const wrong = await run('guard_example', { id: e.id, rule: 'layout/collision' });
  assert.equal(wrong.caught, false);
  assert.equal((await run('get_example', { id: e.id })).guard, undefined, 'a rule that does not catch it is not saved');
  const right = await run('guard_example', { id: e.id, rule: 'text/too-small', how: 'every run of text renders at 24 px or more at 1080p' });
  assert.equal(right.caught, true);
  assert.equal((await run('get_example', { id: e.id })).guard.rule, 'text/too-small');
  await run('put_composition', { name: 'teaser-slash', composition: original });
  const r = await run('check_examples', {});
  assert.equal(r.verdict, 'pass');
  assert.deepEqual(
    r.guarded.map((g: any) => [g.id, g.caught]),
    [[e.id, true]],
  );
  assert.ok(!(await run('list_compositions', {})).some((c: any) => c.name.startsWith('zz-example-')), 'the regression document is removed');
});

test('a mark on a stretch keeps it as a clip and a strip, good or bad; removing the mark removes them', async () => {
  const { clipsSettled } = await import('../ops/registry.ts');
  const e = await run('mark_example', { composition: 'teaser', scope: 'scene', scene: 'team', verdict: 'good', note: '三张卡片的节奏' });
  const f = await run('mark_example', { composition: 'teaser', scope: 'frame', t: 1, verdict: 'bad', note: '一帧' });
  await clipsSettled();
  const got = await run('get_example', { id: e.id });
  assert.equal(got.clip, `library/examples/${e.id}.mp4`);
  assert.equal(probe(got.clip).frames, 80);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, got.strip)));
  assert.equal((await run('get_example', { id: f.id })).clip, undefined); // a single frame has its still
  await run('remove_example', { id: e.id });
  for (const x of [got.clip, got.strip, got.still]) assert.ok(!fs.existsSync(path.join(ctx.project.dir, x)));
});

test('a video layer shows its clip frame by frame, and sounds are mixed under the picture', async () => {
  const media = path.join(ctx.project.dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  // a 2 s clip whose frames count up in brightness, and a tone
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=320x180:r=30:d=2',
    '-vf',
    "geq=lum='min(255,N*4)':cb=128:cr=128",
    path.join(media, 'ramp.mp4'),
  ]);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', path.join(media, 'tone.wav')]);
  const doc = {
    version: 1,
    meta: { width: 320, height: 180, fps: 30, theme: 'light', sounds: [{ src: 'media/tone.wav', at: 0.2, fadeIn: 0.1, volume: 0.5 }] },
    scenes: [{ id: 'a', start: 0, end: 1, layers: [{ id: 'clip', type: 'video', props: { src: '/media/ramp.mp4', in: 0.5, x: 160, y: 90, w: 320, h: 180 } }] }],
  };
  fs.writeFileSync(path.join(ctx.project.dir, 'compositions', 'footage.json'), JSON.stringify(doc));
  const luma = (file: string, n: number) => {
    const out = path.join(ctx.project.dir, 'out', `luma-${n}.gray`);
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-i',
      file,
      '-vf',
      `select=eq(n\\,${n}),scale=1:1`,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      out,
    ]);
    return fs.readFileSync(out)[0];
  };
  const clip = (n: number) => luma(path.join(media, 'ramp.mp4'), n);
  const shown = (n: number) => luma(path.join(ctx.project.dir, 'out', 'footage.mp4'), n);
  await run('render', { composition: 'footage' });
  // frame 0 shows the clip's frame 15 (in: 0.5 s), frame 20 its frame 35: brightness follows the clip
  for (const [n, k] of [
    [0, 15],
    [20, 35],
  ])
    assert.ok(Math.abs(shown(n) - clip(k)) < 6, `frame ${n} shows luma ${shown(n)}, the clip's frame ${k} is ${clip(k)}`);
  const streams = execFileSync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'stream=codec_type',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, 'out', 'footage.mp4'),
  ]).toString();
  assert.match(streams, /audio/);
});

// A stroke drawn from nothing (draw 0) shows nothing: with fill "none" it must not leave the round cap's dot.
test('a path at draw 0 shows no dot, even with fill none', async () => {
  const doc = {
    version: 1,
    meta: { width: 200, height: 200, fps: 30, theme: 'light', background: '#ffffff' },
    scenes: [
      {
        id: 'a',
        start: 0,
        end: 1,
        background: '#ffffff',
        layers: [
          {
            id: 'tick',
            type: 'shape',
            props: { x: 100, y: 100, w: 120, h: 120, d: 'M20 60 L50 90 L100 30', fill: 'none', stroke: '#000000', strokeWidth: 24, draw: 0 },
          },
        ],
      },
    ],
  };
  fs.writeFileSync(path.join(ctx.project.dir, 'compositions', 'dot.json'), JSON.stringify(doc));
  const [s] = await run('still', { composition: 'dot', t: [0.5] });
  const px = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(ctx.project.dir, s.file), '-vf', 'format=gray', '-f', 'rawvideo', '-']);
  assert.ok(Math.min(...px) > 200, `the darkest pixel is ${Math.min(...px)}: the undrawn stroke left a mark`);
});

test('a sound that ends before the video does not cut the video short', async () => {
  const media = path.join(ctx.project.dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5', path.join(media, 'blip.wav')]);
  const doc = {
    version: 1,
    meta: { width: 320, height: 180, fps: 30, theme: 'light', sounds: [{ src: 'media/blip.wav', at: 0 }] },
    scenes: [{ id: 'a', start: 0, end: 2, layers: [{ id: 'r', type: 'rect', props: { x: 160, y: 90, w: 100, h: 100, fill: '#888' } }] }],
  };
  fs.writeFileSync(path.join(ctx.project.dir, 'compositions', 'short-sound.json'), JSON.stringify(doc));
  await run('render', { composition: 'short-sound' });
  const v = execFileSync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v',
    '-show_entries',
    'stream=duration',
    '-of',
    'csv=p=0',
    path.join(ctx.project.dir, 'out', 'short-sound.mp4'),
  ]).toString();
  assert.ok(Math.abs(parseFloat(v) - 2) < 0.1, `the video runs ${v} s, the composition 2 s`);
});

// A render takes its frames from a begin-frame grabber. Where that browser stops answering (on Windows it never
// answered its first beginFrame in single-process mode), opening one must fail in bounded time, so the render falls
// back to screenshots instead of hanging.
test('a frame grabber opens and paints a frame on this platform', { timeout: 120000 }, async (t) => {
  const { openGrabber } = await import('../ops/frame-grab.ts');
  const { createStageHandler, listen } = await import('../ops/stage-server.ts');
  const server = await listen(createStageHandler(ctx.project), 0);
  const port = (server.address() as { port: number }).port;
  try {
    const g = await openGrabber(`http://127.0.0.1:${port}/runtime/stage.html?composition=teaser`, 1920, 1080).catch((e: Error) => {
      // Chromium has no begin-frame control on macOS; render.ts then takes screenshots instead, which other tests cover
      if (/BeginFrameControl is not supported/.test(e.message)) return null;
      throw e;
    });
    if (!g) return t.skip('Chromium has no begin-frame control on this platform; renders fall back to screenshots');
    try {
      const jpeg = await g.frame(60, 80);
      assert.equal(jpeg[0], 0xff);
      assert.equal(jpeg[1], 0xd8);
    } finally {
      await g.close();
    }
  } finally {
    server.close();
  }
});

test('a code rule reads the painted frames: the brand colour must cover a share of each one', async () => {
  // what share of the middle frame of each scene is close to the primary colour (pixels, both themes)
  const code = `export default {
  description: '品牌主色在每个画面里至少占 5%',
  frames: true,
  themes: ['light', 'dark'],
  check({ frames, doc, color }) {
    const out = [];
    for (const f of frames) {
      const brand = doc.tokens['md.sys.color.primary'];
      const hex = f.theme === 'dark' && brand.dark ? brand.dark : brand.value;
      let near = 0, n = 0;
      for (let y = 0; y < doc.meta.height; y += 24)
        for (let x = 0; x < doc.meta.width; x += 24) {
          const [r, g, b] = f.at(x, y);
          const h = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
          n++;
          if (color.deltaE(h, hex) < 8) near++;
        }
      if (near / n < 0.05) out.push({ layer: f.group, t: f.t, message: f.group + ' (' + f.theme + '): primary covers ' + Math.round((near / n) * 100) + '%' });
    }
    return out;
  },
};
`;
  fs.mkdirSync(path.join(ctx.project.dir, 'lint'), { recursive: true });
  fs.writeFileSync(path.join(ctx.project.dir, 'lint', 'brand-share.ts'), code);
  const put = await run('check_lint_rule', { id: 'brand-share', render: true });
  const hit = (put.found.teaser as any[]).map((x) => x.layer);
  // the end card is painted in the primary colour, the opening on a plain surface
  assert.ok(hit.includes('intro') && !hit.includes('endcard'));
  // without rendering, a rule that reads pixels waits for a full lint
  assert.ok(!(await run('lint', { composition: 'teaser', render: false })).issues.some((x: any) => x.rule === 'project/brand-share'));
  await run('delete_lint_rule', { id: 'brand-share' });
});

test('a stage page kept between calls paints, after an edit, what a fresh page paints', async () => {
  const fresh = createContext(ctx.project.dir);
  const [a] = (await registry.run('still', { composition: 'teaser', t: [3.2], theme: 'dark' }, fresh)) as any;
  const want = fs.readFileSync(path.join(ctx.project.dir, a.file));
  await fresh.renderer.close();
  const title = ctx.project.get('compositions', 'teaser').meta?.title;
  await run('still', { composition: 'teaser', t: [6], theme: 'dark' });
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: 'changed' }] });
  await run('layers_at', { composition: 'teaser', t: 1 });
  await run('patch_composition', { name: 'teaser', patch: [{ op: 'replace', path: '/meta/title', value: title }] });
  const [b] = await run('still', { composition: 'teaser', t: [3.2], theme: 'dark' });
  assert.ok(ctx.renderer.keptPages > 0, 'a page is kept for the next call');
  assert.ok(want.equals(fs.readFileSync(path.join(ctx.project.dir, b.file))), 'the same pixels as a fresh page');
});
