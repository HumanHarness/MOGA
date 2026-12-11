// Where the others on this composition are (docs/decisions/studio.md#presence): on the frame, the elements each one has
// picked or is changing, outlined in that participant's colour, with one name tab over them all (小林 · 5); past
// MANY elements only the frame round them all, so a select-all does not cover the picture in lines. On the play bar, a
// line where each one's playhead stopped, with their face. What the stage draws comes from the same follow as this
// window's own picks (preview-stage.ts followList), so the outlines move with the elements as the playhead does.
import { createMotion, reduceMotion, Text, View, type JSX } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Region } from '../api';
import { LOOK } from '../ui/labels';
import type { FollowedBox } from './preview-stage';
import { outlinesOf, placeTabs, TAB_MAX } from './presence-where';
import { Face, labelOf, othersHere } from './presence';
import { landedHere } from './presence-changed';

/** An outline's line (px), and the name tab's height (px, h-5). */
const EDGE = 2;

/** The four edges of a box, in frame pixels, clipped to the frame; nothing when it is off the frame. */
function Edges(props: { box: Region; k: number; frame: { w: number; h: number }; fill: string; testID?: string }) {
  const r = () => {
    const x0 = Math.max(0, props.box.x * props.k),
      y0 = Math.max(0, props.box.y * props.k),
      x1 = Math.min(props.frame.w * props.k, (props.box.x + props.box.w) * props.k),
      y1 = Math.min(props.frame.h * props.k, (props.box.y + props.box.h) * props.k);
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  };
  const edge = (left: number, top: number, width: number, height: number, testID?: string) => (
    <View class={`absolute ${props.fill}`} style={{ left, top, width, height, pointerEvents: 'none' }} testID={testID} />
  );
  return (
    <If when={r()}>
      <View class="absolute" style={{ left: 0, top: 0, pointerEvents: 'none' }}>
        {edge(r()!.x, r()!.y, r()!.w, EDGE, props.testID)}
        {edge(r()!.x, r()!.y + r()!.h - EDGE, r()!.w, EDGE)}
        {edge(r()!.x, r()!.y, EDGE, r()!.h)}
        {edge(r()!.x + r()!.w - EDGE, r()!.y, EDGE, r()!.h)}
      </View>
    </If>
  );
}

/** One participant's outlines and tab; `id` picks the colour (labelOf), the same as their face's. */
type Shown = { id: string; lines: Region[]; name: string; at: { x: number; y: number } };

function One(props: { s: Shown; k: number; frame: { w: number; h: number }; testID?: string }) {
  const look = () => LOOK[labelOf(props.s.id)];
  const id = props.testID ?? 'presence';
  return (
    <>
      {props.s.lines.map((b) => (
        <Edges box={b} k={props.k} frame={props.frame} fill={look().solid} testID={`${id}-outline`} />
      ))}
      <View
        class={`absolute h-5 flex-row items-center px-(--space-2) ${look().fill}`}
        style={{ left: props.s.at.x, top: props.s.at.y, maxWidth: TAB_MAX, pointerEvents: 'none' }}
        testID={`${id}-tab`}
      >
        <Text class={`truncate text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${look().on}`}>{props.s.name}</Text>
      </View>
    </>
  );
}

/** The others' outlines over the frame; `boxes` is what the stage says it draws now for everything it follows. */
export function OthersOnStage(props: { boxes: FollowedBox[] | null; k: number; frame: { w: number; h: number } }) {
  const shown = (): Shown[] => {
    if (!props.boxes) return [];
    // one whose version just landed here is drawn by that (JustChanged), with its words, until it fades
    const landedBy = new Set(landedHere().map((l) => l.id));
    const each = othersHere().flatMap((p) => {
      if (landedBy.has(p.id)) return [];
      const elements = p.where?.elements ?? [];
      const o = elements.length ? outlinesOf(elements, props.boxes!) : null;
      const name = elements.length > 1 ? tr('presence.on_stage_many', { name: p.name, n: elements.length }) : p.name;
      return o ? [{ id: p.id, lines: o.lines, tab: o.tab, name }] : [];
    });
    const at = placeTabs(
      each.map((e) => ({ box: e.tab, name: e.name })),
      props.k,
    );
    return each.map((e, i) => ({ id: e.id, lines: e.lines, name: e.name, at: at[i]! }));
  };
  return (
    <>
      {shown().map((s) => (
        <One s={s} k={props.k} frame={props.frame} />
      ))}
    </>
  );
}

/** How long a change's mark holds once drawn (ms), and how long it takes to fade (the hold is 4 of the 5 even
 * keyframes); it is gone as landed.ts lets it go. */
const HOLD_MS = 1600;
const FADE_MS = 400;

/** What just landed from an agent or another device (presence-changed.ts): the elements it changed outlined in its
 * author's colour, with a tab that says who and what, fading out. Drawn again for each version that lands. */
export function JustChanged(props: { boxes: FollowedBox[] | null; k: number; frame: { w: number; h: number } }) {
  const shown = (): (Shown & { commit: string })[] => {
    if (!props.boxes) return [];
    const each = landedHere().flatMap((l) => {
      const o = outlinesOf(l.layers, props.boxes!);
      return o ? [{ id: l.id, commit: l.commit, lines: o.lines, tab: o.tab, name: l.message ? `${l.name} · ${l.message}` : l.name }] : [];
    });
    const at = placeTabs(
      each.map((e) => ({ box: e.tab, name: e.name })),
      props.k,
    );
    return each.map((e, i) => ({ ...e, at: at[i]! }));
  };
  // one fade per version, kept by its id: the outlines in it follow the boxes as the playhead moves without starting it over
  return (
    <Each of={shown()} key={(s) => s.commit}>
      {(s) => (
        <Fading>
          <One s={s()} k={props.k} frame={props.frame} testID="changed" />
        </Fading>
      )}
    </Each>
  );
}

/** Holds, then fades out: a change's mark, gone as `landed` lets it go. Where less motion is asked for it does not fade:
 * it stays until then and goes at once. */
function Fading(props: { children: JSX.Element }) {
  const m = createMotion({
    initial: { opacity: 1 },
    // a motion asked for less ends at once: there, none (reduceMotion)
    ...(reduceMotion() ? {} : { enter: { keyframes: { opacity: [1, 1, 1, 1, 0] }, duration: HOLD_MS + FADE_MS } }),
  });
  return (
    <View class="absolute inset-0" style={{ ...m.style, pointerEvents: 'none' }}>
      {props.children}
    </View>
  );
}

/** Where each other's playhead stopped on this composition: a line across the bar's row and their face on it. Their
 * moment is shown, never followed: it moves only when they stop. */
export function OthersOnBar(props: { from: number; to: number; width: number }) {
  const at = () =>
    othersHere().filter((p) => typeof p.where?.t === 'number' && p.where.t >= props.from - 1e-3 && p.where.t <= props.to + 1e-3 && props.width > 0);
  const x = (t: number) => ((t - props.from) / (props.to - props.from || 1)) * props.width;
  return (
    <>
      {at().map((p) => (
        <View class="absolute top-0 bottom-0 items-center" style={{ left: x(p.where!.t!) - 9, width: 18, pointerEvents: 'none' }} testID="presence-playhead">
          <View class={`flex-1 ${LOOK[labelOf(p.id)].solid}`} style={{ width: EDGE }} />
          {/* its top in the gap over the bar's row (8 points), never under the rows of moments above it */}
          <View style={{ position: 'absolute', top: -7 }}>{Face({ p, size: 14 })}</View>
        </View>
      ))}
    </>
  );
}
