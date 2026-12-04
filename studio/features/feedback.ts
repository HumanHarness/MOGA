// Feedback on what a person points at: a component picked on the preview, a block or lane on the timeline, a circled
// region. One selection, the stretch of time it is about (set by dragging the range on the ruler while the preview
// follows), and what the person says about it: a comment, or good or bad.
import { track } from './consent';
import { askShare } from './feedback-share';
import { signal, Storage, untracked } from 'nsh';
import { op, type Region, type Timeline } from '../api';
import {
  active,
  addNote,
  afterSaying,
  asset,
  composition,
  dimensions,
  examples,
  followUp,
  markExample,
  openTab,
  phrases,
  playhead,
  playing,
  quote,
  refresh,
  selection,
  timeline,
  type AfterSaying,
  type ElementPick,
  type Selection,
} from '../store';
import { layerFocus, layerSpan } from './layer-focus';
import { t as tr } from 'nsh/i18n';
import type { IconName } from '../ui/icon';
import { here, scoped, scopedComputed, scopeEffect } from '../scope';

/** The note open on the timeline, under its lane. */
export const noteFocused = scoped<string | null>(null);

export const seek = (t: number) => {
  playing.set(false);
  playhead.set(Math.max(0, t));
};

const secs = (a: number, b: number) => (b > a ? `${a.toFixed(2)} – ${b.toFixed(2)} s` : `${a.toFixed(2)} s`);

// ---- choosing: every way of pointing ends in a Selection with the stretch it covers
const partOf = (tl: Timeline, scene: string, layer: string) =>
  tl.tracks.flatMap((x) => x.parts.map((p) => ({ ...p, track: x.track }))).find((p) => p.scene === scene && p.layer === layer);

export function pickLayer(scene: string, layer: string, box?: Region) {
  const tl = timeline();
  const p = tl && partOf(tl, scene, layer);
  selection.set({
    scope: 'layer',
    scene,
    layer,
    ...(p ? { from: p.start, to: p.end, track: p.track } : {}),
    ...(box ? { box } : {}),
    picks: [{ scene, layer }],
    label: tr('pick.layer', { name: layer }),
  });
}
/**
 * A double click on a component, on the timeline or on the preview, opens what it is in a tab of its own: the asset it
 * shows (played on its own), the composition it nests, or else the element alone in a layer's tab (layer-focus.ts): it
 * plays over its own stretch with a timeline of its own, and its source (a code layer's page, any other layer's JSON)
 * is a press away.
 */
export function openLayer(scene: string, layer: string) {
  const tl = timeline();
  const track = tl?.tracks.find((x) => x.parts.some((p) => p.scene === scene && p.layer === layer));
  if (track?.asset) return openTab({ kind: 'asset', name: track.asset });
  if (track?.composition) return openTab({ kind: 'composition', name: track.composition });
  const c = composition();
  if (c) openTab({ kind: 'doc', name: `layer:${c}#${scene}#${layer}` });
}
/** Whether this press is the second of a double click on the same thing (a responder has no click count of its own). */
let lastPress = { on: '', at: 0 };
/** How soon a second press makes a double click: quick enough that a second, separate click lets go of what the first
 * picked instead of opening it. */
export const DOUBLE_MS = 350;
export function secondPress(on: string) {
  const now = Date.now();
  const twice = lastPress.on === on && now - lastPress.at < DOUBLE_MS;
  lastPress = twice ? { on: '', at: 0 } : { on, at: now };
  return twice;
}
const samePick = (a: ElementPick, b: ElementPick) => a.scene === b.scene && a.layer === b.layer;
/** Whether an element can be picked in the tab in front: a layer's tab only its own element, any other tab what its
 * timeline holds. What was picked in another tab is not carried into an added pick here. */
export function inView(k: ElementPick) {
  const f = untracked(layerFocus);
  if (f) return k.layer === f.layer && (!f.scene || !k.scene || k.scene === f.scene);
  const tl = untracked(timeline);
  return !tl || !!partOf(tl, k.scene, k.layer);
}
/** What is picked now that an added pick builds on: only what the tab in front shows. */
export const pickedHere = () => picksOf(untracked(selection)).filter(inView);
/** The elements a selection picks: its own list, or its layers in its scene. */
export function picksOf(s: Selection | null | undefined): ElementPick[] {
  if (!s) return [];
  if (s.picks) return s.picks;
  if (!s.scene || (s.scope !== 'layer' && s.scope !== 'frame')) return [];
  return (s.layers ?? (s.layer ? [s.layer] : [])).map((layer) => ({ scene: s.scene!, layer }));
}
/** Several elements picked together, from any tracks and scenes. They share one stretch, from the first of them to
 * start to the last to end, so feedback says which components and over which seconds. */
export function pickMany(picks: ElementPick[], boxes: Record<string, Region> = {}) {
  if (!picks.length) return selection.set(null);
  if (picks.length === 1) return pickLayer(picks[0]!.scene, picks[0]!.layer, boxes[picks[0]!.layer]);
  const tl = timeline();
  const parts = tl ? picks.map((k) => partOf(tl, k.scene, k.layer)).filter((p) => !!p) : [];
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
    ...(parts.length ? { from: Math.min(...parts.map((p) => p.start)), to: Math.max(...parts.map((p) => p.end)) } : {}),
    ...(all.length ? { box: { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y }, boxes: kept } : {}),
    label: tr('pick.layer', { name: layers.join(tr('common.list_sep')) }),
  });
}
/** Shift-click: adds an element to what is picked, or takes it out, on any track and in any scene. */
export function toggleLayer(scene: string, layer: string, box?: Region) {
  const s = selection();
  const before = picksOf(s).filter(inView);
  const boxes: Record<string, Region> = { ...(s?.boxes ?? (s?.layer && s.box ? { [s.layer]: s.box } : {})) };
  const one = { scene, layer };
  const picks = before.some((k) => samePick(k, one)) ? before.filter((k) => !samePick(k, one)) : [...before, one];
  if (box) boxes[layer] = box;
  pickMany(picks, boxes);
}
/**
 * How a plain click on an element picks it, on the preview and on the timeline (a switch on the timeline's bar, kept
 * across launches). `replace`, the default as in most editors: the click picks that element alone, letting go of
 * whatever was picked (a box of three included), and Shift (or Command) adds or takes it out. `add`: every click adds
 * the element or takes it out, so several gather without a key held. Either way a click on the one element picked alone
 * lets it go; a double click opens it.
 */
export type PickModeName = 'replace' | 'add';
export const pickMode = signal<PickModeName>('replace');
void Storage.getItem('moga.pickMode').then((v) => (v === 'replace' || v === 'add') && pickMode.set(v));
export const setPickMode = (v: PickModeName) => {
  pickMode.set(v);
  void Storage.setItem('moga.pickMode', v);
};
/** Whether a press with these keys held adds to what is picked rather than picking anew. */
export const adds = (m?: { shift?: boolean; platform?: boolean }) => untracked(pickMode) === 'add' || !!(m?.shift || m?.platform);
/** A click on an element: adds it or takes it out (`add`), or picks it alone, and again lets it go. */
export function clickLayer(scene: string, layer: string, box?: Region, add = adds()) {
  if (add) return toggleLayer(scene, layer, box);
  const before = picksOf(selection());
  if (before.length === 1 && samePick(before[0]!, { scene, layer })) return selection.set(null);
  pickLayer(scene, layer, box);
}
export function pickScene(scene: string) {
  const s = timeline()?.scenes.find((x) => x.id === scene);
  selection.set({ scope: 'scene', scene, ...(s ? { from: s.start, to: s.end } : {}), label: tr('pick.scene', { name: scene }) });
}
export function pickTrack(track: string) {
  const t = timeline()?.tracks.find((x) => x.track === track);
  const from = t ? Math.min(...t.parts.map((p) => p.start)) : undefined;
  const to = t ? Math.max(...t.parts.map((p) => p.end)) : undefined;
  selection.set({ scope: 'track', track, ...(from !== undefined ? { from, to } : {}), label: tr('pick.track', { name: track }) });
}
export function pickComposition() {
  const d = timeline()?.duration ?? 0;
  selection.set({
    scope: 'composition',
    from: 0,
    to: d,
    label: composition() ? tr('pick.composition', { name: composition() }) : tr('pick.track', { name: asset() }),
  });
}

/** The whole frame at the playhead, of whatever the open tab shows: what a comment from the timeline's header is about. */
export function pickFrame(t = playhead()) {
  selection.set({ scope: 'frame', t: +t.toFixed(3), label: tr('scope.frame') });
}
/** The playhead's frame and every element drawn on it (elements_at: on screen at that time and not hidden, grounds
 * included, none left out), playing stopped: what 批注 (C) and 引用 (Shift+C) with nothing picked are about. */
async function frameNow() {
  playing.set(false);
  const t = +playhead().toFixed(3);
  const c = composition();
  const on = c ? await op<{ elements: { element: string }[] }>('elements_at', { composition: c, t }).catch(() => null) : null;
  return { t, composition: c, layers: [...new Set((on?.elements ?? []).map((e) => e.element))] };
}
/**
 * The whole frame shown, as one thing to say something about (the preview's 批注 button, C): the playhead's frame with
 * every element drawn on it, so the note or mark made on it names them all. A frame with `layers` and no region is
 * this whole frame.
 */
export async function pickWholeFrame() {
  const w = here();
  const f = await frameNow();
  w.run(() => selection.set({ scope: 'frame', t: f.t, label: tr('scope.frame'), ...(f.layers.length ? { layers: f.layers } : {}) }));
}
/** The whole frame shown, quoted into the composer as a moment with every element on it (Shift+C), not sent. */
export async function quoteWholeFrame() {
  const w = here();
  const f = await frameNow();
  w.run(() => quote({ kind: 'moment', composition: f.composition, t: f.t, ...(f.layers.length ? { layers: f.layers } : {}) }));
}

/** The levels around a selection, from the component out to the whole video: the breadcrumb a person climbs. */
export const levels = scopedComputed(() => {
  const s = selection();
  const tl = timeline();
  if (!s || !tl) return [];
  const out: { key: string; label: string; detail: string; active: boolean; go: () => void; element?: string }[] = [];
  // a frame (not a circled part of one) or a stretch picked on the ruler is its own innermost level
  if (s.scope === 'frame' && !s.region)
    out.push({ key: 'frame', label: `${(s.t ?? playhead()).toFixed(2)} s`, detail: tr('scope.frame'), active: true, go: () => pickFrame(s.t) });
  if (s.scope === 'range') out.push({ key: 'range', label: secs(s.from ?? 0, s.to ?? 0), detail: tr('pick.range'), active: true, go: () => {} });
  // several components picked together, or the ones a stretch brushed on the timeline takes: one level naming them
  // all, so a bare stretch and a stretch with elements in it read apart
  const many = s.scope === 'layer' && s.layers && s.layers.length > 1;
  if ((many || s.scope === 'range' || (s.scope === 'frame' && !s.region)) && s.layers?.length)
    out.push({
      key: 'layers',
      label: s.layers.join(tr('common.list_sep')),
      detail: s.layers.length > 1 ? tr('pick.n_components', { n: s.layers.length }) : tr('pick.component'),
      active: !!many,
      go: () => {},
    });
  const layer = s.scope === 'layer' && !(s.layers && s.layers.length > 1) ? s.layer : undefined;
  const track = s.track ?? (layer && s.scene ? partOf(tl, s.scene, layer)?.track : undefined);
  if (layer && s.scene)
    out.push({
      key: 'layer',
      label: layer,
      detail: tr('pick.component'),
      active: s.scope === 'layer',
      go: () => pickLayer(s.scene!, layer, s.box),
      element: layer,
    });
  if (track && track !== layer) out.push({ key: 'track', label: track, detail: tr('scope.asset'), active: s.scope === 'track', go: () => pickTrack(track) });
  const scenes = new Set(picksOf(s).map((k) => k.scene));
  if (s.scene && scenes.size <= 1)
    out.push({ key: 'scene', label: s.scene, detail: tr('scope.scene'), active: s.scope === 'scene', go: () => pickScene(s.scene!) });
  out.push({
    key: 'composition',
    label: tl.composition ?? tl.asset ?? tl.reference?.split('/').pop() ?? '',
    detail: tl.asset ? tr('scope.asset') : tl.reference ? tr('scope.reference') : tr('scope.composition'),
    active: s.scope === 'composition',
    go: pickComposition,
  });
  return out;
});

/** The stretch a selection is about: its own, or the playhead's frame. */
export const span = scopedComputed(() => {
  const s = selection();
  if (s?.from !== undefined) return { from: s.from, to: s.to ?? s.from };
  const t = s?.t ?? playhead();
  return { from: t, to: t };
});
/** Moves one end of the selection's stretch (and the preview with it). */
export function setEnd(end: 'from' | 'to', t: number) {
  const s = selection();
  const d = timeline()?.duration ?? 0;
  const v = +Math.max(0, Math.min(d, t)).toFixed(3);
  const cur = span();
  const next = end === 'from' ? { from: Math.min(v, cur.to), to: cur.to } : { from: cur.from, to: Math.max(v, cur.from) };
  const ranged = next.to > next.from;
  // a circled region keeps its region as it stretches over time; what is in it then follows (PreviewPane)
  if (s?.scope === 'frame' && s.region) selection.set({ ...s, t: next.from, ...next });
  else if (s && s.scope !== 'frame') selection.set({ ...s, ...next });
  else if (ranged) selection.set({ scope: 'range', ...next, label: tr('pick.range') });
  else selection.set({ scope: 'frame', t: next.from, label: tr('scope.frame') });
  seek(v);
}
/** When what is picked is on screen: its elements' (or its scene's) time in the film, the band a stretch is chosen in. */
export const life = scopedComputed<{ start: number; end: number } | null>(() => {
  const s = selection();
  const tl = timeline();
  if (!s || !tl) return null;
  const parts = picksOf(s)
    .map((k) => partOf(tl, k.scene, k.layer))
    .filter((p) => !!p);
  if (parts.length) return { start: Math.min(...parts.map((p) => p.start)), end: Math.max(...parts.map((p) => p.end)) };
  const sc = s.scene ? tl.scenes.find((x) => x.id === s.scene) : undefined;
  return sc ? { start: sc.start, end: sc.end } : null;
});

// ---- saying something about it
export const writing = scoped<'note' | 'good' | 'bad' | null>(null);
export const draft = scoped('');
/** Reusable phrases picked for this mark (ids), and its scores on the library's dimensions. */
export const picked = scoped<string[]>([]);
export const scores = scoped<Record<string, number>>({});
/** Tags say what the thing is (风格化, 标题动画, 实拍), never how good: how good is a score on a dimension. */
export const tagged = scoped<string[]>([]);
const reset = () => {
  writing.set(null);
  draft.set('');
  picked.set([]);
  scores.set({});
  tagged.set([]);
};
// a half-written comment belongs to the tab it was started in
scopeEffect(() => {
  active();
  reset();
});

/** Phrases to offer while writing: those holding every typed word, else the most used for this verdict; picked ones left out. */
export const offered = scopedComputed(() => {
  const w = writing();
  if (!w) return [];
  const words = draft()
    .toLowerCase()
    .split(/\s+/)
    .filter((x) => x && !x.startsWith('#'));
  return phrases()
    .filter((p) => !picked().includes(p.id) && (!p.verdict || w === 'note' || p.verdict === w))
    .filter((p) => words.every((x) => `${p.text} ${p.tags.join(' ')}`.toLowerCase().includes(x)))
    .slice(0, 4);
});
/**
 * Picking a phrase links it. A phrase that speaks to a dimension (画面太简陋 → 信息密度) also scores that dimension,
 * low for a bad mark and high for a good one, unless the person scored it already: a complaint is a low score.
 */
export const pick = (id: string) => {
  picked.set([...picked(), id]);
  draft.set('');
  const d = phrases().find((p) => p.id === id)?.dimension;
  if (d && writing() !== 'note' && scores()[d] === undefined && dimensions().some((x) => x.id === d))
    scores.set({ ...scores(), [d]: writing() === 'good' ? 4 : 2 });
};

/** Tags to offer: known ones holding a typed #word (or every typed word), and a new one for a #word nobody used yet. */
export const offeredTags = scopedComputed(() => {
  if (!writing()) return [];
  const raw = draft().split(/\s+/).filter(Boolean);
  const hashed = raw.filter((x) => x.startsWith('#') && x.length > 1).map((x) => x.slice(1));
  const known = [...new Set([...examples().flatMap((e) => e.tags), ...phrases().flatMap((p) => p.tags)])];
  // nothing typed after #: the tags used most, ready to tap
  if (!hashed.length) {
    const uses = (t: string) => examples().filter((e) => e.tags.includes(t)).length;
    return known
      .filter((t) => !tagged().includes(t))
      .sort((a, b) => uses(b) - uses(a))
      .slice(0, 6)
      .map((t) => ({ tag: t, fresh: false }));
  }
  const q = hashed.map((x) => x.toLowerCase());
  const hits = known.filter((t) => !tagged().includes(t) && q.some((x) => t.toLowerCase().includes(x))).slice(0, 4);
  const fresh = hashed.filter((x) => !known.includes(x) && !tagged().includes(x));
  return [...hits.map((t) => ({ tag: t, fresh: false })), ...fresh.map((t) => ({ tag: t, fresh: true }))];
});
export const tag = (t: string) => {
  tagged.set([...new Set([...tagged(), t])]);
  draft.set(
    draft()
      .split(/\s+/)
      .filter((x) => !(x.startsWith('#') && x.length > 1))
      .join(' '),
  );
};
/** The note without the #words being typed as tags. */
const said = () =>
  draft()
    .split(/\s+/)
    .filter((x) => !(x.startsWith('#') && x.length > 1))
    .join(' ')
    .trim();
/** A note's words are its own: picked phrases say them for it. */
const noteText = () => [said(), ...picked().map((id) => phrases().find((p) => p.id === id)?.text ?? '')].filter(Boolean).join('；');
/** A thumb alone says enough; a note needs words, and a composition to sit on. */
export const canSubmit = scopedComputed(() => {
  const w = writing();
  if (w === 'good' || w === 'bad') return true;
  return !!composition() && (!!said() || picked().length > 0);
});

/** The thumbs pick the verdict; picking the chosen one again takes it back to a plain comment. */
export const judge = (v: 'good' | 'bad' | null) => writing.set(v ?? 'note');

/** Made on the spot from the card's + chip: a tag goes on this mark, a dimension joins the library (unscored). */
export async function create(kind: 'tag' | 'dimension', name: string) {
  const n = name.trim().replace(/^#/, '');
  if (!n) return;
  if (kind === 'tag') return void tagged.set([...new Set([...tagged(), n])]);
  if (!dimensions().some((d) => d.id === n || d.name === n)) {
    const w = here();
    await op('set_dimension', { id: n.replace(/\s+/g, '-').slice(0, 32), name: n }, w);
    await w.run(refresh);
  }
}

/** Saves what is being said, then does what the split button (or Settings) says with it: only keep it, send it into
 * the open conversation, or have the agent fix it at once. */
export async function submit(how: AfterSaying = afterSaying()) {
  const w = writing();
  if (!w || !canSubmit()) return;
  const text = w === 'note' ? noteText() : said();
  const s = selection() ?? { scope: 'frame' as const, t: +playhead().toFixed(3), label: '' };
  const rating = { scores: scores(), phrases: picked(), tags: tagged() };
  const at = here();
  // every element picked, or the track, goes with the note: the agent gets each of them as it is now
  const layers = [...new Set([...picksOf(s).map((k) => k.layer), ...(s.scope === 'frame' && !s.region ? (s.layers ?? []) : [])])];
  const given =
    w === 'note'
      ? await addNote(
          {
            t: span().from,
            ...(span().to > span().from ? { to: span().to } : {}),
            scene: s.scene,
            layer: s.layer,
            ...(layers.length > 1 || (layers.length && !s.layer) ? { layers } : {}),
            ...(s.scope === 'track' && s.track ? { track: s.track } : {}),
          },
          text,
          rating,
        )
      : await markExample(s, w, text, rating);
  track('feedback_after', { after: how, kind: w === 'note' ? 'comment' : 'mark', verdict: w === 'note' ? 'none' : w });
  await at.run(() => {
    reset();
    // the card stays open on what is picked, ready for the next thing to say about it
    if (selection()) writing.set('note');
    return followUp(text, how);
  });
  // the first feedback asks once whether to share it with the MOGA team
  askShare(given?.id);
}
// something picked is something to say about: the card opens ready to write, its dimensions and tags in sight
scopeEffect(() => {
  if (selection() && !untracked(writing)) writing.set('note');
});

/** Puts what is selected into the composer, as a moment of the video with the component and the stretch named. */
export function quoteSelection(s: Selection | null) {
  const t = s?.t ?? s?.from ?? playhead();
  const to = s?.to !== undefined && s.to > t ? s.to : undefined;
  const layers = s?.layer ? [s.layer] : (s?.layers ?? []);
  quote({
    kind: 'moment',
    composition: composition(),
    t: +t.toFixed(3),
    ...(to !== undefined ? { to: +to.toFixed(3) } : {}),
    ...(s?.region ? { region: s.region } : {}),
    ...(layers.length ? { layers } : {}),
  });
}

// ---- looking at one component alone: the preview shows only it, the timeline zooms to its stretch
export const solo = scoped<string | null>(null);
/** Whether only what is picked shows on the preview: the one component, or the tracks of several. */
export function isFocused() {
  const l = selection()?.layer;
  if (l) return solo() === l;
  const ts = pickedTracks();
  return ts.length > 0 && soloTracks().length === ts.length && ts.every((t) => soloTracks().includes(t));
}
/** Shows only what is picked, or everything again (F): one component alone, or the tracks several sit on. */
export function toggleFocus() {
  const l = selection()?.layer;
  if (l) return solo.set(solo() === l ? null : l);
  const ts = pickedTracks();
  if (ts.length) soloTracks.set(isFocused() ? [] : ts);
}
/** The selection toolbar's words, given the focus by Enter once something is picked. */
let sayInput: { focus(): void } | null = null;
export const setSayInput = (r: { focus(): void } | null) => (sayInput = r);
export function focusSay() {
  if (!selection() || !sayInput) return false;
  sayInput.focus();
  return true;
}
/** Comment on what was just picked: the toolbar shows for the pick a turn later, then its words take the focus. */
export function sayAboutIt() {
  writing.set('note');
  setTimeout(() => void focusSay(), 0);
}
/** Tracks hidden on the preview, and tracks shown alone (several may be), by name: a way of looking, not an edit. */
export const hiddenTracks = scoped<string[]>([]);
export const soloTracks = scoped<string[]>([]);
const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
export const toggleHidden = (track: string) => hiddenTracks.set(flip(hiddenTracks(), track));
export const toggleSolo = (track: string) => soloTracks.set(flip(soloTracks(), track));
/** The tracks what is picked sits on: a track itself, or the tracks of its elements. */
export function pickedTracks() {
  const s = selection();
  if (s?.scope === 'track' && s.track) return [s.track];
  const ls = s?.layer ? [s.layer] : (s?.layers ?? []);
  return (timeline()?.tracks ?? []).filter((t) => t.parts.some((p) => ls.includes(p.layer))).map((t) => t.track);
}
/** Whether every track of what is picked is hidden on the preview. */
export const pickedHidden = () => {
  const ts = pickedTracks();
  return ts.length > 0 && ts.every((t) => hiddenTracks().includes(t));
};
/** Hides what is picked on the preview, or shows it again (H). */
export function toggleHide() {
  const ts = pickedTracks();
  if (!ts.length) return;
  hiddenTracks.set(pickedHidden() ? hiddenTracks().filter((t) => !ts.includes(t)) : [...new Set([...hiddenTracks(), ...ts])]);
}
/** What the preview shows: the components alone (a soloed one, the soloed tracks'), and the hidden tracks'. */
export const looking = scopedComputed(() => {
  const tl = timeline();
  const layersOf = (tracks: string[]) => (tl?.tracks ?? []).filter((t) => tracks.includes(t.track)).flatMap((t) => t.parts.map((p) => p.layer));
  // a layer's tab draws its element alone, whatever else is soloed; a nested composition's tab draws what is in it
  const f = layerFocus();
  if (f && tl?.scenes.some((s) => s.id === f.layer))
    return { layers: tl.tracks.flatMap((t) => t.parts.filter((p) => p.scene === f.layer).map((p) => p.layer)), hidden: [] };
  if (f) return { layers: [f.layer], hidden: [] };
  return { layers: [...(solo() ? [solo()!] : []), ...layersOf(soloTracks())], hidden: layersOf(hiddenTracks()) };
});
// a layer's tab keeps the playhead inside its element's stretch
scopeEffect(() => {
  const s = layerSpan();
  if (!s) return;
  untracked(() => {
    const t = playhead();
    if (t < s.from - 1e-6 || t >= s.to) playhead.set(s.from);
  });
});

/** What 发表 does once it is saved, as the split button's menu and its own label say it. */
export const AFTER: Record<AfterSaying, { title: string; button: string; icon: IconName }> = {
  note: {
    get title() {
      return tr('after.note');
    },
    get button() {
      return tr('after.note_button');
    },
    icon: 'check',
  },
  chat: {
    get title() {
      return tr('after.chat');
    },
    get button() {
      return tr('after.chat_button');
    },
    icon: 'send',
  },
  fix: {
    get title() {
      return tr('after.fix');
    },
    get button() {
      return tr('after.fix_button');
    },
    icon: 'sparkles',
  },
};
