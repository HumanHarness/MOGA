// Displays and views of a project's colour configuration (docs/decisions/colour.md#views): two choices that never
// touch each other.
//   monitor view   what this computer's preview shows (a display and view, or bypass for MOGA's own output for a
//                  while). Kept in the MOGA home per project folder, never in the project: two people reviewing on two
//                  screens each see their own, and neither changes the film.
//   delivery view  what renders, stills, `look` and covers are written through: moga.json colour.delivery, so the same
//                  project delivers the same pixels on any computer. Absent: MOGA's own output, as before (section 2).
// Both are the same conversion (engine/format/src/ocio/view.rs): the working space through the view's looks, its view
// transform and the display's colour space, run once on the finished frame.
import fs from 'node:fs';
import path from 'node:path';
import { bundle, viewChoices, type Bundle } from './colour-config.ts';
import { exclusive } from './history.ts';
import type { Project } from './project.ts';
import { home } from './projects.ts';
import { writeFileAtomic } from './write-atomic.ts';
import {
  NO_VIEW,
  VIEW_OUTPUT_COLOURS,
  colourSettingOf,
  type BrokenSelection,
  type ColourViews,
  type DeliveredView,
  type DisplayView,
  type MonitorView,
  type ProjectColourSetting,
  type ViewChoice,
} from '../core/project-colour.ts';

export type { BrokenSelection, ColourViews };
import type { Colour } from './encode.ts';
import type { EngineView } from './render.ts';
import { tsxTarget } from './tsx-target.ts';
import type { Target } from './project.ts';
import { coded } from '../core/error-code.ts';

const colourSetting = (p: Project) => colourSettingOf(p.config);

const same = (a: DisplayView, b: DisplayView) => a.display.toLowerCase() === b.display.toLowerCase() && a.view.toLowerCase() === b.view.toLowerCase();

const find = (views: ViewChoice[], v: DisplayView) => views.find((c) => same(c, v));

/** The view a preview starts on: the config's first active display's first active view MOGA can draw, else any it can. */
function defaultView(views: ViewChoice[]): DisplayView | undefined {
  const v = views.find((c) => c.active && c.usable && c.output !== 'not-display') ?? views.find((c) => c.usable);
  return v && { display: v.display, view: v.view };
}

// ---- the monitor view: this device's, per project folder ----

const monitorFile = () => path.join(home(), 'monitor-views.json');
/** A project folder as this device names it once links are followed, so two paths to one folder are one entry. */
const key = (p: Project) => {
  try {
    return fs.realpathSync(p.dir);
  } catch {
    return path.resolve(p.dir);
  }
};

function readMonitors(): Record<string, Partial<MonitorView>> {
  try {
    const m = JSON.parse(fs.readFileSync(monitorFile(), 'utf8'));
    return m && typeof m === 'object' ? m : {};
  } catch {
    return {};
  }
}

/** This device's monitor view for a project as it was set, before checking it against the config. */
export function storedMonitor(p: Project): Partial<MonitorView> | undefined {
  return readMonitors()[key(p)];
}

function writeMonitor(p: Project, v: MonitorView | undefined) {
  const all = readMonitors();
  if (!v && !(key(p) in all)) return;
  if (v) all[key(p)] = v;
  else delete all[key(p)];
  fs.mkdirSync(home(), { recursive: true });
  writeFileAtomic(monitorFile(), JSON.stringify(all, null, 2) + '\n');
}

function monitorOf(p: Project, views: ViewChoice[]): MonitorView & { lost?: DisplayView } {
  const s = storedMonitor(p);
  const bypass = !!s?.bypass;
  const chosen = s?.display && s.view ? { display: s.display, view: s.view } : undefined;
  const have = chosen && find(views, chosen);
  if (have?.usable) return { display: have.display, view: have.view, bypass };
  const d = defaultView(views);
  // no view at all: MOGA's own output, as a project without a config shows
  const base = d ? { ...d, bypass } : { display: '', view: '', bypass: true };
  return chosen ? { ...base, lost: chosen } : base;
}

// ---- reading them ----

/** The project's config bundle and setting, or null on the built-in path. */
async function configOf(p: Project, bring?: (rel: string) => Promise<unknown>): Promise<{ s: ProjectColourSetting; b: Bundle } | null> {
  const s = colourSetting(p);
  if (!s) return null;
  const dir = path.posix.dirname(s.config);
  const b = await bundle(path.join(p.dir, ...s.config.split('/')), bring && ((rel) => bring(path.posix.join(dir, rel))));
  return { s, b };
}

/** Every display and view of the project's config, this device's monitor view and the project's delivery view. */
export async function colourViews(p: Project, bring?: (rel: string) => Promise<unknown>): Promise<ColourViews> {
  const c = await configOf(p, bring);
  if (!c) return { mode: 'built-in' };
  const { config, views } = await viewChoices(c.b, c.s.working);
  const d = c.s.delivery;
  const dv = d && find(views, d);
  return {
    mode: 'config',
    working: c.s.working,
    config,
    views,
    monitor: monitorOf(p, views),
    ...(d
      ? {
          delivery: dv?.usable
            ? { display: dv.display, view: dv.view, output: dv.output }
            : { ...d, problem: dv ? (dv.why ?? 'MOGA cannot draw through it') : `the config has no view ${d.view} on display ${d.display}` },
        }
      : {}),
  };
}

// ---- choosing them ----

/** Sets this device's monitor view for the project: a display and view of its config, bypass on or off, or both.
 * Nothing in the project changes: renders, stills and covers never read it. */
export async function setMonitorView(p: Project, i: { display?: string; view?: string; bypass?: boolean }): Promise<ColourViews> {
  const c = await configOf(p);
  if (!c) throw new Error("the project uses MOGA's built-in colour management: it has no displays or views to choose (set_project_colour first)");
  if ((i.display === undefined) !== (i.view === undefined)) throw new Error('set_monitor_view takes a display and a view together');
  const { views } = await viewChoices(c.b, c.s.working);
  const now = monitorOf(p, views);
  let next: MonitorView = { display: now.display, view: now.view, bypass: i.bypass ?? now.bypass };
  if (i.display !== undefined) {
    const v = find(views, { display: i.display, view: i.view! });
    if (!v) throw new Error(`the config has no view ${i.view} on display ${i.display} (${listed(views)})`);
    if (!v.usable) throw new Error(`display ${v.display}, view ${v.view}: ${v.why}`);
    next = { display: v.display, view: v.view, bypass: i.bypass ?? false };
  }
  writeMonitor(p, next);
  return colourViews(p);
}

const listed = (views: ViewChoice[]) => (views.length ? `its views: ${views.map((v) => `${v.display} / ${v.view}`).join(', ')}` : 'it lists no displays');

/** Why a view cannot be a film's delivery: one that ends in linear light, a log curve or data would bake a display's
 * view into values that are not for a display. */
function deliveryRefusal(v: ViewChoice): string | undefined {
  if (!v.usable) return `display ${v.display}, view ${v.view}: ${v.why}`;
  if (v.output === 'not-display')
    return `display ${v.display}, view ${v.view} ends in ${v.space ?? 'no colour space'}${v.encoding ? ` (${v.encoding})` : ''}, not code values for a display: a film is delivered through a view for an SDR or HDR display`;
  return undefined;
}

/** Chooses the display and view the project delivers through (renders, stills, `look`, covers), or none for MOGA's own
 * output. Written into moga.json, so every computer delivers the same; checked before anything is written. */
export async function setDeliveryView(p: Project, i: { display?: string; view?: string; none?: boolean }): Promise<ColourViews> {
  const c = await configOf(p);
  if (!c) throw new Error("the project uses MOGA's built-in colour management: it has no displays or views to deliver through (set_project_colour first)");
  let delivery: DisplayView | undefined;
  if (!i.none) {
    if (i.display === undefined || i.view === undefined) throw new Error('set_delivery_view takes a display and a view, or none: true');
    const { views } = await viewChoices(c.b, c.s.working);
    const v = find(views, { display: i.display, view: i.view });
    if (!v) throw new Error(`the config has no view ${i.view} on display ${i.display} (${listed(views)})`);
    const why = deliveryRefusal(v);
    if (why) throw v.usable ? coded('colour/view_not_display', { display: v.display, view: v.view }, why) : new Error(why);
    delivery = { display: v.display, view: v.view };
  }
  await exclusive(p, () => {
    const f = path.join(p.dir, 'moga.json');
    const m = JSON.parse(fs.readFileSync(f, 'utf8'));
    const { delivery: _, ...colour } = m.colour ?? {};
    writeFileAtomic(f, JSON.stringify({ ...m, colour: { ...colour, ...(delivery ? { delivery } : {}) } }, null, 2) + '\n');
  });
  return colourViews(p);
}

// ---- what set_project_colour checks before it replaces a config ----

/** The project's view selections that a config (or working space) about to be chosen would break: the delivery view
 * (the project's, refused unless released) and this device's monitor view (which falls back to the config's default). */
export async function brokenViewSelections(p: Project, next: Bundle, working: string): Promise<BrokenSelection[]> {
  const s = colourSetting(p);
  const monitor = storedMonitor(p);
  const wanted: { selection: BrokenSelection['selection']; v: DisplayView }[] = [];
  if (s?.delivery) wanted.push({ selection: 'delivery', v: s.delivery });
  if (monitor?.display && monitor.view) wanted.push({ selection: 'monitor', v: { display: monitor.display, view: monitor.view } });
  if (!wanted.length) return [];
  const { views } = await viewChoices(next, working);
  const out: BrokenSelection[] = [];
  for (const { selection, v } of wanted) {
    const c = find(views, v);
    const why = !c
      ? `the new config has no view ${v.view} on display ${v.display}`
      : selection === 'delivery'
        ? deliveryRefusal(c)
        : c.usable
          ? undefined
          : c.why;
    if (why) out.push({ selection, ...v, why });
  }
  return out;
}

/** Forgets this device's monitor view for a project (its config changed under it). */
export const clearMonitorView = (p: Project) => writeMonitor(p, undefined);

// ---- what a render delivers through ----

/** A render's view: `project` (default) the project's delivery view, `monitor` this device's monitor view (matched,
 * and answered so the same render can be asked for again by name), `none` MOGA's own output, or a display and view. */
export type ViewAsk = 'project' | 'monitor' | 'none' | DisplayView;

/** A view a render is delivered through: what the engine draws (`EngineView`: the config, the working space it starts
 * in, the display and view, the view's fingerprint), what it comes out as and the colour it is written as, and which
 * choice named it. */
export type Delivery = EngineView & { output: ViewChoice['output']; colour: Colour; chosen: DeliveredView['chosen'] };

/** The view a render, still or cover is delivered through, checked against the colour it is written as, or null for
 * MOGA's own output. Refuses a view that is not for a display and one whose output (SDR or HDR) the colour cannot
 * hold, so a display's view is applied once and never baked into values that are not for a display. */
export async function deliveryFor(p: Project, ask: ViewAsk | undefined, colour: Colour | undefined): Promise<Delivery | null> {
  const c = await configOf(p);
  const want = ask ?? 'project';
  if (want === 'none') return null;
  if (!c) {
    if (want === 'project') return null;
    throw new Error("the project uses MOGA's built-in colour management: it has no displays or views (set_project_colour first)");
  }
  const { views } = await viewChoices(c.b, c.s.working);
  let v: DisplayView | undefined;
  let chosen: DeliveredView['chosen'];
  if (want === 'project') {
    v = c.s.delivery;
    chosen = 'project';
    if (!v) return null;
  } else if (want === 'monitor') {
    const m = monitorOf(p, views);
    if (m.lost)
      throw new Error(`this computer's monitor view ${m.lost.view} on display ${m.lost.display} is no longer in the config: choose another (set_monitor_view)`);
    if (m.bypass || !m.display) return null;
    v = m;
    chosen = 'monitor';
  } else {
    v = want;
    chosen = 'asked';
  }
  const choice = find(views, v);
  if (!choice) throw new Error(`the config has no view ${v.view} on display ${v.display} (${listed(views)})`);
  const why = deliveryRefusal(choice);
  if (why) throw choice.usable ? coded('colour/view_not_display', { display: choice.display, view: choice.view }, why) : new Error(why);
  const fits = VIEW_OUTPUT_COLOURS[choice.output];
  const written = colour ?? (choice.output === 'sdr' ? 'sdr' : undefined);
  if (!written || !fits.includes(written))
    throw new Error(
      `display ${choice.display}, view ${choice.view} gives ${choice.output === 'hdr' ? 'HDR' : 'SDR'} code values, which are written as ${fits.join(' or ')}${written ? `, not ${written}` : ': say which with encode.colour'}`,
    );
  return {
    config: path.join(p.dir, ...c.s.config.split('/')),
    from: c.s.working,
    display: choice.display,
    view: choice.view,
    fingerprint: choice.fingerprint!,
    output: choice.output,
    colour: written as Colour,
    chosen,
  };
}

/** What an answer says of the view it was written through: the display and view, and which choice named it, so the
 * same frames can be asked for again by name. */
export const viewAnswer = (d: Delivery): DeliveredView => ({ display: d.display, view: d.view, chosen: d.chosen });

/** The view a reference picture (`still`, `look`, a cover) of a target is drawn through: the project's delivery view
 * unless `ask` names another, as SDR. Only the engine draws through a view, so a target it does not draw is refused
 * rather than shown in MOGA's own output under the view's name. */
export async function stillView(p: Project, tg: Target, ask?: ViewAsk): Promise<Delivery | null> {
  const view = await deliveryFor(p, ask, 'sdr');
  if (view && !tsxTarget(p.dir, tg)) throw new Error(NO_VIEW);
  return view;
}

/** What this computer's preview draws through (the engine's `view`, runtime/engine-stage.ts and the native stage): its
 * monitor view, or null for MOGA's own output (bypass, no config, or no view MOGA can draw). Asked at every load of
 * the preview, so kept until the project's moga.json, its config file or this computer's choice changes. */
export async function previewView(p: Project): Promise<DisplayView | null> {
  // by what the two files say, not when they were written: two choices within a millisecond are two keys
  const text = (f: string) => {
    try {
      return fs.readFileSync(f, 'utf8');
    } catch {
      return '';
    }
  };
  const k = JSON.stringify([
    text(path.join(p.dir, 'moga.json')),
    storedMonitor(p) ?? null,
    text(path.join(p.dir, ...(colourSetting(p)?.config ?? '').split('/'))),
  ]);
  const kept = previews.get(key(p));
  if (kept?.k === k) return kept.view;
  let view: DisplayView | null = null;
  const c = colourSetting(p) && (await configOf(p).catch(() => null));
  if (c) {
    const m = monitorOf(p, (await viewChoices(c.b, c.s.working)).views);
    view = m.bypass || !m.display ? null : { display: m.display, view: m.view };
  }
  previews.set(key(p), { k, view });
  return view;
}
const previews = new Map<string, { k: string; view: DisplayView | null }>();
