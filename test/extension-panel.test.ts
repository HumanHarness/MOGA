// #1408: an extension's panel at work, with no Studio. Real guests in their own processes, real operations on a real project;
// the pointer is a list of samples and its clock is the numbers in them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { PanelEvent, PanelShown } from '../core/panel-rpc.ts';
import type { InputSample } from '../core/panel-take.ts';
import { controlsOf, readAnswer } from '../core/panel-view.ts';
import { findElement } from '../core/tsx-attr.ts';
import { valueAt, valueOf } from '../core/tsx-values.ts';
import { runOperation, runRpcOperation } from '../ops/operation.ts';
import { guests } from '../ops/panel/guest.ts';
import { onPanelChanged, openPanels, panelsHear } from '../ops/panel/host.ts';
import { home } from '../ops/projects.ts';
import '../ops/registry.ts';
import { compileTsx } from '../ops/tsx-compile.ts';
import { readTsx } from '../ops/tsx-nodes.ts';
import { extension, project } from './extensions-fixture.ts';
import { REPO } from './helpers.ts';

const ID = '@local/wind';
const ALL = ['performance_keys', 'read_tsx', 'set_tsx_attrs'] as const;
const GUST = 'compositions/gust.tsx';
const WIND = fs.readFileSync(path.join(REPO, 'examples/extensions/wind/panel.tsx'), 'utf8');
const original = fs.readFileSync(path.join(REPO, 'examples/extensions/wind/gust.tsx'), 'utf8');

beforeEach(() => {
  for (const p of openPanels()) p.close();
  fs.rmSync(path.join(home(), 'extensions'), { recursive: true, force: true });
});
after(() => {
  for (const p of openPanels()) p.close();
});

/** The wind controller (or other code) installed, enabled and open on the Emitter. */
async function wind(code = WIND) {
  const ctx = project();
  fs.writeFileSync(path.join(ctx.project.dir, GUST), original);
  const folder = extension({ grants: { operations: [...ALL] } }, undefined, code);
  await runRpcOperation('install_extension', { path: folder }, ctx);
  await runRpcOperation('enable_extension', { id: ID, operations: [...ALL] }, ctx);
  const shown = await runRpcOperation('open_panel', { extension: ID, panel: 'wind' }, ctx);
  const event = (e: PanelEvent) => runRpcOperation('panel_event', { session: shown.session, event: e as never }, ctx);
  const bind = (element: string | null = 'snowfall/snow/gust') => event({ kind: 'bind', path: element && GUST, element });
  const read = () => fs.readFileSync(path.join(ctx.project.dir, GUST), 'utf8');
  return { ctx, folder, shown, event, bind, read };
}
async function until(ok: () => boolean, ms: number) {
  for (const end = Date.now() + ms; !ok();) {
    assert.ok(Date.now() < end, `not within ${ms} ms: ${ok}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
type Wind = Awaited<ReturnType<typeof wind>>;

const at = (ms: number, x: number, y: number, shift = false): InputSample => ({ ms, x, y, shift, alt: false });
/** The pad's point this many degrees round, this far out (0 to 1). */
const polar = (ms: number, degrees: number, far: number, shift = false) =>
  at(ms, 0.5 + (far / 2) * Math.cos((degrees * Math.PI) / 180), 0.5 + (far / 2) * Math.sin((degrees * Math.PI) / 180), shift);
const padOf = (s: PanelShown) => controlsOf(s.view!).find((c) => c.type === 'pad')! as { id: string; x: number; y: number; disabled: boolean };
async function drag(w: Wind, samples: InputSample[]) {
  const control = padOf(w.shown).id;
  const previews = [];
  let reply;
  for (const [k, s] of samples.entries()) previews.push((reply = await w.event({ kind: 'input', control, first: k === 0, samples: [s] })).preview);
  return { control, reply: reply!, previews: previews.map((p) => p?.gust) };
}
/** An attribute of the Emitter, as the file has it now. */
function value(w: Wind, attr: string) {
  const hit = findElement(readTsx(w.ctx.project.dir, GUST).tree, 'gust');
  assert.ok('el' in hit);
  return valueOf(hit.el.attrs[attr]!, 30);
}
const three = Array.from({ length: 181 }, (_, k) => polar(Math.round((k * 1000) / 60), k, 0.3 + k / 400));

test('three seconds of wind become both channels in one edit, and one undo takes it back', async () => {
  const w = await wind();
  assert.equal(padOf(w.shown).disabled, true, 'nothing selected');
  const bound = await w.bind();
  assert.deepEqual(
    Object.values(bound.shown.bound!.params).map((p) => [p.attr, p.why]),
    [
      ['angle', undefined],
      ['speed', undefined],
    ],
  );
  const { control, reply, previews } = await drag(w, three);
  assert.equal(w.read(), original, 'moving writes nothing');
  assert.equal(reply.shown.state, 'holding');
  assert.ok(Math.abs(Number(previews[90]!.angle) - 90) < 0.01 && Math.abs(Number(previews[90]!.speed) - 800 * 0.525) < 0.01);
  const end = await w.event({ kind: 'end', control });
  assert.deepEqual([end.wrote, end.preview, end.shown.state, end.shown.take], [true, null, 'ready', true]);

  // read without the panel: the file alone has what the hand did
  for (const p of openPanels()) p.close();
  const built = await compileTsx(w.ctx.project.dir, GUST);
  assert.ok(built.composition, JSON.stringify(built.diagnostics));
  for (const [attr, want] of [
    ['angle', (t: number) => t * 60],
    ['speed', (t: number) => 800 * (0.3 + (t * 60) / 400)],
  ] as const) {
    const v = value(w, attr);
    assert.ok(v.kind === 'keys');
    for (const t of [0, 0.5, 1.5, 2.9]) assert.ok(Math.abs(Number(valueAt(v.stops, t)) - want(t)) < 0.5, `${attr} at ${t}`);
  }
  await runOperation('undo', {}, w.ctx);
  assert.equal(w.read(), original);
});

test('Shift holds the direction while the strength changes, and letting go does not jump', async () => {
  const w = await wind();
  await w.bind();
  const { previews } = await drag(w, [
    polar(0, 10, 0.5),
    polar(16, 30, 0.5),
    polar(32, 80, 0.9, true),
    polar(48, 120, 0.2, true),
    polar(64, 120, 0.2),
    polar(80, 125, 0.4),
  ]);
  const [angles, speeds] = (['angle', 'speed'] as const).map((k) => previews.map((p) => Math.round(Number(p![k]))));
  assert.deepEqual(angles, [10, 30, 30, 30, 30, 35]);
  assert.deepEqual(speeds, [400, 400, 720, 160, 160, 320]);
});

test('a turn past 180 degrees goes on round', async () => {
  const w = await wind();
  await w.bind();
  const { previews } = await drag(
    w,
    [160, 175, 190, 350, 370].map((d, k) => polar(k * 16, d, 0.5)),
  );
  assert.deepEqual(
    previews.map((p) => Math.round(Number(p!.angle))),
    [160, 175, 190, 350, 370],
  );
});

test('a cancel, another selection, a closed panel and a lost access each leave no edit', async () => {
  const w = await wind();
  for (const stop of [
    (control: string) => w.event({ kind: 'cancel', control }),
    () => w.bind('snowfall/snow'),
    () => w.bind(null),
    async () => {
      await runRpcOperation('disable_extension', { id: ID }, w.ctx);
      return w.event({ kind: 'playhead', t: 0 });
    },
  ]) {
    await w.bind();
    const { control, reply } = await drag(w, three.slice(0, 20));
    assert.ok(reply.preview);
    const r = await stop(control);
    assert.equal(r.preview, null);
    const end = await w.event({ kind: 'end', control });
    assert.deepEqual([end.wrote, w.read() === original], [false, true]);
  }
  assert.equal(openPanels()[0]!.shown().state, 'stopped');
  assert.equal(guests.size, 0, 'its process is gone');
});

test('a file someone else changed during the gesture is left as they made it', async () => {
  const w = await wind();
  await w.bind();
  const { control } = await drag(w, three.slice(0, 30));
  const theirs = original.replace('rate={60}', 'rate={90}');
  fs.writeFileSync(path.join(w.ctx.project.dir, GUST), theirs);
  const end = await w.event({ kind: 'end', control });
  assert.deepEqual([end.wrote, end.shown.notice?.code, end.preview], [false, 'refused', null]);
  assert.equal(w.read(), theirs);
  // the next gesture starts from their file
  await drag(w, three.slice(0, 30));
  assert.equal((await w.event({ kind: 'end', control })).wrote, true);
  assert.match(w.read(), /rate=\{90\}/);
});

test('a file changed between gestures is no conflict: the next one starts from it as it is', async () => {
  const w = await wind();
  await w.bind();
  const { control } = await drag(w, three.slice(0, 30));
  await w.event({ kind: 'end', control });
  await runOperation('undo', {}, w.ctx);
  fs.writeFileSync(path.join(w.ctx.project.dir, GUST), original.replace('rate={60}', 'rate={90}'));
  await drag(w, three.slice(0, 30));
  const end = await w.event({ kind: 'end', control });
  assert.deepEqual([end.wrote, end.shown.notice], [true, null]);
  assert.match(w.read(), /rate=\{90\}/);
});

test('a panel shows the file as it is once someone else changed it, and holds still under the hand', async () => {
  const w = await wind();
  await w.bind();
  const before = padOf(openPanels()[0]!.shown()).x;
  const faster = (speed: number) => {
    fs.writeFileSync(path.join(w.ctx.project.dir, GUST), original.replace('speed={300}', `speed={${speed}}`));
    panelsHear(w.ctx.project.dir, [GUST]);
  };
  faster(600);
  await until(() => padOf(openPanels()[0]!.shown()).x !== before, 2000);
  const { control } = await drag(w, three.slice(0, 30));
  const held = padOf(openPanels()[0]!.shown()).x;
  faster(100);
  const end = await w.event({ kind: 'end', control });
  assert.deepEqual([end.wrote, end.shown.notice?.code], [false, 'refused']);
  assert.notEqual(held, padOf(end.shown).x);
  assert.match(w.read(), /speed=\{100\}/);
});

test('an edit reaches only the numbers the person bound', async () => {
  const w = await wind();
  const bound = await w.event({ kind: 'bind', path: GUST, element: 'snowfall/snow/gust', picks: { direction: { attr: 'spread', min: 0, max: 90 } } });
  assert.equal(bound.shown.bound!.params.direction!.attr, 'spread');
  const { control } = await drag(w, three.slice(0, 60));
  await w.event({ kind: 'end', control });
  assert.equal(value(w, 'angle').kind, 'number');
  assert.equal(value(w, 'spread').kind, 'keys');
  // an expression is never overwritten: the panel says why it is not ready
  fs.writeFileSync(path.join(w.ctx.project.dir, GUST), original.replace('speed={300}', 'speed={(t) => 300 + t}'));
  const refused = await w.event({ kind: 'bind', path: GUST, element: 'snowfall/snow/gust' });
  assert.deepEqual([refused.shown.bound!.ready, refused.shown.bound!.params.strength!.why, padOf(refused.shown).disabled], [false, 'expression', true]);
});

test('code that loops, fills its memory, throws or answers nonsense is stopped, and MOGA goes on', async () => {
  const pad = (body: string) =>
    `import { definePanel, Pad, useTarget } from '@moga/panel';
export default definePanel(() => { const t = useTarget({ direction: { label: 'D', min: 0, max: 360, attrs: ['angle'] } });
  return <Pad label="P" onInput={(e) => { t.preview({ direction: 9 }); ${body} }} onEnd={() => t.commit()} />; });`;
  for (const [body, says] of [
    ['for (;;) {}', 'slow'],
    ['throw new Error("no wind");', 'failed'],
    ['t.preview({ direction: NaN });', 'failed'],
    ['t.preview({ other: 1 });', 'failed'],
  ] as const) {
    const w = await wind(pad(body));
    await w.bind();
    for (let k = 1; k <= 3; k++) {
      const { reply, control } = await drag(w, [polar(0, 0, 0.5)]);
      assert.equal(reply.preview, null);
      if (k < 3) assert.match(reply.shown.notice!.code, new RegExp(says as string | RegExp), body);
      else assert.deepEqual([reply.shown.state, reply.shown.notice!.code], ['stopped', 'stopped']);
      await w.event({ kind: 'end', control });
    }
    assert.equal(w.read(), original);
    assert.equal(guests.size, 0);
    await runRpcOperation('uninstall_extension', { id: ID }, w.ctx);
  }
  // QuickJS asks about the time between its own steps, not inside a built-in one: filling big arrays may run past every limit
  // inside, and on a slow computer it is the process that is ended, at once and not after three tries
  const w = await wind(pad('const a = []; for (;;) a.push(new Array(1e5).fill(1));'));
  await w.bind();
  let state = '';
  for (let k = 1; k <= 3 && state !== 'stopped'; k++) {
    const { reply, control } = await drag(w, [polar(0, 0, 0.5)]);
    assert.equal(reply.preview, null);
    assert.match(reply.shown.notice!.code, /slow|failed|stopped/);
    state = reply.shown.state;
    await w.event({ kind: 'end', control });
  }
  assert.equal(state, 'stopped');
  assert.equal(w.read(), original);
  assert.equal(guests.size, 0);
  await runRpcOperation('uninstall_extension', { id: ID }, w.ctx);
  const ctx = project();
  for (const [code, says] of [
    ['for (;;) {}', /interrupted/],
    ["import fs from 'node:fs'; export default () => fs;", /not in the extension/],
    ["import x from '../../secret.ts'; export default () => x;", /not in the extension/],
    ['export default () => ({ type: "iframe", props: {} });', /a control it does not have/],
    ['export default () => process.exit();', /process/],
    ['export default () => fetch("https://example.com");', /fetch/],
  ] as const) {
    const folder = extension({ grants: { operations: [...ALL] } }, undefined, code);
    await runRpcOperation('install_extension', { path: folder }, ctx);
    await runRpcOperation('enable_extension', { id: ID, operations: [...ALL] }, ctx);
    await assert.rejects(() => runRpcOperation('open_panel', { extension: ID, panel: 'wind' }, ctx), says, code);
    await runRpcOperation('uninstall_extension', { id: ID }, ctx);
    assert.equal(guests.size, 0);
  }
});

test('a saved file takes over between gestures with the selection kept, and a broken one leaves the last good version', async () => {
  const w = await wind();
  await w.bind();
  const heard: PanelShown[] = [];
  const hear = (_: string, s: PanelShown) => void heard.push(s);
  onPanelChanged.add(hear);
  const save = (code: string) => fs.writeFileSync(path.join(w.folder, 'panel.tsx'), code);
  try {
    save('export default definePanel(() => <Pad');
    await until(() => heard.at(-1)?.notice?.code === 'broken', 10_000);
    assert.match(heard.at(-1)!.notice!.detail!, /^panel\.tsx:1:/);
    const { control } = await drag(w, three.slice(0, 10));
    // a good one saved while the hand is down waits for it
    save(WIND.replace('label="Wind"', 'label="Storm"'));
    await until(() => guests.size === 2, 10_000);
    const held = await w.event({ kind: 'input', control, samples: [three[10]!] });
    assert.deepEqual([held.shown.state, (padOf(held.shown) as { label?: string }).label], ['holding', 'Wind']);
    assert.equal((await w.event({ kind: 'end', control })).wrote, true);
    await until(() => !!heard.at(-1)?.view && (padOf(heard.at(-1)!) as { label?: string }).label === 'Storm', 10_000);
    const now = heard.at(-1)!;
    assert.deepEqual([now.session, now.bound?.element, now.bound?.ready, now.notice], [w.shown.session, 'snowfall/snow/gust', true, null]);
    assert.equal(guests.size, 1, 'the old code is gone: each event is heard once');
    await drag(w, three.slice(0, 10));
    assert.equal((await w.event({ kind: 'end', control })).wrote, true);
  } finally {
    onPanelChanged.delete(hear);
  }
  await runOperation('undo', {}, w.ctx);
  await runOperation('undo', {}, w.ctx);
  assert.equal(w.read(), original, 'one undo for each gesture, whichever version wrote it');
});

test('a save that asks for other operations waits, and the accepted version goes on', async () => {
  const w = await wind();
  await w.bind();
  extension({ version: '2.0.0', grants: { operations: ['read_tsx'] } }, w.folder, WIND);
  await until(() => openPanels()[0]!.shown().notice?.code === 'waiting', 10_000);
  assert.equal(openPanels()[0]!.shown().version, '1.0.0');
  const { control } = await drag(w, three.slice(0, 10));
  assert.equal((await w.event({ kind: 'end', control })).wrote, true);
});

test('the take is kept as it was recorded, and maps again through other code', async () => {
  const w = await wind();
  await w.bind();
  const record = async () => {
    const { control } = await drag(w, three);
    const end = await w.event({ kind: 'end', control });
    assert.deepEqual([end.wrote, end.shown.take], [true, true], JSON.stringify(end.shown.notice));
  };
  await record();
  const first = w.read();
  const speed = () => {
    const v = value(w, 'speed');
    assert.equal(v.kind, 'keys');
    const last = v.stops.at(-1);
    assert.ok(last);
    return Number(last.value);
  };
  const before = speed();
  const wider = { strength: { min: 0, max: 1600 } };
  await w.event({ kind: 'bind', path: GUST, element: 'snowfall/snow/gust', picks: wider });
  const again = await w.event({ kind: 'remap' });
  assert.equal(again.wrote, true, JSON.stringify(again.shown.notice));
  assert.ok(Math.abs(speed() - 2 * before) < 0.01);
  await runOperation('undo', {}, w.ctx);
  assert.equal(w.read(), first);
  assert.equal((await w.event({ kind: 'forget' })).shown.take, false);
  await w.event({ kind: 'remap' });
  assert.equal(w.read(), first);
  await record();
  assert.ok(Math.abs(speed() - 2 * before) < 0.01);
  await runRpcOperation('uninstall_extension', { id: ID }, w.ctx);
  assert.equal(guests.size, 0);
  const takes = path.join(home(), 'extensions', 'takes');
  assert.deepEqual(
    fs.readdirSync(takes, { recursive: true }).filter((f) => String(f).endsWith('.json')),
    [],
  );
});

test('the layout example places a layer in one press and leaves an animated one alone', async () => {
  const ctx = project();
  fs.writeFileSync(path.join(ctx.project.dir, GUST), original);
  const id = '@local/place';
  const operations = ['read_tsx', 'set_tsx_attrs'] as const;
  await runRpcOperation('install_extension', { path: path.join(REPO, 'examples/extensions/place') }, ctx);
  await runRpcOperation('enable_extension', { id, operations: [...operations] }, ctx);
  const { session } = await runRpcOperation('open_panel', { extension: id, panel: 'place' }, ctx);
  const event = (e: PanelEvent) => runRpcOperation('panel_event', { session, event: e as never }, ctx);
  const bound = await event({ kind: 'bind', path: GUST, element: 'snowfall/snow' });
  const corner = controlsOf(bound.shown.view!).find((c) => c.type === 'button')!;
  const read = () => fs.readFileSync(path.join(ctx.project.dir, GUST), 'utf8');
  assert.equal((await event({ kind: 'press', control: (corner as { id: string }).id })).wrote, true);
  assert.match(read(), /id="snow" x=\{320\} y=\{180\}/);
  await runOperation('undo', {}, ctx);
  assert.equal(read(), original);
  const keyed = original.replace('x={480}', 'x={[{ at: 0, value: 0 }, { at: 1, value: 480 }]}');
  fs.writeFileSync(path.join(ctx.project.dir, GUST), keyed);
  await event({ kind: 'bind', path: GUST, element: 'snowfall/snow' });
  const r = await event({ kind: 'press', control: (corner as { id: string }).id });
  assert.deepEqual([r.wrote, r.shown.notice?.code, read() === keyed], [false, 'keyed', true]);
});

test('an answer is read field by field', () => {
  const answer = (view: unknown, more: object = {}) => JSON.stringify({ view, needs: null, uses: {}, acts: [], ...more });
  const text = { type: 'text', text: 'a' };
  assert.equal(readAnswer(answer(text)).view.type, 'text');
  let deep: unknown = text;
  for (let k = 0; k < 8; k++) deep = { type: 'row', children: [deep] };
  for (const [a, says] of [
    [answer({ ...text, onClick: 1 }), /unknown property "onClick"/],
    [answer({ type: 'text', text: 'a\u202eb' }), /plain text/],
    [answer(deep), /6 deep/],
    [answer({ type: 'row', children: Array(80).fill(text) }), /at most 64/],
    [answer({ type: 'slider', id: '0', label: 's', value: 1, min: 2, max: 1 }), /above its min/],
    [answer({ type: 'button', id: '../x', label: 's' }), /no place/],
    [answer(text, { acts: [{ do: 'run', name: 'render' }] }), /action it does not have/],
    [answer(text, { needs: { __proto__x: {} } }), /name must be/],
    ['x'.repeat(70_000), /too long/],
  ] as const)
    assert.throws(() => readAnswer(a), says);
});
