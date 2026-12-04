// The tab column's third part: the elements of the composition in front, its own (not those inside a nested one), in
// the order they come on, each with its kind's icon and colour as its chip and its box on the preview have them. A
// press picks one as a click on the preview does (the selection toolbar comes up by it); resting on one outlines it on
// the preview, as a nearby chip does. A nested composition opens in a tab instead: switched to when it is open, added
// when not. Folded, only its heading shows. A tab that is not a composition has no list.
import { cleanup, computed, effect, Scroll, signal, Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { iconOfComposition, labelOf, LOOK, type Label } from '../ui/labels';
import { here } from '../scope';
import { composition, playhead, playing, selection, timeline } from '../store';
import { clickLayer, openLayer, picksOf } from './feedback';
import { layerFocus } from './layer-focus';
import { iconOfTrack, trackLabel } from './labels';
import { drawn, hovered, type Near } from './preview-stage';
import { elementsOpen, iconsOnly, setTabs } from './tab-layout';

type Row = { id: string; name: string; icon: IconName; look: Label; nested: boolean; start: number };

/** The composition's own elements: its inline nested compositions and the elements outside them, by when they start. */
const rowsOf = (): Row[] => {
  const tl = timeline();
  if (!tl?.composition) return [];
  const rows: Row[] = tl.scenes
    .filter((s) => s.id)
    .map((s) => ({ id: s.id, name: s.id, icon: iconOfComposition(s.icon), look: labelOf(s.label), nested: true, start: s.start }));
  for (const t of tl.tracks)
    for (const p of t.parts)
      if (!p.scene)
        rows.push({
          id: p.layer,
          name: p.name ?? p.layer,
          icon: iconOfTrack(t),
          look: trackLabel(t) ?? labelOf(undefined),
          nested: !!t.composition,
          start: p.start,
        });
  return rows.sort((a, b) => a.start - b.start);
};

export function ElementList() {
  const rows = computed(rowsOf);
  const shown = () => !!composition() && !layerFocus();
  const picked = computed(() => new Set(picksOf(selection()).map((k) => k.layer)));
  // where each is drawn on the frame shown, asked again when the playhead settles (not on every frame while it plays)
  const boxes = signal<Near[]>([]);
  const w = here();
  let asked = 0;
  let wait: ReturnType<typeof setTimeout> | undefined;
  effect(() => {
    void rows();
    const t = playing() ? -1 : playhead();
    if (t < 0 || !untracked(shown) || !untracked(elementsOpen)) return;
    const n = ++asked;
    clearTimeout(wait);
    wait = setTimeout(() => void drawn().then((r) => w.run(() => n === asked && boxes.set(r))), 120);
  });
  cleanup(() => {
    asked++;
    clearTimeout(wait);
    hovered.set(null);
  });
  const hover = (r: Row) => {
    const b = boxes().find((x) => x.element === r.id);
    hovered.set(b ? { layer: r.id, box: b.box } : null);
  };
  const press = (r: Row) => {
    hovered.set(null);
    if (r.nested) return openLayer('', r.id);
    clickLayer('', r.id, boxes().find((x) => x.element === r.id)?.box, false);
  };
  return (
    <If when={shown()}>
      <View class={`gap-(--space-1) ${elementsOpen() ? 'flex-1' : ''}`} testID="element-list">
        <Press
          onPress={() => setTabs({ elements: !elementsOpen() })}
          accessibilityLabel={elementsOpen() ? tr('preview.elements_fold') : tr('preview.elements_unfold')}
          class={`h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) px-(--space-3) hover:bg-accent ${iconsOnly() ? 'justify-center' : ''}`}
          testID="element-list-toggle"
        >
          <Icon name={elementsOpen() ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
          <If when={!iconsOnly()}>
            <Text class="flex-1 tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
              {tr('preview.elements', { n: rows().length })}
            </Text>
          </If>
        </Press>
        <If when={elementsOpen()}>
          <Scroll class="flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="element-rows">
            {rows().map((r) => (
              <View onMouseEnter={() => hover(r)} onMouseLeave={() => hovered()?.layer === r.id && hovered.set(null)}>
                <Press
                  onPress={() => press(r)}
                  selected={picked().has(r.id)}
                  class={`h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) ${iconsOnly() ? 'justify-center' : 'pl-(--space-4) pr-(--space-2)'} ${picked().has(r.id) ? 'bg-secondary-container' : 'hover:bg-accent'}`}
                  accessibilityLabel={r.nested ? tr('preview.element_open', { name: r.name }) : r.name}
                  tooltip={<Hint>{r.nested ? tr('preview.element_open', { name: r.name }) : r.name}</Hint>}
                  testID={`element-row-${r.id}`}
                >
                  <Icon name={r.icon} size={16} tone={LOOK[r.look].ink} />
                  <If when={!iconsOnly()}>
                    <Text class="min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-foreground">{r.name}</Text>
                    {/* a nested composition opens in a tab of its own */}
                    <If when={r.nested}>
                      <Icon name="external-link" size={14} tone="muted-foreground" />
                    </If>
                  </If>
                </Press>
              </View>
            ))}
          </Scroll>
        </If>
      </View>
    </If>
  );
}
