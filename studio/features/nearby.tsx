// What is picked and what sits next to it, on the frame shown: two rows of chips in the selection toolbar
// (docs/decisions/studio.md#selection-model). 已选 holds every picked element, in the order it was picked; 附近 the
// elements drawn nearest the pick and not in it (the stage ranks them by the gap between boxes, core/near.ts), each with
// its main colours as dots. A chip moves between the rows: pressed under 附近, its element joins the pick and its chip
// goes up to 已选; pressed under 已选, it leaves the pick and comes back down to 附近, where it stood (the last one picked
// stays: taking it out would close the toolbar and its words). A press keeps every other chip of 附近 where it was and
// adds what is near the grown pick after them, so the row only grows while a person picks from it. A pick made anywhere
// else (the frame, the element list) or another frame asks for the row again. Hovered, or held by a finger, a chip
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
import { drawnOf, peek } from './peek';
import { elementIcon, elementLabel } from './labels';
import type { Region } from '../api';

/** The element's name as the Studio shows it: its own name when it has one, else its id. */
const nameOf = (layer: string) => {
  for (const t of timeline()?.tracks ?? []) for (const p of t.parts) if (p.layer === layer) return p.name ?? layer;
  return layer;
};

/** Adds a nearby element to what is picked, or takes it out (toggleLayer: a circled region becomes the elements it
 * held, and a stretch the person set is kept). */
export function toggleNearby(n: { scene: string; element: string; box?: Region }) {
  toggleLayer(n.scene, n.element, n.box);
}

/** The rows' chips in one order: what was there stays where it was, what is new comes after it. */
export function merged(was: Near[], now: Near[]): Near[] {
  const have = new Set(was.map((n) => n.element));
  return [...was, ...now.filter((n) => !have.has(n.element))];
}

const ROW = 'flex-row flex-wrap items-center gap-(--space-1)';
const ROW_LABEL = 'mr-(--space-1) text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground';

export function PickRows() {
  const found = signal<Near[]>([]);
  const picks = computed(() => elementsOf(selection()));
  const layers = computed(() => picks().map((k) => k.layer));
  const picked = computed(() => new Set(layers()));
  const key = computed(() => layers().join('|'));
  const offered = computed(() => found().filter((n) => !picked().has(n.element)));
  const w = here();
  let asked = 0;
  let wait: ReturnType<typeof setTimeout> | undefined;
  // the pick a chip's own press made, at the frame the row was asked on: that one grows the row instead of replacing it
  let kept = { key: '', t: -1 };
  let chipping = false;
  const ask = (ls: string[], grow: boolean) => {
    const n = ++asked;
    clearTimeout(wait);
    wait = setTimeout(() => void near(ls).then((r) => w.run(() => n === asked && found.set(grow ? merged(untracked(found), r) : r))), 120);
  };
  // asked again when the pick changes or the playhead settles on another frame (not on every frame while it plays)
  effect(() => {
    const k = key();
    const t = playing() ? -1 : playhead();
    if (t < 0) return;
    if (k === kept.key && t === kept.t) return;
    const ls = untracked(layers);
    const grow = chipping && t === kept.t;
    kept = { key: k, t };
    if (!ls.length) return void (asked++, found.set([]));
    ask(ls, grow);
  });
  const press = (n: { scene: string; element: string; box?: Region }) => {
    hovered.set(null);
    // taken out of the pick, it comes back to 附近 in the place it had, or after the rest when it was never there
    if (untracked(picked).has(n.element) && !untracked(found).some((x) => x.element === n.element))
      found.set([...untracked(found), { scene: n.scene, element: n.element, box: n.box ?? { x: 0, y: 0, w: 0, h: 0 }, gap: 0 }]);
    chipping = true;
    toggleNearby(n);
    chipping = false;
  };
  const boxOf = (layer: string) => {
    const s = selection();
    return s?.boxes?.[layer] ?? (s?.layer === layer ? s.box : undefined);
  };
  // a chip under the pointer outlines its element: let it go when the rows go (nothing is picked any more)
  cleanup(() => {
    asked++;
    clearTimeout(wait);
    hovered.set(null);
  });
  return (
    <View class="gap-(--space-2)" style={PASS} testID="toolbar-chips">
      <If when={picks().length}>
        <View class={ROW} style={PASS} testID="toolbar-selected">
          <Text testID="toolbar-selected-label" style={LABEL} class={ROW_LABEL}>
            {tr('toolbar.selected')}
          </Text>
          {picks().map((k) => {
            const p = peek(() => drawnOf([k.layer]));
            // the last one picked stays: its press would close the toolbar
            const alone = () => picks().length < 2;
            return (
              <View class="min-w-0 max-w-56" {...p.hover}>
                <Chip
                  label={nameOf(k.layer)}
                  icon="check"
                  colors={colorsOf()[k.layer]}
                  {...p.press}
                  size="sm"
                  selected
                  selectedTone="secondary"
                  hint={alone() ? nameOf(k.layer) : tr('toolbar.nearby_remove', { name: nameOf(k.layer) })}
                  onPress={alone() ? undefined : () => press({ scene: k.scene, element: k.layer, box: boxOf(k.layer) })}
                  testID={`toolbar-selected-${k.layer}`}
                />
              </View>
            );
          })}
        </View>
      </If>
      <If when={offered().length}>
        <View class={ROW} style={PASS} testID="toolbar-nearby">
          <Text testID="toolbar-nearby-label" style={LABEL} class={ROW_LABEL}>
            {tr('toolbar.nearby')}
          </Text>
          {offered().map((n) => {
            const p = peek(() => ({ layer: n.element, box: n.box }));
            return (
              // a long name wraps inside its chip, which keeps to a width a short name never needs
              <View class="min-w-0 max-w-56" {...p.hover}>
                <Chip
                  label={nameOf(n.element)}
                  icon={elementIcon(n.element)}
                  look={elementLabel(n.element)}
                  colors={colorsOf()[n.element]}
                  {...p.press}
                  size="sm"
                  hint={tr('toolbar.nearby_add', { name: nameOf(n.element) })}
                  onPress={() => press(n)}
                  testID={`toolbar-nearby-${n.element}`}
                />
              </View>
            );
          })}
        </View>
      </If>
    </View>
  );
}
