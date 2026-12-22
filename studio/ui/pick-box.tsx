// A picked component's box on a frame: an edge where the stage draws it, its icon and name on a tab, and nothing
// over the element itself, so its colours stay as they are (#1650). The preview draws the hovered and picked ones; a tab
// in compare mode draws the changed ones on both sides. The edge is four thin fills, not a border (dashed.tsx).
import { Text, View } from 'nsh';
import type { Region } from '../api';
import { Icon, type IconName, type Tone } from './icon';
import { LOOK, type Label } from './labels';
import { Dashed } from './dashed';

const PRIMARY = {
  boxSoft: 'bg-primary/12',
  fill: 'bg-primary',
  fillSoft: 'bg-primary/70',
  solid: 'bg-primary',
  on: 'text-primary-foreground',
  onTone: 'primary-foreground' as Tone,
};
/** A picked box's edge and a hovered one's dashes (px). */
const EDGE = 1.5;
const HOVER_EDGE = 1;
/** The tab's height (h-5), and the most it takes across: a longer name ends in an ellipsis. */
const TAB_H = 20;
const TAB_MAX = 240;
/** Narrower than this, the tab shows the icon alone: a name cut to a letter or two says nothing. */
const ICON_ONLY = 56;
/** How far a picked box's tab sits under its bottom edge: past the transform box's handles, which stand half out of the
 * edge (transform-box.tsx HANDLE 8), so the tab never covers one. */
const UNDER = 6;

/** `box` in composition pixels, `k` the frame's pixels per composition pixel, `frame` the frame's size in composition
 * pixels; `strong` is picked, else hovered. In `label`'s colour when given (the element's kind, or its composition's),
 * as After Effects outlines a layer in its label colour, so elements on top of each other are told apart.
 * The box is the part of it on the frame. The tab, square-cornered and on one line, is as wide as its name up to TAB_MAX, moved
 * left rather than past the frame's right edge. A hovered box's tab sits on its top edge, as Figma names a layer. A picked
 * box's sits under it, clear of the handles: the top edge's middle is where the transform box's scale and turn handles are
 * grabbed (#1652). Where the frame has no room on that side the tab takes the other, and with room on neither it sits
 * inside the box. `tab` false leaves the edge alone (the preview header's labels switch, pick-labels.tsx). `area` is where
 * it may be drawn, in the frame's points from its top left: the canvas around the frame on the preview, where an element
 * moved off the frame is still outlined as After Effects does (preview-zoom.tsx); the frame when not given. */
export function Box(p: {
  box: Region;
  name: string;
  icon?: IconName;
  strong: boolean;
  k: number;
  frame: { w: number; h: number };
  label?: Label;
  /** The transform box draws the exact corners. Keep the tab and bounds without a second, axis-aligned edge. */
  traced?: boolean;
  /** Whether the name tab shows (default true). */
  tab?: boolean;
  /** Where it was and is no more (compare mode's after side): a dashed outline in its colour over a faint tint (dashed.tsx). */
  ghost?: boolean;
  /** Where it may be drawn, in the frame's points from its top left (default the frame). */
  area?: { x: number; y: number; w: number; h: number };
  testID?: string;
}) {
  const look = () => (p.label ? LOOK[p.label] : PRIMARY);
  const A = () => p.area ?? { x: 0, y: 0, w: p.frame.w * p.k, h: p.frame.h * p.k };
  const W = () => A().w;
  // the part of the box in its area, in the frame's points
  const shown = () => {
    const a = A();
    const x0 = Math.max(a.x, p.box.x * p.k),
      y0 = Math.max(a.y, p.box.y * p.k),
      x1 = Math.min(a.x + a.w, (p.box.x + p.box.w) * p.k),
      y1 = Math.min(a.y + a.h, (p.box.y + p.box.h) * p.k);
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  };
  const tabTop = () => {
    const b = shown()!,
      fitsAbove = b.y - A().y >= TAB_H,
      fitsUnder = b.y + b.h + UNDER + TAB_H <= A().y + A().h;
    if (p.strong && !p.ghost) return fitsUnder ? b.y + b.h + UNDER : fitsAbove ? b.y - TAB_H : b.y + b.h - TAB_H;
    return fitsAbove ? b.y - TAB_H : b.y;
  };
  const room = () => Math.min(TAB_MAX, W());
  return (
    <If when={shown()}>
      <>
        <If when={p.ghost}>
          <View
            class={`absolute ${look().boxSoft}`}
            style={{ left: shown()!.x, top: shown()!.y, width: shown()!.w, height: shown()!.h, pointerEvents: 'none' }}
          />
        </If>
        <If
          when={p.strong && !p.ghost}
          else={<Dashed left={shown()!.x} top={shown()!.y} w={shown()!.w} h={shown()!.h} t={p.ghost ? 2 : HOVER_EDGE} fill={look().solid} testID={p.testID} />}
        >
          <If when={p.traced} else={<Edge at={shown()!} t={EDGE} fill={look().solid} testID={p.testID} />}>
            <View
              class="absolute"
              style={{ left: shown()!.x, top: shown()!.y, width: shown()!.w, height: shown()!.h, pointerEvents: 'none' }}
              testID={p.testID}
            />
          </If>
        </If>
        {/* across its whole area: the gap before the tab gives way first, so a tab near the right edge moves left */}
        <If when={p.tab ?? true}>
          <View class="absolute flex-row" style={{ left: A().x, top: tabTop(), width: W(), pointerEvents: 'none' }}>
            <View style={{ width: shown()!.x - A().x, flexShrink: 1, minWidth: 0 }} />
            <View
              class={`h-5 shrink-0 flex-row items-center gap-(--space-1) px-(--space-2) ${p.strong ? look().fill : look().fillSoft}`}
              style={{ maxWidth: room() }}
              testID={p.testID ? `${p.testID}-tab` : undefined}
            >
              <If when={p.icon}>
                <Icon name={p.icon!} size={14} tone={look().onTone} />
              </If>
              <If when={!p.icon || room() >= ICON_ONLY}>
                <Text class={`min-w-0 shrink truncate text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${look().on}`}>
                  {p.name}
                </Text>
              </If>
            </View>
          </View>
        </If>
      </>
    </If>
  );
}

/** A box's solid edge, `t` thick, inside it: four fills along its sides. */
export function Edge(p: { at: { x: number; y: number; w: number; h: number }; t: number; fill: string; testID?: string }) {
  return (
    <View class="absolute" style={{ left: p.at.x, top: p.at.y, width: p.at.w, height: p.at.h, pointerEvents: 'none' }} testID={p.testID}>
      <View class={`absolute inset-x-0 top-0 ${p.fill}`} style={{ height: p.t }} />
      <View class={`absolute inset-x-0 bottom-0 ${p.fill}`} style={{ height: p.t }} />
      <View class={`absolute inset-y-0 left-0 ${p.fill}`} style={{ width: p.t }} />
      <View class={`absolute inset-y-0 right-0 ${p.fill}`} style={{ width: p.t }} />
    </View>
  );
}
