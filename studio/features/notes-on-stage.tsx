// What was said about the moment on screen, on the frame (docs/decisions/feedback.md#feedback-bar): an icon by the
// upper right corner of what each is about, the edge of a circled region with it, so a comment just kept is seen where
// it was made and found there again. The bar over the play bar stays where time is read: a stretch, and what is said
// elsewhere in the film. Pointing at an icon lights all it is about; pressed, it opens.
import { cleanup, computed, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import type { Region } from '../api';
import { around } from '../../core/near.ts';
import { Hint } from '../ui/button';
import { POINTER } from '../ui/cursors';
import { Icon } from '../ui/icon';
import { LOOK } from '../ui/labels';
import { RightMenu } from '../ui/menu';
import { Edge } from '../ui/pick-box';
import { noteFocused } from './feedback';
import { lit } from './feedback-lit';
import { previewFormat } from './preview-format';
import { labelOf } from './presence';
import type { Item } from './said';
import { MARK } from './said-clusters';
import { KIND, litBy, look } from './said-look';
import { openSaid, saidMenu } from './said-menu';
import { saidNow } from './said-now';
import { besideCorners } from './said-spots';
import { followed, followList, picksKey } from './stage-follow';

type Placed = { it: Item; regions: Region[]; at: Region; spot: { x: number; y: number } };

/** `width`: the frame's on screen. */
export function SaidOnStage(props: { width: number }) {
  const size = () => ({ w: previewFormat()?.width ?? 1920, h: previewFormat()?.height ?? 1080 });
  const k = () => props.width / size().w;
  // where the stage says it draws them now
  const boxes = () => {
    const f = followed();
    return f && f.key === picksKey(followList()) ? f.boxes : [];
  };
  const placed = computed((): Placed[] => {
    const said = saidNow().flatMap(({ it, about }) => {
      const whole = !about.regions.length && !about.elements.size;
      const parts = about.regions.length
        ? about.regions
        : boxes()
            .filter((b) => about.elements.has(b.layer))
            .map((b) => b.box);
      const at = whole ? { x: 0, y: 0, ...size() } : around(parts);
      // an element not drawn now has nowhere to show it
      return at ? [{ it, regions: about.regions, at: scaled(at, k()) }] : [];
    });
    const spots = besideCorners(
      said.map((s) => s.at),
      MARK,
      { w: size().w * k(), h: size().h * k() },
    );
    return said.map((s, i) => ({ ...s, spot: spots[i]! }));
  });
  return (
    <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }} testID="said-on-stage">
      {placed().flatMap((s) =>
        s.regions.map((r) => (
          <Edge at={scaled(r, k())} t={2} fill={s.it.who ? LOOK[labelOf(s.it.who)].solid : 'bg-primary'} testID={`said-region-${s.it.key}`} />
        )),
      )}
      {/* keyed: the notes are read again whenever one changes, and an icon made anew would lose a press on it (#2764) */}
      <Each of={placed()} key={(s: Placed) => s.it.key}>
        {(s: () => Placed) => <Pin it={s().it} left={s().spot.x} top={s().spot.y} />}
      </Each>
    </View>
  );
}

const scaled = (r: Region, k: number) => ({ x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k });

function Pin(props: { it: Item; left: number; top: number }) {
  const it = () => props.it;
  const picked = () => !!noteFocused() && noteFocused() === (it().note?.id ?? it().example?.id);
  // gone while it is pointed at (settled, or the playhead moved on by a key), it says no leave: what it lit goes with it
  let lighted = false;
  cleanup(() => lighted && lit.set(null));
  const l = () => look({ picked: picked(), unread: !!it().note?.unread, open: it().open }, it());
  return (
    <RightMenu items={() => saidMenu(it())} class="absolute" style={{ left: props.left, top: props.top, width: MARK, height: MARK }}>
      <View
        onMouseEnter={() => {
          lighted = true;
          lit.set(litBy(it()));
        }}
        onMouseLeave={() => {
          lighted = false;
          lit.set(null);
        }}
        onStartShouldSetResponder={() => true}
      >
        <Press
          onPress={() => (picked() ? noteFocused.set(null) : openSaid(it()))}
          selected={picked()}
          class={`h-6 w-6 items-center justify-center rounded-(--radius-full) shadow-md ${l().box} hover:opacity-80`}
          style={{ cursor: POINTER }}
          accessibilityLabel={it().text}
          tooltip={<Hint>{it().text}</Hint>}
          testID={`said-pin-${it().key}`}
        >
          <Icon name={KIND[it().kind].icon} size={14} tone={l().ink} />
        </Press>
      </View>
    </RightMenu>
  );
}
