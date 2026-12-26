// A clip's right-click menu on the timeline (docs/decisions/timeline.md §7): what its keys do, so a person finds them
// here (split at the playhead, trim its head or tail to it, copy, duplicate, delete, ripple delete; each picks the clip
// first and runs the key's own action), rename, its label colour (set_layers label), hide this clip alone (set_layers
// off), open the composition it nests; its own sound off or on (set_layers muted), a video's sound split off onto an
// audio clip under it, the video muted (separate_audio), and the frame a video in a TSX composition shows at the
// playhead held for two seconds (freeze_frame, docs/decisions/media.md#freeze), and an effect or a voice changer put on
// a TSX clip's sound (sound-menu.ts); in a track composition, the picked clips nested as a track composition
// (precompose.ts nestClips, issue 2210); a text's look given to more texts (apply-look-menu.ts, issue 2438). Opened on
// one of several picked clips, what does the same to each (copy, duplicate, delete, label colour, hide, mute, separate
// audio) does it to all of them; opened on a clip that is not picked, to that clip alone. One change, one undo each
// (issue 2168).
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { here } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition } from '../store';
import type { MenuEntries } from '../ui/menu';
import { askName } from '../ui/ask';
import { LABELS } from '../ui/labels';
import { keysFor } from '../shortcuts';
import { clipPlays, pickedClip, rows, type RowEdit } from './timeline-rows';
import { errorWords } from './error-words';
import { libraryRows } from './assets-library';
import { transcribeEntries } from './transcribe';
import { clipCaptions } from './captions';
import { lookEntries } from './apply-look-menu';
import { pickLayer, pickMany, picksOf } from './feedback';
import { openComposition } from './open-composition';
import { splitPicked, trimToPlayhead } from './timeline-split';
import { copyPicked, duplicatePicked } from './timeline-paste';
import { deletePicked } from './delete-elements';
import { labelOfClip } from './timeline-looks';
import { layerName } from './labels';
import { soundEntries as effectsOf } from './sound-menu';
import { nestable, nestClips } from './precompose';

function write(...[op, input, w = here()]: RowEdit<'freeze_frame' | 'set_layers' | 'separate_audio' | 'edit_elements'>) {
  const name = untracked(timelineComposition);
  const v = untracked(rows)?.version;
  if (!name) return;
  void rpc(op, { composition: name, ...input, ...(v ? { base: v } : {}) }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
}

/** The picks an entry acts on for a menu opened on `element`: all that is picked when it is among them, else none. */
const picksWith = (element: string) => {
  const picks = picksOf(untracked(selection));
  const row = untracked(rows)?.rows.find((r) => r.clips.some((c) => c.element === element))?.id ?? '';
  return picks.some((p) => pickedClip(p.layer, row, element)) ? picks : [];
};

/** The clips a menu opened on `c` sets something on: every picked one when `c` is among them, else `c` alone. A locked
 * one is left out, but for `c` itself: a locked layer's own row still sets its label. */
export function clipsWith(c: RowClip): RowClip[] {
  const picks = picksWith(c.element);
  if (picks.length < 2) return [c];
  return (untracked(rows)?.rows ?? []).flatMap((r) =>
    r.clips.filter((x) => x.element === c.element || (!r.locked && !r.layer?.locked && picks.some((p) => pickedClip(p.layer, r.id, x.element)))),
  );
}
export const idsOf = (clips: RowClip[]) => clips.map((x) => x.element);

/** The seconds a frame is held for, as Premiere's and FilmCraft's frame hold segments are by default. */
const HOLD = 2;

/** What a clip's right-click menu holds: nothing for a clip that is locked; its sound's entries for one that makes
 * sound; holding a frame for a video in a TSX composition, which the playhead has to be over. */
export function clipMenu(c: RowClip, locked: boolean, w = here()): MenuEntries {
  if (locked) return [];
  const r = untracked(rows);
  const tag = r?.rows.find((x) => x.tsx && x.id === c.element)?.tsx?.tag;
  const tsx = tag === 'Video';
  const composition = untracked(timelineComposition);
  const at = untracked(playhead);
  const fps = r?.fps ?? 30;
  const inside = at > c.start && at < c.end;
  // the key's own action, on this clip
  const on = (run: () => unknown) => () => {
    pickLayer('', c.element);
    void run();
  };
  // the key's own action, on every picked clip when this is one of them
  const onAll = (run: () => unknown) => () => {
    const picks = picksWith(c.element);
    if (picks.length > 1) pickMany(picks);
    else pickLayer('', c.element);
    void run();
  };
  const clips = clipsWith(c);
  const name = c.name ?? layerName(c.element);
  return [
    {
      label: tr('timeline.clip_split'),
      icon: 'scissors',
      disabled: !inside,
      shortcut: keysFor('split'),
      onSelect: on(() => splitPicked(w)),
      testID: `menu-clip-split-${c.element}`,
    },
    {
      label: tr('timeline.clip_trim_head'),
      icon: 'arrow-right-to-line',
      disabled: !inside,
      shortcut: keysFor('trim-head'),
      onSelect: on(() => trimToPlayhead('head', w)),
      testID: `menu-clip-trim-head-${c.element}`,
    },
    {
      label: tr('timeline.clip_trim_tail'),
      icon: 'arrow-left-to-line',
      disabled: !inside,
      shortcut: keysFor('trim-tail'),
      onSelect: on(() => trimToPlayhead('tail', w)),
      testID: `menu-clip-trim-tail-${c.element}`,
    },
    { type: 'separator' },
    { label: tr('timeline.clip_copy'), icon: 'copy', shortcut: keysFor('copy'), onSelect: onAll(copyPicked), testID: `menu-clip-copy-${c.element}` },
    {
      label: tr('timeline.clip_duplicate'),
      icon: 'copy-plus',
      shortcut: keysFor('duplicate'),
      onSelect: onAll(() => duplicatePicked(w)),
      testID: `menu-clip-duplicate-${c.element}`,
    },
    {
      label: tr('timeline.rename'),
      icon: 'pencil-line',
      onSelect: () =>
        void askName({ title: tr('timeline.rename'), name, action: tr('timeline.rename') }).then(
          (to) => to && write('edit_elements', { elements: [{ element: c.element, name: to }] }, w),
        ),
      testID: `menu-clip-rename-${c.element}`,
    },
    {
      label: tr('timeline.pick_label'),
      icon: 'palette',
      submenu: [
        ...LABELS.map((l) => ({
          label: tr(`timeline.label_${l}`),
          icon: { dot: l },
          checked: clips.every((x) => !!x.label && labelOfClip(x) === l),
          onSelect: () => write('set_layers', { elements: idsOf(clips), label: l }, w),
          testID: `menu-clip-label-${l}-${c.element}`,
        })),
        { type: 'separator' },
        {
          label: tr('timeline.label_reset'),
          icon: 'rotate-ccw',
          disabled: clips.every((x) => !x.label),
          onSelect: () => write('set_layers', { elements: idsOf(clips), label: null }, w),
          testID: `menu-clip-label-reset-${c.element}`,
        },
      ],
      testID: `menu-clip-label-${c.element}`,
    },
    c.off
      ? {
          label: clips.length > 1 ? tr('timeline.clip_show_many', { n: clips.length }) : tr('timeline.clip_show'),
          icon: 'eye',
          onSelect: () => write('set_layers', { elements: idsOf(clips), off: false }, w),
          testID: `menu-clip-show-${c.element}`,
        }
      : {
          label: clips.length > 1 ? tr('timeline.clip_hide_many', { n: clips.length }) : tr('timeline.clip_hide'),
          icon: 'eye-off',
          onSelect: () => write('set_layers', { elements: idsOf(clips), off: true }, w),
          testID: `menu-clip-hide-${c.element}`,
        },
    r?.layout === 'tracks' && {
      label: tr('timeline.clip_nest'),
      icon: 'layers-plus',
      shortcut: keysFor('nest-clips'),
      onSelect: () => void nestClips(nestable(c.element), w),
      testID: `menu-clip-nest-${c.element}`,
    },
    c.composition && {
      label: tr('timeline.clip_open'),
      icon: 'layers',
      onSelect: () => openComposition(c.composition!),
      testID: `menu-clip-open-${c.element}`,
    },
    { type: 'separator' },
    tsx && {
      label: tr('timeline.clip_freeze'),
      icon: 'pause',
      disabled: at < c.start || at > c.end,
      onSelect: () => write('freeze_frame', { element: c.element, at: `${Math.round(at * fps)}f`, duration: HOLD }, w),
      testID: `menu-clip-freeze-${c.element}`,
    },
    ...(c.sound
      ? soundEntries(
          c,
          clips.filter((x) => x.sound),
          w,
        )
      : []),
    // its whole file, once, however many clips are cut from it
    ...(c.sound ? transcribeEntries(fileOf(c), c.element) : []),
    ...clipCaptions(c, w),
    ...lookEntries(c, w),
    // its own effects, in a composition written in TSX, where they are nodes inside it
    ...((tag === 'Audio' || tag === 'Video') && composition ? [{ type: 'separator' as const }, ...effectsOf(composition, c.element, w)] : []),
    { type: 'separator' },
    {
      label: tr('timeline.clip_ripple_delete'),
      icon: 'arrow-left',
      shortcut: keysFor('ripple-delete'),
      disabled: r?.layout !== 'tracks',
      onSelect: onAll(() => deletePicked({ ripple: true })),
      testID: `menu-clip-ripple-delete-${c.element}`,
    },
    {
      label: tr('timeline.clip_delete'),
      icon: 'trash',
      destructive: true,
      shortcut: keysFor('delete'),
      onSelect: onAll(() => deletePicked()),
      testID: `menu-clip-delete-${c.element}`,
    },
  ];
}

/** The video or sound a clip plays, as the library knows it. */
function fileOf(c: RowClip) {
  const name = (c.wave?.src ?? c.src)?.replace(/^\//, '');
  if (!name) return [];
  const row = untracked(libraryRows).find((r) => r.name === name);
  return [
    { name, title: name.split('/').pop()!, media: clipPlays(c) === 'audio' ? 'audio' : 'video', ...(row?.transcript ? { transcript: true as const } : {}) },
  ];
}

/** The sound entries of a menu opened on `c`, for `clips`: those of the picked ones that make sound, `c` among them. */
function soundEntries(c: RowClip, clips: RowClip[], w = here()): MenuEntries {
  return [
    c.muted
      ? {
          label: tr('timeline.clip_unmute'),
          icon: 'volume-2',
          onSelect: () => write('set_layers', { elements: idsOf(clips), muted: false }, w),
          testID: `menu-clip-unmute-${c.element}`,
        }
      : {
          label: tr('timeline.clip_mute'),
          icon: 'volume-x',
          onSelect: () => write('set_layers', { elements: idsOf(clips), muted: true }, w),
          testID: `menu-clip-mute-${c.element}`,
        },
    clipPlays(c) === 'video' &&
      !c.muted && {
        label: tr('timeline.clip_separate_audio'),
        icon: 'audio-lines',
        onSelect: () => write('separate_audio', { elements: idsOf(clips.filter((x) => clipPlays(x) === 'video' && !x.muted)) }, w),
        testID: `menu-clip-separate-${c.element}`,
      },
  ];
}
