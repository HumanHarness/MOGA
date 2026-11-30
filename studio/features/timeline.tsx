// The timeline under the preview, laid out as WeftCut lays its own: a sticky header column, a ruler that is the one
// scrub surface, reserved lanes for scenes, comments and judgements, then one row per track with a block per layer,
// and the playhead across all of them. A person points here (a scene, a track, a layer, a stretch) and comments on it
// or judges it; nothing here moves time: editing is the agent's job.
import { computed, Scroll, signal, Text, View, type JSX } from 'nsh';
import { Button as Press, Slider } from 'nsh/base';
import { Button, IconButton } from '../ui/button';
import { TextField } from '../ui/field';
import { Icon, type IconName } from '../ui/icon';
import type { Example, Note, Timeline } from '../api';
import { addNote, fmt, markExample, playhead, playing, quote, resolveNote, selection, timeline, composition, type Selection } from '../store';

// row heights, shared by the header column and the lanes so they stay in line
const ROW = { ruler: 'h-7', lane: 'h-7', track: 'h-10' } as const;
const HEADER = 'w-40';

const seek = (t: number) => {
  playing.set(false);
  playhead.set(Math.max(0, t));
};
const same = (a: Partial<Selection> | null, b: Partial<Selection>) =>
  !!a && a.scope === b.scope && a.scene === b.scene && a.track === b.track && a.layer === b.layer;

// ---- the ruler: major ticks about 100 px apart on a 1/2/5 ladder, five minor ticks to each
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60];
function ticks(duration: number, pps: number) {
  const major = STEPS.find((s) => s * pps >= 100) ?? 60;
  const minor = major / 5;
  const out: { x: number; t: number; major: boolean }[] = [];
  for (let i = 0; i * minor <= duration + 1e-6; i++) out.push({ x: i * minor * pps, t: i * minor, major: i % 5 === 0 });
  return { major, out };
}
const label = (t: number, major: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${(major < 1 ? s.toFixed(1) : Math.round(s).toString()).padStart(major < 1 ? 4 : 2, '0')}`;
};

const TYPE_ICON: Record<string, IconName> = { text: 'type', image: 'image', rect: 'rectangle-horizontal', component: 'component' };
const TYPE_TINT: Record<string, string> = {
  text: 'bg-primary-container border-primary/40',
  component: 'bg-tertiary-container border-on-tertiary-container/30',
  image: 'bg-secondary-container border-on-secondary-container/30',
  rect: 'bg-surface-container-highest border-outline/40',
};
const TYPE_INK: Record<string, string> = {
  text: 'text-on-primary-container',
  component: 'text-on-tertiary-container',
  image: 'text-on-secondary-container',
  rect: 'text-foreground',
};

/** What a press on a lane or a block selects, with the stretch it covers (a comment on it is a ranged comment). */
type Span = { t: number; to?: number };
const spanOf = (tl: Timeline, s: Selection | null): Span => {
  if (!s) return { t: playhead() };
  if (s.scope === 'scene') {
    const sc = tl.scenes.find((x) => x.id === s.scene);
    if (sc) return { t: sc.start, to: sc.end };
  }
  if (s.scope === 'layer') {
    const p = tl.tracks.flatMap((x) => x.parts).find((x) => x.scene === s.scene && x.layer === s.layer);
    if (p) return { t: p.start, to: p.end };
  }
  if (s.scope === 'range' && s.from !== undefined) return { t: s.from, to: s.to };
  return { t: s.t ?? playhead() };
};

// ---- what the bar above the lanes is doing: nothing, writing a comment, or judging the selection
const writing = signal<'note' | 'good' | 'bad' | null>(null);
const draft = signal('');
const focused = signal<string | null>(null);

function Bar() {
  const tl = timeline;
  const submit = async () => {
    const text = draft().trim();
    const w = writing();
    if (!text || !w) return;
    if (w === 'note') {
      const s = selection();
      await addNote({ ...spanOf(tl()!, s), scene: s?.scene, layer: s?.layer }, text);
    } else await markExample(selection() ?? { scope: 'frame', t: +playhead().toFixed(3), label: '' }, w, text);
    writing.set(null);
    draft.set('');
  };
  const note = computed(() => tl()?.notes.find((n) => n.id === focused()) ?? null);
  return (
    <View class="border-b border-border">
      <View class="h-11 flex-row items-center gap-1 px-3">
        <Text class="text-sm font-semibold text-foreground">时间线</Text>
        <Text class="ml-2 flex-1 truncate text-xs text-muted-foreground" testID="timeline-selection">
          {selection()?.label ?? `画面 ${fmt(playhead(), tl()?.fps ?? 30)} · 点场景、轨道或片段来选中`}
        </Text>
        <Button label="引用" icon="quote" variant="text" size="sm" onPress={() => quoteSelection(selection() ?? frameAt())} testID="quote-selection" />
        <Button
          label="批注"
          icon="message-square-plus"
          variant={writing() === 'note' ? 'filled' : 'text'}
          size="sm"
          onPress={() => writing.set(writing() === 'note' ? null : 'note')}
          testID="comment"
        />
        <Button
          label="好"
          icon="thumbs-up"
          variant={writing() === 'good' ? 'filled' : 'tonal'}
          size="sm"
          onPress={() => writing.set('good')}
          testID="mark-good"
        />
        <Button
          label="不好"
          icon="thumbs-down"
          variant={writing() === 'bad' ? 'danger' : 'tonal'}
          size="sm"
          onPress={() => writing.set('bad')}
          testID="mark-bad"
        />
        <View class="mx-1 h-5 w-px bg-border" />
        <IconButton icon="zoom-out" label="缩小" size="sm" onPress={() => zoom.set(Math.max(1, zoom() / 1.5))} disabled={zoom() <= 1} testID="zoom-out" />
        <IconButton icon="zoom-in" label="放大" size="sm" onPress={() => zoom.set(Math.min(12, zoom() * 1.5))} testID="zoom-in" />
      </View>
      <If when={writing()}>
        <View class="flex-row items-center gap-2 px-3 pb-2.5">
          <View class="flex-1">
            <TextField
              value={draft()}
              onChange={draft.set}
              onSubmit={submit}
              autoFocus
              placeholder={
                writing() === 'note' ? '写一条批注，Agent 会照着改' : writing() === 'good' ? '好在哪里？之后可以复用它' : '哪里不好？之后的检查都会对照它'
              }
              testID="timeline-draft"
            />
          </View>
          <Button label="取消" variant="text" size="sm" onPress={() => writing.set(null)} />
          <Button label={writing() === 'note' ? '发表' : '存档'} icon="check" size="sm" onPress={submit} disabled={!draft().trim()} testID="timeline-submit" />
        </View>
      </If>
      <If when={note()}>
        <View class="flex-row items-start gap-2 bg-surface-container-low px-3 py-2" testID="note-focus">
          <Icon name={note()!.author === 'judge' ? 'sparkles' : 'message-square'} size={16} tone="muted-foreground" />
          <View class="flex-1 gap-0.5">
            <Text class="text-xs text-muted-foreground">
              {`${note()!.author === 'judge' ? '模型评审' : note()!.author === 'human' ? '我' : note()!.author} · ${fmt(note()!.t, tl()?.fps ?? 30)}${note()!.to !== undefined ? ` – ${note()!.to!.toFixed(2)} s` : ''}${note()!.layer ? ` · ${note()!.layer}` : ''}${note()!.status === 'resolved' ? ' · 已解决' : ''}`}
            </Text>
            <Text class="text-sm text-foreground">{note()!.text}</Text>
            <If when={note()!.resolution}>
              <Text class="text-xs text-muted-foreground">{`处理：${note()!.resolution}`}</Text>
            </If>
          </View>
          <Button label="引用" icon="quote" variant="text" size="sm" onPress={() => quote({ kind: 'note', composition: composition(), id: note()!.id })} />
          <If when={note()!.status === 'open'}>
            <Button label="解决" icon="check-check" variant="text" size="sm" onPress={() => resolveNote(note()!.id)} testID="resolve-note" />
          </If>
          <IconButton icon="x" label="关闭" size="sm" onPress={() => focused.set(null)} />
        </View>
      </If>
    </View>
  );
}

const frameAt = (): Selection => ({ scope: 'frame', t: +playhead().toFixed(3), label: `画面 ${fmt(playhead(), timeline()?.fps ?? 30)}` });

/** Puts what is selected into the composer, as a moment or a mention. */
export function quoteSelection(s: Selection) {
  const c = composition();
  const layers = s.layer ? [s.layer] : (s.layers ?? []);
  quote({
    kind: 'moment',
    composition: c,
    t: +(s.scope === 'frame' ? (s.t ?? playhead()) : spanOf(timeline()!, s).t).toFixed(3),
    ...(s.region ? { region: s.region } : {}),
    ...(layers.length ? { layers } : {}),
  });
}

// ---- the lanes: every lane draws the same window of time (zoom and the time at its left edge), so they stay in line
const zoom = signal(1);
const width = signal(0);
const left = signal(0);
const pps = computed(() => (Math.max(width() - 16, 100) / (timeline()?.duration || 1)) * zoom());
const span = computed(() => (timeline()?.duration || 1) * pps() + 16);

function Lane(props: { row: string; children?: JSX.Element | JSX.Element[] | null; testID?: string; scrub?: (x: number) => void; label?: string }) {
  return (
    <View class={`${props.row} relative overflow-hidden border-b border-border`} testID={props.testID}>
      <View
        class="absolute inset-y-0"
        style={{ left: -left() * pps(), width: span() }}
        onStartShouldSetResponder={props.scrub ? () => true : undefined}
        onResponderGrant={props.scrub ? (e) => props.scrub!(e.locationX) : undefined}
        onResponderMove={props.scrub ? (e) => props.scrub!(e.locationX) : undefined}
        accessibilityLabel={props.label}
      >
        {props.children}
        <View class="absolute top-0 bottom-0 w-px bg-destructive" style={{ left: playhead() * pps() }} />
      </View>
    </View>
  );
}

function Ruler(props: { pps: number; d: number }) {
  const r = computed(() => ticks(props.d, props.pps));
  const at = (x: number) => seek(Math.min(props.d - 1 / 30, x / props.pps));
  return (
    <Lane row={ROW.ruler} scrub={at} label="时间尺" testID="ruler">
      {r().out.map((k) => (
        <>
          <View class={`absolute bottom-0 w-px ${k.major ? 'h-3 bg-muted-foreground/60' : 'h-1.5 bg-border'}`} style={{ left: k.x }} />
          {k.major ? (
            <Text class="absolute top-1 text-[11px] text-muted-foreground" style={{ left: k.x + 4 }}>
              {label(k.t, r().major)}
            </Text>
          ) : null}
        </>
      ))}
      <View class="absolute top-0 h-2.5 w-2.5 -ml-[5px] rounded-b-(--radius-sm) bg-destructive" style={{ left: playhead() * props.pps }} testID="playhead" />
    </Lane>
  );
}

function Scenes(props: { tl: Timeline; pps: number }) {
  return (
    <Lane row={ROW.lane} testID="scenes-lane">
      {props.tl.scenes.map((s) => (
        <Press
          onPress={() => {
            seek(s.start);
            selection.set({ scope: 'scene', scene: s.id, label: `场景 ${s.id} · ${s.start.toFixed(2)}–${s.end.toFixed(2)} s` });
          }}
          selected={same(selection(), { scope: 'scene', scene: s.id })}
          class="absolute top-1 bottom-1 flex-row items-center gap-1 overflow-hidden rounded-(--radius-full) border-l-2 border-primary bg-surface-container-high px-2 hover:bg-accent selected:bg-primary selected:border-primary"
          style={{ left: s.start * props.pps + 1, width: Math.max(8, (s.end - s.start) * props.pps - 2) }}
          accessibilityLabel={`场景 ${s.id}`}
          testID={`scene-${s.id}`}
        >
          <Text class="truncate text-[11px] font-medium text-foreground group-selected:text-primary-foreground">{s.id}</Text>
        </Press>
      ))}
    </Lane>
  );
}

/** Comments (notes) as chips over the stretch they are about: open ones in the accent, resolved ones quiet. */
function Comments(props: { notes: Note[]; pps: number }) {
  return (
    <Lane row={ROW.lane} testID="comments-lane">
      {props.notes.map((n) => {
        const w = n.to !== undefined ? Math.max(22, (n.to - n.t) * props.pps) : 22;
        const open = n.status === 'open';
        return (
          <Press
            onPress={() => {
              focused.set(n.id);
              seek(n.t);
            }}
            selected={focused() === n.id}
            class={`absolute top-1 bottom-1 flex-row items-center gap-1 overflow-hidden rounded-(--radius-sm) px-1 ${open ? 'bg-primary-container' : 'bg-muted opacity-60'} selected:border selected:border-primary`}
            style={{ left: n.t * props.pps, width: w }}
            accessibilityLabel={`批注：${n.text}`}
            testID={`note-${n.id}`}
          >
            <Icon
              name={n.author === 'judge' ? 'sparkles' : open ? 'message-square' : 'check'}
              size={16}
              tone={open ? 'on-primary-container' : 'muted-foreground'}
            />
            {w > 60 ? <Text class={`truncate text-[11px] ${open ? 'text-on-primary-container' : 'text-muted-foreground'}`}>{n.text}</Text> : null}
          </Press>
        );
      })}
    </Lane>
  );
}

/** Judged moments, stretches and scenes, as good and bad chips; judged tracks and layers sit on their blocks. */
function Verdicts(props: { tl: Timeline; pps: number }) {
  const span = (e: Example): Span | null => {
    if (e.scope === 'frame') return { t: e.t ?? 0 };
    if (e.scope === 'range') return { t: e.from ?? 0, to: e.to };
    if (e.scope === 'scene') {
      const s = props.tl.scenes.find((x) => x.id === e.scene);
      return s ? { t: s.start, to: s.end } : null;
    }
    return null;
  };
  return (
    <Lane row={ROW.lane} testID="verdicts-lane">
      {props.tl.examples.map((e) => {
        const s = span(e);
        if (!s) return null;
        const w = s.to !== undefined ? Math.max(22, (s.to - s.t) * props.pps) : 22;
        return (
          <Press
            onPress={() => seek(s.t)}
            class={`absolute top-1 bottom-1 flex-row items-center gap-1 overflow-hidden rounded-(--radius-sm) px-1 ${e.verdict === 'good' ? 'bg-good' : 'bg-bad'}`}
            style={{ left: s.t * props.pps, width: w }}
            accessibilityLabel={`${e.verdict === 'good' ? '正例' : '反例'}：${e.note}`}
            testID={`verdict-${e.id}`}
          >
            <Icon name={e.verdict === 'good' ? 'thumbs-up' : 'thumbs-down'} size={16} tone={e.verdict === 'good' ? 'good-foreground' : 'bad-foreground'} />
            {w > 60 ? <Text class={`truncate text-[11px] ${e.verdict === 'good' ? 'text-good-foreground' : 'text-bad-foreground'}`}>{e.note}</Text> : null}
          </Press>
        );
      })}
    </Lane>
  );
}

function Track(props: { tl: Timeline; t: Timeline['tracks'][number]; pps: number }) {
  const t = props.t;
  const judged = (scene: string, layer: string) =>
    props.tl.examples.filter((e) => e.track === t.track || (e.scope === 'layer' && e.scene === scene && e.layer === layer));
  return (
    <Lane row={ROW.track} testID={`track-${t.track}`}>
      {t.parts.map((p) => {
        const marks = judged(p.scene, p.layer);
        return (
          <Press
            onPress={() => {
              seek(p.start);
              selection.set({
                scope: 'layer',
                scene: p.scene,
                layer: p.layer,
                label: `片段 ${p.layer} · 场景 ${p.scene} · ${p.start.toFixed(2)}–${p.end.toFixed(2)} s`,
              });
            }}
            selected={same(selection(), { scope: 'layer', scene: p.scene, layer: p.layer })}
            class={`absolute top-1 bottom-1 justify-center gap-0.5 overflow-hidden rounded-(--radius-sm) border px-2 ${TYPE_TINT[t.type] ?? TYPE_TINT.rect} hover:opacity-90 selected:border-2 selected:border-primary`}
            style={{ left: p.start * props.pps + 1, width: Math.max(6, (p.end - p.start) * props.pps - 2) }}
            accessibilityLabel={`片段 ${p.layer}`}
            testID={`part-${p.scene}-${p.layer}`}
          >
            <View class="flex-row items-center gap-1">
              <Icon name={TYPE_ICON[t.type] ?? 'box'} size={16} tone="muted-foreground" />
              <Text class={`flex-1 truncate text-xs font-medium ${TYPE_INK[t.type] ?? 'text-foreground'}`}>{p.layer}</Text>
              {marks.map((e) => (
                <View class={`h-2 w-2 rounded-(--radius-full) ${e.verdict === 'good' ? 'bg-good-strong' : 'bg-destructive'}`} />
              ))}
            </View>
          </Press>
        );
      })}
    </Lane>
  );
}

function HeaderCell(props: { title: string; icon?: IconName; row: string; onPress?: () => void; selected?: boolean; testID?: string }) {
  const body = (
    <View class={`${props.row} flex-row items-center gap-1.5 border-b border-border px-3`}>
      {props.icon ? <Icon name={props.icon} size={16} tone="muted-foreground" /> : null}
      <Text class="flex-1 truncate text-xs text-muted-foreground">{props.title}</Text>
    </View>
  );
  return props.onPress ? (
    <Press
      onPress={props.onPress}
      selected={props.selected}
      class="hover:bg-accent selected:bg-secondary-container"
      accessibilityLabel={props.title}
      testID={props.testID}
    >
      {body}
    </Press>
  ) : (
    body
  );
}

export function TimelinePanel() {
  const tl = timeline;
  const d = computed(() => tl()?.duration || 1);
  // the window's left edge stays inside the video as the zoom changes
  const maxLeft = computed(() => Math.max(0, d() - d() / zoom()));
  return (
    <View class="flex-1 bg-background" testID="timeline">
      <Bar />
      <If when={tl()}>
        {/* the ruler family stays put; the tracks scroll under it */}
        <View class="flex-row">
          <View class={`${HEADER} border-r border-border bg-surface-container-low`}>
            <Press
              onPress={() => selection.set({ scope: 'composition', label: `整段 ${tl()!.composition} · ${d().toFixed(1)} s` })}
              selected={same(selection(), { scope: 'composition' })}
              class={`${ROW.ruler} flex-row items-center gap-1.5 border-b border-border px-3 hover:bg-accent selected:bg-secondary-container`}
              accessibilityLabel="选中整段"
              testID="select-composition"
            >
              <Icon name="film" size={16} tone="muted-foreground" />
              <Text class="text-xs text-muted-foreground">{`整段 · ${d().toFixed(1)} s`}</Text>
            </Press>
            <HeaderCell title="场景" icon="clapperboard" row={ROW.lane} />
            <HeaderCell title={`批注 ${tl()!.notes.filter((n) => n.status === 'open').length || ''}`} icon="message-square" row={ROW.lane} />
            <HeaderCell title="评价" icon="thumbs-up" row={ROW.lane} />
          </View>
          <View class="flex-1" onLayout={(e) => width.set(e.bounds.size.width)}>
            <Ruler pps={pps()} d={d()} />
            <Scenes tl={tl()!} pps={pps()} />
            <Comments notes={tl()!.notes} pps={pps()} />
            <Verdicts tl={tl()!} pps={pps()} />
          </View>
        </View>
        <Scroll class="flex-1">
          <View class="flex-row">
            <View class={`${HEADER} border-r border-border bg-surface-container-low`}>
              {tl()!.tracks.map((t) => (
                <HeaderCell
                  title={t.track}
                  icon={TYPE_ICON[t.type] ?? 'box'}
                  row={ROW.track}
                  onPress={() => selection.set({ scope: 'track', track: t.track, label: `轨道 ${t.track}（${t.parts.length} 段）` })}
                  selected={same(selection(), { scope: 'track', track: t.track })}
                  testID={`track-header-${t.track}`}
                />
              ))}
            </View>
            <View class="flex-1">
              {tl()!.tracks.map((t) => (
                <Track tl={tl()!} t={t} pps={pps()} />
              ))}
            </View>
          </View>
        </Scroll>
        <If when={zoom() > 1}>
          <View class="h-6 flex-row items-center border-t border-border pr-3" style={{ paddingLeft: 160 }}>
            <Slider
              value={Math.min(left(), maxLeft())}
              min={0}
              max={Math.max(maxLeft(), 0.01)}
              step={1 / 30}
              onChange={({ value }) => left.set(value as number)}
              accessibilityLabel="时间线位置"
              class="h-5 flex-1 justify-center"
              trackClass="h-1 rounded-(--radius-full) bg-muted"
              rangeClass="rounded-(--radius-full) bg-transparent"
              thumbClass="h-2 w-12 rounded-(--radius-full) bg-outline"
              testID="timeline-scroll"
            />
          </View>
        </If>
      </If>
    </View>
  );
}
