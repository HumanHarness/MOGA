// What was said about the open composition, one list for every place that shows it: people's comments and good / bad
// marks, each with its kind, its moment (or stretch) and whether it still waits. The feedback panel lists them as rows;
// the preview's play bar marks where each one was said.
import type { Example, Note } from '../api';
import { listedAsNote, shownNotes, timeline } from '../store';
import { waiting } from './note-detail';
import { isSound } from './tab-look';
import { t as tr } from 'nsh/i18n';

export type Kind = 'comment' | 'good' | 'bad';
export type Item = {
  key: string;
  kind: Kind;
  t: number;
  to?: number;
  /** Said about something with no time of its own (a picture, a text): no moment to show. */
  untimed?: boolean;
  text: string;
  where: string;
  open: boolean;
  at: string;
  note?: Note;
  example?: Example;
};
/** A comment on a picture or a text: the item whole, with no clock (a video, an asset and a sound have one). */
const untimed = (n: Note) => !!n.on && !/^(reference|asset):/.test(n.on) && !isSound(n.on);
const whereOf = (x: { scene?: string; layer?: string; layers?: string[]; track?: string; scope?: string }) =>
  x.layers && x.layers.length > 1
    ? tr('comments.at_layer', { name: x.layers.join(tr('common.list_sep')) })
    : x.layer
      ? tr('comments.at_layer', { name: x.layer })
      : x.track
        ? tr('comments.at_track', { name: x.track })
        : x.scene
          ? tr('comments.at_scene', { name: x.scene })
          : '';

export function items(): Item[] {
  const tl = timeline();
  // a picture, a sound or a text has no timeline: only its comments
  const notes: Item[] = shownNotes()
    .filter((n) => !n.lost && listedAsNote(n))
    .map((n) => ({
      key: `note-${n.id}`,
      kind: 'comment' as const,
      t: n.t,
      to: n.to,
      ...(untimed(n) ? { untimed: true } : {}),
      text: n.text,
      where: whereOf(n),
      open: waiting(n) || n.review === 'waiting',
      at: n.thread?.[n.thread.length - 1]?.at ?? n.id,
      note: n,
    }));
  if (!tl) return notes;
  const marks: Item[] = tl.examples.map((e) => ({
    key: `example-${e.id}`,
    kind: e.verdict === 'good' ? 'good' : 'bad',
    // a mark on an element (a nested composition too) with no moment of its own sits where the element comes in
    t:
      e.from ??
      e.t ??
      (e.layer ? tl.tracks.flatMap((x) => x.parts).find((p) => p.layer === e.layer && (!e.scene || p.scene === e.scene))?.start : undefined) ??
      tl.scenes.find((s) => s.id === (e.scene ?? e.layer))?.start ??
      0,
    to: e.to,
    text: e.note,
    where: e.scope === 'composition' ? tr('scope.composition') : whereOf(e),
    open: !e.gone && e.status !== 'resolved',
    at: e.createdAt,
    example: e,
  }));
  return [...notes, ...marks];
}

/** Said about somewhere in the film's time (not the whole composition, an asset, or a reference video): where a tick goes. */
export const inTime = (it: Item) => !it.example || !['composition', 'asset', 'reference'].includes(it.example.scope);
