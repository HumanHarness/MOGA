// A clip's right-click menu on the timeline (docs/decisions/timeline.md §7): its own sound off or on (set_layers muted),
// a video's sound split off onto an audio clip under it, the video muted (separate_audio), and the frame a video in a
// TSX composition shows at the playhead held for two seconds (freeze_frame, docs/decisions/media.md#freeze), and an
// effect or a voice changer put on a TSX clip's sound (sound-menu.ts). One change, one undo each.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { here } from '../scope';
import { playhead, refresh, tell, timelineComposition } from '../store';
import type { MenuEntries } from '../ui/menu';
import { rows, type RowEdit } from './timeline-rows';
import { errorWords } from './error-words';
import { soundEntries as effectsOf } from './sound-menu';

function write(...[op, input, w = here()]: RowEdit<'freeze_frame' | 'set_layers' | 'separate_audio'>) {
  const name = untracked(timelineComposition);
  const v = untracked(rows)?.version;
  if (!name) return;
  void rpc(op, { composition: name, ...input, ...(v ? { base: v } : {}) }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
}

/** The seconds a frame is held for, as Premiere's and FilmCraft's frame hold segments are by default. */
const HOLD = 2;

/** What a clip's right-click menu holds: nothing for a clip that is locked; its sound's entries for one that makes
 * sound; holding a frame for a video in a TSX composition, which the playhead has to be over. */
export function clipMenu(c: RowClip, locked: boolean, w = here()): MenuEntries {
  if (locked) return [];
  const r = untracked(rows);
  const tag = r?.rows.find((x) => x.tsx && x.id === c.element)?.tsx?.tag;
  const tsx = tag === 'Video';
  const name = untracked(timelineComposition);
  const at = untracked(playhead);
  const fps = r?.fps ?? 30;
  return [
    tsx && {
      label: tr('timeline.clip_freeze'),
      icon: 'pause',
      disabled: at < c.start || at > c.end,
      onSelect: () => write('freeze_frame', { element: c.element, at: `${Math.round(at * fps)}f`, duration: HOLD }, w),
      testID: `menu-clip-freeze-${c.element}`,
    },
    ...(c.sound ? soundEntries(c, w) : []),
    // its own effects, in a composition written in TSX, where they are nodes inside it
    ...((tag === 'Audio' || tag === 'Video') && name ? [{ type: 'separator' as const }, ...effectsOf(name, c.element, w)] : []),
  ];
}

function soundEntries(c: RowClip, w = here()): MenuEntries {
  return [
    c.muted
      ? {
          label: tr('timeline.clip_unmute'),
          icon: 'volume-2',
          onSelect: () => write('set_layers', { elements: [c.element], muted: false }, w),
          testID: `menu-clip-unmute-${c.element}`,
        }
      : {
          label: tr('timeline.clip_mute'),
          icon: 'volume-x',
          onSelect: () => write('set_layers', { elements: [c.element], muted: true }, w),
          testID: `menu-clip-mute-${c.element}`,
        },
    c.type === 'video' &&
      !c.muted && {
        label: tr('timeline.clip_separate_audio'),
        icon: 'audio-lines',
        onSelect: () => write('separate_audio', { elements: [c.element] }, w),
        testID: `menu-clip-separate-${c.element}`,
      },
  ];
}
