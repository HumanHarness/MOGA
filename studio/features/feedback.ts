// Feedback on what a person points at: a component picked on the preview, a block or lane on the timeline, a circled
// region. One selection, the stretch of time it is about (set by dragging the range on the ruler while the preview
// follows), and what the person says about it: a comment, or good or bad.
import { pagesOf, partsPicked } from './tab-views';
import { keyOf, keysInput } from './key-pick';
import { keyPicked } from './key-picked';
import { keyParams, loadPicked, rows, clipOf } from './timeline-rows';
import { track } from './consent';
import { askShare } from './feedback-share';
import { batch, untracked } from 'nsh';
import { togglesOne, type Held } from '../ui/held';
import type { RpcInput } from '../../core/operation-rpc.ts';
import { rpc, type Ref, type Region } from '../api';
import {
  active,
  duration,
  extras,
  mediaFile,
  mention,
  noteComposition,
  noteOn,
  playhead,
  playing,
  quote,
  refer,
  reference,
  refresh,
  selection,
  sendSaid,
  shownNotes,
  timeline,
  type ElementPick,
  type Rating,
  type Selection,
} from '../store';
import { frameRate } from './frame-rate';
import { circledText } from './describe';
import { addNote } from '../notes';
import { isSound } from './tab-look';
import { changeLook, hiddenLayers, hiddenPicks, solo, soloLayers, alonePicks } from './visibility';
export { hiddenPicks, solo, alonePicks };
import { t as tr } from 'nsh/i18n';
import { here, perScope, scoped, scopedComputed, scopedLinked, scopeEffect } from '../scope';
import { layerName } from './labels';
import { aloneLook, aloneSpan } from './alone';
import { carryNodePick, pickedNode } from './node-pick';
import { pickedNodes } from './graph-select';

/** The note open on the timeline, under its lane. */
export const noteFocused = scoped<string | null>(null);
/** The first note of a batch was just kept: 交给 Agent says it went to no agent yet (hand-feedback.tsx). */
export const keptFirst = scoped(false);
/** How long those words stay. */
const KEPT_SAID = 10_000;
const keptTimer = perScope(() => ({ id: undefined as ReturnType<typeof setTimeout> | undefined }));
function sayKept(first: boolean) {
  const s = here();
  keptFirst.set(first);
  clearTimeout(keptTimer().id);
  if (first) keptTimer().id = setTimeout(() => s.run(() => keptFirst.set(false)), KEPT_SAID);
}

/** The sound the tab in front shows (its path under media/), '' for anything else: it plays on the play bar as a video
 * does (sound-frame.tsx). */
export const soundTab = () => {
  const p = mediaFile();
  return p && isSound(p) ? p : '';
};
/** Whether the tab in front is a library item with no time of its own (a picture, a text): its notes have no moment,
 * only a circled part of a picture. */
export const timeless = () => !!noteOn() && !timeline() && !soundTab();
/** How long the clock a comment's time is on runs: the film's (a composition in TSX has no timeline response; its own
 * `duration` says), a reference video's or a sound's. */
export const clockEnd = () => duration();
/** A seek can pause at exactly the last sampled playhead in the same batch. */
export const seekCount = scoped(0);
export const seek = (t: number) => {
  if (untracked(playing)) seekCount.set(untracked(seekCount) + 1);
  playing.set(false);
  playhead.set(Math.max(0, t));
};
/** Counts each time playing starts over from the playhead without stopping (Home while playing): the play effect
 * (preview-stage.ts) reads it, so whatever plays (the stage, a reference video, a sound, the compare clock) plays on
 * from where the playhead now is. */
export const playFrom = scoped(0);
/** Back to the start (Home): paused, the playhead moves there; playing, it plays on from there, as a video player does. */
export const rewind = () =>
  batch(() => {
    playhead.set(0);
    if (untracked(playing)) playFrom.set(untracked(playFrom) + 1);
  });

const secs = (a: number, b: number) => (b > a ? `${a.toFixed(2)} – ${b.toFixed(2)} s` : `${a.toFixed(2)} s`);

// ---- choosing: every way of pointing ends in a Selection with the stretch it covers
/** The moment a new pick is about: the frame it was picked on. Dragging the toolbar's range bar makes it a stretch. */
const pickedAt = () => {
  const t = +untracked(playhead).toFixed(3);
  return { from: t, to: t };
};

export function pickLayer(scene: string, layer: string, box?: Region) {
  selection.set({
    scope: 'layer',
    scene,
    layer,
    ...pickedAt(),
    ...(box ? { box } : {}),
    picks: [{ scene, layer }],
    label: tr('pick.layer', { name: layer }),
  });
  loadPicked(untracked(selection));
}
// element ids are unique in a composition, so an element is the same pick whichever scene the press named it in
const samePick = (a: ElementPick, b: ElementPick) => a.layer === b.layer;
/** What is picked now that an added pick builds on. */
export const pickedHere = () => elementsOf(untracked(selection));
/** The elements a selection picks: its own list, or its layers in its scene. */
export function picksOf(s: Selection | null | undefined): ElementPick[] {
  if (!s) return [];
  if (s.picks) return s.picks;
  if (!s.scene || (s.scope !== 'layer' && s.scope !== 'frame')) return [];
  return (s.layers ?? (s.layer ? [s.layer] : [])).map((layer) => ({ scene: s.scene!, layer }));
}
/** Several elements picked together, from any tracks and scenes. Like one element, they are about the frame they were
 * picked on until the toolbar's range bar is dragged into a stretch. */
export function pickMany(picks: ElementPick[], boxes: Record<string, Region> = {}) {
  if (!picks.length) return selection.set(null);
  if (picks.length === 1) return pickLayer(picks[0]!.scene, picks[0]!.layer, boxes[picks[0]!.layer]);
  const layers = [...new Set(picks.map((k) => k.layer))];
  const kept = Object.fromEntries(Object.entries(boxes).filter(([l]) => layers.includes(l)));
  const all = Object.values(kept);
  const x = Math.min(...all.map((b) => b.x)),
    y = Math.min(...all.map((b) => b.y));
  selection.set({
    scope: 'layer',
    scene: picks[0]!.scene,
    layer: layers[0],
    layers,
    picks,
    ...pickedAt(),
    ...(all.length ? { box: { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y }, boxes: kept } : {}),
    label: tr('pick.layer', { name: layers.join(tr('common.list_sep')) }),
  });
  loadPicked(untracked(selection));
}
/** The elements a selection names, each in its scene: its picks, or the elements a circled region or a frame holds
 * (found in the timeline shown when the region named no scene). What the frame, the element list and the nearby chips
 * all show as picked. */
export function elementsOf(s: Selection | null | undefined): ElementPick[] {
  const picks = picksOf(s);
  if (picks.length || !s) return picks;
  return (s.layers ?? (s.layer ? [s.layer] : [])).map((layer) => ({ scene: s.scene ?? '', layer }));
}
/**
 * Picking is additive everywhere (docs/decisions/studio.md#selection-model): a press on an element, on the frame, on its
 * row in the element list or on its nearby chip, adds it to what is picked, and a press on one already picked takes it
 * out. A press on nothing lets everything go (and Esc, and the toolbar's ✕). A circled region stays as the elements in it
 * change, until its own ✕ takes it out (said-moment.ts dropRegion), and a stretch the person set is kept.
 */
export function toggleLayer(scene: string, layer: string, box?: Region) {
  const now = untracked(selection);
  // parts of a page picked with another element: the page whole, as the elements are
  if (partsPicked(now)) pickMany(now!.codeLayers!.map((l) => ({ scene: now!.scene ?? '', layer: l })));
  const s = untracked(selection);
  const before = elementsOf(s);
  const one = { scene, layer };
  const adds = !before.some((k) => samePick(k, one));
  const picks = adds ? [...before, one] : before.filter((k) => !samePick(k, one));
  if (s?.scope === 'frame' && s.region) {
    const layers = picks.map((k) => k.layer);
    const label = circledText(s.region, layers);
    selection.set({ ...s, scene: s.scene || scene, layers, codeLayers: undefined, pageParts: undefined, byHand: { ...s.byHand, [layer]: adds }, label });
    return loadPicked(untracked(selection));
  }
  const boxes: Record<string, Region> = { ...(s?.boxes ?? (s?.layer && s.box ? { [s.layer]: s.box } : {})) };
  if (box) boxes[layer] = box;
  pickMany(picks, boxes);
  // a stretch the person dragged out stays as the pick grows or shrinks
  const kept = s && s.from !== undefined && (s.to ?? s.from) > s.from && s.scope !== 'composition';
  const after = untracked(selection);
  if (kept && after) selection.set({ ...after, from: s.from, to: s.to });
}
/** What a circled region holds, with what a person added to it or took out of it by hand. */
export const withByHand = (held: string[], byHand: Record<string, boolean> = {}) => [
  ...held.filter((l) => byHand[l] !== false),
  ...Object.keys(byHand).filter((l) => byHand[l] && !held.includes(l)),
];
/** A pick of one element: alone, or with Ctrl, Command or `additive` added to what is picked. */
export function selectElement(scene: string, layer: string, box?: Region, held?: Held, additive = false) {
  return (togglesOne(held) || additive ? toggleLayer : pickLayer)(scene, layer, box);
}
export function pickComposition() {
  selection.set({
    scope: 'composition',
    from: 0,
    to: clockEnd(),
    label: tr('pick.composition', { name: noteComposition() }),
  });
}

/** The whole frame at the playhead, of whatever the open tab shows: what a comment from the timeline's header is about. */
export function pickFrame(t = playhead()) {
  selection.set({ scope: 'frame', t: +t.toFixed(3), label: tr('scope.frame') });
}
/**
 * What the preview shows, as one whole, at a moment: what 批注 (C) and 引用 (Shift+C) with nothing picked are about
 * ([decision](docs/decisions/studio.md#comment-previewed)). The composition in front, the frame at the playhead; in a
 * layer's tab, that element or nested composition. It is its own thing beside the pick: saying something about it never
 * picks anything, and what is picked stays as it was. `t` (and `to`, a stretch) are on the composition's clock, as every
 * note's; the note records where that falls on the element's own.
 */
export type Subject = {
  t: number;
  to?: number;
  element?: string;
  scene?: string;
  label: string;
  detail: string;
  /** A library item that is not a composition (noteOn, kind:name): the note is on it, whole or at its moment. */
  on?: string;
  /** What has no time of its own (a picture, a text): the note is on it whole, with no moment or stretch. */
  untimed?: boolean;
};
/** What the toolbar is about when not the pick ('批注' on what the tab shows, a tick's note, …): set, it holds until the
 * pick changes, which takes the toolbar back to what is picked. */
export const subject = scopedLinked<Subject | null>(() => (selection(), null));
/** The object the tab in front previews, at the playhead. */
export function previewed(): Subject | null {
  // a composition in TSX is its tab's, by the name its notes go to (store.ts noteComposition)
  const c = untracked(noteComposition);
  if (!c) return itemPreviewed();
  const t = +untracked(playhead).toFixed(3);
  return { t, label: c, detail: tr('scope.composition') };
}
/** What kind of thing an item is, in the words the library uses for it. */
function detailOf(kind: string, name: string): string {
  if (kind === 'reference') return tr('scope.reference');
  if (kind === 'media') return isSound(name) ? tr('library.media.audio') : tr('library.media.image');
  if (kind === 'rule') return tr('library.kind.rule');
  if (kind === 'skill') return tr('library.kind.skill');
  return tr('library.kind.code');
}
/** An item (kind:name) as the toolbar names it: its file name, and its kind in the library's words. */
function itemNamed(on: string) {
  const kind = on.slice(0, on.indexOf(':'));
  const name = on.slice(kind.length + 1);
  return { label: name.split('/').pop() ?? name, detail: detailOf(kind, name) };
}
/** What a comment in a tab that is not a composition's is on: the item, at the playhead where it plays (a
 * reference video, a sound), else whole (a picture, a text). */
function itemPreviewed(): Subject | null {
  const on = untracked(noteOn);
  if (!on) return null;
  const { label, detail } = itemNamed(on);
  if (untracked(timeline)) return { t: +untracked(playhead).toFixed(3), label, detail, on };
  return { t: 0, label, detail, on, untimed: !untracked(soundTab) };
}
/** Whether a good or bad mark can be made in the tab in front: a composition or a reference video (a mark keeps
 * a frame of what it judged); a picture, a sound or a text takes comments only. */
export const markable = () => !!(noteComposition() || reference());
/** 批注 (C): the toolbar about what the preview shows, whole, at the playhead; playing stops, the pick is untouched. */
export function commentOnPreviewed() {
  const p = previewed();
  if (!p) return;
  playing.set(false);
  subject.set(p);
  sayAboutIt();
}
/** 引用 (Shift+C) with nothing picked: what the preview shows, at the playhead, into the composer; not sent. */
export function quotePreviewed() {
  const p = previewed();
  if (!p) return;
  playing.set(false);
  // another library item goes in as itself (a skill, a rule: no moment of a composition to quote)
  if (p.on) {
    const kind = p.on.slice(0, p.on.indexOf(':'));
    if (MENTIONED.has(kind)) mention({ kind: kind as Ref['kind'], id: p.on.slice(kind.length + 1) });
    return;
  }
  quote({ kind: 'moment', composition: noteComposition(), t: p.t, ...(p.element ? { layers: [p.element] } : {}) });
}
/** The items that go into the composer as a mention of themselves (a skill is called with /, not mentioned). */
const MENTIONED = new Set(['reference', 'media', 'rule', 'code']);
/** The subject as a Selection, for a good / bad mark: the frame (or a stretch) of the composition, or the element. */
function markedOf(p: Subject): Selection {
  const to = p.to !== undefined && p.to > p.t ? p.to : undefined;
  if (!p.element) return to !== undefined ? { scope: 'range', from: p.t, to, label: p.label } : { scope: 'frame', t: p.t, label: p.label };
  return { scope: 'layer', scene: p.scene, layer: p.element, from: p.t, to: to ?? p.t, label: p.label };
}

/** The levels around a selection, from the component out to the whole video: the breadcrumb a person climbs. */
/** One level of what the toolbar is about: a moment or stretch, an element, a nested composition, the film, an item. */
type Level = { key: string; label: string; detail: string; active: boolean; go: () => void; element?: string; on?: string; node?: string };
export const levels = scopedComputed((): Level[] => {
  // 批注's subject: its moment (or stretch), then the object, whole
  const about = subject();
  if (about) {
    const ranged = about.to !== undefined && about.to > about.t;
    // a library item that is not a composition: itself, its kind's icon (selection-toolbar.tsx levelLook)
    const whole: Level = { key: 'item', label: about.label, detail: about.detail, active: true, go: () => {}, on: about.on };
    if (about.untimed) return [whole];
    if (about.on)
      return [
        ranged
          ? { key: 'range', label: secs(about.t, about.to!), detail: tr('pick.range'), active: false, go: () => {} }
          : { key: 'frame', label: `${about.t.toFixed(2)} s`, detail: tr('scope.frame'), active: false, go: () => {} },
        whole,
      ];
    return [
      ranged
        ? { key: 'range', label: secs(about.t, about.to!), detail: tr('pick.range'), active: false, go: () => {} }
        : { key: 'frame', label: `${about.t.toFixed(2)} s`, detail: tr('scope.frame'), active: false, go: () => {} },
      {
        key: about.element ? 'layer' : 'composition',
        label: about.label,
        detail: about.detail,
        active: true,
        go: () => {},
        ...(about.element ? { element: about.element } : {}),
      },
    ];
  }
  const s = selection();
  // a node picked in the graph view: its layer › the node, the one thing its 批注 is about (a composition in TSX, which
  // has no timeline rows of its own here)
  const node = pickedNode();
  if (s?.scope === 'layer' && s.layer && node) {
    const label = `${layerName(s.layer)} › ${pickedNodes().join(tr('common.list_sep'))}`;
    return [{ key: 'node', label, detail: tr('pick.node_word'), active: true, go: () => {}, element: s.layer, node }];
  }
  const tl = timeline();
  // a part circled on a picture: the picture, whole (it has no frame or elements around the part)
  const on = noteOn();
  if (s && !tl && on) return [{ key: 'item', ...itemNamed(on), active: true, go: () => {}, on }];
  // a region circled on a code layer: the layer its words will name
  if (s?.codeLayers?.length)
    return [
      {
        key: s.codeLayers.length > 1 ? 'layers' : 'layer',
        label: s.codeLayers.map(layerName).join(tr('common.list_sep')),
        detail: tr('pick.component'),
        active: true,
        go: () => {},
        element: s.codeLayers[0],
      },
    ];
  if (!s || !tl) return [];
  const out: Level[] = [];
  // a frame (not a circled part of one) or a stretch picked on the ruler is its own innermost level
  if (s.scope === 'frame' && !s.region)
    out.push({ key: 'frame', label: `${(s.t ?? playhead()).toFixed(2)} s`, detail: tr('scope.frame'), active: true, go: () => pickFrame(s.t) });
  if (s.scope === 'range') out.push({ key: 'range', label: secs(s.from ?? 0, s.to ?? 0), detail: tr('pick.range'), active: true, go: () => {} });
  // picked elements are about a moment (the frame they were picked on) or the stretch dragged out on the range bar
  if (s.scope === 'layer' && s.from !== undefined) {
    const to = s.to ?? s.from;
    out.push(
      to > s.from
        ? { key: 'pick-range', label: secs(s.from, to), detail: tr('pick.range'), active: false, go: () => {} }
        : { key: 'pick-moment', label: `${s.from.toFixed(2)} s`, detail: tr('scope.frame'), active: false, go: () => {} },
    );
  }
  // several components picked together, or the ones a stretch brushed on the timeline takes: one level naming them
  // all, so a bare stretch and a stretch with elements in it read apart
  const many = s.scope === 'layer' && s.layers && s.layers.length > 1;
  if ((many || s.scope === 'range' || (s.scope === 'frame' && !s.region)) && s.layers?.length)
    out.push({
      key: 'layers',
      label: s.layers.map(layerName).join(tr('common.list_sep')),
      detail: s.layers.length > 1 ? tr('pick.n_components', { n: s.layers.length }) : tr('pick.component'),
      active: !!many,
      go: () => {},
    });
  const layer = s.scope === 'layer' && !(s.layers && s.layers.length > 1) ? s.layer : undefined;
  if (layer && s.scene)
    out.push({
      key: 'layer',
      label: layerName(layer),
      detail: tr('pick.component'),
      active: s.scope === 'layer',
      go: () => pickLayer(s.scene!, layer, s.box),
      element: layer,
    });
  out.push({
    key: 'composition',
    label: tl.composition ?? tl.reference?.split('/').pop() ?? '',
    detail: tl.reference ? tr('scope.reference') : tr('scope.composition'),
    active: s.scope === 'composition',
    go: pickComposition,
  });
  return out;
});

/** The stretch a selection is about: its own, or the playhead's frame. */
export const span = scopedComputed(() => {
  const about = subject();
  if (about) return { from: about.t, to: about.to ?? about.t };
  const s = selection();
  if (s?.from !== undefined) return { from: s.from, to: s.to ?? s.from };
  const t = s?.t ?? playhead();
  return { from: t, to: t };
});
/** Moves one end of the selection's stretch (and the preview with it). */
export function setEnd(end: 'from' | 'to', t: number) {
  const d = clockEnd();
  const v = +Math.max(0, Math.min(d, t)).toFixed(3);
  const cur = span();
  const next = end === 'from' ? { from: Math.min(v, cur.to), to: cur.to } : { from: cur.from, to: Math.max(v, cur.from) };
  setSpan(next.from, next.to, v);
}
/** Sets the selection's stretch to from–to (to = from: a moment) and shows `at` on the preview. */
export function setSpan(from: number, to: number, at = from) {
  const s = selection();
  const d = clockEnd();
  const at0 = (t: number) => +Math.max(0, Math.min(d, t)).toFixed(3);
  const next = { from: at0(from), to: at0(Math.max(from, to)) };
  const ranged = next.to > next.from;
  // 批注's subject stretches over time as a pick does, and stays what it is about
  const about = subject();
  if (about) {
    subject.set({ ...about, t: next.from, ...(ranged ? { to: next.to } : { to: undefined }) });
    return seek(at0(at));
  }
  // a circled region keeps its region as it stretches over time; what is in it then follows (PreviewPane)
  if (s?.scope === 'frame' && s.region) selection.set({ ...s, t: next.from, ...next });
  else if (s && s.scope !== 'frame') {
    const n = { ...s, ...next };
    selection.set(n);
    carryNodePick(s, n);
  } else if (ranged) selection.set({ scope: 'range', ...next, label: tr('pick.range') });
  else selection.set({ scope: 'frame', t: next.from, label: tr('scope.frame') });
  seek(at0(at));
}
/** A frame of the film, the least a stretch may last. */
export const frameLen = () => 1 / frameRate();
/** Whether the feedback has an end: a stretch, not a moment. */
export const hasEnd = () => span().to > span().from;
/** Moves the start: a moment moves whole; a stretch keeps its end, and the start stays a frame before it at least. */
export function moveStart(t: number) {
  const { from, to } = span();
  if (to > from) setSpan(Math.min(t, to - frameLen()), to, t);
  else setSpan(t, t);
}
/** Moves the end, a frame after the start at least (it never meets the start: dropping it is its own ✕). */
export function moveEnd(t: number) {
  const { from } = span();
  const v = Math.max(t, from + frameLen());
  setSpan(from, v, v);
}
/** Gives a moment an end: a second on, no further than its elements' time ends (or the film), a frame on at least. */
export function addEnd() {
  const { from } = span();
  const d = clockEnd();
  const l = life();
  const cap = l && l.end > from + frameLen() ? l.end : d;
  setSpan(from, Math.min(d, Math.max(from + frameLen(), Math.min(from + 1, cap))), from);
}
/** Takes the end away: the feedback is about its start's moment again. */
export function dropEnd() {
  const { from } = span();
  setSpan(from, from);
}
/** The work area (docs/decisions/timeline.md §7.5): the pick's stretch when it has one, null when it is a moment. The same
 * value as the words' start and end, the band on the time ruler and the lanes, what playing loops and what export can
 * take; set by I/O, the range bar under the ruler or a box drawn on the lanes. */
export const workArea = scopedComputed(() => (hasEnd() ? span() : null));
/** The work area given up: a stretch picked alone goes, a pick with one is about the moment it was picked at again. */
export function dropWorkArea() {
  const s = selection();
  if (subject()) return dropEnd();
  if (!s || s.to === undefined || s.to <= (s.from ?? 0)) return;
  if (s.scope === 'range') return selection.set(null);
  const t = +untracked(playhead).toFixed(3);
  selection.set({ ...s, from: t, to: t });
}
/** Elements picked with a stretch of time (a box drawn over the lanes): the elements, from–to their stretch. */
export function pickWithStretch(picks: ElementPick[], from: number, to: number) {
  pickMany(picks);
  if (picks.length) setSpan(from, to, untracked(playhead));
}
/** Only a stretch of time picked, whatever was picked before (the range bar, or Alt and a box on the lanes). */
export function pickStretch(from: number, to: number) {
  if (subject()) return setSpan(from, to, untracked(playhead));
  selection.set(null);
  setSpan(from, to, untracked(playhead));
}
/** When what is picked is on screen: its elements' time in the film, the band a stretch is chosen in. */
export const life = scopedComputed<{ start: number; end: number } | null>(() => {
  const clips = picksOf(selection())
    .map((k) => clipOf(k.layer))
    .filter((c) => !!c);
  return clips.length ? { start: Math.min(...clips.map((c) => c.start)), end: Math.max(...clips.map((c) => c.end)) } : null;
});

// ---- saying something about it
export const writing = scoped<'note' | 'good' | 'bad' | null>(null);
export const draft = scoped('');
const sayInput = perScope(() => ({ now: null as { focus(): void; clear?(): void } | null }));
const reset = () => {
  writing.set(null);
  draft.set('');
  // the toolbar's words are an editor of their own (chips and all): emptied with the draft
  sayInput().now?.clear?.();
};
// a half-written comment belongs to the tab it was started in
scopeEffect(() => {
  active();
  reset();
});

/** What is being said, trimmed. */
const said = () => draft().trim();
/** Marks need words describing the verdict. A plain comment also needs an item to sit on. */
export const canSubmit = scopedComputed(() => {
  const w = writing();
  return !!said() && (w === 'good' || w === 'bad' || !!(noteComposition() || noteOn()));
});

/** The thumbs pick the verdict; picking the chosen one again takes it back to a plain comment. */
export const judge = (v: 'good' | 'bad' | null) => writing.set(v ?? 'note');

function markInput(sel: Selection, verdict: 'good' | 'bad', note: string, rating: Rating): RpcInput<'mark_example'> {
  const said = { verdict, note, ...extras(rating) };
  const video = reference();
  if (video) {
    const from = sel.from ?? sel.t ?? playhead();
    return {
      ...said,
      scope: 'reference',
      reference: video,
      ...(sel.to !== undefined && sel.to > from ? { from: +from.toFixed(3), to: +sel.to.toFixed(3) } : { t: +from.toFixed(3) }),
      region: sel.region,
    };
  }

  const film = noteComposition();
  const element = sel.layer ?? sel.scene;
  const where = {
    region: sel.region,
    ...pagesOf(sel),
    t: sel.t,
    from: sel.from,
    to: sel.to,
    element,
    elements: sel.codeLayers ?? sel.layers,
    track: sel.track,
  };
  if (sel.scope === 'layer') {
    // A whole element needs no stretch. For part of it the library also records its local seconds.
    if (where.from !== undefined) {
      const p = clipOf(sel.layer ?? '');
      if (p && where.from <= p.start + 1e-3 && (where.to ?? where.from) >= p.end - 1e-3) {
        where.from = undefined;
        where.to = undefined;
      }
    }
    return { ...said, ...where, scope: 'element', composition: film, element: sel.layer };
  }
  return { ...said, ...where, scope: sel.scope, composition: film };
}

async function markExample(sel: Selection, verdict: 'good' | 'bad', note: string, rating: Rating = {}) {
  const w = here();
  const e = await rpc('mark_example', markInput(sel, verdict, note, rating), w);
  await w.run(refresh);
  if (rating.quote !== false) w.run(() => refer({ kind: 'example', id: e.id }));
  return e;
}

/** A mark on elements picked on one frame (no stretch dragged out) is about that moment of them. */
const markedAt = (s: Selection): Selection =>
  s.scope === 'layer' && s.from !== undefined && (s.to ?? s.from) <= s.from ? { ...s, t: s.from, from: undefined, to: undefined } : s;
/** What the feedback card's send does with what is said: `note` only saves it (an agent reads it through inbox and
 * list_notes), `quote` also puts it in the chat's composer as a quote, `send` also sends it into the open conversation. */
export type SayMode = 'note' | 'quote' | 'send';
/** Saves what is being said, with what its words @-mention (kind:id), then quotes or sends it as `mode` says (a
 * boolean: send or quote, as the phone's card asks). Gives the note's id. */
export async function submit(mode: SayMode | boolean = 'quote', mentions: string[] = []) {
  const how: SayMode = mode === true ? 'send' : mode === false ? 'quote' : mode;
  const send = how === 'send';
  const w = writing();
  if (!w || !canSubmit()) return;
  const text = said();
  const about = subject();
  const s = about ? markedOf(about) : (selection() ?? { scope: 'frame' as const, t: +playhead().toFixed(3), label: '' });
  const item = !noteComposition();
  const rating = { mentions };
  // a note waits in the batch the person hands an agent at once (hand-feedback.tsx), the built-in one or one of their
  // own over MCP, not one by one as written
  const quoted = how === 'note' ? { ...rating, quote: false as const, held: true } : rating;
  const at = here();
  // read before it is kept
  const first = how === 'note' && !shownNotes().some((n) => n.held);
  // every element picked, or the track, goes with the note: the agent gets each of them as it is now
  const layers = about
    ? []
    : [...new Set([...picksOf(s).map((k) => k.layer), ...(s.scope === 'frame' && !s.region ? (s.layers ?? []) : []), ...(s.codeLayers ?? [])])];
  // keyframes picked on the timeline: the note points at them and its time follows them (feedback.md §3)
  const keys = about ? [] : wordKeys();
  const keyed = keys.length && !selection() ? wordKeyStretch() : null;
  const given =
    w === 'note'
      ? await addNote(
          {
            t: keyed ? keyed.from : span().from,
            ...(keyed ? (keyed.to > keyed.from ? { to: keyed.to } : {}) : span().to > span().from ? { to: span().to } : {}),
            ...(keys.length ? { keys } : {}),
            ...(about?.untimed || (item && timeless()) ? { untimed: true } : {}),
            scene: about ? about.scene : s.scene,
            // a nested composition picked whole: the note is on it, not on the film
            // on an item (an asset, a video): about the item at its moment or in its circled part, not its elements
            ...(item ? {} : { layer: about ? about.element : s.layer }),
            // nodes picked in the graph view: the note is about them too, after their layer
            ...(!item && !about && s.layer && pickedNodes().length ? { nodes: pickedNodes() } : {}),
            ...(!about && s.region ? { region: s.region, ...(item ? {} : pagesOf(s)) } : {}),
            ...(!item && (layers.length > 1 || (layers.length && !s.layer)) ? { layers } : {}),
          },
          text,
          quoted,
        )
      : await markExample(markedAt(s), w, text, quoted);
  track('feedback_after', { after: send ? 'chat' : 'note', mode: how, kind: w === 'note' ? 'comment' : 'mark', verdict: w === 'note' ? 'none' : w });
  await at.run(() => {
    reset();
    // the card stays open on what is picked (or what 批注 is about), ready for the next thing to say about it
    if (selection() || subject()) writing.set('note');
    if (how === 'note') sayKept(first);
    if (send) return sendSaid(text);
  });
  // the first feedback asks once whether to share it with the MOGA team
  askShare(given?.id);
  return given?.id;
}
// a pick no longer opens the words (docs/decisions/feedback.md#pick-toolbar): 批注 in the pick toolbar does. Nothing
// picked any more, the words opened on it close (what was written stays in the draft)
let pickedBefore = false;
scopeEffect(() => {
  const now = !!selection() || keyPicked().size > 0;
  if (pickedBefore && !now && !untracked(subject)) writing.set(null);
  pickedBefore = now;
});

// ---- looking at one component alone: the preview shows only it (each tab its own, visibility.tsx)
/** Whether only what is picked shows on the preview: the one component, or the tracks of several. */
export function isFocused() {
  const l = selection()?.layer;
  if (l) return solo() === l;
  const ts = pickedLayers();
  return ts.length > 0 && alonePicks().length === ts.length && ts.every((t) => alonePicks().includes(t));
}
/** Shows only what is picked, or everything again (F): one component alone, or the tracks several sit on. */
export function toggleFocus() {
  const ts = pickedLayers();
  if (!ts.length) return;
  const l = selection()?.layer;
  const on = !isFocused();
  changeLook(l ? { solo: on ? l : null } : { alone: on ? ts : [] }, on ? tr('menu.preview.solo') : tr('menu.preview.show_all'));
}
/** The selection toolbar's words, given the focus by Enter once something is picked. */
export const setSayInput = (r: ReturnType<typeof sayInput>['now']) => (sayInput().now = r);
export function focusSay() {
  if (!selection() || !sayInput().now) return false;
  sayInput().now!.focus();
  return true;
}
/** Comment on what was just picked: the toolbar shows for the pick a turn later, then its words take the focus. */
export function sayAboutIt() {
  // the keyframes picked when the words open are what they are about, even once another press lets them go
  wordKeys.set(untracked(pickedKeyInput));
  wordKeyStretch.set(untracked(keyStretch));
  writing.set('note');
  setTimeout(() => void focusSay(), 0);
}
/** The words closed, whatever they were about; the pick and the draft stay. */
export const stopSaying = () => batch(() => (writing.set(null), subject.set(null)));
/** The elements picked, which H hides and F shows alone. */
export function pickedLayers() {
  const s = selection();
  return s?.layer ? [s.layer] : (s?.layers ?? []);
}
/** Whether everything picked is hidden on the preview. */
export const pickedHidden = () => {
  const ts = pickedLayers();
  return ts.length > 0 && ts.every((t) => hiddenPicks().includes(t));
};
/** Hides what is picked on the preview, or shows it again (H). */
export function toggleHide() {
  const ts = pickedLayers();
  if (!ts.length) return;
  if (pickedHidden()) changeLook({ hidden: hiddenPicks().filter((t) => !ts.includes(t)) }, tr('menu.preview.unhide'));
  else changeLook({ hidden: [...new Set([...hiddenPicks(), ...ts])] }, tr('menu.preview.hide'));
}
/** What the preview shows: the components alone , and those hidden (visibility.tsx). */
export const looking = scopedComputed(() => {
  const own = aloneLook();
  if (own) return own;
  return { layers: soloLayers(), hidden: hiddenLayers() };
});
// an element's own tab keeps the playhead inside its element's stretch
scopeEffect(() => {
  const s = aloneSpan();
  if (!s) return;
  untracked(() => {
    const t = playhead();
    if (t < s.from - 1e-6 || t >= s.to) playhead.set(s.from);
  });
});

/** The keyframes the words were opened on (sayAboutIt), and where they are on the composition's clock. */
export const wordKeys = scoped<ReturnType<typeof pickedKeyInput>>([]);
const wordKeyStretch = scoped<{ from: number; to: number } | null>(null);
/** The keyframes picked on the timeline, as add_note and move_keyframes name them. */
export const pickedKeyInput = () => keysInput(keyPicked(), rows()?.fps ?? 30);
/** Where the picked keyframes are on the composition's clock: the first and the last. */
export function keyStretch(): { from: number; to: number } | null {
  const fps = rows()?.fps ?? 30;
  const ts = [...keyPicked()].map(keyOf).flatMap((k) => {
    const p = keyParams()[k.element];
    return p ? [p.start + k.frame / fps] : [];
  });
  return ts.length ? { from: +Math.min(...ts).toFixed(3), to: +Math.max(...ts).toFixed(3) } : null;
}
