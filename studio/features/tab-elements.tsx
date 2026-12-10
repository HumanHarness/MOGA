// The tab column's third part: the elements of the composition in front, its own (not those inside a nested one), in
// the order they come on, each with its kind's icon and colour as its chip and its box on the preview have them. A
// press picks one as a click on the preview does (the selection toolbar comes up by it), a nested composition too;
// resting the mouse on one outlines it on the preview without picking it, as a nearby chip does, and a finger held on
// one sweeps the outline along the rows it slides over (row-sweep.ts); its main colours are dots after its name. A double
// click on a nested composition's row opens it in a tab (only a composition opens: feedback.ts opensLayer), as the
// menu's 打开 does, and so does a nested composition's open button at the row's end: switched to when it is open, added when not.
// A right click (a finger held, on a touch screen) on a row picks it, unless it is picked already, and offers the
// preview's menu for what is picked (preview-menu.ts), 删除 last. Folded, only its
// heading shows. An element hidden or shown alone on the preview has an icon at its row's end that shows it again
// (visibility.tsx). A tab that is not a composition has no list. In compare mode each row the version changed carries
// its change's colour (changed amber, added green, removed red; diff-status.ts), the elements it removed are listed
// after the rest (resting or holding on one outlines where it was on the before frame), and a line over the rows counts
// them. Only those rows show at first, with a row after them that shows the rest (and the filter beside the counts); a
// press on one takes the playhead to where its change starts playing (ops/plays.ts), as the play bar lights it, and
// 撤回此改动 under it takes that element's part of the change back (element-revert.tsx).
import { cleanup, computed, effect, Scroll, signal, Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint, IconButton } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { iconOfComposition, labelOf, LOOK, type Label } from '../ui/labels';
import { here } from '../scope';
import { composition, playhead, playing, selection, timeline } from '../store';
import { scoped } from '../scope';
import { changeStart } from './change-ranges';
import { DIFF_LOOK, diffHovered, diffStatus, diffUnits, insideUnits, removedElements, type DiffStatus } from './diff-status';
import { secondPress } from './double-press';
import { elementsOf, openLayer, pickLayer, selectElement } from './feedback';
import { previewMenu } from './preview-menu';
import { RightMenu } from '../ui/menu';
import { type Held, togglesOne } from '../ui/held';
import { openGroup } from './layer-focus';
import { ElementTiming } from './element-timing';
import { adjusted, toggleValues } from './adjusted';
import { ElementValues } from './param-rows';
import { LookButton } from './visibility';
import { missingOf, openMissing } from './missing';
import { iconOfTrack, trackLabel } from './labels';
import { colorsOf, drawn, hovered, type Near } from './preview-stage';
import { peek } from './peek';
import { rowSweep } from './row-sweep';
import { ColorDots } from '../ui/color-dots';
import { elementsOpen, iconsOnly, setTabs } from './tab-layout';
import { RevertConflicts, RevertRow } from './element-revert';
import { othersAt, RowFaces } from './presence-rows';

/** `inline`: a composition nested inline (a group of this one), picked as its stretch is on the timeline. */
type Row = {
  scene: string;
  id: string;
  name: string;
  icon: IconName;
  look: Label;
  nested: boolean;
  inline: boolean;
  start: number;
  end: number;
  sound?: boolean;
  removed?: boolean;
};

/** The composition's own elements: its inline nested compositions and the elements outside them, by when they start. */
const rowsOf = (): Row[] => {
  const tl = timeline();
  if (!tl?.composition) return [];
  const parent = openGroup();
  const rows: Row[] = (tl.compositions ?? [])
    .filter((s) => s.parent === parent)
    .map((s) => ({
      scene: s.parent ?? '',
      id: s.id,
      name: s.id,
      icon: iconOfComposition(s.icon),
      look: labelOf(s.label),
      nested: true,
      inline: true,
      start: s.start,
      end: s.end,
    }));
  for (const t of tl.tracks)
    for (const p of t.parts)
      if ((p.parent ?? p.scene) === parent)
        rows.push({
          scene: p.scene,
          id: p.layer,
          name: p.name ?? p.layer,
          icon: iconOfTrack(t),
          look: trackLabel(t) ?? labelOf(undefined),
          nested: !!t.composition,
          inline: false,
          start: p.start,
          end: p.end,
          sound: p.sound,
        });
  rows.sort((a, b) => a.start - b.start);
  // compare mode: the elements the version removed are not in the composition shown, so they come after the rest
  const listed = new Set(rows.map((r) => r.id));
  for (const id of removedElements())
    if (!listed.has(id) && (diffUnits().get(id)?.scene ?? '') === parent)
      rows.push({
        scene: '',
        id,
        name: id,
        icon: 'layers',
        look: DIFF_LOOK.removed,
        nested: false,
        inline: false,
        start: Infinity,
        end: Infinity,
        removed: true,
      });
  return rows;
};
/** Each element inside an inline group, to the group's row: someone on an element in it is on the group's row. */
const groupsOf = (): Map<string, string> => {
  const m = new Map<string, string>();
  for (const t of timeline()?.tracks ?? []) for (const p of t.parts) if (p.scene) m.set(p.layer, p.scene);
  return m;
};
/** Only the rows the version looked at changed: compare mode's filter, on at first, kept while the app is open. */
const onlyChanged = scoped(true);
const STATUSES: DiffStatus[] = ['changed', 'added', 'removed'];
const summary = (s: DiffStatus, n: number) =>
  s === 'changed' ? tr('preview.diff_changed', { n }) : s === 'added' ? tr('preview.diff_added', { n }) : tr('preview.diff_removed', { n });

/** The element list shows: a composition is in front, not an element's own tab. */
export const elementsShown = () => !!composition() && openGroup() !== null;

export function ElementList() {
  const all = computed(rowsOf);
  const groupOf = computed(groupsOf);
  // a nested composition something inside was changed in counts as changed
  const status = (r: Row): DiffStatus | undefined => diffStatus().get(r.id) ?? (insideUnits().has(r.id) ? 'changed' : undefined);
  const diffing = () => diffStatus().size > 0;
  const rows = computed(() => (diffing() && onlyChanged() ? all().filter((r) => status(r)) : all()));
  const count = (s: DiffStatus) => [...diffStatus().values()].filter((x) => x === s).length;
  const unchanged = () => all().filter((r) => !status(r)).length;
  const shown = elementsShown;
  const picked = computed(() => {
    const s = selection();
    return new Set([...elementsOf(s).map((k) => k.layer), ...(s?.scope === 'scene' && s.scene ? [s.scene] : [])]);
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
  // where the row's element is drawn on the frame shown (none: it is not on this frame)
  const drawnRow = (id: string) => {
    const b = boxes().find((x) => x.element === id);
    return b ? { layer: id, box: b.box } : null;
  };
  // the mouse: the row under it is outlined; a finger: held on a row, then slid, the outline follows it
  const peekOf = (r: Row) => peek(() => drawnRow(r.id));
  // in compare mode the frames are its own: the row rested or held on is outlined there in its change's colour
  const stress = (id: string | null) => diffHovered.set(id && diffStatus().has(id) ? id : null);
  const sweep = rowSweep({
    ids: () => rows().map((r) => r.id),
    onPeek: (id) => {
      hovered.set(id ? drawnRow(id) : null);
      stress(id);
    },
  });
  const open = (r: Row) => {
    hovered.set(null);
    openLayer(r.scene, r.id);
  };
  // A plain press selects this row. A double press enters a composition.
  const press = (r: Row, held?: Held) => {
    // the lift that ends a sweep picks nothing
    if (sweep.swallow()) return;
    landOn(r);
    // a removed one is not in the composition shown: going to where it played is all a press does
    if (r.removed) return;
    // only a composition opens; a second press on any other row leaves its pick as it is
    if (!held?.shift && !togglesOne(held) && secondPress(`element-row:${r.id}`) && r.nested) return open(r);
    selectElement(
      r.scene,
      r.id,
      boxes().find((x) => x.element === r.id)?.box,
      held,
      false,
      rows()
        .filter((x) => !x.removed)
        .map((x) => ({ layer: x.id, scene: x.scene, start: x.start })),
    );
  };
  // the menu opening on a row is about that row: picked alone first, unless it is picked already
  const pickForMenu = (r: Row) => {
    if (r.removed || picked().has(r.id)) return;
    hovered.set(null);
    pickLayer(r.scene, r.id, boxes().find((x) => x.element === r.id)?.box);
  };
  // an element the version changed, added or removed, pressed in compare mode: the playhead goes where its change starts
  // playing (the first stretch the play bar lights for it), else where it comes on
  const landOn = (r: Row) => {
    const own = diffUnits().get(r.id);
    const us = [...(own ? [own] : []), ...(insideUnits().get(r.id) ?? [])];
    const starts = us.map(changeStart).filter((t): t is number => t !== null);
    if (!starts.length) return;
    const t = Math.min(...starts);
    playing.set(false);
    playhead.set(t);
  };
  /** A row's fill: its change's colour in compare mode (fuller when picked), else picked, swept or hovered. */
  const fill = (r: Row) => {
    const s = status(r);
    if (!s) return picked().has(r.id) ? 'bg-secondary-container' : sweep.swept() === r.id ? 'bg-accent' : 'hover:bg-accent';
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
              {tr('preview.elements', { n: all().filter((r) => !r.removed).length })}
            </Text>
          </If>
        </Press>
        {/* compare mode: how many rows the version changed, added and removed, and a filter to only those */}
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
          <Scroll {...sweep.scroll} class="flex-1" contentClass="pb-(--space-2)" testID="element-rows">
            <View {...sweep.rows} class="gap-(--space-1)">
              {rows().map((r) => {
                const p = peekOf(r);
                const row = (
                  <View
                    onMouseEnter={() => {
                      p.hover.onMouseEnter();
                      stress(r.id);
                    }}
                    onMouseLeave={() => {
                      p.hover.onMouseLeave();
                      if (diffHovered() === r.id) stress(null);
                    }}
                    {...sweep.row(r.id)}
                    class={`flex-row items-center rounded-(--radius-full) ${fill(r)}`}
                    testID={`element-item-${r.id}`}
                  >
                    {/* the name and its colours take what the row leaves: a button at its end (open, and any after it) keeps its room */}
                    <View
                      role="button"
                      focusable
                      onPress={(e) => press(r, e.modifiers)}
                      accessibilityState={{ selected: picked().has(r.id), pressed: picked().has(r.id) }}
                      class={`h-8 min-w-0 flex-1 flex-row items-center gap-(--space-2) rounded-(--radius-full) ${iconsOnly() ? 'justify-center' : 'pl-(--space-4) pr-(--space-2)'}`}
                      accessibilityLabel={r.removed ? tr('preview.element_removed', { name: r.name }) : r.name}
                      tooltip={<Hint>{r.removed ? tr('preview.element_removed', { name: r.name }) : r.name}</Hint>}
                      testID={`element-row-${r.id}`}
                    >
                      {/* folded to icons, an element whose file is missing shows the broken link instead of its kind */}
                      {iconsOnly() && !r.removed && composition() && missingOf(composition()!, r.id) ? (
                        <Icon name="unlink" size={16} tone="bad-foreground" />
                      ) : (
                        <Icon name={r.icon} size={16} tone={LOOK[r.look].ink} />
                      )}
                      <If when={!iconsOnly()}>
                        <Text
                          class={`min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) ${status(r) ? LOOK[DIFF_LOOK[status(r)!]].on : 'text-foreground'}`}
                        >
                          {r.name}
                        </Text>
                        <ColorDots colors={colorsOf()[r.id]} testID={`element-colors-${r.id}`} />
                      </If>
                    </View>
                    {/* the others who picked it or are changing it (presence-rows.tsx) */}
                    <If when={!r.removed && !iconsOnly() && composition()}>
                      <RowFaces
                        who={othersAt(composition()!, (e) => e === r.id || (r.inline && groupOf().get(e) === r.id))}
                        testID={`element-presence-${r.id}`}
                      />
                    </If>
                    {/* hidden or shown alone on the preview: an icon that shows it again (nothing otherwise, so names stay aligned) */}
                    <If when={!r.inline && !r.removed && !iconsOnly()}>
                      <LookButton layer={r.id} name={r.name} />
                    </If>
                    {/* its file is not there: a broken link that opens the list of missing files at it (missing.tsx) */}
                    <If when={!r.removed && !iconsOnly() && composition() && missingOf(composition()!, r.id)}>
                      <IconButton
                        icon="unlink"
                        tone="bad-foreground"
                        size="sm"
                        label={tr('missing.element', { name: r.name })}
                        onPress={() => openMissing(missingOf(composition()!, r.id)!.src)}
                        testID={`element-missing-${r.id}`}
                      />
                    </If>
                    <If when={!r.removed && !iconsOnly()}>
                      <IconButton
                        icon={adjusted()?.layer === r.id ? 'chevron-down' : 'chevron-right'}
                        size="sm"
                        selected={adjusted()?.layer === r.id}
                        label={adjusted()?.layer === r.id ? tr('preview.params_fold') : tr('preview.params_unfold')}
                        onPress={() => toggleValues({ composition: composition()!, scene: r.scene, layer: r.id })}
                        testID={`element-adjust-${r.id}`}
                      />
                    </If>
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
                );
                // an element the version removed is not in the composition: nothing to do to it but bring it back
                const item = r.removed ? (
                  row
                ) : (
                  <RightMenu items={previewMenu} onOpenChange={(o) => o && pickForMenu(r)} testID={`element-menu-${r.id}`}>
                    {row}
                  </RightMenu>
                );
                // Keep the row mounted when its menu selects it or its disclosure changes.
                return (
                  <View class="gap-(--space-1)">
                    {item}
                    <If when={!r.removed && !iconsOnly() && adjusted()?.layer === r.id}>
                      <View class="ml-(--space-4) gap-(--space-1)" testID={`element-details-${r.id}`}>
                        <ElementTiming element={r.id} start={r.start} end={r.end} sound={r.sound} />
                        <If when={!r.inline}>
                          <ElementValues id={r.id} />
                        </If>
                      </View>
                    </If>
                    <If when={!!status(r) && !iconsOnly()}>
                      <RevertRow id={r.id} name={r.name} />
                    </If>
                  </View>
                );
              })}
            </View>
            {/* only what changed: the rest are a press away */}
            <If when={diffing() && onlyChanged() && unchanged() > 0 && !iconsOnly()}>
              <Press
                onPress={() => onlyChanged.set(false)}
                class="h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) pl-(--space-4) pr-(--space-2) hover:bg-accent"
                testID="element-diff-rest"
              >
                <Icon name="chevron-down" size={16} tone="muted-foreground" />
                <Text class="min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) text-muted-foreground">
                  {tr('preview.diff_rest', { n: unchanged() })}
                </Text>
              </Press>
            </If>
          </Scroll>
        </If>
        <RevertConflicts />
      </View>
    </If>
  );
}
