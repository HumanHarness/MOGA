// What sits next to what is picked, on the frame shown: a row of chips in the selection toolbar, nearest first (the
// stage ranks them by the gap between boxes, core/near.ts), each with its main colours as dots. Each chip is a toggle
// (docs/decisions/studio.md#selection-model): pressed, its element joins the pick and is outlined on the frame; pressed
// again, it leaves; the chip shows which in place. The row is the one asked for when the pick was made: a press on a chip
// changes only how chips look, never which chips there are or where they stand, so nothing under the finger moves. A
// pick made anywhere else (the frame, the element list) or another frame asks again. Hovered, or held by a finger, a chip
// outlines its element on the preview (peek.ts). With the toolbar's stretch this is how several elements and a time
// range are picked without a timeline.
import { cleanup, computed, effect, signal, Text, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { playhead, playing, selection, timeline } from '../store';
import { Chip } from '../ui/chip';
import { LABEL, PASS } from '../ui/floating';
import { here } from '../scope';
import { elementsOf, toggleLayer } from './feedback';
import { colorsOf, hovered, near, type Near } from './preview-stage';
import { peek } from './peek';
import { elementIcon, elementLabel } from './labels';

/** The element's name as the Studio shows it: its own name when it has one, else its id. */
const nameOf = (layer: string) => {
  for (const t of timeline()?.tracks ?? []) for (const p of t.parts) if (p.layer === layer) return p.name ?? layer;
  return layer;
};

/** Adds a nearby element to what is picked, or takes it out (toggleLayer: a circled region becomes the elements it
 * held, and a stretch the person set is kept). */
export function toggleNearby(n: Near) {
  toggleLayer(n.scene, n.element, n.box);
}

export function NearbyRow() {
  const found = signal<Near[]>([]);
  const layers = computed(() => elementsOf(selection()).map((k) => k.layer));
  const picked = computed(() => new Set(layers()));
  const key = computed(() => layers().join('|'));
  const w = here();
  let asked = 0;
  let wait: ReturnType<typeof setTimeout> | undefined;
  // the pick a chip's own press made, at the frame the row was asked on: that one keeps the row as it is
  let kept = { key: '', t: -1 };
  let chipping = false;
  // asked again when the pick changes elsewhere or the playhead settles on another frame (not on every frame while it plays)
  effect(() => {
    const k = key();
    const t = playing() ? -1 : playhead();
    if (t < 0) return;
    if (chipping && t === kept.t) return void (kept = { key: k, t });
    if (k === kept.key && t === kept.t) return;
    const ls = untracked(layers);
    if (!ls.length) return found.set([]);
    kept = { key: k, t };
    const n = ++asked;
    clearTimeout(wait);
    wait = setTimeout(() => void near(ls).then((r) => w.run(() => n === asked && found.set(r))), 120);
  });
  const press = (n: Near) => {
    hovered.set(null);
    chipping = true;
    toggleNearby(n);
    chipping = false;
    kept = { key: untracked(key), t: kept.t };
  };
  // a chip under the pointer outlines its element: let it go when the row goes (nothing is picked any more)
  cleanup(() => {
    asked++;
    clearTimeout(wait);
    hovered.set(null);
  });
  return (
    <If when={found().length}>
      <View class="flex-row flex-wrap items-center gap-(--space-1)" style={PASS} testID="toolbar-nearby">
        <Text
          testID="toolbar-nearby-label"
          style={LABEL}
          class="mr-(--space-1) text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground"
        >
          {tr('toolbar.nearby')}
        </Text>
        {found().map((n) => {
          const p = peek(() => ({ layer: n.element, box: n.box }));
          return (
            // a long name wraps inside its chip, which keeps to a width a short name never needs; on and off it keeps
            // its size (the check takes the kind's icon's place)
            <View class="min-w-0 max-w-56" {...p.hover}>
              <Chip
                label={nameOf(n.element)}
                icon={picked().has(n.element) ? 'check' : elementIcon(n.element)}
                look={elementLabel(n.element)}
                colors={colorsOf()[n.element]}
                {...p.press}
                size="sm"
                selected={picked().has(n.element)}
                selectedTone="secondary"
                hint={
                  picked().has(n.element) ? tr('toolbar.nearby_remove', { name: nameOf(n.element) }) : tr('toolbar.nearby_add', { name: nameOf(n.element) })
                }
                onPress={() => press(n)}
                testID={`toolbar-nearby-${n.element}`}
              />
            </View>
          );
        })}
      </View>
    </If>
  );
}
