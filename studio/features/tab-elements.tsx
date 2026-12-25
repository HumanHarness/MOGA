import { Row as TreeRow } from './tsx-tree-row';
import { Branch, NODE_HEIGHT, TREE_SELECTION } from './preview-branch';
// The tab column's third part: the elements of the composition in front, its own (not those inside a nested one), in
// the order they come on, each with its kind's icon and colour as its chip and its box on the preview have them. A
// press picks one as a click on the preview does. On a track it opens the element's properties inline;
// resting the mouse on one outlines it on the preview without picking it, as a nearby chip does, and a finger held on
// one sweeps the outline along the rows it slides over (row-sweep.ts); its main colours are dots after its name. A double
// click isolates an element or opens its nested composition. A nested composition also opens from the
// menu's 打开 and the open button at the row's end.
// A right click (a finger held, on a touch screen) on a row picks it, unless it is picked already, and offers the
// preview's menu for what is picked (preview-menu.ts), 删除 last. Folded, only its
// heading shows. An element hidden or shown alone on the preview has an icon at its row's end that shows it again
// (visibility.tsx). A tab that is not a composition has no list. In compare mode each row the version changed carries
// its change's colour (changed amber, added green, removed red; diff-status.ts), the elements it removed are listed
// after the rest (resting or holding on one outlines where it was on the before frame), and a line over the rows counts
// them. Only those rows show at first, with a row after them that shows the rest (and the filter beside the counts); a
// press on one takes the playhead to where its change starts playing (ops/plays.ts), as the play bar lights it, and
// 撤回此改动 under it takes that element's part of the change back (element-revert.tsx).
import { cleanup, computed, effect, List, type JSX, Scroll, signal, Text, untracked, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { Hint, IconButton } from '../ui/button';
import { Icon, type IconName } from '../ui/icon';
import { iconOfComposition, labelOf, LOOK, type Label } from '../ui/labels';
import { here } from '../scope';
import { animatedTrack, animatedElement, isCollapsed, toggleAnimated, toggleAnimatedElement, TrackHeader, TrackTime } from './preview-track';
import { trackGroups, trackContents, type TrackGroup } from './preview-layout';
import { nearbyRows, RangeHeader } from './tab-range-header';
import { rows as timelineRows, rowsOf as timelineName } from './timeline-rows';
import { activeTab, openTab, composition, playhead, playing, selection, stamp, timeline } from '../store';
import { scoped } from '../scope';
import { changeStart } from './change-ranges';
import { DIFF_LOOK, diffStatus, diffUnits, insideUnits, removedElements, type DiffStatus } from './diff-status';
import { secondPress } from './double-press';
import { openLayer } from './open-layer';
import { elementsOf, pickLayer, seek, selectElement } from './feedback';
import { onFrame, previewTime } from './time-source';
import { previewMenu } from './preview-menu';
import { RightMenu } from '../ui/menu';
import { layoutDragging } from '../ui/collapse';
import { type Held, togglesOne } from '../ui/held';
import { elementIndex, openGroup } from './layer-focus';
import { ElementTiming } from './element-timing';
import { inlinePick, focusValues, valuesOpen, toggleValues } from './adjusted';
import { ElementValues, showAnimated } from './param-rows';
import { LookButton } from './visibility';
import { missingOf, openMissing } from './missing';
import { iconOfTrack, trackLabel } from './labels';
import { colorsOf } from './element-colors';
import { drawn, type Near } from './preview-stage';
import { beginHover, clearHover, diffHovered, showHover } from './element-hover';
import { drawnOf, peek } from './peek';
import { rowSweep } from './row-sweep';
import { ColorDots } from '../ui/color-dots';
import { elementsOpen, iconsOnly, liveWidth, setTabs } from './tab-layout';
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

/** The composition's own elements: its inline nested compositions and the elements outside them, in document order. */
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
  rows.sort((a, b) => elementIndex(a.id) - elementIndex(b.id));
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

// Expanding a track's animated properties should only mount the elements in view.
function GroupItems(props: { track: boolean; items: Row[]; children: (item: () => Row) => JSX.Element }) {
  if (props.track)
    return (
      <List viewport="parent" each={props.items} keyExtractor={(r: Row) => r.id} estimatedItemSize={NODE_HEIGHT}>
        {(item: () => Row) => props.children(item)}
      </List>
    );
  return (
    <Each of={props.items} key={(r: Row) => (r.removed ? 'removed:' : 'present:') + r.id}>
      {(item: () => Row) => props.children(item)}
    </Each>
  );
}

export function ElementList() {
  const all = computed(rowsOf);
  const groupOf = computed(groupsOf);
  // a nested composition something inside was changed in counts as changed
  const status = (r: Row): DiffStatus | undefined => diffStatus().get(r.id) ?? (insideUnits().has(r.id) ? 'changed' : undefined);
  const diffing = () => diffStatus().size > 0;
  // A track's number and the order of the elements on it come from timeline_rows,
  // independently of whether the timeline panel is visible. Keep comparison's own filter.
  const shown = elementsShown;
  const available = () => shown() && !activeTab()?.compare && !diffing() && !openGroup();
  const tracks = computed(() => {
    const model = timelineRows();
    return available() && timelineName() === composition() && model?.layout === 'tracks' ? model.rows : null;
  });
  const frames = computed(() => {
    const byId = new Map<string, number>();
    if (timelineName() === composition() && !diffing())
      for (const row of timelineRows()?.rows ?? []) {
        if (row.layer?.keys) byId.set(row.id, row.layer.keys.frames);
        for (const clip of row.clips) if (clip.keys) byId.set(clip.element, clip.keys.frames);
      }
    return byId;
  });
  const near = nearbyRows(all, (r) => r, timeline, available);
  type Group = TrackGroup<Row> & { total: number; keys: number; only: boolean };
  const groups = computed(() => {
    const items = diffing() && onlyChanged() ? all().filter((r) => status(r)) : near();
    return trackGroups(iconsOnly() ? null : tracks(), items, near() !== all()).map((group) =>
      trackContents(group, frames(), !!group.track && animatedTrack(group.track.id)),
    );
  });
  const rows = computed(() => groups().flatMap((g) => (g.track && isCollapsed(g.track.id) ? [] : g.items)));
  const expanded = (r: Row) => valuesOpen({ composition: composition(), scene: r.scene, layer: r.id });
  const count = (s: DiffStatus) => [...diffStatus().values()].filter((x) => x === s).length;
  const unchanged = () => all().filter((r) => !status(r)).length;

  const picked = computed(() => {
    const s = selection();
    return new Set([...elementsOf(s).map((k) => k.layer), ...(s?.scope === 'scene' && s.scene ? [s.scene] : [])]);
  });
  const outside = computed(() => {
    const ids = picked();
    if (!ids.size || near() === all()) return;
    return all().find((r) => ids.has(r.id) && !near().includes(r));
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
    wait = setTimeout(() => void drawn().then((r) => w.run(() => n === asked && r && boxes.set(r))), 120);
  });
  cleanup(() => {
    asked++;
    clearTimeout(wait);
    clearHover();
  });
  // where the row's element is drawn on the frame shown (none: it is not on this frame)
  const drawnRow = (id: string) => {
    const b = boxes().find((x) => x.element === id);
    return b ? { layer: id, box: b.box } : null;
  };
  // the mouse: the row under it is outlined where the stage has the element now (`boxes` are of the last frame the
  // playhead settled on, and there are none before the first); a finger: held on a row, then slid, the outline follows it
  const peekOf = (r: Row) => peek(() => drawnOf([r.id]));
  // in compare mode the frames are its own: the row rested or held on is outlined there in its change's colour
  const stress = (id: string | null) => diffHovered.set(id && !layoutDragging() && diffStatus().has(id) ? id : null);
  const sweep = rowSweep({
    ids: () => rows().map((r) => r.id),
    onPeek: (id) => {
      showHover(beginHover(), id ? drawnRow(id) : null);
      stress(id);
    },
  });
  const canInspect = (r: Row) => !r.nested && !r.removed && !!composition() && !activeTab()?.compare && !diffing();
  const inspect = (r: Row) => {
    clearHover();
    const t = playhead();
    openTab({ kind: 'doc', name: 'layer:' + composition() + '#' + r.scene + '#' + r.id });
    seek(t >= r.start && t < r.end ? t : r.start);
  };
  const open = (r: Row) => {
    clearHover();
    openLayer(r.scene, r.id);
  };
  // A plain press selects this row. A double press enters the nested composition or isolates this placement.
  const press = (r: Row, held?: Held) => {
    // the lift that ends a sweep picks nothing
    if (sweep.swallow()) return;
    landOn(r);
    // a removed one is not in the composition shown: going to where it played is all a press does
    if (r.removed) return;
    if (!held?.shift && !togglesOne(held) && secondPress(JSON.stringify([composition(), r.scene, r.id]))) {
      if (r.nested) return open(r);
      if (canInspect(r)) return inspect(r);
    }
    if (tracks() && (playhead() < r.start || playhead() >= r.end) && !held?.shift && !togglesOne(held))
      seek(onFrame(r.start, previewTime.length(), previewTime.fps()));
    if (tracks() && !iconsOnly() && !held?.shift && !togglesOne(held) && !expanded(r))
      toggleValues({ composition: composition()!, scene: r.scene, layer: r.id });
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
    if (tracks() && !iconsOnly() && !held?.shift && !togglesOne(held)) inlinePick.set(selection());
  };
  // the menu opening on a row is about that row: picked alone first, unless it is picked already
  const pickForMenu = (r: Row) => {
    if (r.removed || picked().has(r.id)) return;
    clearHover();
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
        <View class="flex-row items-start">
          <If when={!tracks() || !elementsOpen() || iconsOnly()}>
            <Press
              onPress={() => setTabs({ elements: !elementsOpen() })}
              accessibilityLabel={elementsOpen() ? tr('preview.elements_fold') : tr('preview.elements_unfold')}
              class={`h-8 flex-row items-center gap-(--space-2) rounded-(--radius-full) hover:bg-accent ${available() && elementsOpen() && !iconsOnly() ? 'w-7 justify-center' : 'flex-1 justify-center px-(--space-3)'}`}
              testID="element-list-toggle"
            >
              <Icon name={elementsOpen() ? 'chevron-down' : 'chevron-right'} size={16} tone="muted-foreground" />
              <If when={!iconsOnly() && (!available() || !elementsOpen())}>
                <Text class="flex-1 tabular-nums text-(length:--type-label-medium) leading-(--type-label-medium-line) font-medium text-muted-foreground">
                  {tr('preview.elements', { n: all().filter((r) => !r.removed).length })}
                </Text>
              </If>
            </Press>
          </If>
          <If when={available() && elementsOpen() && !iconsOnly()}>
            <View class="flex-1 min-w-0">
              <RangeHeader
                count={tracks() ? groups().filter((g) => g.track).length : near().length}
                total={tracks()?.length ?? all().length}
                tracks={!!tracks()}
                outside={outside()?.name}
                locate={() => {
                  const r = outside();
                  if (r) seek(onFrame(r.start, previewTime.length(), previewTime.fps()));
                }}
              />
            </View>
          </If>
        </View>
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
              <Each of={groups()} key={(g: Group) => JSON.stringify([composition(), g.track?.id])}>
                {(group: () => Group) => (
                  <View class={group().track ? '' : 'gap-(--space-1)'}>
                    <If when={group().track}>
                      {(track) => (
                        <TrackHeader
                          id={track().id}
                          title={tr('timeline.track_numbered', { n: track().label })}
                          name={track().name ? track().label + ' · ' + track().name : undefined}
                          count={group().total}
                          keys={group().keys}
                          more={!isCollapsed(track().id) && group().items.length > 0}
                        />
                      )}
                    </If>
                    <If when={!group().track || !isCollapsed(group().track!.id)}>
                      <GroupItems items={group().items} track={!!group().track}>
                        {(read: () => Row) => {
                          const p = peekOf(read());
                          const track = !!group().track;

                          const details = () => group().only || expanded(read());
                          const editable = () => !read().inline || !timeline()?.compositions?.find((g) => g.id === read().id)?.shared;
                          const only = () => track && !!frames().get(read().id) && (group().only || animatedElement(read().id));
                          const target = () => ({ composition: composition()!, scene: read().scene, layer: read().id });

                          const time = () => stamp(read().start) + ' – ' + stamp(read().end);
                          const seekStart = () => seek(onFrame(read().start, previewTime.length(), previewTime.fps()));
                          const toggle = () => {
                            if (group().only) return toggleAnimated(group().track!.id);
                            if (animatedElement(read().id)) toggleAnimatedElement(read().id);
                            toggleValues(target());
                            focusValues(target());
                          };
                          const tools = (
                            <>
                              <If when={details() && !iconsOnly() && canInspect(read())}>
                                <IconButton
                                  size="sm"
                                  icon="focus"
                                  label={tr('preview.inspect_element')}
                                  onPress={() => inspect(read())}
                                  testID={'inspect-element-' + read().id}
                                />
                              </If>
                              {/* the others who picked it or are changing it (presence-rows.tsx) */}
                              <If when={!read().removed && !iconsOnly() && composition()}>
                                <RowFaces
                                  who={othersAt(composition()!, (e) => e === read().id || (read().inline && groupOf().get(e) === read().id))}
                                  testID={`element-presence-${read().id}`}
                                />
                              </If>
                              {/* hidden or shown alone on the preview: an icon that shows it again (nothing otherwise, so names stay aligned) */}
                              <If when={!read().inline && !read().removed && !iconsOnly()}>
                                <LookButton layer={read().id} name={read().name} />
                              </If>
                              {/* its file is not there: a broken link that opens the list of missing files at it (missing.tsx) */}
                              <If when={!read().removed && !iconsOnly() && composition() && missingOf(composition()!, read().id)}>
                                <IconButton
                                  icon="unlink"
                                  tone="bad-foreground"
                                  size="sm"
                                  label={tr('missing.element', { name: read().name })}
                                  onPress={() => openMissing(missingOf(composition()!, read().id)!.src)}
                                  testID={`element-missing-${read().id}`}
                                />
                              </If>
                            </>
                          );
                          const row = (
                            <View
                              onMouseEnter={() => {
                                p.hover.onMouseEnter();
                                stress(read().id);
                              }}
                              onMouseLeave={() => {
                                p.hover.onMouseLeave();
                                if (diffHovered() === read().id) stress(null);
                              }}
                              {...sweep.row(read().id)}
                              class={
                                track
                                  ? sweep.swept() === read().id
                                    ? 'bg-accent ' + TREE_SELECTION
                                    : ''
                                  : `flex-row items-center ${TREE_SELECTION} ${iconsOnly() ? '' : 'pr-(--space-2) py-(--space-2)'} ${fill(read())}`
                              }
                              testID={`element-item-${read().id}`}
                            >
                              {track ? (
                                <TreeRow
                                  depth={1}
                                  testID={'element-row-' + read().id}
                                  ids={{ keys: 'element-keys-' + read().id, properties: 'element-adjust-' + read().id }}
                                  icon={read().icon}
                                  tone={LOOK[read().look].ink}
                                  title={read().name}
                                  hint={read().name + ' · ' + time()}
                                  open={details()}
                                  picked={picked().has(read().id)}
                                  onPress={(e) => press(read(), e?.modifiers)}
                                  keys={frames().get(read().id)}
                                  only={only() && details()}
                                  onKeys={() => {
                                    if (group().only) return toggleAnimated(group().track!.id);
                                    if (!animatedElement(read().id) || expanded(read())) toggleAnimatedElement(read().id);
                                    if (!expanded(read())) toggleValues(target());
                                    focusValues(target());
                                  }}
                                  properties={details()}
                                  toggleProperties={toggle}
                                  tools={
                                    <>
                                      {tools}
                                      <If when={read().nested}>
                                        <IconButton
                                          size="sm"
                                          icon="external-link"
                                          label={tr('preview.element_open', { name: read().name })}
                                          onPress={() => open(read())}
                                          testID={'element-open-' + read().id}
                                        />
                                      </If>
                                    </>
                                  }
                                />
                              ) : (
                                <>
                                  {/* the name and its colours take what the row leaves: a button at its end (open, and any after it) keeps its room */}
                                  <View
                                    role="button"
                                    focusable
                                    onPress={(e) => press(read(), e.modifiers)}
                                    accessibilityState={{ selected: picked().has(read().id), pressed: picked().has(read().id) }}
                                    class={`h-8 min-w-0 flex-1 flex-row items-center gap-(--space-2) ${TREE_SELECTION} ${iconsOnly() ? 'justify-center' : 'pl-(--space-4) pr-(--space-2)'}`}
                                    accessibilityLabel={read().removed ? tr('preview.element_removed', { name: read().name }) : read().name}
                                    tooltip={<Hint>{read().removed ? tr('preview.element_removed', { name: read().name }) : read().name}</Hint>}
                                    testID={`element-row-${read().id}`}
                                  >
                                    {/* folded to icons, an element whose file is missing shows the broken link instead of its kind */}
                                    {iconsOnly() && !read().removed && composition() && missingOf(composition()!, read().id) ? (
                                      <Icon name="unlink" size={16} tone="bad-foreground" />
                                    ) : (
                                      <Icon name={read().icon} size={16} tone={LOOK[read().look].ink} />
                                    )}
                                    <If when={!iconsOnly()}>
                                      <Text
                                        class={`min-w-0 shrink truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) ${status(read()) ? LOOK[DIFF_LOOK[status(read())!]].on : 'text-foreground'}`}
                                      >
                                        {read().name}
                                      </Text>
                                      <ColorDots colors={colorsOf()[read().id]} testID={`element-colors-${read().id}`} />
                                    </If>
                                  </View>
                                  {tools}
                                  <If when={!read().removed && !iconsOnly()}>
                                    <If when={frames().get(read().id)}>
                                      {(n) => (
                                        <View
                                          role="button"
                                          focusable
                                          accessibilityLabel={tr('preview.params_keys', { n: n() })}
                                          class="h-6 flex-row items-center gap-(--space-1) rounded-(--radius-full) px-(--space-2) bg-surface-container-high hover:bg-accent"
                                          testID={'element-keys-' + read().id}
                                          onPress={() => {
                                            const r = read();
                                            const target = { composition: composition()!, scene: r.scene, layer: r.id };
                                            showAnimated(r.id);
                                            if (!expanded(r)) toggleValues(target);
                                            focusValues(target);
                                          }}
                                        >
                                          <Icon name="diamond-filled" size={12} tone="primary" />
                                          <Text class="tabular-nums text-foreground text-(length:--type-label-small)">{n()}</Text>
                                        </View>
                                      )}
                                    </If>
                                    <If when={!frames().has(read().id) || liveWidth() >= 280}>
                                      <IconButton
                                        icon="crosshair"
                                        size="sm"
                                        label={tr('preview.element_seek_start', { name: read().name })}
                                        onPress={() => seek(onFrame(read().start, previewTime.length(), previewTime.fps()))}
                                        testID={`element-seek-start-${read().id}`}
                                      />
                                    </If>
                                    <IconButton
                                      icon="sliders-horizontal"
                                      size="sm"
                                      inset
                                      selected={expanded(read())}
                                      label={expanded(read()) ? tr('preview.params_fold') : tr('preview.params_unfold')}
                                      onPress={() => toggleValues({ composition: composition()!, scene: read().scene, layer: read().id })}
                                      testID={`element-adjust-${read().id}`}
                                    />
                                  </If>
                                  {/* a nested composition opens in a tab of its own */}
                                  <If when={read().nested && !iconsOnly()}>
                                    <IconButton
                                      icon="external-link"
                                      size="sm"
                                      label={tr('preview.element_open', { name: read().name })}
                                      onPress={() => open(read())}
                                      testID={`element-open-${read().id}`}
                                    />
                                  </If>
                                </>
                              )}
                            </View>
                          );
                          // an element the version removed is not in the composition: nothing to do to it but bring it back
                          const item = read().removed ? (
                            row
                          ) : (
                            <RightMenu items={previewMenu} onOpenChange={(o) => o && pickForMenu(read())} testID={`element-menu-${read().id}`}>
                              {row}
                            </RightMenu>
                          );
                          // Keep the row mounted when its menu selects it or its disclosure changes.
                          if (track)
                            return (
                              <Branch last={group().items.at(-1)?.id === read().id}>
                                {item}
                                <If when={details()}>
                                  <View testID={'element-details-' + read().id}>
                                    <If when={!only()}>
                                      <TrackTime
                                        last={!editable()}
                                        id={read().id}
                                        name={read().name}
                                        start={read().start}
                                        end={read().end}
                                        sound={read().sound}
                                        time={time()}
                                        onSeek={seekStart}
                                      />
                                    </If>
                                    <If when={editable()}>
                                      <ElementValues id={read().id} trackOnly={only()} />
                                    </If>
                                  </View>
                                </If>
                              </Branch>
                            );
                          return (
                            <View class="gap-(--space-1)">
                              {item}
                              <If when={!read().removed && !iconsOnly() && expanded(read())}>
                                <View class="ml-(--space-4) gap-(--space-1)" testID={`element-details-${read().id}`}>
                                  <ElementTiming element={read().id} start={read().start} end={read().end} sound={read().sound} />
                                  <If when={editable()}>
                                    <ElementValues id={read().id} />
                                  </If>
                                </View>
                              </If>
                              <If when={!!status(read()) && !iconsOnly()}>
                                <RevertRow id={read().id} name={read().name} />
                              </If>
                            </View>
                          );
                        }}
                      </GroupItems>
                    </If>
                  </View>
                )}
              </Each>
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
