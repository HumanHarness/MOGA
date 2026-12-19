// The timeline's ＋ (docs/decisions/timeline.md §7.3): a text, a shape, an adjustment element or an empty composition,
// added at the playhead (add_elements), 3 s, on the picked clip's track (up to a free one, as a paste goes) or above the
// picked layer, and picked at once so it can be edited on the frame. A camera and a null (docs/decisions/camera.md) are
// added to a composition written in TSX from the playhead to its end (add_camera, add_null), on top; a track
// composition offers neither, nor an adjustment. One change, one undo.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { op, rpc } from '../api';
import { here } from '../scope';
import { playhead, refresh, selection, tell, timelineComposition } from '../store';
import { IconButton } from '../ui/button';
import { menuOpener, RightMenu, type MenuEntries } from '../ui/menu';
import { pickLayer } from './feedback';
import { iconOfTrack } from './labels';
import { rows } from './timeline-rows';
import { errorWords } from './error-words';

const KINDS = ['text', 'shape', 'adjustment', 'composition', 'camera', 'null'] as const;
type Kind = (typeof KINDS)[number];
/** What a track composition's ＋ offers: no camera, null or adjustment, a layer composition's tools (a track
 * composition is for cutting, in fixed 2D; the operations refuse them there). */
const ON_TRACKS: readonly Kind[] = ['text', 'shape', 'composition'];

/** Adds one element of a kind where the ＋ puts it, then picks it. */
export function addElement(kind: Kind, w = here()) {
  const name = untracked(timelineComposition);
  const r = untracked(rows);
  if (!name || !r) return;
  const picked = untracked(selection);
  const layer = picked?.scope === 'layer' ? picked.layer : null;
  // the picked clip's track, or the picked layer's row
  const where =
    layer === null
      ? {}
      : r.layout === 'tracks'
        ? { track: r.rows.find((x) => x.clips.some((c) => c.element === layer))?.id }
        : r.rows.some((x) => x.id === layer)
          ? { row: layer }
          : {};
  if (kind === 'camera' || kind === 'null') {
    const at = Math.max(0, untracked(playhead));
    void op<{ element: string }>(kind === 'camera' ? 'add_camera' : 'add_null', { composition: name, ...(at > 0 ? { at } : {}) }, w).then(
      async (out) => {
        await w.run(refresh);
        w.run(() => pickLayer('', out.element));
      },
      (e: unknown) => w.run(() => tell(errorWords(e))),
    );
    return;
  }
  void rpc(
    'add_elements',
    {
      composition: name,
      items: [{ kind }],
      start: Math.max(0, untracked(playhead)),
      ...where,
      ...(kind === 'text' ? { text: tr('timeline.new_text') } : {}),
      ...(r.version ? { base: r.version } : {}),
    },
    w,
  ).then(
    async (out: { elements: TimedElement[] }) => {
      await w.run(refresh);
      w.run(() => pickLayer('', out.elements[0]!.element));
    },
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
}

/** Puts an imported shared layer (a layer package's, `@scope/name/<layer>`) into the composition on the timeline at the
 * playhead, for its own length, as the ＋ places a kind, then picks it. False when no composition is open to take it. */
export async function placeLayer(ref: string, w = here()): Promise<boolean> {
  const name = untracked(timelineComposition);
  const r = untracked(rows);
  if (!name || !r) return false;
  const out = await rpc(
    'add_elements',
    { composition: name, items: [{ package: ref }], start: Math.max(0, untracked(playhead)), ...(r.version ? { base: r.version } : {}) },
    w,
  );
  await w.run(refresh);
  w.run(() => pickLayer('', out.elements[0]!.element));
  return true;
}

/** The ＋ beside the magnet: a press opens the kinds to add. */
export function AddButton() {
  const w = here();
  const opener = menuOpener();
  const items = (): MenuEntries =>
    (rows()?.layout === 'tracks' ? ON_TRACKS : KINDS).map((k) => ({
      label: tr(`timeline.add_${k}`),
      icon: iconOfTrack({ type: k }),
      onSelect: () => addElement(k, w),
      testID: `timeline-add-${k}`,
    }));
  return (
    <RightMenu class="" items={items} opener={opener}>
      <IconButton icon="plus" label={tr('timeline.add')} size="sm" onPress={opener.hold} testID="timeline-add" />
    </RightMenu>
  );
}
