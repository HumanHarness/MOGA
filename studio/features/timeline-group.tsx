// Group layers on the timeline panel (docs/decisions/timeline.md#group-layer): a row over the layers a group holds, with
// a chevron that folds them away (this device's), a folder icon in its label colour, its name (pressed twice, renamed in
// place: set_group) and the layer switches, which show mixed when its layers differ and set them all when pressed
// (set_layers). Its bar spans its layers; dragged sideways it moves them all (move_elements, a held value), pressed it
// picks them. ⌘G groups the picked layers (group_elements), ⌘⇧G takes the picked layers' group away (ungroup_elements).
import { signal, Text, untracked, View, type GestureResponderEvent } from 'nsh';
import { Button as Press } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import type { TimelineRow, TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { here, scoped } from '../scope';
import { refresh, selection, tell, timelineComposition, moveTarget } from '../store';
import { IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import { LOOK, labelOf } from '../ui/labels';
import { MiddleText } from '../ui/middle-text';
import { RightMenu, type MenuEntries } from '../ui/menu';
import { inContent } from '../ui/zoom';
import { deletable } from './delete-elements';
import { secondPress } from './double-press';
import { pickMany } from './feedback';
import { clipPress } from './timeline-clip-press';
import { aheadOf, cancelMove, dropMove, holdMove, moveBy, moveDraft, type MoveDrag } from './held-timing';
import { DRAG_PX } from './param-looks';
import { opened, rows, type RowEdit } from './timeline-rows';
import { treeRows } from './timeline-tree';
import { errorWords } from './error-words';

/** A group layer as the panel draws it: its row over its members' rows. */
export type Band = { id: string; name: string; label?: string; members: TimelineRow[] };
/** A row of the panel: a layer or track, or a group layer's own row (`band`). */
export type PanelRow = TimelineRow & { band?: Band; depth?: number };

/** The group layers folded on this device, by id. */
export const folded = scoped<Record<string, boolean>>({});

/** The panel's rows, top first: each group's row right above its topmost layer, its layers hidden while it is folded;
 * in a composition in TSX, its tree. */
export function arrange(r: TimelineRows | null): PanelRow[] {
  const all = r?.rows ?? [];
  // a composition in TSX nests as its tree does, an element's children shown while it is open (timeline-tree.ts)
  if (all.some((x) => x.tsx)) return treeRows(all, (id) => !!opened()[id]);
  const groups = new Map((r?.groups ?? []).map((g) => [g.id, g]));
  const out: PanelRow[] = [];
  for (const row of all) {
    const g = row.layer?.group;
    const group = g === undefined ? undefined : groups.get(g);
    if (!group) {
      out.push(row);
      continue;
    }
    if (!out.some((x) => x.band?.id === g)) {
      const members = all.filter((x) => x.layer?.group === g);
      out.push({ id: `group:${g}`, label: group.name, locked: true, clips: [], band: { ...group, members } });
    }
    if (!folded()[group.id]) out.push(row);
  }
  return out;
}

const writeAt = (...[op, input, w = here()]: RowEdit<'group_elements' | 'ungroup_elements' | 'set_layers' | 'set_group'>) => {
  const v = untracked(rows)?.version;
  return rpc(op, { composition: untracked(timelineComposition), ...input, ...(v ? { base: v } : {}) }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
};

/** ⌘G: the picked layers in one group layer. False when fewer than one layer of a layer composition is picked. */
export function groupPicked(w = here()): boolean {
  const ids = deletable(untracked(selection));
  if (untracked(rows)?.layout !== 'layers' || !ids.length) return false;
  const n = (untracked(rows)?.groups ?? []).length + 1;
  void writeAt('group_elements', { elements: ids, name: tr('timeline.group_named', { n }) }, w);
  return true;
}

/** ⌘⇧G: the group layers of the picked layers taken away, their layers left where they are. */
export function ungroupPicked(w = here()): boolean {
  const ids = new Set(deletable(untracked(selection)));
  const gs = new Set((untracked(rows)?.rows ?? []).filter((r) => ids.has(r.id) && r.layer?.group).map((r) => r.layer!.group!));
  for (const group of gs) void writeAt('ungroup_elements', { group }, w);
  return gs.size > 0;
}

type Switch = 'off' | 'solo' | 'locked' | 'muted';

/** A group layer's row header. */
export function GroupHeader(props: { band: Band; height: number }) {
  const b = () => props.band;
  const w = here();
  const look = () => LOOK[labelOf(b().label)];
  const renaming = signal(false);
  const name = signal('');
  const ids = () => b().members.map((m) => m.id);
  // all, some or none of its layers have a switch on
  const count = (k: Switch) => b().members.filter((m) => m.layer?.[k]).length;
  const set = (k: Switch) => void writeAt('set_layers', { elements: ids(), [k]: count(k) < b().members.length }, w);
  const sw = (k: Switch, on: IconName, off: IconName, label: string) => {
    const n = count(k);
    const all = n === b().members.length;
    const shows = k === 'off' || k === 'muted' ? (all ? on : off) : on;
    return (
      <View class={n > 0 && !all ? 'opacity-50' : ''}>
        <IconButton
          icon={shows}
          label={label}
          size="sm"
          selected={(k === 'solo' || k === 'locked') && n > 0}
          onPress={() => set(k)}
          testID={`timeline-group-${k}-${b().id}`}
        />
      </View>
    );
  };
  const startRename = () => {
    name.set(b().name);
    renaming.set(true);
  };
  const rename = () => {
    const n = name().trim();
    renaming.set(false);
    if (n && n !== b().name) void writeAt('set_group', { group: b().id, name: n }, w);
  };
  const menu = (): MenuEntries => [
    { label: tr('timeline.rename'), icon: 'pencil-line', onSelect: startRename, testID: `menu-timeline-group-rename-${b().id}` },
    {
      label: tr('timeline.ungroup'),
      icon: 'folder-open',
      onSelect: () => void writeAt('ungroup_elements', { group: b().id }, w),
      testID: `menu-timeline-ungroup-${b().id}`,
    },
  ];
  return (
    <RightMenu items={menu}>
      <View class="flex-row items-center gap-(--space-1) pl-(--space-1)" style={{ height: props.height }} testID={`timeline-head-group-${b().id}`}>
        <IconButton
          icon={folded()[b().id] ? 'chevron-right' : 'chevron-down'}
          label={folded()[b().id] ? tr('timeline.group_unfold') : tr('timeline.group_fold')}
          size="sm"
          onPress={() => folded.set({ ...folded(), [b().id]: !folded()[b().id] })}
          testID={`timeline-group-fold-${b().id}`}
        />
        <View class="h-7 w-7 items-center justify-center">
          <Icon name={folded()[b().id] ? 'folder' : 'folder-open'} size={16} tone={look().ink} />
        </View>
        <If
          when={renaming()}
          else={
            <Press
              class="flex-1 flex-row"
              onPress={(e?: { clickCount?: number }) => {
                if (secondPress(`timeline-group-name:${b().id}`) || (e?.clickCount ?? 0) >= 2) startRename();
              }}
              testID={`timeline-group-name-${b().id}`}
            >
              <MiddleText text={b().name} class="text-(length:--type-label-large) leading-(--type-label-large-line) font-medium text-foreground" />
            </Press>
          }
        >
          <View class="flex-1">
            <TextField
              value={name()}
              onChange={name.set}
              onSubmit={rename}
              onEscape={() => renaming.set(false)}
              onBlur={() => undefined}
              autoFocus
              selectTextOnFocus
              label={tr('timeline.rename')}
              testID={`timeline-group-rename-${b().id}`}
            />
          </View>
        </If>
        <View class="flex-row">
          {sw('off', 'eye-off', 'eye', tr('timeline.switch_hide'))}
          {sw('solo', 'circle-dot', 'circle-dot', tr('timeline.switch_solo'))}
          {sw('locked', 'lock', 'lock', tr('timeline.switch_lock'))}
          {b().members.some((m) => m.layer?.sound) ? sw('muted', 'volume-x', 'volume-2', tr('timeline.switch_mute')) : <View class="h-8 w-8" />}
        </View>
      </View>
    </RightMenu>
  );
}

/** A group layer's lane: one bar from its earliest layer's start to its latest one's end. */
export function GroupLane(props: { band: Band; x: (t: number) => number; per: () => number; height: number }) {
  const b = () => props.band;
  const clips = () => b().members.flatMap((m) => m.clips);
  const from = () => Math.min(...clips().map((c) => c.start));
  const to = () => Math.max(...clips().map((c) => c.end));
  const look = () => LOOK[labelOf(b().label)];
  const shift = () => {
    const m = moveDraft();
    return m?.element === b().id ? moveBy() : 0;
  };
  let x0 = 0;
  let drag: MoveDrag | null = null;
  let moving = false;
  const grant = (e: GestureResponderEvent) => {
    const r = rows();
    x0 = inContent(e).pageX;
    moving = false;
    const locked = b().members.some((m) => m.layer?.locked);
    const target = r && !locked ? moveTarget(timelineComposition()) : null;
    drag =
      r && target
        ? {
            ...target,
            element: b().id,
            members: b().members.map((m) => m.id),
            start: from(),
            fps: r.fps,
            version: r.version,
            tracks: false,
            // taken again before the rows have its last move: it goes on from there (#2457)
            ahead: aheadOf(b().id),
          }
        : null;
  };
  const move = (e: GestureResponderEvent) => {
    if (!drag) return;
    // the rows read again under the hand: it goes on from where they have it now, against their version
    const r = rows();
    if (r && r.version !== drag.version) Object.assign(drag, { start: from(), version: r.version, ahead: aheadOf(b().id) });
    const dx = inContent(e).pageX - x0;
    if (!moving && Math.abs(dx) < DRAG_PX) return;
    moving = true;
    const at = Math.max(0, from() + (drag.ahead?.to.by ?? 0) + Math.round(dx * props.per() * drag.fps) / drag.fps);
    holdMove(drag, { by: at - from(), track: null, dy: 0 });
  };
  const release = () => {
    if (drag && moving) void dropMove(drag);
    else pickMany(b().members.map((m) => ({ scene: '', layer: m.id })));
    drag = null;
    moving = false;
  };
  const terminate = () => {
    if (drag && moving) cancelMove(drag);
    drag = null;
    moving = false;
  };
  const press = clipPress({ grant, move, release, terminate });
  return (
    <View class="relative" style={{ height: props.height }} testID={`timeline-row-group-${b().id}`}>
      <If when={clips().length}>
        <View
          class={`absolute top-(--space-1) bottom-(--space-1) flex-row items-center overflow-hidden rounded-(--radius-xs) px-(--space-2) ${look().fillSoft}`}
          style={{ left: props.x(from() + shift()), width: Math.max(2, props.x(to()) - props.x(from())) }}
          onStartShouldSetResponder={() => true}
          onResponderGrant={press.grant}
          onResponderMove={press.move}
          onResponderRelease={press.release}
          onResponderTerminate={press.terminate}
          testID={`timeline-group-bar-${b().id}`}
        >
          <Icon name="folder" size={12} tone={look().onTone} />
          <Text class={`pl-(--space-1) text-(length:--type-label-small) leading-(--type-label-small-line) tabular-nums ${look().on}`}>
            {tr('timeline.group_layers', { name: b().name, count: b().members.length })}
          </Text>
        </View>
      </If>
    </View>
  );
}
