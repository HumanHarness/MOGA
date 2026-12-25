// The effects ready to add, in the palette (VeReach, 2026-12-19: a quick add that searches many presets as the node
// search does, and the global search finding them too): each preset of core/effect-presets.ts is a card under the 效果
// chip, found by its name, what it does and its effect's kind. Enter adds it to the layers picked (the tab column, the
// timeline and the graph pick the same, tsx-picked.ts), or to the one layer whose wand opened the palette; a layer
// that cannot take a picture effect (a picture or a video) is skipped, and one notice
// says how many were added and which were not. Each add is the node search's (graph-search.tsx addKind): the effect
// goes at the end of the chain before Output; with one layer its row opens in the tab column, its values under it.
// The sound effects' cards (palette-sounds.ts) sit under the same chip and go on sound clips the same way.
import { untracked, type ViewRef } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { idsIn } from '../../core/tsx-tracks.ts';
import { compLayers } from '../../core/tsx-dependencies.ts';
import { EFFECT_PRESETS, presetFits } from '../../core/effect-presets.ts';
import { tell } from '../store';
import { here, perScope, scoped, type Win } from '../scope';
import { newId } from './graph-gesture';
import { KIND_WORDS } from './graph-search';
import { nodeIcon } from './node-look';
import type { Entry } from './palette-results';
import { tsxOpen, editTsx } from './tsx-open';
import { newestPick } from './tsx-picked';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { EFFECT_PREVIEWS } from '../presets/effects/index';
import { carrying } from '../ui/carrying';
import { aim, carriedEffect, type Aim, type AimSurface } from './effect-aim';
import { applySound, isSoundEffect, soundEffectEntries, soundName, takesSound } from './palette-sounds';

/** A preset's words (studio/locales/effects.yml has one name and one hint per preset of core/effect-presets.ts). */
const said = (key: string) => tr(key as Parameters<typeof tr>[0]);

/** The layer or clip whose wand opened the palette, which takes the effect over the pick; null when opened otherwise. */
export const effectFor = scoped<string | null>(null);
/** Which cards a wand opened the palette on: a layer's picture effects, a clip's sound effects; null for both. */
export const effectSort = scoped<'picture' | 'sound' | null>(null);
/** How the palette opens on its 效果 chip, its field empty (palette.tsx sets it; this module cannot import it). */
const opening = perScope(() => ({ fn: () => {} }));
export const onEffectsOpen = (open: () => void) => void (opening().fn = open);
/** Opens the palette on the effects, for this layer (a layer's wand) or this sound clip (a clip's wand). */
export function openEffects(layer: string, sort: 'picture' | 'sound' = 'picture') {
  effectFor.set(layer);
  effectSort.set(sort);
  opening().fn();
}

/** Whether an element takes the card's effect: a sound card a clip that makes sound, a picture card a layer that draws. */
export function effectFits(id: string, el: TsxEl): boolean {
  if (isSoundEffect(id)) return takesSound(el);
  const preset = EFFECT_PRESETS.find((p) => p.id === id);
  return !!preset && presetFits(el, preset, tsxOpen()?.tree).ok;
}

/** The layers an effect chosen now goes on: the wand's, else what is picked (a node or wire picks its layer). */
export function effectTargets(): string[] {
  if (effectFor()) return [effectFor()!];
  const p = newestPick();
  return p.kind === 'none' ? [] : p.kind === 'layers' ? p.layers : [p.layer];
}

/** The presets as the palette's cards, while a composition in TSX is open in front (there is nothing to add them to
 * otherwise). */
export function effectEntries(): Entry[] {
  if (!tsxOpen()) return [];
  const to = effectTargets();
  const where = to.length ? tr('effects.to', { layers: to.join('、') }) : tr('effects.pick_first');
  const sort = effectSort();
  const sounds = sort === 'picture' ? [] : soundEffectEntries(where);
  if (sort === 'sound') return sounds;
  const pictures = EFFECT_PRESETS.map((p) => {
    const name = said(`effects.${p.id}`);
    const hint = said(`effects.${p.id}_hint`);
    const kind = KIND_WORDS[p.tag]?.() ?? p.tag;
    return {
      key: `effect:${p.id}`,
      chip: 'effect' as const,
      title: name,
      detail: `${hint} · ${where}`,
      fields: [name, hint, kind, p.tag, p.id],
      effect: p.id,
      icon: nodeIcon({ tag: p.tag, attrs: p.attrs }),
      ink: 'label-green' as const,
      // the sample picture, its left half as it is and its right half with the effect (scripts/effect-previews.ts)
      ...(EFFECT_PREVIEWS[p.id] ? { preview: EFFECT_PREVIEWS[p.id] } : {}),
    };
  });
  return [...pictures, ...sounds];
}

/** Adds the preset to each target layer that can take it (the wand's or the picked ones, else the one it was dropped
 * on), one write each, and says in one notice what happened. The targets are read before the first wait. */
/** `show`: how a new node is shown open where it is (the tab column's reveal, which this module cannot import: it
 * imports this one). */
export type Show = (layer: string, node: string) => void;
/** `after`: with one target, the picture after which the effect goes into its chain (a wire it was let go on), else the
 * chain's end. */
export async function applyEffect(id: string, targets: string[] = effectTargets(), show: Show = () => {}, after?: string): Promise<void> {
  const preset = EFFECT_PRESETS.find((p) => p.id === id);
  effectFor.set(null);
  effectSort.set(null);
  if (isSoundEffect(id)) {
    const name = soundName(id);
    if (!targets.length) return tell(tr('effects.nothing_picked_sound', { name }));
    const r = await applySound(id, targets);
    return tell(
      r.skipped.length
        ? tr('effects.sound_added_some', { ok: String(r.ok), no: String(r.skipped.length), skipped: r.skipped.join('、') })
        : tr('effects.sound_added', { name, n: String(r.ok) }),
    );
  }
  if (!preset) return;
  const name = said(`effects.${id}`);
  if (!targets.length) return tell(tr('effects.nothing_picked', { name }));
  const skipped: string[] = [];
  let added: { layer: string; node: string } | null = null;
  let ok = 0;
  for (const target of targets) {
    // read again for each: the write before changed the file
    const tree = tsxOpen()?.tree;
    const layer = tree && compLayers(tree).find((l) => l.id === target);
    if (!tree || !layer || !presetFits(layer, preset, tree).ok) {
      skipped.push(target);
      continue;
    }
    const node = newId(preset.tag, idsIn(tree));
    const written = await editTsx({
      layer: target,
      edit: { edit: 'add', node: { id: node, tag: preset.tag, attrs: preset.attrs }, inputs: after ? [after] : [] },
    });
    if (!written) skipped.push(target);
    else {
      ok++;
      added = { layer: target, node };
    }
  }
  // one layer: the new node's row is shown open in the tab column, its values under it. It is not picked: a pick made
  // here, away from the hand, would put the pick toolbar where the hand last let go
  if (targets.length === 1 && added) show(added.layer, added.node);
  tell(
    skipped.length
      ? tr('effects.added_some', { ok: String(ok), no: String(skipped.length), skipped: skipped.join('、') })
      : tr('effects.added', { name, n: String(ok) }),
  );
}

// ---- dragging an effect card (VeReach, 2026-12-20): once a card is carried the palette steps aside (palette.tsx), so
// what is under it takes the card: a layer's row in the tab column, the layer's lane in the timeline, or what is drawn
// under the hand in the preview (preview-effect-drop.ts). The effect goes there alone, whatever is picked; a sound card
// goes on a sound clip. Let go over nothing, or Escape, and the palette comes back as it was.
//
// nsh tells a drag's source nothing when it starts or ends, but it asks every destination whether it takes the value
// as the drag starts (`canDrop`), and tells the one under the hand when the hand comes and goes (`onDragEnter`,
// `onDragLeave`, also when the drag ends there). The palette's backdrop fills the window and takes any card, so while a
// card is carried the hand is always over some destination: an ask or an enter hides the palette, and an ask or a
// leave looks again a little later and shows it when no destination has the hand. The ask's look covers a card let go
// before any destination answered, when nsh sends nothing at all; a look that comes before the first enter shows the
// palette for a moment, and the enter hides it again. Model-checked in formal/effect-drag (EffectDrag.tla).
type EffectDrag = { effect: string };
const isEffectDrag = (v: unknown): v is EffectDrag => typeof v === 'object' && v !== null && typeof (v as EffectDrag).effect === 'string';
/** What a card is dragged with. */
export const effectDrag = (id: string): EffectDrag => ({ effect: id });
/** A card is being carried: the palette is out of the way (palette.tsx). */
export const effectDragging = scoped(false);
/** How many destinations have the hand now (an enter and the leave before it can come in either order). */
let over = 0;
/** How long after an ask or a leave the palette looks again: the leave of one destination and the enter of the next come
 * together, and the first enter a frame or two after the asks, so a little is plenty. */
const ENDED_MS = 80;
/** The palette's close, which a drop calls before it writes (palette.tsx sets it). */
const closing = perScope(() => ({ fn: () => {} }));
export const onEffectDropped = (close: () => void) => void (closing().fn = close);
/** How a new node is shown open where it is, for drops away from the tab column (palette.tsx sets it to its reveal). */
const showing = perScope(() => ({ fn: (() => {}) as Show }));
export const onEffectShown = (show: Show) => void (showing().fn = show);

/** Not carried any more: the palette is back, and nothing is aimed at. */
const ended = (w: Win) =>
  w.run(() => {
    effectDragging.set(false);
    carrying.set(false);
    carriedEffect.set(null);
    aim.set(null);
  });

/** What every destination of a carried card listens to: the drag seen starting, the hand coming and going. `me` is the
 * destination, so its leave clears only what it aimed at itself; `enter` aims at what it names when the hand comes. */
function carried(w: Win, me: object, enter?: () => Omit<Aim, 'by'> | null) {
  const look = () => setTimeout(() => over || ended(w), ENDED_MS);
  return {
    canDrop: (v: unknown) => {
      if (!isEffectDrag(v)) return false;
      w.run(() => {
        effectDragging.set(true);
        carrying.set(true);
        carriedEffect.set(v.effect);
      });
      look();
      return true;
    },
    onDragEnter: () => {
      over++;
      const a = enter?.();
      w.run(() => {
        effectDragging.set(true);
        if (a) aim.set({ ...a, by: me });
      });
    },
    onDragLeave: () => {
      over = Math.max(0, over - 1);
      w.run(() => untracked(aim)?.by === me && aim.set(null));
      look();
    },
  };
}

/** Where the card was pressed, in the window's points (the drag's start is a few points on: nsh's slop). */
let pressedAt: { x: number; y: number } | null = null;
/** A card pressed: where, to tell a press that slipped from a drag (palette.tsx puts it on each card). */
export const effectPressed = (e: { pageX: number; pageY: number }) => void (pressedAt = { x: e.pageX, y: e.pageY });
/** How far from where it was pressed a card must be let go to count as carried, in points: a press that slips a few
 * points starts a drag (nsh drags after 4), and with the palette stepped aside it would land on what is behind the
 * card (the Mac mini run, 2026-12-20, put an effect on a layer under the palette 6 times in 8). */
const CARRIED_PT = 16;

/** Where in the window a destination was let go on: its place, measured, plus the point in it. */
async function pageOf(ref: ViewRef | undefined, e: { x: number; y: number }) {
  const m = await ref?.measure().catch(() => null);
  return m ? { x: m.pagePosition.x + e.x, y: m.pagePosition.y + e.y } : null;
}

/** A card let go: the drag is over, and the palette closes before the effect is written; let go near where it was
 * pressed, it was a press that slipped, and the palette is back with nothing added. `after`: in a graph, the picture
 * after which it goes into the chain (a lit wire). */
function dropped(w: Win, effect: string, target: string | null, show?: Show, at?: { x: number; y: number } | null, after?: string) {
  over = 0;
  const from = pressedAt;
  ended(w);
  if (at && from && Math.hypot(at.x - from.x, at.y - from.y) < CARRIED_PT) return;
  w.run(() => {
    closing().fn();
    if (target) void applyEffect(effect, [target], show ?? showing().fn, after);
    else tell(tr('effects.drop_nothing'));
  });
}

/** The palette's backdrop: it takes any card, so a card let go over nothing ends the drag there and the palette is back. */
export function effectCatchAll() {
  const w = here();
  return {
    ...carried(w, {}),
    onDrop: () => {
      over = 0;
      ended(w);
    },
  };
}

/** A row as a place to drop an effect on: aimed at while a card is over it (effect-drop-cue.tsx draws it). Any layer,
 * picture, video, text or sound row takes a card, so one that cannot take it (a picture effect on a picture, a sound
 * effect on a layer) says so while the card is over it and when let go, rather than the palette coming back silent. */
export function effectDrop(layer: TsxEl, show: Show) {
  const w = here();
  let ref: ViewRef | undefined;
  return {
    ...carried(w, {}, () => ({ surface: 'row', id: layer.id })),
    ref: (r: ViewRef) => (ref = r),
    onDrop: (e: { value: unknown; x: number; y: number }) => {
      const v = e.value;
      if (isEffectDrag(v)) void pageOf(ref, e).then((at) => dropped(w, v.effect, layer.id, show, at));
    },
  };
}

/** A place where what a card goes on is found from where it is let go (the timeline's lanes, the preview's frame, a
 * layer's graph): `at` names the element there, or null; one that cannot take it is skipped with the usual notice.
 * `view`: the destination's own view, when it keeps its ref itself (else it is taken here). `aimAt`: what the card is
 * over as the hand moves, for the cues (null: nothing there); `over`: the destination's own use of the hand's moves. */
export function effectDropAt(
  surface: AimSurface,
  at: (x: number, y: number) => Promise<string | null> | string | null,
  o: {
    view?: () => ViewRef | undefined;
    aimAt?: (x: number, y: number) => Omit<Aim, 'by' | 'surface'> | null;
    over?: (x: number, y: number) => void;
  } = {},
) {
  const w = here();
  const me = {};
  let ref: ViewRef | undefined;
  return {
    ...carried(w, me, o.aimAt ? undefined : () => ({ surface, id: null })),
    ...(o.view ? {} : { ref: (r: ViewRef) => (ref = r) }),
    onDragOver: (e: { x: number; y: number }) => {
      o.over?.(e.x, e.y);
      if (!o.aimAt) return;
      const a = o.aimAt(e.x, e.y);
      w.run(() => {
        const now = untracked(aim);
        if (!a) return void (now?.by === me && aim.set(null));
        if (now?.by !== me || now.id !== a.id || now.after !== a.after || now.wire?.to !== a.wire?.to || now.lane?.top !== a.lane?.top)
          aim.set({ ...a, surface, by: me });
      });
    },
    onDrop: (e: { value: unknown; x: number; y: number }) => {
      const v = e.value;
      if (!isEffectDrag(v)) return;
      // where it is let go, not where the hand was last seen moving
      const into = o.aimAt ? o.aimAt(e.x, e.y)?.after : undefined;
      void Promise.all([at(e.x, e.y), pageOf(o.view ? o.view() : ref, e)]).then(([target, page]) => dropped(w, v.effect, target, undefined, page, into));
    },
  };
}
