// Displays and views of a project's colour configuration (ops/colour-views.ts, docs/decisions/colour.md#views): the
// monitor view stays on this device and never reaches the project or a delivery; the delivery view is the project's,
// checked against the colour a film is written as, and set_project_colour refuses to break it. The conversion itself
// is checked against OpenColorIO in Rust (engine/format/src/ocio/tests.rs views_match_opencolorios_display_view_transform)
// and here through the registry against the same pinned reference.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { deliveryFor } from '../ops/colour-views.ts';
import { tmpProject } from './helpers.ts';
import { viewChange } from '../runtime/engine-colours.ts';

const FIXTURE = path.resolve(import.meta.dirname, '../engine/fixture/ocio/mini-v1');
type Ctx = ReturnType<typeof createContext>;
const run = (ctx: Ctx, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
const mogaJson = (ctx: Ctx) => fs.readFileSync(path.join(ctx.project.dir, 'moga.json'), 'utf8');
/** This device's monitor view of a project as the MOGA home keeps it. */
const monitorOf = (ctx: Ctx) => {
  const f = path.join(process.env.MOGA_HOME!, 'monitor-views.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8'))[fs.realpathSync(ctx.project.dir)] : undefined;
};

/** A copy of the fixture with its config edited, as another config a person might choose. */
function edited(name: string, edit: (text: string) => string): string {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ocio-')), name);
  fs.cpSync(FIXTURE, dir, { recursive: true });
  const f = path.join(dir, 'config.ocio');
  fs.writeFileSync(f, edit(fs.readFileSync(f, 'utf8')));
  return dir;
}

/** The fixture with an HDR display beside its sRGB one. */
const withHdr = () =>
  edited('hdr', (c) =>
    c
      .replace(
        '    - !<View> {name: Raw, colorspace: Raw}',
        '    - !<View> {name: Raw, colorspace: Raw}\n  HDR:\n    - !<View> {name: Film, view_transform: Film Look, display_colorspace: HDR Display}',
      )
      .replace('active_displays: [sRGB]', 'active_displays: [sRGB, HDR]')
      .replace(
        'display_colorspaces:\n',
        'display_colorspaces:\n  - !<ColorSpace>\n    name: HDR Display\n    family: Display\n    encoding: hdr-video\n    from_display_reference: !<ExponentTransform> {value: 2.4, style: mirror, direction: inverse}\n\n',
      ),
  );

test('a project on built-in colour has no views, and a render delivers MOGA’s own output', async () => {
  const ctx = createContext(tmpProject());
  assert.deepEqual(await run(ctx, 'colour_views'), { mode: 'built-in' });
  assert.equal(await deliveryFor(ctx.project, undefined, undefined), null);
  assert.equal(await deliveryFor(ctx.project, 'none', 'sdr'), null);
  await assert.rejects(deliveryFor(ctx.project, 'monitor', undefined), /built-in colour management/);
  await assert.rejects(run(ctx, 'set_monitor_view', { display: 'sRGB', view: 'Film' }), /built-in colour management/);
  await assert.rejects(run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Film' }), /built-in colour management/);
});

test('views are listed with what they end in; the monitor view starts on the config’s first and stays on this device', async () => {
  const ctx = createContext(tmpProject());
  await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  const r = await run(ctx, 'colour_views');
  assert.equal(r.mode, 'config');
  assert.equal(r.working, 'ACEScg');
  assert.deepEqual(
    r.views.map((v: any) => [v.display, v.view, v.space, v.output, v.usable, v.active]),
    [
      ['sRGB', 'Film', 'sRGB Display', 'sdr', true, true],
      ['sRGB', 'Film (trilinear)', 'sRGB Display', 'sdr', true, true],
      ['sRGB', 'Raw', 'Raw', 'not-display', true, true],
    ],
  );
  assert.equal(new Set(r.views.map((v: any) => v.fingerprint)).size, 3);
  assert.deepEqual(r.monitor, { display: 'sRGB', view: 'Film', bypass: false });
  assert.equal(r.delivery, undefined);

  // choosing the monitor view, or bypassing it, writes nothing into the project
  const before = mogaJson(ctx);
  const m = await run(ctx, 'set_monitor_view', { display: 'srgb', view: 'film (trilinear)' });
  assert.deepEqual(m.monitor, { display: 'sRGB', view: 'Film (trilinear)', bypass: false });
  const b = await run(ctx, 'set_monitor_view', { bypass: true });
  assert.deepEqual(b.monitor, { display: 'sRGB', view: 'Film (trilinear)', bypass: true });
  assert.equal(mogaJson(ctx), before);
  assert.deepEqual(monitorOf(ctx), { display: 'sRGB', view: 'Film (trilinear)', bypass: true });
  // a monitor may show a data view (the working values as they are); unknown ones are refused with the config's
  assert.equal((await run(ctx, 'set_monitor_view', { display: 'sRGB', view: 'Raw' })).monitor.view, 'Raw');
  await assert.rejects(run(ctx, 'set_monitor_view', { display: 'sRGB', view: 'Video' }), /no view Video on display sRGB \(its views: sRGB \/ Film/);
  await assert.rejects(run(ctx, 'set_monitor_view', { display: 'sRGB' }), /a display and a view together/);
  // another project keeps its own
  const other = createContext(tmpProject());
  await run(other, 'set_project_colour', { config: FIXTURE });
  assert.deepEqual((await run(other, 'colour_views')).monitor, { display: 'sRGB', view: 'Film', bypass: false });
});

test('the delivery view is the project’s, must end in a display’s code values, and changing the monitor view never moves it', async () => {
  const ctx = createContext(tmpProject());
  await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  // MOGA's own output until one is chosen
  assert.equal(await deliveryFor(ctx.project, undefined, 'sdr'), null);
  const r = await run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Film' });
  assert.deepEqual(r.delivery, { display: 'sRGB', view: 'Film', output: 'sdr' });
  assert.deepEqual(JSON.parse(mogaJson(ctx)).colour.delivery, { display: 'sRGB', view: 'Film' });
  assert.equal((await run(ctx, 'project_colour')).delivery.view, 'Film');

  const project = await deliveryFor(ctx.project, undefined, undefined);
  assert.equal(project?.view, 'Film');
  assert.equal(project?.colour, 'sdr');
  assert.equal(project?.chosen, 'project');
  // the monitor view changes, the delivery does not: same view, same fingerprint
  for (const ask of [{ display: 'sRGB', view: 'Film (trilinear)' }, { bypass: true }, { display: 'sRGB', view: 'Raw' }]) {
    await run(ctx, 'set_monitor_view', ask);
    assert.deepEqual(await deliveryFor(ctx.project, 'project', 'sdr'), project);
  }
  // matching the monitor view delivers through it, and says so by name
  await run(ctx, 'set_monitor_view', { display: 'sRGB', view: 'Film (trilinear)' });
  const matched = await deliveryFor(ctx.project, 'monitor', 'p3');
  assert.deepEqual([matched?.view, matched?.colour, matched?.chosen], ['Film (trilinear)', 'p3', 'monitor']);
  assert.notEqual(matched?.fingerprint, project?.fingerprint);
  await run(ctx, 'set_monitor_view', { bypass: true });
  assert.equal(await deliveryFor(ctx.project, 'monitor', 'sdr'), null);
  assert.equal(await deliveryFor(ctx.project, 'none', 'sdr'), null);

  // SDR code values are never written as HDR; a view that is not for a display is never baked into a film
  await assert.rejects(deliveryFor(ctx.project, undefined, 'pq'), /SDR code values, which are written as sdr or p3, not pq/);
  await assert.rejects(deliveryFor(ctx.project, { display: 'sRGB', view: 'Raw' }, 'sdr'), (e: any) => e.code === 'colour/view_not_display');
  const before = mogaJson(ctx);
  await assert.rejects(run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Raw' }), (e: any) => {
    assert.equal(e.code, 'colour/view_not_display');
    assert.match(e.message, /ends in Raw \(data\), not code values for a display/);
    return true;
  });
  await assert.rejects(run(ctx, 'set_delivery_view', { display: 'Rec.2100', view: 'Film' }), /no view Film on display Rec.2100/);
  assert.equal(mogaJson(ctx), before);

  const none = await run(ctx, 'set_delivery_view', { none: true });
  assert.equal(none.delivery, undefined);
  assert.equal(JSON.parse(mogaJson(ctx)).colour.delivery, undefined);
});

test('an HDR view is written only as PQ or HLG, which the render must name', async () => {
  const ctx = createContext(tmpProject());
  await run(ctx, 'set_project_colour', { config: withHdr(), working: 'ACEScg' });
  const r = await run(ctx, 'set_delivery_view', { display: 'HDR', view: 'Film' });
  assert.equal(r.delivery.output, 'hdr');
  await assert.rejects(deliveryFor(ctx.project, undefined, undefined), /HDR code values, which are written as pq or hlg: say which with encode.colour/);
  await assert.rejects(deliveryFor(ctx.project, undefined, 'sdr'), /written as pq or hlg, not sdr/);
  assert.equal((await deliveryFor(ctx.project, undefined, 'hlg'))?.colour, 'hlg');
});

test('replacing the config refuses to break the delivery view before writing anything, and lets the monitor view go back', async () => {
  const ctx = createContext(tmpProject());
  await run(ctx, 'set_project_colour', { config: FIXTURE, working: 'ACEScg' });
  await run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Film (trilinear)' });
  await run(ctx, 'set_monitor_view', { display: 'sRGB', view: 'Film (trilinear)' });
  const without = edited('no-trilinear', (c) =>
    c
      .replace('    - !<View> {name: Film (trilinear), view_transform: Film Look Trilinear, display_colorspace: sRGB Display}\n', '')
      .replace('active_views: [Film, Film (trilinear), Raw]', 'active_views: [Film, Raw]'),
  );
  const before = mogaJson(ctx);
  const copies = fs.readdirSync(path.join(ctx.project.dir, 'media/colour'));
  await assert.rejects(run(ctx, 'set_project_colour', { config: without }), (e: any) => {
    assert.equal(e.code, 'colour/breaks_delivery');
    assert.deepEqual(e.args, { display: 'sRGB', view: 'Film (trilinear)' });
    assert.deepEqual(
      e.selections.map((s: any) => [s.selection, s.view]),
      [
        ['delivery', 'Film (trilinear)'],
        ['monitor', 'Film (trilinear)'],
      ],
    );
    assert.match(e.message, /set_delivery_view first, or pass release: true/);
    return true;
  });
  assert.equal(mogaJson(ctx), before);
  assert.deepEqual(fs.readdirSync(path.join(ctx.project.dir, 'media/colour')), copies);

  // a working space that still has the view keeps it; released, it goes and so does this device's lost monitor view
  const kept = await run(ctx, 'set_project_colour', { working: 'scene_linear' });
  assert.deepEqual(kept.delivery, { display: 'sRGB', view: 'Film (trilinear)' });
  assert.equal(kept.released, undefined);
  const r = await run(ctx, 'set_project_colour', { config: without, release: true });
  assert.deepEqual(
    r.released.map((s: any) => s.selection),
    ['delivery', 'monitor'],
  );
  assert.equal(r.delivery, undefined);
  assert.equal(JSON.parse(mogaJson(ctx)).colour.delivery, undefined);
  assert.equal(monitorOf(ctx), undefined);
  assert.deepEqual((await run(ctx, 'colour_views')).monitor, { display: 'sRGB', view: 'Film', bypass: false });

  // a config that keeps the delivery view keeps it through the change
  await run(ctx, 'set_delivery_view', { display: 'sRGB', view: 'Film' });
  const again = await run(ctx, 'set_project_colour', { config: FIXTURE });
  assert.deepEqual(again.delivery, { display: 'sRGB', view: 'Film' });

  // going back to built-in forgets this device's monitor view too
  await run(ctx, 'set_monitor_view', { display: 'sRGB', view: 'Raw' });
  await run(ctx, 'reset_project_colour');
  assert.equal(monitorOf(ctx), undefined);
});

test('convert_colour through a display and view lands on OpenColorIO’s pinned figures', async () => {
  const ctx = createContext(tmpProject());
  const ref = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'reference.json'), 'utf8'));
  for (const v of ref.views.filter((v: any) => !/Warm|Cool/.test(v.view))) {
    const r = await run(ctx, 'convert_colour', { config: FIXTURE, from: v.from, display: v.display, view: v.view, pixels: ref.samples });
    assert.equal(r.output, v.view === 'Raw' ? 'not-display' : 'sdr');
    r.pixels.forEach((p: number[], n: number) =>
      p.forEach((x, c) => {
        const want = v.rgb[n][c];
        assert.ok(Math.abs(x - want) <= 1e-6 * Math.max(1, Math.abs(want)), `${v.from} ${v.view} ${n}: ${x} against ${want}`);
      }),
    );
  }
  // premultiplied colour is converted straight and multiplied back; alpha never changes
  const half = await run(ctx, 'convert_colour', {
    config: FIXTURE,
    from: 'ACEScg',
    display: 'sRGB',
    view: 'Film',
    pixels: [[0.09, 0.09, 0.09, 0.5]],
    alpha: 'premultiplied',
  });
  const full = await run(ctx, 'convert_colour', { config: FIXTURE, from: 'ACEScg', display: 'sRGB', view: 'Film', pixels: [[0.18, 0.18, 0.18]] });
  assert.ok(Math.abs(half.pixels[0][0] - full.pixels[0][0] / 2) < 1e-6);
  assert.equal(half.pixels[0][3], 0.5);
  await assert.rejects(
    run(ctx, 'convert_colour', { config: FIXTURE, from: 'ACEScg', to: 'sRGB Display', display: 'sRGB', view: 'Film', pixels: [[0, 0, 0]] }),
    /takes to, or display and view/,
  );
});

test('an engine is told the preview’s view once, after each change, and none again on bypass', () => {
  const e = {};
  assert.equal(viewChange(e, null), null, 'a new engine draws MOGA’s own output already');
  assert.deepEqual(viewChange(e, { display: 'sRGB', view: 'Film' }), { op: 'view', display: 'sRGB', view: 'Film' });
  assert.equal(viewChange(e, { display: 'sRGB', view: 'Film' }), null);
  assert.deepEqual(viewChange(e, null), { op: 'view', display: null, view: null });
  assert.deepEqual(viewChange({}, { display: 'sRGB', view: 'Raw' }), { op: 'view', display: 'sRGB', view: 'Raw' }, 'each engine its own');
});
