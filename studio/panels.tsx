// Panels are registered, not hard-wired: MOGA's own (conversation, library, settings, preview) and a
// project's plugins (plugins/<id>/plugin.json, an HTML page) go through the same registry, and a plugin with a
// built-in's id replaces it.
//
// Where they are is a free layout, a tree as an editor's: a place (a stack of panels shown as tabs in its header, in
// the order a person put them) or a split of places side by side (a row) or one over another (a column), nested as
// deep as a person likes. The preview is a panel like the others and can sit in any column. A panel moves by its
// handle (its header's icon and title, a tab, or its switch on the rail): dropped on a place's header it becomes a tab
// there, at the spot dropped; on a place's left, right, top or bottom part it takes that side of it; at the window's
// edge it takes a whole column or row there. Hidden, a panel remembers where it was and comes back there.
//
// On the desktop a panel can also pop out into a window of its own (its right-click menu): a window the project's
// window owns, so it stays above it and closes with it. It leaves the layout as hidden does, remembering where it
// was, and docks back there when its window closes or its menu says so. The preview stays in the layout: its page is
// drawn once and kept.
import { batch, signal, Storage, type JSX } from 'nsh';
import { Window } from 'nsh/desktop';
import { projectId, WEB } from './api';
import { here, onScope, scoped, scopedComputed } from './scope';
import type { IconName } from './ui/icon';
import { chatOpen, openPhonePreview, phone, phonePreviewOpen, phoneSectionId, showSection } from './features/phone-mode';
import { settingsOpen } from './features/settings-open';
import { propsView } from './features/tab-layout';
import { t as tr } from 'nsh/i18n';

export type PanelDef = {
  id: string;
  title: string;
  icon: IconName;
  /** Where it opens when it has no place yet: beside the conversation (side), or under the preview (sub). */
  place: 'side' | 'sub';
  /** Order on the rail; lower first. */
  order: number;
  render: () => JSX.Element;
  /** Where it comes from: MOGA itself, or a project plugin. */
  source?: 'moga' | 'plugin';
  /** Rail only: pinned to the bottom (settings). */
  bottom?: boolean;
  /** What sits at the right end of its header (counts, a button, the library's grid/list switch): drawn with the header,
   * whichever tab is in front. */
  actions?: () => JSX.Element;
  /** A figure on its rail switch (what waits in it), so it is seen while the panel is closed; 0 shows none. */
  badge?: () => number;
  /** Something under way that belongs to it, shown as a ring on its rail switch: how far (0..1), null while not known,
   * undefined when nothing is (the icon shows). */
  progress?: () => number | null | undefined;
  /** Something in it needs a look (an import that failed): a small error dot on its rail switch. */
  alert?: () => boolean;
  /** What its rail switch adds for a screen reader while progress or alert shows. */
  note?: () => string;
  /** false: render draws its own Panel and header (the preview), so it has a place of its own, no tabs. */
  chrome?: boolean;
};

/** The panels of a window: MOGA's own and its project's plugins. */
export const panels = scoped<PanelDef[]>([]);

/** Adds a panel, or replaces the one with the same id. */
export function registerPanel(def: PanelDef) {
  // copy the descriptors, not the values: a built-in's title is a getter that follows the language
  const own = Object.defineProperties({ source: 'moga' as const }, Object.getOwnPropertyDescriptors(def)) as PanelDef;
  panels.update((all) => [...all.filter((p) => p.id !== def.id), own].sort((a, b) => a.order - b.order));
}
export function unregisterPanel(id: string) {
  panels.update((all) => all.filter((p) => p.id !== id));
}
const def = (id: string) => panels().find((p) => p.id === id);

// ---------------------------------------------------------------- the rail's order
// The rail lists the panels beside the conversation, then the preview and those under it; a switch dragged along the
// rail goes in where it is let go, and that order is kept on this computer for every window. The panels pinned to the
// bottom stay there. A panel the saved order does not name (a plugin added since) keeps its place after the one before
// it in the first order.
const RAIL_KEY = 'moga.rail-order';
const railOrder = signal<string[]>([]);
void Storage.getItem(RAIL_KEY).then((v) => {
  try {
    const ids = v ? (JSON.parse(v) as unknown) : null;
    if (Array.isArray(ids)) railOrder.set(ids.filter((x): x is string => typeof x === 'string'));
  } catch {
    /* a broken entry: the first order */
  }
});
/** `first` in the order `saved` names, the rest each after the panel before it in `first`. */
export function inRailOrder<T extends { id: string }>(first: T[], saved: string[]): T[] {
  const rank = new Map(saved.map((id, i) => [id, i]));
  const out = first.filter((p) => rank.has(p.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  first.forEach((p, i) => {
    if (rank.has(p.id)) return;
    const before = first.slice(0, i).findLast((q) => out.includes(q));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, p);
  });
  return out;
}
/** Every switch the rail can have, top to bottom, those taken off it included: what its blank space's right-click menu
 * lists. */
export const railChoices = () =>
  inRailOrder([...panels().filter((p) => p.place === 'side' && !p.bottom), ...panels().filter((p) => p.place === 'sub' && !p.bottom)], railOrder());
/** The rail's switches a person can move, top to bottom: the ones Ctrl/⌘ 1 to 9 press. */
export const railPanels = () => railChoices().filter((p) => !railHidden().includes(p.id));

// ---------------------------------------------------------------- what the rail leaves out
// A person who never uses a panel (the conversation, the library, the Marketplace) takes its switch off the rail, from
// the switch's right-click menu or the rail's blank space's (which lists every switch, checked while it is on the rail,
// and puts one back). Taken off, the panel closes too, wherever it shows (a window of its own included); the palette
// still finds it. Kept on this computer for every window, as the order is. The pinned ones (Settings) always stay.
const HIDDEN_KEY = 'moga.rail-hidden';
export const railHidden = signal<string[]>([]);
void Storage.getItem(HIDDEN_KEY).then((v) => {
  try {
    const ids = v ? (JSON.parse(v) as unknown) : null;
    if (Array.isArray(ids)) railHidden.set(ids.filter((x): x is string => typeof x === 'string'));
  } catch {
    /* a broken entry: every switch shows */
  }
});
/** Whether panel `id`'s switch is on the rail. */
export const onRail = (id: string) => !railHidden().includes(id);
/** Puts panel `id`'s switch on the rail, or takes it off and closes the panel. */
export function setOnRail(id: string, shown: boolean) {
  if (shown === onRail(id)) return;
  const next = shown ? railHidden().filter((x) => x !== id) : [...railHidden(), id];
  railHidden.set(next);
  void Storage.setItem(HIDDEN_KEY, JSON.stringify(next));
  if (!shown) hide(id);
}
/** Puts panel `id` at `index` among the rail's other switches, and keeps the order. */
export function moveOnRail(id: string, index: number) {
  // `index` counts the switches on the rail; the ones taken off it keep their spots among them, for when they come back
  const rest = railChoices()
    .map((p) => p.id)
    .filter((x) => x !== id);
  const shown = railPanels()
    .map((p) => p.id)
    .filter((x) => x !== id);
  const i = Math.max(0, Math.min(index, shown.length));
  const at = i < shown.length ? rest.indexOf(shown[i]!) : shown.length ? rest.indexOf(shown[shown.length - 1]!) + 1 : rest.length;
  rest.splice(at, 0, id);
  // panels not here now (a plugin of another project) keep their spot after the ones saved
  const next = [...rest, ...railOrder().filter((x) => !rest.includes(x))];
  railOrder.set(next);
  void Storage.setItem(RAIL_KEY, JSON.stringify(next));
}

/** A panel's own guide (features/panel-guides.ts): whether there is one, and playing it. The guide fills these in, so
 * a header can offer it without depending on the guide. */
export const panelGuide = { has: (_id: string) => false, start: (_id: string) => {} };

export const PREVIEW = 'preview';
export type Edge = 'left' | 'right' | 'top' | 'bottom';
export type Stack = { t: 'stack'; id: string; tabs: string[] };
export type Split = { t: 'split'; id: string; axis: 'row' | 'col'; kids: Node[] };
export type Node = Stack | Split;
/** Where a panel goes: into a place as a tab (at `index` among its tabs), beside a place, or at the window's edge. */
export type Target = { near: string; where: 'tab'; index?: number } | { near: string; where: Edge } | { edge: Edge } | { split: string; index: number };

let seq = 0;
const uid = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;
const stack = (...tabs: string[]): Stack => ({ t: 'stack', id: uid(), tabs });
/** The conversation and the preview: every other panel is a switch on the rail away, and the history is the preview
 * header's (features/history-popover.tsx). */
const SIMPLE = (): Node => ({ t: 'split', id: 'root', axis: 'row', kids: [stack('chat'), stack(PREVIEW)] });
/** The preview alone, for a person who makes the film from Claude Code or another MCP client and only watches it here.
 * The conversation and every other panel are a switch on the rail away. */
const PREVIEW_ONLY = (): Node => ({ t: 'split', id: 'root', axis: 'row', kids: [stack(PREVIEW)] });
const DEFAULT = SIMPLE;

/** Ways to lay the window out to start from, asked the first time a project opens, one for each way MOGA is driven:
 * talking to the built-in agent beside the preview, or the preview alone while Claude Code or another MCP client
 * makes the changes. Each is a place to start; panels can still be moved and opened after. The chat-only layout (仅对话)
 * gave way to the preview-only one: a layout saved as it is stays as it was. */
export type Preset = 'simple' | 'preview';
const PRESET = (id: Preset, title: () => string, body: () => string, make: () => Node) => ({
  id,
  get title() {
    return title();
  },
  get body() {
    return body();
  },
  make,
});
export const PRESETS: { id: Preset; title: string; body: string; make: () => Node }[] = [
  PRESET(
    'simple',
    () => tr('preset.simple'),
    () => tr('preset.simple_body'),
    SIMPLE,
  ),
  PRESET(
    'preview',
    () => tr('preset.preview'),
    () => tr('preset.preview_body'),
    PREVIEW_ONLY,
  ),
];

export const layout = scoped<Node | null>(DEFAULT());
/** The tab showing in each place: place id → panel id. */
const fronts = scoped<Record<string, string>>({});
/** The sizes a person dragged a split's handles to: split id → one per part. */
export const sizes = scoped<Record<string, number[]>>({});
/** Where a hidden panel was, to come back there. */
const homes = scoped<Record<string, Target>>({});
/** Panels popped out into windows of their own, in the order they popped out. */
export const floating = scoped<string[]>([]);

const KEY = 'moga.layout.v2';
/** Panels that are gone, which a saved layout may still name: the sample project's 参考 plugin (its reference videos
 * and their marks), removed, History (反馈与历史), now a popover in the preview header, and the projects panel (工程),
 * now the start screen. The timeline came back as a panel of tracks (features/timeline-panel.tsx). A place left naming only one of them is an empty place that keeps its
 * room: closing the panel beside it left the column standing, blank. */
const RETIRED = ['marks', 'history', 'projects'];
/** Panels that became a state of another (issue 1394): the node graph is the properties panel's 节点图. A saved layout
 * naming it shows that panel where it was, or only where it already is when the layout has both. */
const FOLDED: Record<string, string> = { graph: 'properties' };
const has = (n: Node | null, id: string): boolean => (!n ? false : n.t === 'stack' ? n.tabs.includes(id) : n.kids.some((k) => has(k, id)));
function fold(n: Node | null): Node | null {
  for (const [from, to] of Object.entries(FOLDED)) {
    if (!has(n, from)) continue;
    if (has(n, to)) n = without(n, from);
    else {
      n = rename(n, from, to);
      // where the node graph was, the properties panel shows it; not saved here, so it lasts until `moga.tabs` is next
      // written (any change to the tab column), and from then on is the panel's state wherever the layout goes
      if (from === 'graph') propsView.set('graph');
    }
  }
  return n;
}
const folded = (id: string) => FOLDED[id] ?? id;
/** Where a window keeps its layout: the first window as it always has, a project's own window under its project. */
const keyOf = (w = here()) => (w.win === 'main' ? KEY : `${KEY}@${projectId.of(w)()}`);
/** Reads the window's layout: its own, else the one last saved in the first window (a project's window starts as the
 * person laid MOGA out). */
export async function loadLayout() {
  const w = here();
  const own = await Storage.getItem(keyOf(w)).catch(() => null);
  const v = own ?? (w.win === 'main' ? null : await Storage.getItem(KEY).catch(() => null));
  w.run(() => restore(v, !own));
}
onScope((w) => {
  if (w.win === 'main') void w.run(loadLayout);
});
function restore(v: string | null, borrowed = false) {
  if (!v) return;
  try {
    // the feedback panel joined the history (反馈与历史): a layout that had feedback alone shows the two where it was
    const l = JSON.parse(v.includes('"comments"') && !v.includes('"history"') ? v.replaceAll('"comments"', '"history"') : v) as {
      layout?: Node | null;
      fronts?: Record<string, string>;
      sizes?: Record<string, number[]>;
      homes?: Record<string, Target>;
      floating?: string[];
    };
    // a panel MOGA no longer has leaves the layout, and its place goes with it, so no empty place is left behind
    const gone = (id: string) => RETIRED.includes(id);
    if (l.layout !== undefined) layout.set(tidy(fold(RETIRED.reduce(without, l.layout))));
    if (l.fronts)
      fronts.set(
        Object.fromEntries(
          Object.entries(l.fronts)
            .filter(([, id]) => !gone(id))
            .map(([s, id]) => [s, folded(id)]),
        ),
      );
    if (l.sizes) sizes.set(l.sizes);
    if (l.homes)
      homes.set(
        Object.fromEntries(
          Object.entries(l.homes)
            .filter(([id, to]) => !gone(id) && !('near' in to && gone(to.near)) && !(id in FOLDED && FOLDED[id]! in l.homes!))
            .map(([id, to]) => [folded(id), 'near' in to ? { ...to, near: folded(to.near) } : to] as const),
        ),
      );
    // the panels another window popped out stay with it
    if (l.floating && !WEB && !borrowed) floating.set([...new Set(l.floating.filter((id) => id !== PREVIEW && !gone(id)).map(folded))]);
  } catch {
    /* an older layout: the default */
  }
}
const save = () => void Storage.setItem(keyOf(), JSON.stringify({ layout: layout(), fronts: fronts(), sizes: sizes(), homes: homes(), floating: floating() }));
/** The whole layout as it is, to put back exactly (a guide's demo that moves panels around, features/guides.ts). */
export type LayoutSnapshot = { layout: Node | null; fronts: Record<string, string>; sizes: Record<string, number[]>; homes: Record<string, Target> };
export const snapshotLayout = (): LayoutSnapshot => ({ layout: layout(), fronts: fronts(), sizes: sizes(), homes: homes() });
export function restoreLayout(s: LayoutSnapshot) {
  batch(() => {
    layout.set(s.layout);
    fronts.set(s.fronts);
    sizes.set(s.sizes);
    homes.set(s.homes);
  });
  save();
}
/** The preset last picked (null once the layout was laid out by hand from one, it is still the one it started as). */
export const preset = signal<Preset>('simple');
void Storage.getItem('moga.preset').then((v) => {
  if (PRESETS.some((p) => p.id === v)) preset.set(v as Preset);
});
/** Lays the window out as a preset: its panels in their places, at their first sizes. */
export function applyPreset(id: Preset) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return;
  preset.set(id);
  void Storage.setItem('moga.preset', id);
  fronts.set({});
  sizes.set({});
  homes.set({});
  floating.set([]);
  layout.set(p.make());
  save();
}
export function setSizes(split: string, s: number[]) {
  sizes.set({ ...sizes(), [split]: s });
  save();
}

// ---------------------------------------------------------------- reading the tree
const stacks = (n: Node | null): Stack[] => (!n ? [] : n.t === 'stack' ? [n] : n.kids.flatMap(stacks));
/** The place a panel is in, if it is shown. */
export const placeOf = (id: string) => stacks(layout()).find((s) => s.tabs.includes(id));
const parentOf = (n: Node | null, child: Node): Split | null => {
  if (!n || n.t === 'stack') return null;
  if (n.kids.includes(child)) return n;
  for (const k of n.kids) {
    const p = parentOf(k, child);
    if (p) return p;
  }
  return null;
};
/** A place's tabs that are registered panels, in its order. */
export const tabsOf = (s: Stack) => s.tabs.map(def).filter((p): p is PanelDef => !!p);
/** The tab showing in a place. */
export const frontOf = (s: Stack) => {
  const ids = tabsOf(s).map((p) => p.id);
  return ids.includes(fronts()[s.id] ?? '') ? fronts()[s.id]! : (ids[0] ?? s.tabs[0]!);
};
/** Shown somewhere: in front of its place or behind another tab. */
export const isShown = (id: string) => !!placeOf(id);
/** Showing: in front of its place, or in a window of its own. */
export const isOpen = (id: string): boolean => {
  if (phone()) {
    // a phone's stage is always at its top (features/phone.tsx) but is no panel: a reply and a change still carry their
    // own before and after. The conversation is a drawer over the sections.
    if (id === PREVIEW) return false;
    if (id === 'chat') return !phonePreviewOpen() && chatOpen();
    return !phonePreviewOpen() && !chatOpen() && phoneSectionId() === id;
  }
  if (floating().includes(id)) return true;
  const s = placeOf(id);
  return !!s && frontOf(s) === id;
};
/** Every place on screen, with the panel showing in it. */
export const shownPlaces = () => stacks(layout()).map((s) => ({ place: s, id: frontOf(s), title: def(frontOf(s))?.title ?? '', icon: def(frontOf(s))?.icon }));
/** Whether a panel can be a tab of the place `near` is in: both draw in a plain panel (the preview draws its own). */
export const canTab = (id: string, near: string) => {
  const s = placeOf(near);
  return !!s && [id, ...s.tabs].every((x) => def(x)?.chrome !== false);
};

// ---------------------------------------------------------------- changing it
/** A part with one kid is that kid; parts in a part of the same axis join it; empty places and parts go. */
function tidy(n: Node | null): Node | null {
  if (!n) return null;
  if (n.t === 'stack') return n.tabs.length ? n : null;
  const kids = n.kids
    .map(tidy)
    .filter((k): k is Node => !!k)
    .flatMap((k) => (k.t === 'split' && k.axis === n.axis ? k.kids : [k]));
  if (!kids.length) return null;
  if (kids.length === 1) return kids[0]!;
  return { ...n, kids };
}
const without = (n: Node | null, id: string): Node | null =>
  !n
    ? null
    : n.t === 'stack'
      ? { ...n, tabs: n.tabs.filter((x) => x !== id) }
      : { ...n, kids: n.kids.map((k) => without(k, id)).filter((k): k is Node => !!k) };

const axisOf = (e: Edge) => (e === 'left' || e === 'right' ? 'row' : 'col');
const first = (e: Edge) => e === 'left' || e === 'top';
function beside(n: Node, id: string, near: string, where: Edge | 'tab', index?: number): Node {
  if (n.t === 'stack') {
    if (!n.tabs.includes(near)) return n;
    if (where === 'tab') {
      const tabs = [...n.tabs];
      tabs.splice(Math.min(index ?? tabs.length, tabs.length), 0, id);
      return { ...n, tabs };
    }
    const fresh = stack(id);
    return { t: 'split', id: uid(), axis: axisOf(where), kids: first(where) ? [fresh, n] : [n, fresh] };
  }
  // beside a part of a split along the same axis: one more part of it, not a split in a split
  const k = n.kids.findIndex((x) => x.t === 'stack' && x.tabs.includes(near));
  if (k >= 0 && where !== 'tab' && n.axis === axisOf(where)) {
    const kids = [...n.kids];
    kids.splice(first(where) ? k : k + 1, 0, stack(id));
    return { ...n, kids };
  }
  return { ...n, kids: n.kids.map((x) => beside(x, id, near, where, index)) };
}
function atEdge(n: Node | null, id: string, e: Edge): Node {
  const fresh = stack(id);
  if (!n) return fresh;
  if (n.t === 'split' && n.axis === axisOf(e)) return { ...n, kids: first(e) ? [fresh, ...n.kids] : [...n.kids, fresh] };
  return { t: 'split', id: uid(), axis: axisOf(e), kids: first(e) ? [fresh, n] : [n, fresh] };
}

/** Where a panel is now, said so it can come back: a tab beside another, or a side of a neighbour. */
function homeOf(id: string): Target | null {
  const s = placeOf(id);
  if (!s) return null;
  const other = s.tabs.find((x) => x !== id);
  if (other) return { near: other, where: 'tab', index: s.tabs.indexOf(id) };
  const parent = parentOf(layout(), s);
  if (!parent) return null;
  const i = parent.kids.indexOf(s);
  const after = parent.kids[i + 1];
  const sib = after ?? parent.kids[i - 1]!;
  const near = stacks(sib)[0]?.tabs[0];
  if (!near) return null;
  if (parent.axis === 'row') return { near, where: after ? 'left' : 'right' };
  return { near, where: after ? 'top' : 'bottom' };
}

function show(s: Stack, id: string) {
  fronts.set({ ...fronts(), [s.id]: id });
}

/** A new place at `index` among a split's parts (a column where columns meet, a row where rows meet). */
const atGap = (n: Node | null, id: string, split: string, index: number): Node | null =>
  !n || n.t === 'stack'
    ? n
    : n.id === split
      ? { ...n, kids: [...n.kids.slice(0, index), stack(id), ...n.kids.slice(index)] }
      : { ...n, kids: n.kids.map((k) => atGap(k, id, split, index)!) };
const NEW = '\u0000new';
const rename = (n: Node | null, from: string, to: string): Node | null =>
  !n ? null : n.t === 'stack' ? { ...n, tabs: n.tabs.map((x) => (x === from ? to : x)) } : { ...n, kids: n.kids.map((k) => rename(k, from, to)!) };

/** Puts a panel where `to` says (taking it from where it was), in front there. */
export function place(id: string, to: Target) {
  if ('split' in to) {
    // marked where it goes first, while that split is still as it was measured; then taken from where it was
    layout.set(tidy(rename(tidy(without(atGap(layout(), NEW, to.split, to.index), id)), NEW, id)));
    const s = placeOf(id);
    if (s) show(s, id);
    save();
    return;
  }
  if ('near' in to && to.near === id) return;
  if ('near' in to && to.where === 'tab' && !canTab(id, to.near)) return;
  let tree = tidy(without(layout(), id));
  if ('edge' in to) tree = atEdge(tree, id, to.edge);
  else if (!tree || !stacks(tree).some((s) => s.tabs.includes(to.near))) tree = atEdge(tree, id, 'left');
  else tree = beside(tree, id, to.near, to.where, 'index' in to ? to.index : undefined);
  layout.set(tidy(tree));
  const s = placeOf(id);
  if (s) show(s, id);
  save();
}

/** Where a panel opens when it has never been anywhere: a side panel as a tab beside the conversation's (feedback
 * a column at the right); a sub panel under the preview; the preview on the right. */
function firstPlace(id: string): Target {
  const p = def(id);
  if (p?.place === 'sub') return isShown(PREVIEW) ? { near: PREVIEW, where: 'bottom' } : { edge: 'bottom' };
  if (id === PREVIEW) return { edge: 'right' };
  const side = stacks(layout()).find((s) => s.tabs.some((x) => def(x)?.place === 'side' && def(x)?.chrome !== false));
  if (side && p?.chrome !== false) return { near: side.tabs[0]!, where: 'tab' };
  return { edge: 'left' };
}

/** Shows a panel: in front of its place, or back where it was, or where it first goes; a popped-out one, its window
 * to the front. */
export function open(id: string) {
  if (phone()) {
    if (id === PREVIEW) openPhonePreview();
    else showSection(id);
    return;
  }
  if (isFloating(id)) return windowOf(id)?.focus();
  const s = placeOf(id);
  if (s) {
    if (frontOf(s) !== id) {
      show(s, id);
      save();
    }
    return;
  }
  const home = homes()[id];
  const ok = home && !('split' in home) && ('edge' in home || (isShown(home.near) && (home.where !== 'tab' || canTab(id, home.near))));
  place(id, ok ? home! : firstPlace(id));
}
/** Takes a panel off screen; it remembers where it was. */
export function hide(id: string) {
  if (isFloating(id)) return dockBack(id, false);
  const home = homeOf(id);
  if (!isShown(id)) return;
  homes.set({ ...homes(), [id]: home ?? { edge: 'left' } });
  layout.set(tidy(without(layout(), id)));
  save();
}
/** A panel asked to show itself while it already shows: the count goes up each time, and the panel flashes once. */
export const flashing = scoped<{ id: string; n: number } | null>(null);
export function flash(id: string) {
  flashing.set({ id, n: (flashing()?.n ?? 0) + 1 });
}
/** The panel the person last asked for from the rail, counted: a panel can answer being asked for (History opens its
 * newest version), where showing at launch asks nothing. */
export const asked = scoped<{ id: string; n: number }>({ id: '', n: 0 });
/** The rail's switch: hidden or behind a tab, it comes to the front; already showing, it flashes where it is (it never
 * hides: that is its header's right-click menu); popped out, its window comes to the front. */
export function reveal(id: string) {
  asked.set({ id, n: asked().n + 1 });
  if (isFloating(id)) return open(id);
  if (isOpen(id)) return flash(id);
  open(id);
}
/** A rail switch pressed (or its Ctrl/⌘ and number): from Settings, back to the panels with this one showing; else
 * `reveal`. */
export function pressSwitch(id: string) {
  if (!settingsOpen()) return reveal(id);
  settingsOpen.set(false);
  open(id);
}
/** Shows a panel, or hides the one showing (Settings' shown/hidden chips). */
export function toggle(id: string) {
  if (isFloating(id)) return open(id);
  if (isOpen(id)) return hide(id);
  open(id);
}
/** Shows a tab of a place (pressing its handle). */
export const bringToFront = open;

// ---------------------------------------------------------------- windows of their own
export const isFloating = (id: string) => floating().includes(id);
/** The window a popped-out panel shows in: one per panel and project window, owned by that window. */
export const windowId = (id: string, w = here()) => (w.win === 'main' ? `panel-${id}` : `panel-${id}@${w.win}`);
const windowOf = (id: string) => Window.get(windowId(id));
/** Whether a panel can pop out: on the desktop, and not the preview (its page is drawn once and kept). */
export const canPopOut = (id: string) => !WEB && id !== PREVIEW && !!def(id);
/** Takes a panel out of the layout into a window of its own; where it was is remembered for docking back. */
export function popOut(id: string) {
  if (!canPopOut(id)) return;
  if (isFloating(id)) return windowOf(id)?.focus();
  if (isShown(id)) {
    homes.set({ ...homes(), [id]: homeOf(id) ?? firstPlace(id) });
    layout.set(tidy(without(layout(), id)));
  }
  floating.set([...floating(), id]);
  save();
}
/** Closes a popped-out panel's window; `show`: it goes back where it was in the layout (else it stays hidden). */
export function dockBack(id: string, show = true) {
  if (!isFloating(id)) return;
  floating.set(floating().filter((x) => x !== id));
  save();
  if (show) open(id);
}

// the names the rest of the app uses
export const toggleSub = toggle;
export const openSide = open;
export const subs = scopedComputed(() => Object.fromEntries(panels().map((p) => [p.id, isShown(p.id) || isFloating(p.id)])) as Record<string, boolean>);

/** A panel being dragged by its handle, where the pointer is, and where it would land (drawn, with what happens). */
export const draggingPanel = scoped<string | null>(null);
export const dragAt = scoped<{ x: number; y: number } | null>(null);
/** A preview tab being dragged along its strip to another spot: its icon and title, for the chip under the pointer. */
export const draggingTab = scoped<{ icon: IconName; title: string } | null>(null);
/** The active resize handle belongs to this window. The preview keeps its bake scale while a panel, tab or edge is held. */
export const resizing = scoped<string | null>(null);
export const layoutDragging = () => !!resizing() || !!draggingPanel() || !!draggingTab();
/** Where a drag lands: a panel's target, its switch's spot on the rail (`rail`), or (with neither) a spot in the
 * preview's tab strip. */
export type Drop = {
  to?: Target;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  bar?: { x: number; y: number; w: number; h: number };
  header?: string;
  /** On the rail: the spot among its other switches. */
  rail?: number;
  /** On the rail's logo: letting go closes the panel (as its menu's 关闭 does). */
  hide?: boolean;
};
export const dropAt = scoped<Drop | null>(null);
