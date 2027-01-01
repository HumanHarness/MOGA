import { previewFormat } from './preview-format';
// What is outlined over the preview's frame (preview.tsx, phone-stage.tsx): the element under the pointer (dashed), the
// picked ones (solid) where the stage draws them now, the others' picks on this composition (presence-stage.tsx), what
// just changed, what is lit, and what a circled region holds at the frame shown (set by preview.tsx as the playhead
// moves).
import { computed } from 'nsh';
import { drawnBoxes } from '../../core/preview-boxes.ts';
import { partName, type PagePart } from '../../core/page-parts.ts';
import { transformShown } from './held-transform';
import type { Region } from '../api';
import { scoped } from '../scope';
import { playhead, selection } from '../store';
import { Box } from '../ui/pick-box';
import type { IconName } from '../ui/icons';
import { LitOnStage } from './feedback-lit';
import { picksOf } from './feedback';
import { hovered } from './element-hover';
import { elementIcon, layerName } from './labels';
import { pickLabels } from './pick-labels';
import { JustChanged, OthersOnStage } from './presence-stage';
import { UnitsOnStage } from './preview-units';
import { drawnId, followed, followList, picksKey } from './stage-follow';

/** A page's part by what it is: its markup, an object in space, or what code draws. */
export const PART_ICON: Record<PagePart['is'], IconName> = { html: 'globe', three: 'box', canvas: 'file-code' };

/** What a circled region holds at the frame shown, by element. */
export const regionNow = scoped<Record<string, Region>>({});

/** The component under the pointer (dashed) and the picked ones (solid), each with its name on a tab. A picked
 * element's outline is where the stage draws it on the frame shown, so it follows the element as the playhead moves
 * and is gone while the element is not drawn; until the stage answers, it is where it was picked. `area`, the canvas
 * around the frame in the frame's points, is where they may be drawn: an element moved off the frame is outlined there. */
export function Outlines(props: { width: number; area?: { x: number; y: number; w: number; h: number } }) {
  const k = computed(() => props.width / (previewFormat()?.width ?? 1920));
  const frame = computed(() => ({
    w: previewFormat()?.width ?? 1920,
    h: previewFormat()?.height ?? 1080,
  }));
  const picks = computed(() => picksOf(selection()));
  // what the stage says it draws now, for this window's picks and the others' (presence-stage.tsx)
  const all = computed(() => {
    const f = followed();
    return f && f.key === picksKey(followList()) ? f.boxes : null;
  });
  const live = computed(() => {
    const draft = transformShown();
    if (draft)
      return drawnBoxes(draft.boxes).map(({ id, box, frame }) => ({
        layer: picks().find((p) => drawnId(p.layer) === id)?.layer ?? id,
        box,
        frame,
      }));
    return all()?.filter((b) => picks().some((p) => p.layer === b.layer)) ?? null;
  });
  const still = computed(() => {
    const s = selection();
    if (!s) return [];
    if (s.boxes) return Object.entries(s.boxes).map(([layer, box]) => ({ layer, box }));
    return s.box && s.layer ? [{ layer: s.layer, box: s.box }] : [];
  });
  const shown = computed(() => (picks().length ? (live() ?? still()) : still()));
  const partsShown = computed(() => {
    const s = selection();
    const p = s?.pageParts;
    if (!p || !s?.codeLayers?.length || Math.abs(playhead() - p.t) > 1e-3) return null;
    return p.in.flatMap(({ inPage, at }) => inPage.parts.map((part, i) => ({ part, at: at[i]! })));
  });
  return (
    <>
      <If when={hovered() && !picks().some((p) => p.layer === hovered()!.layer)}>
        <Box
          box={hovered()!.box}
          name={layerName(hovered()!.layer)}
          icon={elementIcon(hovered()!.layer)}
          strong={false}
          k={k()}
          frame={frame()}
          area={props.area}
          tab={pickLabels()}
          testID="hovered-box"
        />
      </If>
      {shown().map((b) => (
        <Box
          box={b.box}
          name={layerName(b.layer)}
          icon={elementIcon(b.layer)}
          strong
          k={k()}
          frame={frame()}
          area={props.area}
          traced={!!props.area && 'frame' in b && !!b.frame}
          tab={pickLabels()}
          testID={`picked-box-${b.layer}`}
        />
      ))}
      {/* where the others on this composition are: their picks outlined in their colour (presence-stage.tsx) */}
      <OthersOnStage boxes={all()} k={k()} frame={frame()} />
      <JustChanged boxes={all()} k={k()} frame={frame()} />
      <LitOnStage boxes={all()} k={k()} />
      <UnitsOnStage boxes={all()} k={k()} />
      {/* the parts of a page under the region or the double click, where they were at the moment they were read */}
      {(partsShown() ?? []).map(({ part, at }) => (
        <Box box={at} name={partName(part)} icon={PART_ICON[part.is]} strong k={k()} frame={frame()} area={props.area} tab={pickLabels()} testID="page-part" />
      ))}
      {/* a circled region: what is in it on the frame shown, which changes as the playhead moves through its stretch; a
          picked one is outlined above where the stage draws it now (moved by a drag too), so not again where it was, and one a person took out of it is not outlined */}
      {Object.entries(regionNow())
        .filter(([name]) => selection()?.byHand?.[name] !== false && !shown().some((p) => p.layer === name))
        .map(([name, b]) => (
          <Box
            box={b}
            name={layerName(name)}
            icon={elementIcon(name)}
            strong
            k={k()}
            frame={frame()}
            area={props.area}
            tab={pickLabels()}
            testID={`region-now-${name}`}
          />
        ))}
    </>
  );
}
