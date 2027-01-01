import { perScope } from '../scope';
import type { InPage } from '../../core/page-parts.ts';
import type { CompareView, Region } from '../api';

export type Tab = {
  origin?: string;
  /** Known identity failure. Follow only moves after this history version. Null until known. */
  unverifiedSince?: string | null;
  /** tsx: a composition written in TSX, by its file (compositions/<name>.tsx), read and edited by its layers' nodes. */
  kind: 'reference' | 'media' | 'doc' | 'market' | 'tsx';
  /** A doc tab: "<kind>:<name>" of what it shows as text (a rule, a skill, a code file); a layer's tab, layer:<composition>#<scene>#<layer>, plays the element. */
  name: string;
  /** A tsx tab's: the one element of the file it shows alone (features/alone.ts), by its id. */
  only?: string;
  /** Its compare mode: the change it shows before and after (features/review.tsx openCompare), until the compare bar's ✕. */
  compare?: CompareView;
  market?: { kind: string; name: string; title: string }; // the market preview tab's Hub item (features/market-preview.tsx)
};

// ---- what a person points at: a selection on the timeline, or a circled region of a frame
export type Selection = {
  label: string;
  scene?: string;
  track?: string;
  layer?: string;
  t?: number;
  from?: number;
  to?: number;
  region?: Region;
  /** The region as drawn from where the drag began (a box's corners, or the lasso), in composition pixels; `region`: its box. */
  path?: [number, number][];
  layers?: string[];
  /** The code layers a region that picks nothing lies on: said with it, and not picked, so a drag there circles again. */
  codeLayers?: string[];
  /** What those pages draw in the region at `t`, as they said (page-pick.ts), and where each part is on the frame. */
  pageParts?: { t: number; in: { inPage: InPage; at: Region[] }[] };
  /** The elements a person added to a circled region (true) or took out of it (false): so they stay when what the region
   * holds is read again. */
  byHand?: Record<string, boolean>;
  /** Where a picked component is drawn, in composition pixels: the outline on the preview (several: around them all). */
  box?: Region;
  /** Several components picked together (shift-click): where each is drawn. */
  boxes?: Record<string, Region>;
  /** The elements picked, each in its own scene: a shift-click or a brush on the timeline can take them from several
   * tracks and scenes. The preview outlines each where it is drawn on the frame shown. */
  picks?: ElementPick[];
} & ({ scope: 'layer'; layer: string } | { scope: 'composition' | 'range' | 'frame' });
/** The moment a region's page parts are read at: where its stretch starts. */
export const pagesAt = (s: Pick<Selection, 't' | 'from'>) => s.from ?? s.t ?? 0;
/** What the pages under a region draw there, as a note or a quote keeps it. */
export const pagesOf = (s: Pick<Selection, 'region' | 'codeLayers' | 'pageParts' | 't' | 'from'>): { inPage?: InPage[] } =>
  s.region && s.codeLayers?.length && s.pageParts?.in.length && s.pageParts.t === pagesAt(s) ? { inPage: s.pageParts.in.map((p) => p.inPage) } : {};
/** Whether what is picked is parts of pages, clicked one by one: a circled region keeps how it was drawn (`path`). */
export const partsPicked = (s: Selection | null | undefined) => !!(s?.region && !s.path && s.codeLayers?.length && s.pageParts?.in.length);
/** One element on the timeline: a layer in a scene (the same layer name can be in several scenes). */
export type ElementPick = { scene: string; layer: string };

// each tab keeps where its playhead was and what was selected in it
export const views = perScope(() => new Map<string, { playhead: number; selection: Selection | null }>());
/** What a tab shows as the ids tests and the guide find it by say it: its name, with the element it shows alone. */
export const tabShows = (t: Pick<Tab, 'name' | 'only'>) => t.name + (t.only ? '#' + t.only : '');
export const keyOf = (t: Pick<Tab, 'kind' | 'name' | 'only'>) => `${t.kind}:${tabShows(t)}`;
export function moveTabView(from: Tab, to: Tab) {
  const saved = views().get(keyOf(from));
  if (saved) {
    views().delete(keyOf(from));
    views().set(keyOf(to), saved);
  }
}
