// A clip's right-click menu on the timeline (docs/decisions/timeline.md §7): its own sound off or on (set_layers muted),
// and a video's sound split off onto an audio clip under it, the video muted (separate_audio). One change, one undo each.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { here } from '../scope';
import { refresh, tell, timelineComposition } from '../store';
import type { MenuEntries } from '../ui/menu';
import { changedSince } from './held-timing';
import { rows } from './timeline-rows';

function write(op: string, input: Record<string, unknown>, w = here()) {
  const name = untracked(timelineComposition);
  const v = untracked(rows)?.version;
  if (!name) return;
  void rpc(op, { composition: name, ...input, ...(v ? { base: v } : {}) }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(changedSince(e) ? tr('timeline.changed_since') : String((e as Error)?.message ?? e))),
  );
}

/** What a clip's right-click menu holds: nothing for a clip that makes no sound, or one that is locked. */
export function clipMenu(c: RowClip, locked: boolean, w = here()): MenuEntries {
  if (locked || !c.sound) return [];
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
