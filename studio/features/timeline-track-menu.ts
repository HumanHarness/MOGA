// A track's right-click menu on the timeline panel (timeline-panel.tsx, track compositions): a track added above or below
// it, moved up or down with what is on it, its height (small, medium, large), its gaps closed, or deleted
// (docs/decisions/timeline.md#row-header).
import { t as tr } from 'nsh/i18n';
import type { TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { afterYes } from '../ui/ask';
import type { MenuEntries } from '../ui/menu';
import { rows, type RowEdit } from './timeline-rows';
import { trackCaptions } from './captions';
import { precompose } from './precompose';
import { untracked } from 'nsh';
import { timelineComposition } from '../store';
import { closeGaps, gapAt } from './timeline-gaps';
import { setTrackHeight, TRACK_HEIGHTS, trackSize, type TrackSize } from './timeline-track-height';

/** A track's right-click menu: add a track above or below it, move it up or down, close its gaps, delete it. Its place is counted from
 * the bottom as the document keeps them (the rows list the top first). */
export function trackMenu(r: TimelineRow, write: (...args: RowEdit<'add_track' | 'delete_track' | 'move_track'>) => Promise<unknown>): MenuEntries {
  const all = (rows()?.rows ?? []).filter((x) => !x.layer);
  const n = all.length;
  const at = n - 1 - all.findIndex((x) => x.id === r.id);
  const name = r.name ?? tr('timeline.track_numbered', { n: at + 1 });
  const gone = () => void write('delete_track', { track: r.id });
  // a gap: a stretch before a clip that no clip covers, from the start
  const hasGap = r.clips.some((c) => gapAt(r.clips, c.start - 1e-6) !== null);
  return [
    { type: 'separator' },
    {
      label: tr('timeline.track_add_above'),
      icon: 'plus',
      onSelect: () => void write('add_track', { at: at + 1 }),
      testID: `menu-timeline-add-above-${r.id}`,
    },
    { label: tr('timeline.track_add_below'), icon: 'plus', onSelect: () => void write('add_track', { at }), testID: `menu-timeline-add-below-${r.id}` },
    {
      label: tr('timeline.track_move_up'),
      icon: 'arrow-up',
      disabled: at >= n - 1,
      onSelect: () => void write('move_track', { track: r.id, to: at + 1 }),
      testID: `menu-timeline-move-up-${r.id}`,
    },
    {
      label: tr('timeline.track_move_down'),
      icon: 'arrow-down',
      disabled: at <= 0,
      onSelect: () => void write('move_track', { track: r.id, to: at - 1 }),
      testID: `menu-timeline-move-down-${r.id}`,
    },
    {
      label: tr('timeline.track_height'),
      icon: 'rows-3',
      submenu: (Object.keys(TRACK_HEIGHTS) as TrackSize[]).map((k) => ({
        label: tr(`timeline.track_height_${k}`),
        icon: 'circle' as const,
        checked: trackSize(r) === k,
        onSelect: () => setTrackHeight(r.id, TRACK_HEIGHTS[k]),
        testID: `menu-timeline-height-${k}-${r.id}`,
      })),
      testID: `menu-timeline-height-${r.id}`,
    },
    {
      label: tr('timeline.close_gaps'),
      icon: 'arrow-left-to-line',
      disabled: !!r.locked || !hasGap,
      onSelect: () => void closeGaps(r.id),
      testID: `menu-timeline-close-gaps-${r.id}`,
    },
    ...trackCaptions(r),
    {
      label: tr('menu.preview.precompose'),
      icon: 'combine',
      disabled: !!r.locked || !r.clips.length,
      onSelect: () => void precompose(untracked(timelineComposition), [r.id]),
      testID: `menu-timeline-precompose-${r.id}`,
    },
    { type: 'separator' },
    {
      label: tr('timeline.track_delete'),
      icon: 'trash',
      destructive: true,
      disabled: n <= 1 || !!r.locked,
      // an empty track goes at once; one that holds anything asks first, saying how much goes with it
      onSelect: r.clips.length
        ? afterYes(
            {
              title: tr('timeline.track_delete_title', { name }),
              body: tr('timeline.track_delete_body', { count: r.clips.length }),
              action: tr('timeline.track_delete'),
            },
            gone,
          )
        : gone,
      testID: `menu-timeline-delete-${r.id}`,
    },
  ];
}
