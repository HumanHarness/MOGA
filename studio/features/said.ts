// What was said about the open composition, one list for every place that shows it: people's comments and good / bad
// marks, each with its kind, its moment (or stretch) and whether it still waits. The feedback panel lists them as rows;
// the preview's play bar marks where each one was said.
import { clipOf } from './timeline-rows';
import type { Example, Note } from '../api';
import type { TargetNow } from '../../core/feedback-place.ts';
import { listedAsNote, shownNotes, timeline, examples, noteComposition } from '../store';
import { waiting } from './note-detail';
import { isSound } from './tab-look';
import { t as tr } from 'nsh/i18n';
import { layerName } from './labels';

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
  /** Whose colour it is drawn in: the person or agent who said it, and their name. */
  who?: string;
  whoName?: string;
  /** Resolved (hidden from the bar, listed under 已解决), or lapsed: open with every target gone (listed under 已失效). */
  resolved?: boolean;
  lapsed?: boolean;
  /** What it is about now, each gone or rebuilt as the server worked out (core/feedback-place.ts). */
  targets?: TargetNow[];
};
/** Who said a note, for its colour: the account, else the agent's program, else the name. */
const whoOf = (n: Note) => n.by?.user?.id ?? (n.by?.kind === 'agent' ? `agent:${n.by.client ?? ''}` : n.author);
const nameOf = (n: Note) => n.by?.user?.name ?? (n.by?.kind === 'agent' || n.author === 'agent' ? (n.by?.client ?? 'Agent') : tr('chat.me'));
/** A comment on a picture or a text: the item whole, with no clock (a video and a sound have one). */
const untimed = (n: Note) => !!n.on && !n.on.startsWith('reference:') && !isSound(n.on);
const whereOf = (x: { scene?: string; layer?: string; layers?: string[]; track?: string; scope?: string }) =>
  x.layers && x.layers.length > 1
    ? tr('comments.at_layer', { name: x.layers.map(layerName).join(tr('common.list_sep')) })
    : x.layer
      ? tr('comments.at_layer', { name: layerName(x.layer) })
      : x.track
        ? tr('comments.at_track', { name: x.track })
        : x.scene
          ? tr('comments.at_scene', { name: x.scene })
          : '';

/** `lapsed`: keep lapsed feedback too (the panel lists it under 已失效; the bar leaves it out). */
export function items(opts: { lapsed?: boolean } = {}): Item[] {
  const notes: Item[] = shownNotes()
    // lapsed (every target gone) is listed under 已失效 in the panel, not shown on the bar
    .filter((n) => !n.lost && (opts.lapsed || !n.placed?.lapsed) && listedAsNote(n))
    .map((n) => ({
      key: `note-${n.id}`,
      kind: 'comment' as const,
      t: n.placed?.t ?? n.t,
      to: n.placed ? n.placed.to : n.to,
      who: whoOf(n),
      whoName: nameOf(n),
      ...(n.status === 'resolved' && n.review !== 'waiting' ? { resolved: true } : {}),
      ...(n.placed?.lapsed ? { lapsed: true } : {}),
      ...(n.placed?.targets.length ? { targets: n.placed.targets } : {}),
      ...(untimed(n) ? { untimed: true } : {}),
      text: n.text,
      where: whereOf(n),
      open: waiting(n) || n.review === 'waiting',
      at: n.thread?.[n.thread.length - 1]?.at ?? n.id,
      note: n,
    }));
  // the good and bad marks of the composition or the video in front; a picture, a sound or a text takes comments only
  const film = noteComposition();
  const judged = timeline()?.examples ?? (film ? examples().filter((e) => e.composition === film) : []);
  // a mark is listed from its example (its snapshot, clip); where it is now comes with its note (the same record)
  const placedOf = (id: string) => shownNotes().find((n) => n.id === id)?.placed;
  const marks: Item[] = judged.map((e) => ({
    key: `example-${e.id}`,
    kind: e.verdict === 'good' ? 'good' : 'bad',
    // a mark on an element (a nested composition too) with no moment of its own sits where the element comes in
    t: e.from ?? e.t ?? (e.layer ? clipOf(e.layer)?.start : undefined) ?? 0,
    to: e.to,
    text: e.note,
    where: e.scope === 'composition' ? tr('scope.composition') : whereOf(e),
    open: !e.gone && (e.status !== 'resolved' || e.review === 'waiting'),
    ...(e.status === 'resolved' && e.review !== 'waiting' ? { resolved: true } : {}),
    ...(placedOf(e.id)?.targets.length ? { targets: placedOf(e.id)!.targets } : {}),
    ...(placedOf(e.id)?.lapsed ? { lapsed: true } : {}),
    at: e.createdAt,
    example: e,
  }));
  return [...notes, ...(opts.lapsed ? marks : marks.filter((m) => !m.lapsed))];
}

/** Said about somewhere in the film's time (not the whole composition, an asset, or a reference video): where a tick goes. */
export const inTime = (it: Item) => !it.example || !['composition', 'asset', 'reference'].includes(it.example.scope);
