// Where a curve panel (curve-area.tsx) reads its value and its time from and writes its changes to: the preview's, for
// the one under the play bar, follows the value picked by its chip and lines up with the play bar's track.
import { computed } from 'nsh';
import { seek } from './feedback';
import { valueFocus } from './adjusted';
import { setTimeView, timeFull, trackBox, viewRange } from './preview-time';
import { curveHeight, draft as paramDraft, filtered, params, type Param, type Params, type Target } from './params';
/** The value the curve area shows, with its keyframes: the picked chip's, in an element's tab, when it has a move. */
export const curveParam = computed(() => {
  const p = params();
  const name = filtered();
  const x = p && name ? p.params.find((q) => q.name === name) : undefined;
  return p && x?.stops && x.stops.length > 1 ? { p, x, key: `${p.element}#${x.name}` } : null;
});

/** The value a curve panel shows: its element's values, the value, and a key unique to the two. */
export type CurveCur = { p: Params; x: Param; key: string };
/** Where a curve panel reads its value and time from and writes its changes to: the preview's for the one under the
 * play bar, the timeline's for those under its lanes. Times are the composition's clock, in seconds. */
export type CurveSource = {
  cur: () => CurveCur | null;
  /** The element changes are written to (set_param). */
  target: () => Target | null;
  /** A value being tuned and not yet written, which its keyframe at the playhead takes at once (none: undefined). */
  tuned: (c: CurveCur) => unknown;
  /** Where the time axis runs (points from the panel's left) and the window of time it shows. */
  track: () => { x: number; w: number };
  view: () => { from: number; to: number };
  full: () => { from: number; to: number };
  setView: (v: { from: number; to: number }) => void;
  seek: (t: number) => void;
  /** How tall the plot is, and whether the grip over it sizes it (the person's own height, kept on the device). */
  height: () => number;
  grip: boolean;
  /** Named at the head of the panel (which element and value), and a button there that closes it. */
  title?: () => string;
  close?: { label: string; testID: string; run: () => void };
};

/** The preview's: the value picked by its chip, lined up with the play bar. */
export const previewSource: CurveSource = {
  cur: () => curveParam(),
  target: () => valueFocus(),
  tuned: (c) => paramDraft()[c.x.name],
  track: () => trackBox(),
  view: () => viewRange(),
  full: () => timeFull(),
  setView: (v) => setTimeView(v),
  seek: (t) => seek(t),
  height: () => curveHeight(),
  grip: true,
};
