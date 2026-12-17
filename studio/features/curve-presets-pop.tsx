// 曲线预设, at the right of the curve area's header: a popover of curves, each a small picture of itself, that replace the
// curve into every keyframe the curve area edits (any kind: a speed curve, a spring, a named curve), as one change. The
// project's own ease tokens come first, then the built-in groups (curve-presets.ts) and a spring made by feel with two
// sliders. 保存为预设 ▾ keeps the curve of the first keyframe edited: 存到工程 writes it as an ease token of the project
// (put_token), so collaborators and the packages made of it carry it, and it is listed here from then on; 存为我的预设
// keeps it as one of the person's own (save_curve_preset: on this computer, and with their MOGA Hub account when signed
// in), listed under 我的预设 in every project, where a right-click deletes one.
import { Canvas, computed, Scroll, signal, Text, token, View } from 'nsh';
import { Button as Press, Popover } from 'nsh/base';
import { t as tr } from 'nsh/i18n';
import { here } from '../scope';
import { rpc } from '../api';
import { tell } from '../store';
import { Button, Hint } from '../ui/button';
import { TextField } from '../ui/field';
import { menuOpener, RightMenu, type MenuEntries } from '../ui/menu';
import { Slider } from '../ui/scrub';
import { POINTER } from '../ui/cursors';
import type { RpcResults } from '../../core/operation-rpc.ts';
import type { Tokens } from '../../core/types.ts';
import { reloadTokens, tokenList } from './choices';
import { easeStops, type Target } from './params';
import { progressAt, specInto, type CurveStop } from './curve-maths';
import { asOwn, asToken, CURVE_GROUPS, DRAFT_SPRING, easeRef, sameEase, type CurvePreset } from './curve-presets';
import { errorWords } from './error-words';

/** The kinds of token a keyframe can be eased by. */
const EASE_TYPES = new Set(['spring', 'cubicBezier', 'curve', 'transition']);

/** A preset's cell (points wide), the popup's width and how tall its list grows before it scrolls. */
const CELL_W = 82;
const POP_W = 380;
const LIST_H = 420;
const THUMB = { width: 64, height: 34 };

/** The person's own presets as curve_presets last answered (null: not asked yet), and whether they are on the account. */
const mine = signal<RpcResults['curve_presets'] | null>(null);

// Shared by all project windows. A confirmed write or a newer read supersedes an outstanding list.
let listRequest = 0;
function keepWrite(result: RpcResults['curve_presets']) {
  listRequest++;
  mine.set(result);
}

/** `name`: the value whose keyframes it eases; `stops` its keyframes, `active` the ones edited. */
export function CurvePresets(props: {
  name: () => string | null;
  target: () => Target | null;
  stops: () => CurveStop[];
  active: () => number[];
  tokens: () => Tokens;
}) {
  const w = here();
  const open = signal(false);
  const name = signal('');
  const spring = signal(DRAFT_SPRING);
  const eases = () => props.active().map((i) => props.stops()[i]!.ease);
  /** The curve every edited keyframe has, when they all have the same one. */
  const common = () => {
    const e = eases();
    return e.length && e.every((x) => sameEase(x, e[0])) ? e[0] : undefined;
  };
  const apply = (ease: unknown) => {
    const n = props.name();
    if (!n) return;
    void easeStops(
      n,
      props.active().map((i) => props.stops()[i]!.t),
      ease,
      props.target(),
    );
  };
  /** The project's own ease tokens. */
  const own = computed(() =>
    (tokenList(props.target()?.composition ?? '') ?? [])
      .filter((t) => t.own && !t.kit && EASE_TYPES.has(t.type ?? ''))
      .map((t): CurvePreset => ({
        name: t.name || t.ref.replace(/^\{|\}$/g, ''),
        ease: t.ref,
      })),
  );
  const saveToProject = () => {
    const first = eases()[0];
    const value = asToken(first, props.tokens());
    if (!value) return tell(tr('curve.save_token_already'));
    const label = name().trim() || tr('curve.save_default_name');
    const taken = new Set((tokenList('') ?? []).map((t) => t.ref));
    void rpc('put_token', { ref: easeRef(label, taken), ...value, name: label }, w)
      .then(() =>
        w.run(() => {
          reloadTokens();
          name.set('');
          tell(tr('curve.saved_project', { name: label }));
        }),
      )
      .catch((e: Error) => w.run(() => tell(errorWords(e))));
  };
  const saveMine = () => {
    const ease = asOwn(eases()[0], props.tokens());
    if (!ease) return tell(tr('curve.save_token_already'));
    const label = name().trim() || tr('curve.save_default_name');
    void rpc('save_curve_preset', { name: label, ease }, w)
      .then((r) =>
        w.run(() => {
          keepWrite(r);
          name.set('');
          tell(tr('curve.saved_mine', { name: label }));
        }),
      )
      .catch((e: Error) => w.run(() => tell(errorWords(e))));
  };
  const loadMine = () => {
    const request = ++listRequest;
    void rpc('curve_presets', {}, w).then(
      (r) => {
        if (request === listRequest) w.run(() => mine.set(r));
      },
      () => undefined,
    );
  };
  const deleteMine = (id: string) =>
    void rpc('delete_curve_preset', { id }, w)
      .then((r) => w.run(() => keepWrite(r)))
      .catch((e: Error) => w.run(() => tell(errorWords(e))));
  const saver = menuOpener();
  const saveItems = (): MenuEntries => [
    { label: tr('curve.save_mine'), icon: 'user', onSelect: saveMine, testID: 'curve-save-mine' },
    { label: tr('curve.save_project'), icon: 'folder', onSelect: saveToProject, testID: 'curve-save-project' },
  ];
  /** A right-click on one of the person's own: delete it. */
  const mineMenu = (p: CurvePreset): MenuEntries => [
    { label: tr('curve.delete_mine'), icon: 'trash', destructive: true, onSelect: () => p.id && deleteMine(p.id), testID: 'curve-delete-mine' },
  ];
  return (
    <Popover
      open={open()}
      onOpenChange={({ open: o }) => {
        open.set(o);
        // the person's own, synced with the account each time the popover opens (another computer may have added some)
        if (o) loadMine();
      }}
      placement="top"
      align="end"
      offset={6}
      margin={8}
      popupClass="rounded-(--radius-lg) bg-surface-container-high shadow-lg"
      trigger={<Button label={tr('curve.presets')} icon="spline" variant="tonal" size="sm" disabled={!props.active().length} testID="curve-presets" />}
    >
      <View class="gap-(--space-3) p-(--space-4)" style={{ width: POP_W }} testID="curve-presets-popup">
        <View class="flex-row items-center gap-(--space-2)">
          <Text class="text-(length:--type-title-small) leading-(--type-title-small-line) font-medium text-foreground">{tr('curve.presets')}</Text>
          <Text class="tabular-nums text-(length:--type-body-small) leading-(--type-body-small-line) text-muted-foreground">
            {tr('curve.applies', { n: String(props.active().length) })}
          </Text>
        </View>
        <View class="flex-row items-center gap-(--space-2)">
          <View class="min-w-0 flex-1">
            <TextField value={name()} onChange={name.set} placeholder={tr('curve.save_name')} label={tr('curve.save_name')} testID="curve-save-name" />
          </View>
          {/* 保存为预设 ▾: where the curve goes, as a menu (the desktop's own, drawn on the web) */}
          <RightMenu class="" items={saveItems} opener={saver}>
            <Button
              label={tr('curve.save')}
              icon="chevron-down"
              variant="tonal"
              size="sm"
              disabled={!props.active().length}
              onPress={saver.hold}
              testID="curve-save"
            />
          </RightMenu>
        </View>
        <Scroll style={{ maxHeight: LIST_H }}>
          <View class="gap-(--space-3)">
            <If when={mine()?.presets.length}>
              <Group
                title={tr('curve.group_mine')}
                note={mine()?.synced ? undefined : tr('curve.mine_here')}
                items={(mine()?.presets ?? []).map((p): CurvePreset => ({ name: p.name, ease: p.ease, id: p.id }))}
                id="mine"
                apply={apply}
                common={common}
                tokens={props.tokens}
                menu={mineMenu}
              />
            </If>
            <If when={own().length}>
              <Group title={tr('curve.group_project')} items={own()} id="project" apply={apply} common={common} tokens={props.tokens} />
            </If>
            {CURVE_GROUPS.map((g) => (
              <Group
                title={tr(g.key as Parameters<typeof tr>[0])}
                items={g.items}
                id={g.key.replace('curve.group_', '')}
                apply={apply}
                common={common}
                tokens={props.tokens}
              />
            ))}
            {/* a spring by feel: how much it swings past (below 0 it creeps in) and how long it seems to take */}
            <View class="gap-(--space-2)">
              <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground">
                {tr('curve.group_custom')}
              </Text>
              <View class="flex-row items-center gap-(--space-3) rounded-(--radius-sm) bg-surface-container-low p-(--space-2)">
                <View class="min-w-0 flex-1 gap-(--space-1)">
                  <Slider
                    value={spring().bounce}
                    min={-0.5}
                    max={0.9}
                    step={0.05}
                    onChange={(b) => spring.set({ ...spring(), bounce: b })}
                    label={tr('curve.bounce')}
                    text={`${tr('curve.bounce')} ${spring().bounce.toFixed(2)}`}
                    testID="curve-spring-bounce"
                  />
                  <Slider
                    value={spring().dur}
                    min={0.1}
                    max={1.6}
                    step={0.01}
                    onChange={(d) => spring.set({ ...spring(), dur: d })}
                    label={tr('curve.duration')}
                    text={`${tr('curve.duration')} ${spring().dur.toFixed(2)}s`}
                    testID="curve-spring-dur"
                  />
                </View>
                <View class="items-center gap-(--space-1)">
                  <Thumb ease={spring()} tokens={props.tokens} />
                  <Button label={tr('curve.apply_spring')} size="sm" variant="tonal" onPress={() => apply({ ...spring() })} testID="curve-spring-apply" />
                </View>
              </View>
            </View>
          </View>
        </Scroll>
      </View>
    </Popover>
  );
}

/** What a preset's cell needs from the popover: what pressing it does, and the curve the edited keyframes share. */
type Pick = { apply: (ease: unknown) => void; common: () => unknown; tokens: () => Tokens };

/** One preset: a small picture of it over its name, lit when every edited keyframe already has it. */
function Cell(props: Pick & { p: CurvePreset; id: string }) {
  const label = () => props.p.name ?? (props.p.key ? tr(props.p.key as Parameters<typeof tr>[0]) : '');
  const on = () => props.common() !== undefined && sameEase(props.common(), props.p.ease);
  return (
    <Press
      onPress={() => props.apply(props.p.ease)}
      class={`items-center gap-(--space-0) rounded-(--radius-sm) p-(--space-1) ${on() ? 'bg-secondary-container' : 'bg-surface-container-low hover:bg-surface-container-highest'}`}
      style={{ width: CELL_W, cursor: POINTER }}
      accessibilityLabel={label()}
      tooltip={<Hint>{label()}</Hint>}
      testID={`curve-preset-${props.id}`}
    >
      <Thumb ease={props.p.ease} tokens={props.tokens} />
      <Text
        class={`max-w-full truncate text-(length:--type-label-small) leading-(--type-label-small-line) ${on() ? 'text-on-secondary-container' : 'text-foreground'}`}
      >
        {label()}
      </Text>
    </Press>
  );
}

/** A group of presets under its title (and a note beside it), as many to a row as the popup holds; with `menu`, a
 * right-click on one opens its menu. */
function Group(props: Pick & { title: string; note?: string; items: CurvePreset[]; id: string; menu?: (p: CurvePreset) => MenuEntries }) {
  return (
    <View class="gap-(--space-2)" testID={`curve-group-${props.id}`}>
      <View class="flex-row items-center gap-(--space-2)">
        <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) font-medium text-muted-foreground">{props.title}</Text>
        <If when={props.note}>
          <Text class="text-(length:--type-label-small) leading-(--type-label-small-line) text-muted-foreground" testID={`curve-group-${props.id}-note`}>
            {props.note}
          </Text>
        </If>
      </View>
      <View class="flex-row flex-wrap gap-(--space-2)">
        {props.items.map((p, k) => {
          const cell = <Cell p={p} id={`${props.id}-${k}`} apply={props.apply} common={props.common} tokens={props.tokens} />;
          const menu = props.menu;
          return menu ? (
            <RightMenu class="" items={() => menu(p)} testID={`curve-preset-${props.id}-${k}-menu`}>
              {cell}
            </RightMenu>
          ) : (
            cell
          );
        })}
      </View>
    </View>
  );
}

/** A small picture of an ease, its own time from 0 to 1 (a spring until it settles), the move's two ends dotted. */
function Thumb(props: { ease: unknown; tokens: () => Tokens }) {
  return (
    <Canvas
      style={THUMB}
      draw={(cx, size) => {
        const { width: w, height: h } = size;
        cx.clearRect(0, 0, w, h);
        const stops: CurveStop[] = [
          { t: 0, v: 0 },
          { t: 1, v: 1, ease: props.ease },
        ];
        const spec = specInto(stops, 1, props.tokens());
        const span = spec?.kind === 'spring' ? Math.max(spec.settle, 0.3) : 1;
        const ys: number[] = [];
        for (let k = 0; k <= 48; k++) ys.push(progressAt(stops, 1, (k / 48) * span, props.tokens(), spec));
        const lo = Math.min(0, ...ys),
          hi = Math.max(1, ...ys);
        const Y = (y: number) => h - 4 - ((y - lo) / (hi - lo)) * (h - 8);
        const X = (x: number) => 4 + x * (w - 8);
        cx.strokeStyle = token('muted-foreground') as string;
        cx.globalAlpha = 0.35;
        cx.lineWidth = 1;
        cx.setLineDash([2, 2]);
        cx.beginPath();
        cx.moveTo(4, Y(0));
        cx.lineTo(w - 4, Y(0));
        cx.moveTo(4, Y(1));
        cx.lineTo(w - 4, Y(1));
        cx.stroke();
        cx.setLineDash([]);
        cx.globalAlpha = 1;
        cx.strokeStyle = token('foreground') as string;
        cx.lineWidth = 1.8;
        cx.lineJoin = 'round';
        cx.lineCap = 'round';
        cx.beginPath();
        ys.forEach((y, k) => (k ? cx.lineTo(X(k / 48), Y(y)) : cx.moveTo(X(0), Y(y))));
        cx.stroke();
      }}
    />
  );
}
