// Panels are registered, not hard-wired: MOGA's own (conversation, library, settings, timeline) and a project's
// plugins (plugins/<id>/plugin.json, an HTML page) go through the same registry, and a plugin with a built-in's id
// replaces it. Each panel sits in a dock around the preview, and a person moves it by dragging its header:
//   left    the column between the rail and the preview (side panels start here)
//   right   a column on the far side of the preview
//   bottom  under the preview (sub panels, the timeline, start here)
// A panel dropped on another's header joins it: the two share one place as tabs in that header (as an editor's).
// The rail's switch shows or hides a panel; in a dock, showing one hides the other unpinned one there, so a column
// holds one panel plus the ones pinned to stay beside it.
import { computed, signal, Storage, type JSX } from 'nsh';
import type { IconName } from './ui/icon';

export type Dock = 'left' | 'right' | 'bottom';
export type PanelDef = {
  id: string;
  title: string;
  icon: IconName;
  place: 'side' | 'sub';
  /** Order on the rail or in the preview's header; lower first. */
  order: number;
  render: () => JSX.Element;
  /** Where it comes from: MOGA itself, or a project plugin. */
  source?: 'moga' | 'plugin';
  /** Rail only: pinned to the bottom (settings). */
  bottom?: boolean;
  /** false: render draws its own Panel and header (the timeline, whose header holds its actions). */
  chrome?: boolean;
};

export const panels = signal<PanelDef[]>([]);

/** Adds a panel, or replaces the one with the same id. */
export function registerPanel(def: PanelDef) {
  panels.update((all) => [...all.filter((p) => p.id !== def.id), { source: 'moga' as const, ...def }].sort((a, b) => a.order - b.order));
}
export function unregisterPanel(id: string) {
  panels.update((all) => all.filter((p) => p.id !== id));
}

// what is open and where, kept on this device
const shown = signal<Record<string, boolean>>({ chat: true, timeline: true });
/** Panels kept open beside the others in their dock (the library beside the conversation, say). */
const pins = signal<string[]>([]);
/** Where a person moved a panel; the others are in their place's dock. */
const moved = signal<Record<string, Dock>>({});
/** A panel sharing another's place as a tab there: guest id → the host whose place it is. */
const tabbed = signal<Record<string, string>>({});
/** The tab showing in each shared place: host id → member id. */
const front = signal<Record<string, string>>({});
/** A panel stacked above or below another in that one's place (a vertical split): member id → where. */
const split = signal<Record<string, { host: string; side: 'above' | 'below' }>>({});
void Storage.getItem('moga.layout').then((v) => {
  if (!v) return;
  try {
    const l = JSON.parse(v) as {
      shown?: Record<string, boolean>;
      pins?: string[];
      moved?: Record<string, Dock>;
      tabbed?: Record<string, string>;
      front?: Record<string, string>;
      split?: Record<string, { host: string; side: 'above' | 'below' }>;
    };
    if (l.shown) shown.set(l.shown);
    if (l.pins) pins.set(l.pins);
    if (l.moved) moved.set(l.moved);
    if (l.tabbed) tabbed.set(l.tabbed);
    if (l.front) front.set(l.front);
    if (l.split) split.set(l.split);
  } catch {
    /* an older layout: the defaults */
  }
});
const save = () =>
  void Storage.setItem('moga.layout', JSON.stringify({ shown: shown(), pins: pins(), moved: moved(), tabbed: tabbed(), front: front(), split: split() }));

/** The host whose place a panel is in: itself, unless it is a tab in another's. */
export const hostOf = (id: string) => tabbed()[id] ?? id;
/** The panels sharing a host's place, the host first. */
export const stackOf = (host: string) => [...panels().filter((p) => p.id === host), ...panels().filter((p) => tabbed()[p.id] === host)];
/** The tab showing in a host's place. */
export const frontOf = (host: string) => {
  const ids = stackOf(host).map((p) => p.id);
  return ids.includes(front()[host] ?? '') ? front()[host]! : host;
};
/** Shows a tab of a shared place. */
export function bringToFront(id: string) {
  front.set({ ...front(), [hostOf(id)]: id });
  save();
}
/** Whether a panel can go into another's place: both draw in a plain panel (the timeline draws its own). */
export const canTab = (id: string, onto: string) =>
  hostOf(id) !== hostOf(onto) && [id, hostOf(onto)].every((x) => panels().find((p) => p.id === x)?.chrome !== false);
/** Puts a panel (and any tabs it had) into another's place, as the tab showing there. */
export function joinTab(id: string, onto: string) {
  const host = hostOf(onto);
  if (!canTab(id, onto)) return;
  leaveSplit(id);
  const next = { ...tabbed() };
  for (const [g, h] of Object.entries(next)) if (h === id) next[g] = host;
  next[id] = host;
  delete next[host];
  tabbed.set(next);
  pins.set(pins().filter((x) => x !== id));
  front.set({ ...front(), [host]: id });
  shown.set({ ...shown(), [host]: true, [id]: true });
  save();
}
/** The place a panel's column slot belongs to: the panel a split member is stacked on, else its tab host. */
const slotOf = (id: string) => split()[hostOf(id)]?.host ?? hostOf(id);
/** The panels stacked above and below a place, showing. */
export const splitOf = (host: string, side: 'above' | 'below') =>
  panels().filter((p) => split()[p.id]?.host === host && split()[p.id]!.side === side && shown()[p.id]);
/** Stacks a panel above or below another, sharing that one's place top and bottom. */
export function splitWith(id: string, onto: string, side: 'above' | 'below') {
  const host = slotOf(onto);
  if (host === id || hostOf(onto) === hostOf(id)) return;
  leaveTab(id);
  const next = { ...split() };
  for (const [m, w] of Object.entries(next)) if (w.host === id) next[m] = { ...w, host };
  next[id] = { host, side };
  delete next[host];
  split.set(next);
  pins.set(pins().filter((x) => x !== id));
  shown.set({ ...shown(), [host]: true, [id]: true });
  save();
}
function leaveSplit(id: string) {
  if (!split()[id]) return;
  const next = { ...split() };
  delete next[id];
  split.set(next);
}
/** Takes a panel out of a shared place, back to a place of its own. */
function leaveTab(id: string) {
  const host = tabbed()[id];
  if (!host) return;
  const next = { ...tabbed() };
  delete next[id];
  tabbed.set(next);
  if (front()[host] === id) front.set({ ...front(), [host]: host });
}

export const dockOf = (p: PanelDef): Dock => moved()[p.id] ?? (p.place === 'side' ? 'left' : 'bottom');
/** The preview is a panel too, shown unless hidden; the others are hidden until opened. */
export const PREVIEW = 'preview';
export const isOpen = (id: string): boolean =>
  id === PREVIEW
    ? shown()[id] !== false
    : tabbed()[id]
      ? isOpen(tabbed()[id]!) && frontOf(tabbed()[id]!) === id
      : split()[id]
        ? !!shown()[id] && isOpen(split()[id]!.host)
        : !!shown()[id];
export const isPinned = (id: string) => pins().includes(id);
/** The open panels of a dock, pinned ones first, in rail order. */
export const inDock = (d: Dock) =>
  panels()
    .filter((p) => dockOf(p) === d && shown()[p.id] && !tabbed()[p.id] && !split()[p.id])
    .sort((a, b) => Number(isPinned(b.id)) - Number(isPinned(a.id)));

/** The panels with a place on screen now (each shared place by its host). */
export const shownPlaces = () => (['left', 'right', 'bottom'] as Dock[]).flatMap((d) => inDock(d));

/** Shows a panel (hiding the other unpinned one in its dock), or hides it when it is showing. */
export function toggle(id: string) {
  if (isOpen(id)) return hide(id);
  open(id);
}
export function open(id: string) {
  // a tab: show its place, with it in front
  if (tabbed()[id]) {
    front.set({ ...front(), [tabbed()[id]!]: id });
    id = tabbed()[id]!;
  }
  // stacked on another: show that place too
  if (split()[id]) {
    shown.set({ ...shown(), [id]: true });
    id = split()[id]!.host;
  }
  const p = panels().find((x) => x.id === id);
  const next = { ...shown(), [id]: true };
  // a side column holds one panel and its pinned ones; the bottom stacks every sub panel that is on
  if (p && dockOf(p) !== 'bottom') for (const q of panels()) if (q.id !== id && dockOf(q) === dockOf(p) && !isPinned(q.id)) next[q.id] = false;
  shown.set(next);
  save();
}
export function hide(id: string) {
  // a tab hides with its whole place
  id = hostOf(id);
  shown.set({ ...shown(), [id]: false });
  pins.set(pins().filter((x) => x !== id));
  save();
}
/** Keeps a panel open beside the others in its dock, or lets it go again. */
export function togglePin(id: string) {
  pins.set(isPinned(id) ? pins().filter((x) => x !== id) : [...pins(), id]);
  if (!shown()[id]) shown.set({ ...shown(), [id]: true });
  save();
}
/** Moves a panel to another dock, open there. */
export function moveTo(id: string, d: Dock) {
  leaveTab(id);
  leaveSplit(id);
  moved.set({ ...moved(), [id]: d });
  // it joins the panels there rather than replacing them
  if (!pins().includes(id) && inDock(d).some((p) => p.id !== id && dockOf(p) !== 'bottom')) pins.set([...pins(), id]);
  shown.set({ ...shown(), [id]: true });
  save();
}

// the names the rest of the Studio uses
export const toggleSide = toggle;
export const toggleSub = toggle;
export const openSide = open;
export const subs = computed(() => shown());

/** A panel being dragged by its header, and the dock the pointer is over. */
export const draggingPanel = signal<string | null>(null);
export const dropDock = signal<Dock | null>(null);
/** The panel whose header the dragged one is over: dropped there, they share its place as tabs. */
export const dropOnto = signal<string | null>(null);
/** The place whose body the dragged panel is over, and which half: dropped there, it is stacked above or below. */
export const dropSplit = signal<{ id: string; side: 'above' | 'below'; x: number; y: number; w: number; h: number } | null>(null);
/** Where the pointer is while a panel is dragged, in the window. */
export const dragAt = signal<{ x: number; y: number } | null>(null);
