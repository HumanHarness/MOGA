// What is picked, as the one moment of the video it is about: what 引用 puts in the chat's composer, and what the words
// card is saying something about, whose circled region and keyframes can each be taken out of it (#1722).
import type { Quote } from '../api';
import type { Keys } from '../../core/feedback-targets.ts';
import { scopedComputed } from '../scope';
import { noteComposition, playhead, quote, selection, type Selection } from '../store';
import { keyStretch, pickedKeyInput, subject, wordKeys } from './feedback';
import { pickedNodes } from './graph-select';
import { keyOf } from './key-pick';
import { keyPicked } from './key-picked';
import { pickedLayers } from './tsx-pick';
import { tsxPick } from './tsx-picked';

/** Puts what is selected into the composer, as a moment of the video with the component and the stretch named, and
 * the keyframes picked by element path and value (as feedback targets name them, docs/decisions/feedback.md §11). */
export const quoteSelection = (s: Selection | null) => quote(momentOf(s, pickedKeyInput()));

/** Quotes several layers picked in the layer list or the composition's graph, at the playhead: their pick is kept there
 * (tsx-picked.ts), not in the frame's selection. False when there are none. */
export function quoteLayers(): boolean {
  const layers = pickedLayers(tsxPick());
  if (layers.length) quote(momentOf({ scope: 'frame', label: '', t: playhead(), layers }, []));
  return !!layers.length;
}

/** The moment a selection and keyframes picked with it are about, as a quote names it. */
function momentOf(s: Selection | null, picked: ReturnType<typeof pickedKeyInput>): Extract<Quote, { kind: 'moment' }> {
  const ks = keyStretch();
  const t = s?.t ?? s?.from ?? ks?.from ?? playhead();
  const to = s?.to !== undefined && s.to > t ? s.to : ks && !s && ks.to > t ? ks.to : undefined;
  const keys = new Map<string, Keys>();
  for (const k of picked) {
    const g = keys.get(`${k.element}\u0000${k.value}`) ?? { keys: `${noteComposition()}/${k.element}`, value: k.value, at: [] };
    g.at = [...new Set([...g.at!, +k.t.toFixed(3)])].sort((a, b) => a - b);
    keys.set(`${k.element}\u0000${k.value}`, g);
  }
  // a nested composition picked whole is the element it is about, as a note on it records
  const layers = s?.layer ? [s.layer] : s?.scope === 'scene' && s.scene ? [s.scene] : (s?.layers ?? [...new Set(picked.map((k) => k.element))]);
  return {
    kind: 'moment',
    composition: noteComposition(),
    t: +t.toFixed(3),
    ...(to !== undefined ? { to: +to.toFixed(3) } : {}),
    ...(s?.region ? { region: s.region } : {}),
    ...(layers.length ? { layers } : {}),
    // nodes picked in the graph view: the quote is about them, in their layer
    ...(s?.layer && pickedNodes().length ? { nodes: pickedNodes().map((n) => `${s.layer}/${n}`) } : {}),
    ...(s?.scope === 'track' && s.track ? { track: s.track } : {}),
    ...(keys.size ? { keys: [...keys.values()] } : {}),
  };
}

/** What the words are being said about, as the moment it is; null for 批注's own subject and on a library item, which have none. */
export const saidMoment = scopedComputed(() => (subject() || !noteComposition() ? null : momentOf(selection(), wordKeys())));
/** Takes the circled region out of what the words are about: what was in it stays picked. */
export const dropRegion = () => {
  const s = selection();
  if (s?.region) selection.set({ ...s, region: undefined });
};
/** Takes one value's keyframes out of what the words are about, and lets them go on the timeline. */
export const dropKeys = (index: number) => {
  const g = saidMoment()?.keys?.[index];
  if (!g) return;
  const of = (element: string, value: string) => value === g.value && `${noteComposition()}/${element}` === g.keys;
  wordKeys.set(wordKeys().filter((k) => !of(k.element, k.value)));
  keyPicked.set(new Set([...keyPicked()].filter((id) => !of(keyOf(id).element, keyOf(id).name))));
};
