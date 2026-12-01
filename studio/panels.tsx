// Panels are registered, not hard-wired: MOGA's own (conversation, library, settings, timeline) and a project's
// plugins (plugins/<id>/plugin.json, an HTML page) go through the same registry, and a plugin with a built-in's id
// replaces it. Each panel sits in a dock around the preview, and a person moves it by dragging its header:
//   left    the column between the rail and the preview (side panels start here)
//   right   a column on the far side of the preview
//   bottom  under the preview (sub panels, the timeline, start here)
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
void Storage.getItem('moga.layout').then((v) => {
  if (!v) return;
  try {
    const l = JSON.parse(v) as { shown?: Record<string, boolean>; pins?: string[]; moved?: Record<string, Dock> };
    if (l.shown) shown.set(l.shown);
    if (l.pins) pins.set(l.pins);
    if (l.moved) moved.set(l.moved);
  } catch {
    /* an older layout: the defaults */
  }
});
const save = () => void Storage.setItem('moga.layout', JSON.stringify({ shown: shown(), pins: pins(), moved: moved() }));

export const dockOf = (p: PanelDef): Dock => moved()[p.id] ?? (p.place === 'side' ? 'left' : 'bottom');
/** The preview is a panel too, shown unless hidden; the others are hidden until opened. */
export const PREVIEW = 'preview';
export const isOpen = (id: string) => (id === PREVIEW ? shown()[id] !== false : !!shown()[id]);
export const isPinned = (id: string) => pins().includes(id);
/** The open panels of a dock, pinned ones first, in rail order. */
export const inDock = (d: Dock) =>
  panels()
    .filter((p) => dockOf(p) === d && shown()[p.id])
    .sort((a, b) => Number(isPinned(b.id)) - Number(isPinned(a.id)));

/** Shows a panel (hiding the other unpinned one in its dock), or hides it when it is showing. */
export function toggle(id: string) {
  if (isOpen(id)) return hide(id);
  open(id);
}
export function open(id: string) {
  const p = panels().find((x) => x.id === id);
  const next = { ...shown(), [id]: true };
  // a side column holds one panel and its pinned ones; the bottom stacks every sub panel that is on
  if (p && dockOf(p) !== 'bottom') for (const q of panels()) if (q.id !== id && dockOf(q) === dockOf(p) && !isPinned(q.id)) next[q.id] = false;
  shown.set(next);
  save();
}
export function hide(id: string) {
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
/** Where the pointer is while a panel is dragged, in the window. */
export const dragAt = signal<{ x: number; y: number } | null>(null);
