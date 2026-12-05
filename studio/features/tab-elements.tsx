// The tab column's third part: the elements of the composition in front, its own (not those inside a nested one), in
// the order they come on, each with its kind's icon and colour as its chip and its box on the preview have them. A
// press picks one as a click on the preview does (the selection toolbar comes up by it), a nested composition too;
// resting on one outlines it on the preview, as a nearby chip does. A nested composition's open button at the row's end,
// or a double click on the row, opens it in a tab: switched to when it is open, added when not. Folded, only its
// heading shows. A tab that is not a composition has no list. In a compare tab each row the version changed carries its
// change's colour (changed amber, added green, removed red; diff-status.ts), the elements it removed are listed after the
// rest and cannot be pressed (resting on one outlines where it was on the before frame), and a line over the rows counts
// them, with a filter to only those.
import { cleanup, computed, effect, Scroll, signal, Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint, IconButton } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { iconOfComposition, labelOf, LOOK, type Label } from '../ui/labels';
import { here } from '../scope';
import { composition, playhead, playing, selection, timeline } from '../store';
import { scoped } from '../scope';
import { DIFF_LOOK, diffHovered, diffStatus, diffUnits, removedElements, type DiffStatus } from './diff-status';
import { clickLayer, openLayer, pickScene, picksOf, secondPress } from './feedback';
import { layerFocus } from './layer-focus';
import { iconOfTrack, trackLabel } from './labels';
import { drawn, hovered, type Near } from './preview-stage';
import { elementsOpen, iconsOnly, setTabs } from './tab-layout';

/** `inline`: a composition nested inline (a group of this one), picked as its stretch is on the timeline. */
type Row = { id: string; name: string; icon: IconName; look: Label; nested: boolean; inline: boolean; start: number; removed?: boolean };

/** The composition's own elements: its inline nested compositions and the elements outside them, by when they start. */
const rowsOf = (): Row[] => {
  const tl = timeline();
  if (!tl?.composition) return [];
  const rows: Row[] = tl.scenes
    .filter((s) => s.id)
    .map((s) => ({ id: s.id, name: s.id, icon: iconOfComposition(s.icon), look: labelOf(s.label), nested: true, inline: true, start: s.start }));
  for (const t of tl.tracks)
    for (const p of t.parts)
      if (!p.scene)
        rows.push({
          id: p.layer,
          name: p.name ?? p.layer,
          icon: iconOfTrack(t),
          look: trackLabel(t) ?? labelOf(undefined),
          nested: !!t.composition,
          inline: false,
          start: p.start,
        });
  rows.sort((a, b) => a.start - b.start);
  // a compare tab: the elements the version removed are not in the composition shown, so they come after the rest
  const listed = new Set(rows.map((r) => r.id));
  for (const id of removedElements())
    if (!listed.has(id)) rows.push({ id, name: id, icon: 'layers', look: DIFF_LOOK.removed, nested: false, inline: false, start: Infinity, removed: true });
  return rows;
};
/** Only the rows the version looked at changed: a compare tab's filter, kept while the app is open. */
const onlyChanged = scoped(false);
const STATUSES: DiffStatus[] = ['changed', 'added', 'removed'];
const summary = (s: DiffStatus, n: number) =>
  s === 'changed' ? tr('preview.diff_changed', { n }) : s === 'added' ? tr('preview.diff_added', { n }) : tr('preview.diff_removed', { n });

export function ElementList() {
  const all = computed(rowsOf);
  const status = (r: Row) => diffStatus().get(r.id);
  const diffing = () => diffStatus().size > 0;
  const rows = computed(() => (diffing() && onlyChanged() ? all().filter((r) => status(r)) : all()));
  const count = (s: DiffStatus) => [...diffStatus().values()].filter((x) => x === s).length;
  const shown = () => !!composition() && !layerFocus();
  const picked = computed(() => {
    const s = selection();
    return new Set([...picksOf(s).map((k) => k.layer), ...(s?.scope === 'scene' && s.scene ? [s.scene] : [])]);
  });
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
    diffHovered.set(null);
  });
  const hover = (r: Row) => {
    if (status(r)) diffHovered.set(r.id);
    const b = boxes().find((x) => x.element === r.id);
    hovered.set(b ? { layer: r.id, box: b.box } : null);
  };
  const open = (r: Row) => {
    hovered.set(null);
    openLayer('', r.id);
  };
  // a press picks the row's element (again: lets it go); a nested composition's second press in a row opens it, as a
  // double click does in the library and on the preview
  const press = (r: Row) => {
    if (r.removed) return;
    landOn(r);
    if (r.nested && secondPress(`element-row:${r.id}`)) return open(r);
    if (!r.inline) return clickLayer('', r.id, boxes().find((x) => x.element === r.id)?.box, false);
    const s = selection();
    if (s?.scope === 'scene' && s.scene === r.id) return selection.set(null);
    pickScene(r.id);
  };
  // a changed or added element pressed in a compare tab: the playhead goes where it is on screen, unless it is already
  const landOn = (r: Row) => {
    const after = diffUnits().get(r.id)?.after;
    const t = playhead();
    if (!after || (t >= after.start && t < after.end)) return;
    playing.set(false);
    playhead.set(after.at);
  };
  const leave = (r: Row) => {
    if (hovered()?.layer === r.id) hovered.set(null);
    if (diffHovered() === r.id) diffHovered.set(null);
  };
  /** A row's fill: its change's colour in a compare tab (fuller when picked), else picked or hovered. */
  const fill = (r: Row) => {
    const s = status(r);
    if (!s) return picked().has(r.id) ? 'bg-secondary-container' : 'hover:bg-accent';
    const look = LOOK[DIFF_LOOK[s]];
    return r.removed ? look.wash : picked().has(r.id) ? look.fill : look.fillSoft;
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
              {tr('preview.elements', { n: all().length - removedElements().length })}
            </Text>
          </If>
        </Press>
        {/* a compare tab: how many rows the version changed, added and removed, and a filter to only those */}
        <If when={elementsOpen() && diffing() && !iconsOnly()}>
          <View class="flex-row items-center gap-(--space-1) pl-(--space-3)" testID="element-diff-summary">
            <View class="min-w-0 flex-1 flex-row flex-wrap gap-(--space-1)">
              {STATUSES.filter((s) => count(s)).map((s) => (
                <View class={`rounded-(--radius-full) px-(--space-2) ${LOOK[DIFF_LOOK[s]].fill}`} testID={`element-diff-${s}`}>
                  <Text class={`tabular-nums text-(length:--type-label-small) leading-(--type-label-small-line) font-medium ${LOOK[DIFF_LOOK[s]].on}`}>
                    {summary(s, count(s))}
                  </Text>
                </View>
              ))}
            </View>
            <IconButton
              icon="list-filter"
              size="sm"
              selected={onlyChanged()}
              label={tr('preview.diff_only')}
              onPress={() => onlyChanged.set(!onlyChanged())}
              testID="element-diff-only"
            />
          </View>
        </If>
        <If when={elementsOpen()}>
          <Scroll class="flex-1" contentClass="gap-(--space-1) pb-(--space-2)" testID="element-rows">
            {rows().map((r) => (
              <View
                onMouseEnter={() => hover(r)}
                onMouseLeave={() => leave(r)}
                class={`flex-row items-center rounded-(--radius-full) ${fill(r)}`}
                testID={`element-row-${status(r) ?? 'plain'}-${r.id}`}
              >
                <Press
                  onPress={() => press(r)}
                  selected={picked().has(r.id)}
                  disabled={r.removed}
                  class={`h-8 min-w-0 flex-1 flex-row items-center gap-(--space-2) rounded-(--radius-full) ${iconsOnly() ? 'justify-center' : 'pl-(--space-4) pr-(--space-2)'}`}
                  accessibilityLabel={r.removed ? tr('preview.element_removed', { name: r.name }) : r.name}
                  tooltip={<Hint>{r.removed ? tr('preview.element_removed', { name: r.name }) : r.name}</Hint>}
                  testID={`element-row-${r.id}`}
                >
                  <Icon name={r.icon} size={16} tone={LOOK[r.look].ink} />
                  <If when={!iconsOnly()}>
                    <Text
                      class={`min-w-0 flex-1 truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) ${status(r) ? LOOK[DIFF_LOOK[status(r)!]].on : 'text-foreground'}`}
                    >
                      {r.name}
                    </Text>
                  </If>
                </Press>
                {/* a nested composition opens in a tab of its own */}
                <If when={r.nested && !iconsOnly()}>
                  <IconButton
                    icon="external-link"
                    size="sm"
                    label={tr('preview.element_open', { name: r.name })}
                    onPress={() => open(r)}
                    testID={`element-open-${r.id}`}
                  />
                </If>
              </View>
            ))}
          </Scroll>
        </If>
      </View>
    </If>
  );
}
