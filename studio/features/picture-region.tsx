// A picture's own tab takes a circled part, as a composition's frame does: a box dragged over the picture picks that
// part (in the picture's own pixels), and the selection toolbar opens on it to say something about it. A picture has
// no time, so the part is all there is to point at. The part a comment opened from its chip is about is drawn too.
import { computed, Image, signal, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { type Region } from '../api';
import { selection, shownNotes } from '../store';
import { type Point } from '../ui/spot';
import { DRAG_SLOP } from './double-press';
import { regionText } from './describe';
import { noteFocused } from './feedback';

type Size = { width: number; height: number };

/** Where the picture sits in its box (object-contain): its scale and its top-left corner. */
export function fitted(box: Size, pic: Size) {
  const k = Math.min(box.width / pic.width, box.height / pic.height) || 1;
  return { k, x: (box.width - pic.width * k) / 2, y: (box.height - pic.height * k) / 2 };
}

/** The edged box both the drawing and a part already picked use: a solid 2 pt edge and nothing inside, so the colours
 * in it are seen as they are. */
export function Box(props: { r: Region; testID: string; /** the edge's colour class (default the primary) */ edge?: string }) {
  return (
    <View class="absolute" style={{ left: props.r.x, top: props.r.y, width: props.r.w, height: props.r.h, pointerEvents: 'none' }} testID={props.testID}>
      <View class={`absolute inset-x-0 top-0 h-0.5 ${props.edge ?? 'bg-primary'}`} />
      <View class={`absolute inset-x-0 bottom-0 h-0.5 ${props.edge ?? 'bg-primary'}`} />
      <View class={`absolute inset-y-0 left-0 w-0.5 ${props.edge ?? 'bg-primary'}`} />
      <View class={`absolute inset-y-0 right-0 w-0.5 ${props.edge ?? 'bg-primary'}`} />
    </View>
  );
}

/** A picture under media/, whole in the room it has, that a drag circles a part of. */
export function PictureRegion(props: { src: string; name: string }) {
  const box = signal<Size>({ width: 0, height: 0 });
  const pic = signal<Size | null>(null);
  const from = signal<{ x: number; y: number } | null>(null);
  const to = signal<{ x: number; y: number } | null>(null);
  const fit = computed(() => (pic() ? fitted(box(), pic()!) : null));
  const drawn = computed((): Region | null => {
    const a = from(),
      b = to();
    return a && b ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) } : null;
  });
  /** A part in the picture's pixels, where it shows in the box; and back. */
  const onScreen = (r: Region): Region => ({ x: fit()!.x + r.x * fit()!.k, y: fit()!.y + r.y * fit()!.k, w: r.w * fit()!.k, h: r.h * fit()!.k });
  const inPicture = (r: Region): Region => {
    const f = fit()!,
      p = pic()!;
    const x0 = Math.max(0, (r.x - f.x) / f.k),
      y0 = Math.max(0, (r.y - f.y) / f.k);
    const x1 = Math.min(p.width, (r.x + r.w - f.x) / f.k),
      y1 = Math.min(p.height, (r.y + r.h - f.y) / f.k);
    return { x: Math.round(x0), y: Math.round(y0), w: Math.round(Math.max(0, x1 - x0)), h: Math.round(Math.max(0, y1 - y0)) };
  };
  // what is drawn: the part picked, else the part the comment opened from its chip is about
  const shown = computed((): Region | null => {
    const s = selection();
    if (s?.scope === 'frame' && s.region) return s.region;
    const id = noteFocused();
    return (id && shownNotes().find((n) => n.id === id)?.region) || null;
  });
  const release = () => {
    const d = drawn();
    from.set(null);
    to.set(null);
    if (!d || !fit()) return;
    if (d.w < DRAG_SLOP && d.h < DRAG_SLOP) return void selection.set(null);
    const region = inPicture(d);
    if (region.w < 1 || region.h < 1) return;
    selection.set({ scope: 'frame', t: 0, region, label: `${tr('pick.circle')} ${regionText(region)}` });
  };
  return (
    <View
      class="h-full w-full"
      onLayout={(e) => box.set({ width: e.bounds.size.width, height: e.bounds.size.height })}
      onStartShouldSetResponder={() => true}
      onResponderGrant={(e: Point) => (from.set({ x: e.locationX, y: e.locationY }), to.set({ x: e.locationX, y: e.locationY }))}
      onResponderMove={(e: Point) => to.set({ x: e.locationX, y: e.locationY })}
      onResponderRelease={release}
      onResponderTerminate={() => (from.set(null), to.set(null))}
      style={{ cursor: 'crosshair' }}
      testID="picture-region"
    >
      <Image src={props.src} class="h-full w-full object-contain" accessibilityLabel={props.name} onLoad={(e) => pic.set(e.size)} testID="media-image" />
      <If when={drawn() && (drawn()!.w >= DRAG_SLOP || drawn()!.h >= DRAG_SLOP)}>
        <Box r={drawn()!} testID="marquee" />
      </If>
      <If when={!drawn() && shown() && fit()}>
        <Box r={onScreen(shown()!)} testID="picked-region" />
      </If>
    </View>
  );
}
