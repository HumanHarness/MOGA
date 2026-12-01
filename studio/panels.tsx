// Panels are registered, not hard-wired: MOGA's own (conversation, library, settings, timeline) and a project's
// plugins (plugins/<id>/plugin.json, an HTML page) go through the same registry, and a plugin with a built-in's id
// replaces it. The Control Rail on the left switches side panels; the preview's header switches its sub panels.
//   side  shown one at a time in the column between the rail and the preview; its rail switch toggles it
//   sub   stacked under the preview (the timeline is one); switched from the preview's header
import { signal, Storage, type JSX } from 'nsh';
import type { IconName } from './ui/icon';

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

// what is open, kept on this device
export const side = signal<string | null>('chat');
export const subs = signal<Record<string, boolean>>({ timeline: true });
/** A side panel kept open beside the one the rail switches (the library beside the conversation, say). */
export const pinned = signal<string | null>(null);
void Storage.getItem('moga.layout').then((v) => {
  if (!v) return;
  const l = JSON.parse(v) as { side?: string | null; subs?: Record<string, boolean>; pinned?: string | null };
  if (l.side !== undefined) side.set(l.side);
  if (l.subs) subs.set(l.subs);
  if (l.pinned !== undefined) pinned.set(l.pinned);
});
const save = () => void Storage.setItem('moga.layout', JSON.stringify({ side: side(), subs: subs(), pinned: pinned() }));

/** Keeps a side panel open beside the others (and frees the rail's column for another), or lets it go again. */
export function togglePin(id: string) {
  if (pinned() === id) {
    pinned.set(null);
    side.set(id);
  } else {
    pinned.set(id);
    if (side() === id) side.set(null);
  }
  save();
}

/** Shows a side panel, or hides the column when it is the one already shown. */
export function toggleSide(id: string) {
  // the pinned one stays where it is: its switch lets it go
  if (pinned() === id) return togglePin(id);
  side.set(side() === id ? null : id);
  save();
}
export function openSide(id: string) {
  if (pinned() === id) return;
  side.set(id);
  save();
}
export function toggleSub(id: string) {
  subs.set({ ...subs(), [id]: !subs()[id] });
  save();
}
