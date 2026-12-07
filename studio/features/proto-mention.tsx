// PROTOTYPE (throwaway, branch claude/project-thread-lqmmy9): @ in the feedback card through the search, three ways,
// switched from a bar at the top of the window (proto-variant.ts). All three use the palette's own search (palette.tsx:
// the library's rows, elements by name and words, what is on screen at the playhead first) and check several things
// before 插入 puts them all in as @name @name.
//   A  the palette itself in a pick mode (palette.tsx)
//   B  in place over the words, as today's list, but a list with pictures beside a large picture of the highlighted one;
//      the words after @ are the search, typed where the person is already typing
//   C  a column beside the frame: the highlighted element is outlined on the live preview, so the frame is the picture
import { cleanup, keymap, Scroll, Text, View, type ViewRef } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Icon } from '../ui/icon';
import { Button } from '../ui/button';
import { TextField } from '../ui/field';
import { POINTER } from '../ui/cursors';
import { composition } from '../store';
import { hovered, drawn } from './preview-stage';
import { checked, confirmPick, cancelPick, isChecked, pickReq, searchHi, searchItems, searchMove, searchQuery, searchSetHi, toggleChecked } from './palette';
import { iconOfEntry, inkOfEntry, type Entry } from './palette-results';
import { Cover, Thumb } from './library-cover';
import { ElCover } from './proto-el-cover';
import { IconCover } from './library-tile';
import { protoVariant, setVariant, VARIANTS } from './proto-variant';
import { rushWhile } from '../background';

// while a pick is open its pictures are what the person waits on: covers are drawn at once
rushWhile(() => !!pickReq());

// ---- the switcher: a pill at the top of the window, plainly not part of the design
export function ProtoSwitcher() {
  const i = () => VARIANTS.findIndex((x) => x.v === protoVariant());
  const go = (by: number) => setVariant(VARIANTS[(i() + by + VARIANTS.length) % VARIANTS.length]!.v);
  return (
    <View class="absolute inset-x-0 top-(--space-2) items-center" style={{ pointerEvents: 'box-none' }} testID="proto-switcher">
      <View class="flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-inverse-surface px-(--space-2) py-(--space-1) shadow-lg">
        <Press
          onPress={() => go(-1)}
          class="h-7 w-7 items-center justify-center rounded-(--radius-full)"
          style={{ cursor: POINTER }}
          accessibilityLabel="上一个方案"
        >
          <Icon name="chevron-left" size={16} tone="inverse-on-surface" />
        </Press>
        <Text class="px-(--space-2) text-(length:--type-label-large) leading-(--type-label-large-line) text-inverse-on-surface">
          原型 · {VARIANTS[i()]?.name}
        </Text>
        <Press
          onPress={() => go(1)}
          class="h-7 w-7 items-center justify-center rounded-(--radius-full)"
          style={{ cursor: POINTER }}
          accessibilityLabel="下一个方案"
        >
          <Icon name="chevron-right" size={16} tone="inverse-on-surface" />
        </Press>
      </View>
    </View>
  );
}

const shortDetail = (e: Entry) => e.detail.replace(/^.*?·\s*/, '');
function CheckDot(props: { on: boolean }) {
  return (
    <View class={`h-6 w-6 shrink-0 items-center justify-center rounded-(--radius-full) ${props.on ? 'bg-primary' : ''}`}>
      <Icon name={props.on ? 'check' : 'circle'} size={props.on ? 14 : 18} tone={props.on ? 'primary-foreground' : 'muted-foreground'} />
    </View>
  );
}
function BigPicture(props: { e: Entry }) {
  const e = props.e;
  return e.row ? (
    <Cover r={e.row} shown />
  ) : e.el ? (
    <ElCover el={e.el} shown icon={iconOfEntry(e)} tone={inkOfEntry(e)} />
  ) : (
    <IconCover icon={iconOfEntry(e)} tone={inkOfEntry(e)} />
  );
}
function SmallPicture(props: { e: Entry }) {
  const e = props.e;
  return e.row ? (
    <Thumb r={e.row} shown />
  ) : (
    <View class="h-10 w-14 overflow-hidden rounded-(--radius-sm)">
      {e.el ? <ElCover el={e.el} shown icon={iconOfEntry(e)} tone={inkOfEntry(e)} /> : <Icon name={iconOfEntry(e)} size={16} tone={inkOfEntry(e)} />}
    </View>
  );
}
function GroupHead(props: { title: string }) {
  return (
    <Text class="px-(--space-3) pb-(--space-1) pt-(--space-2) text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground">
      {props.title}
    </Text>
  );
}
const groupName = (g: string) =>
  ({ now: '画面里', open: '打开的标签', recent: '最近打开', element: '元素', composition: '合成', asset: '素材', skill: '技能', rule: '规则' })[g] ?? g;

/** A row: check, picture, name and where. Pressed, it is checked; hovered, it is highlighted. */
function Row(props: { e: Entry; i: number; hi: boolean; refs?: ViewRef[]; onHover?: () => void }) {
  return (
    <View ref={(r: ViewRef) => props.refs && (props.refs[props.i] = r)} onMouseEnter={() => (searchSetHi(props.i), props.onHover?.())}>
      <Press
        onPress={() => toggleChecked(props.e)}
        selected={props.hi}
        class="flex-row items-center gap-(--space-3) rounded-(--radius-md) px-(--space-2) py-(--space-1) hover:bg-accent selected:bg-secondary-container"
        style={{ cursor: POINTER }}
        accessibilityLabel={props.e.title}
        testID={`pick-row-${props.e.key}`}
      >
        <CheckDot on={isChecked(props.e.key)} />
        <SmallPicture e={props.e} />
        <View class="min-w-0 flex-1">
          <Text class="truncate text-(length:--type-body-medium) leading-(--type-body-medium-line) font-medium text-foreground">{props.e.title}</Text>
          <Text class="truncate text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{shortDetail(props.e)}</Text>
        </View>
      </Press>
    </View>
  );
}
function Rows(props: { refs: ViewRef[]; onHover?: () => void }) {
  const items = () => searchItems();
  return (
    <>
      {items().map((it, i) => (
        <>
          {it.group !== items()[i - 1]?.group ? <GroupHead title={groupName(it.group)} /> : null}
          <Row e={it.entry} i={i} hi={i === searchHi()} refs={props.refs} onHover={props.onHover} />
        </>
      ))}
      {!items().length ? <Text class="p-(--space-4) text-center text-muted-foreground">没有找到「{searchQuery()()}」</Text> : null}
    </>
  );
}
function Tray() {
  return (
    <View class="flex-row items-center gap-(--space-2)" testID="pick-tray">
      <View class="min-w-0 flex-1 flex-row flex-wrap items-center gap-(--space-1)">
        {checked().length ? (
          checked().map((e) => (
            <Press
              onPress={() => toggleChecked(e)}
              class="h-7 flex-row items-center gap-(--space-1) rounded-(--radius-full) bg-secondary-container px-(--space-3)"
              style={{ cursor: POINTER }}
              accessibilityLabel={`取消 ${e.title}`}
            >
              <Text class="text-(length:--type-label-medium) leading-(--type-label-medium-line) text-on-secondary-container">@{e.title}</Text>
              <Icon name="x" size={12} tone="on-secondary-container" />
            </Press>
          ))
        ) : (
          <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">Tab 或点一下多选，回车插入</Text>
        )}
      </View>
      <Button
        size="sm"
        variant="filled"
        label={checked().length ? `插入 ${checked().length} 个` : '插入'}
        onPress={() => confirmPick(searchItems()[searchHi()]?.entry)}
        testID="pick-confirm"
      />
    </View>
  );
}

// ---- B: in place over the words
export function PickInline() {
  const refs: ViewRef[] = [];
  const move = (k: 'up' | 'down') => {
    searchMove(k);
    refs[searchHi()]?.reveal({ vertical: 'nearest' });
  };
  cleanup(
    keymap.bind(
      {
        up: () => move('up'),
        down: () => move('down'),
        tab: () => searchItems()[searchHi()] && toggleChecked(searchItems()[searchHi()]!.entry),
        escape: cancelPick,
      },
      { when: 'always', overFocused: true },
    ),
  );
  const cur = () => searchItems()[searchHi()]?.entry;
  return (
    <View class="gap-(--space-2) rounded-(--radius-lg) bg-surface-container-high p-(--space-3)" testID="pick-inline">
      <View class="flex-row gap-(--space-3)" style={{ height: 300 }}>
        <Scroll class="flex-1">
          <Rows refs={refs} />
        </Scroll>
        {/* the highlighted one, large: what it is before it is named */}
        <View class="w-52 gap-(--space-2)">
          {cur() ? (
            <>
              <BigPicture e={cur()!} />
              <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{cur()!.title}</Text>
              <Text class="text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">{cur()!.detail}</Text>
            </>
          ) : null}
        </View>
      </View>
      <Tray />
    </View>
  );
}

// ---- C: a column beside the frame; the highlighted element is outlined on the live preview
/** The highlighted element, outlined on the frame as a row of the element list outlines it on hover. */
function outlineHi() {
  const el = searchItems()[searchHi()]?.entry.el;
  if (!el || el.composition !== composition()) return hovered.set(null);
  void drawn().then((all) => {
    const d = all.find((x) => x.element === el.id);
    hovered.set(d ? { layer: el.id, box: d.box } : null);
  });
}
export function PickBeside() {
  return (
    <If when={pickReq()?.variant === 'C'}>
      <Beside />
    </If>
  );
}
function Beside() {
  const refs: ViewRef[] = [];
  const move = (k: 'up' | 'down') => {
    searchMove(k);
    refs[searchHi()]?.reveal({ vertical: 'nearest' });
    outlineHi();
  };
  cleanup(
    keymap.bind(
      {
        up: () => move('up'),
        down: () => move('down'),
        tab: () => searchItems()[searchHi()] && toggleChecked(searchItems()[searchHi()]!.entry),
        enter: () => confirmPick(searchItems()[searchHi()]?.entry),
        escape: cancelPick,
      },
      { when: 'always', overFocused: true },
    ),
  );
  cleanup(() => hovered.set(null));
  setTimeout(outlineHi, 400);
  const q = searchQuery();
  return (
    <View class="absolute inset-0" style={{ pointerEvents: 'box-none' }}>
      <View
        class="absolute gap-(--space-3) rounded-(--radius-xl) bg-surface-container-high p-(--space-4) shadow-lg"
        style={{ left: 96, top: 64, bottom: 24, width: 384 }}
        testID="pick-beside"
      >
        <View class="flex-row items-center gap-(--space-2)">
          <Icon name="at-sign" size={18} tone="primary" />
          <Text class="flex-1 text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">提及到批注</Text>
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground">高亮的元素在画面上描边</Text>
        </View>
        <TextField
          value={q()}
          onChange={(v) => (q.set(v), setTimeout(outlineHi, 300))}
          autoFocus
          large
          icon="search"
          label="搜索要提及的"
          placeholder="元素、合成、素材…"
          testID="pick-input"
        />
        <Scroll class="flex-1">
          <Rows refs={refs} onHover={outlineHi} />
        </Scroll>
        <Tray />
      </View>
    </View>
  );
}
