// What sits next to what is picked, on the frame shown: a row of chips in the selection toolbar, nearest
// first (the stage ranks them by the gap between boxes, core/near.ts), each with its main colours as dots. Hovered, or
// held by a finger, a chip outlines its element on the preview (peek.ts); pressed, it adds that element to the pick (a
// circled region becomes the elements it held, and that one), and the row is asked again around the larger pick. With
// the toolbar's stretch this is how several elements and a time range are picked without a timeline.
import { cleanup, computed, effect, signal, Text, untracked, View } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { Region } from '../api';
import { playhead, playing, selection, timeline, type Selection } from '../store';
import { Chip } from '../ui/chip';
import { TOUCH } from '../ui/touch';
import { here } from '../scope';
import { inView, pickMany, picksOf } from './feedback';
import { colorsOf, hovered, near, type Near } from './preview-stage';
import { peek } from './peek';
import { elementIcon, elementLabel } from './labels';

/** The element's name as the Studio shows it: its own name when it has one, else its id. */
const nameOf = (layer: string) => {
  for (const t of timeline()?.tracks ?? []) for (const p of t.parts) if (p.layer === layer) return p.name ?? layer;
  return layer;
};

/** The nested composition an element is in, by its id (unique in the composition shown). */
const sceneOf = (layer: string) => {
  for (const t of timeline()?.tracks ?? []) for (const p of t.parts) if (p.layer === layer) return p.scene;
  return undefined;
};
/** The elements a selection names: its picks, or the elements a circled region holds. */
const namedBy = (s: Selection | null) => {
  const picks = picksOf(s);
  if (picks.length) return picks;
  return (s?.layers ?? (s?.layer ? [s.layer] : [])).map((layer) => ({ scene: sceneOf(layer) ?? s?.scene ?? '', layer }));
};

/** Adds an element to what is picked: a circled region becomes the elements it held and this one, and a stretch the
 * person set on a region or a range is kept (a pick of elements spans their time on screen, as a shift-click does). */
export function addNearby(n: Near) {
  const s = untracked(selection);
  const before = namedBy(s).filter(inView);
  const boxes: Record<string, Region> = { ...(s?.boxes ?? (s?.layer && s.box ? { [s.layer]: s.box } : {})), [n.element]: n.box };
  pickMany([...before.filter((k) => k.layer !== n.element), { scene: n.scene || sceneOf(n.element) || '', layer: n.element }], boxes);
  const kept = s && (s.scope === 'frame' || s.scope === 'range') && s.from !== undefined && (s.to ?? s.from) > s.from;
  const after = untracked(selection);
  if (kept && after) selection.set({ ...after, from: s.from, to: s.to });
}

export function NearbyRow() {
  const found = signal<Near[]>([]);
  const layers = computed(() => namedBy(selection()).map((k) => k.layer));
  const key = computed(() => layers().join('|'));
  const w = here();
  let asked = 0;
  let wait: ReturnType<typeof setTimeout> | undefined;
  // asked again when the pick changes or the playhead settles on another frame (not on every frame while it plays)
  effect(() => {
    void key();
    const t = playing() ? -1 : playhead();
    if (t < 0) return;
    const ls = untracked(layers);
    if (!ls.length) return found.set([]);
    const n = ++asked;
    clearTimeout(wait);
    wait = setTimeout(() => void near(ls).then((r) => w.run(() => n === asked && found.set(r))), 120);
  });
  // a chip under the pointer outlines its element: let it go when the row goes (nothing is picked any more)
  cleanup(() => {
    asked++;
    clearTimeout(wait);
    hovered.set(null);
  });
  return (
    <If when={found().length}>
      <View class="flex-row flex-wrap items-center gap-(--space-2)" testID="toolbar-nearby">
        <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-muted-foreground">{tr('toolbar.nearby')}</Text>
        {found().map((n) => {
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
                size={TOUCH ? 'lg' : undefined}
                hint={tr('toolbar.nearby_add', { name: nameOf(n.element) })}
                onPress={() => {
                  hovered.set(null);
                  addNearby(n);
                }}
                testID={`toolbar-nearby-${n.element}`}
              />
            </View>
          );
        })}
      </View>
    </If>
  );
}
