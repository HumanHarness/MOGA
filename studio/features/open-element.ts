// An element opened from somewhere else than the preview (a row of the palette, a chip in the conversation): its
// composition in a preview tab (added when it is not one), the preview shown, then, once that composition's timeline is
// in, the element picked as a click on it in the preview picks it, and the playhead taken into its stretch (or, for a
// composition opened alone, to the moment asked for). It is looked at as it is now: a tab in compare mode leaves it.
import { untracked } from 'nsh';
import { ownId } from '../../core/element-search.ts';
import { rpc, timelineOf, type Timeline } from '../api';
import { active, activeTab, composition, openTab, playhead, shownComposition, tabs, timeline, tsxOpen } from '../store';
import { openSide, PREVIEW } from '../panels';
import { here, scoped, scopeEffect } from '../scope';
import { timelineName } from './history-list';
import { layerFocus } from './layer-focus';
import { openComposition } from './open-composition';
import { pickLayer, pickMany, seek } from './feedback';
import { layersPick } from './tsx-pick';
import { whenTsxReady } from './tsx-open';
import { pickTsx } from './tsx-picked';

/** How far into an element's stretch the playhead lands: at its very start it is often still coming in (behind a
 * transition, or not drawn yet), so the outline would sit on what was there before. */
const LAND_S = 0.5;

export type Opened = {
  composition: string;
  /** Its id (or its name, as an operation may name it); none opens the composition alone, at `t` when given. */
  id?: string;
  /** A moment to show (seconds on the composition's clock): where the playhead goes, with or without an element. */
  t?: number;
  /** More elements to pick with it (an edit that changed several). */
  also?: string[];
  /** The nested composition it is in, when it is in one. */
  in?: string;
  /** The file it is written in, when that is a component the composition places: it is picked in that file's tab. */
  file?: string;
  /** 'always': the playhead goes into its stretch; 'outside': only when it is not already there; 'start': to the very
   * moment it starts (follow mode plays a change from there). */
  seek?: 'always' | 'outside' | 'start';
  /** Opens without showing the preview (follow mode follows only while it is on screen). */
  quiet?: boolean;
  /** Once it is picked. */
  done?: () => void;
};

/** An element chosen in a composition whose timeline is still on its way: picked once it is in. */
const pending = scoped<Opened | null>(null);
/** The timeline a composition in TSX was asked for to land `el` in: its tab reads the file's tree and holds no timeline. */
const asked = scoped<{ el: Opened; timeline: Timeline } | null>(null);

/** An element of a component a composition places, picked in that component's file. */
function openPart(el: Opened, file: string, layer: string) {
  openTab({ kind: 'tsx', name: file });
  if (!el.quiet) openSide(PREVIEW);
  whenTsxReady(file, () => {
    pickLayer('', layer);
    pickTsx({ kind: 'layer', layer });
    el.done?.();
  });
}

export function openElement(el: Opened) {
  if (el.file && el.id !== undefined) return openPart(el, el.file, ownId({ id: el.id, file: el.file }));
  const w = here();
  openComposition(el.composition);
  pending.set(el);
  asked.set(null);
  if (activeTab()?.kind === 'tsx')
    void rpc('timeline', { composition: el.composition }, w).then(
      (timeline) => w.run(() => pending() === el && asked.set({ el, timeline: timelineOf(timeline) })),
      () => w.run(() => pending() === el && pending.set(null)),
    );
  if (tabs()[active()]?.compare) tabs.set(tabs().map((x, k) => (k === active() ? { ...x, compare: undefined } : x)));
  if (!el.quiet) openSide(PREVIEW);
}

scopeEffect(() => {
  const el = pending();
  const tl = asked()?.timeline ?? timeline();
  const focus = layerFocus();
  if (!el) return;
  // another composition brought to the front first: the pick is let go, not kept to jump on the way back
  if (shownComposition() !== el.composition) return untracked(() => pending.set(null));
  if (!tl || timelineName(tl) !== el.composition) return;
  // the layers a pick names are the open file's
  if (asked() && tsxOpen()?.path !== activeTab()?.name) return;
  untracked(() => {
    if (el.id === undefined) {
      pending.set(null);
      if (el.t !== undefined) seek(Math.min(el.t, tl.duration));
      return el.done?.();
    }
    const all = [
      ...tl.tracks.flatMap((t) => t.parts),
      ...(tl.compositions ?? []).map((g) => ({ layer: g.id, name: g.id, parent: g.parent ?? '', scene: g.parent ?? '', start: g.start, end: g.end })),
    ];
    const partOf = (id: string) => {
      const parts = all.filter((x) => x.layer === id || x.name === id);
      return parts.find((x) => !el.in || x.scene === el.in) ?? parts[0];
    };
    const part = partOf(el.id);
    if (!part) {
      pending.set(null);
      if (el.t !== undefined) seek(Math.min(el.t, tl.duration));
      return el.done?.();
    }
    const parent = part.parent ?? part.scene;
    // a composition in TSX picks inside its groups where it is; one by name opens the group's own tab
    if (parent && composition() && focus?.layer !== parent) {
      const group = tl.compositions?.find((g) => g.id === parent);
      if (group) {
        openTab({ kind: 'doc', name: `layer:${el.composition}#${group.parent ?? ''}#${parent}` });
        return;
      }
    }
    pending.set(null);
    const t = playhead();
    if (el.t !== undefined) seek(Math.min(el.t, tl.duration));
    else if (el.seek === 'start') seek(part.start);
    else if (el.seek !== 'outside' || t < part.start || t >= part.end) seek(part.start + Math.min(LAND_S, (part.end - part.start) / 2));
    const more = (el.also ?? []).map(partOf).filter((p) => !!p && (p.parent ?? p.scene) === parent && p.layer !== part.layer);
    if (more.length) pickMany([part, ...more].map((p) => ({ scene: p!.scene, layer: p!.layer })));
    else pickLayer(part.scene, part.layer);
    if (asked()) pickTsx(more.length ? layersPick([part, ...more].map((p) => p!.layer)) : { kind: 'layer', layer: part.layer });
    el.done?.();
  });
});
